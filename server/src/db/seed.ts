import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { config } from '../config.js';
import { closeDb, query, queryOne } from './index.js';
import { hashPassword } from '../lib/auth.js';

interface RawRestaurant {
  id: string;
  name: string;
  city: string;
  cuisine: string;
  description: string;
  lat: number;
  lng: number;
  rating: number;
  open_hours: string;
  is_open: boolean;
  price_band: number;
}

interface RawDish {
  id: string;
  restaurant_id: string;
  name: string;
  veg_type: 'veg' | 'egg' | 'nonveg';
  jain_friendly: boolean;
  spice_level: number;
  allergens: string[];
  price: number;
  prep_minutes: number;
  rating: number;
}

export async function seedDatabase(options: { force?: boolean } = {}): Promise<{
  restaurants: number;
  dishes: number;
  skipped: boolean;
}> {
  const existingR = await queryOne<{ cnt: string }>('SELECT COUNT(*)::text AS cnt FROM restaurants');
  const existingD = await queryOne<{ cnt: string }>('SELECT COUNT(*)::text AS cnt FROM dishes');
  const rCount = Number(existingR?.cnt ?? 0);
  const dCount = Number(existingD?.cnt ?? 0);

  if (!options.force && rCount >= 120 && dCount >= 3000) {
    return { restaurants: rCount, dishes: dCount, skipped: true };
  }

  const restaurantsPath = path.join(config.datasetDir, 'restaurants.json');
  const dishesPath = path.join(config.datasetDir, 'dishes.json');

  if (!fs.existsSync(restaurantsPath) || !fs.existsSync(dishesPath)) {
    throw new Error(
      `Dataset files not found at ${config.datasetDir}. Expected restaurants.json and dishes.json.`
    );
  }

  const restaurants = JSON.parse(fs.readFileSync(restaurantsPath, 'utf-8')) as RawRestaurant[];
  const dishes = JSON.parse(fs.readFileSync(dishesPath, 'utf-8')) as RawDish[];

  console.log(`[seed] Seeding ${restaurants.length} restaurants and ${dishes.length} dishes...`);

  // Batch insert restaurants
  for (let i = 0; i < restaurants.length; i += 40) {
    const chunk = restaurants.slice(i, i + 40);
    const values: unknown[] = [];
    const placeholders = chunk.map((r, idx) => {
      const base = idx * 11;
      values.push(
        r.id,
        r.name,
        r.city,
        r.cuisine,
        r.description,
        r.lat,
        r.lng,
        r.rating,
        r.open_hours,
        r.is_open,
        r.price_band
      );
      return `($${base + 1}, $${base + 2}, $${base + 3}, $${base + 4}, $${base + 5}, $${base + 6}, $${base + 7}, $${base + 8}, $${base + 9}, $${base + 10}, $${base + 11})`;
    });
    await query(
      `INSERT INTO restaurants (id, name, city, cuisine, description, lat, lng, rating, open_hours, is_open, price_band)
       VALUES ${placeholders.join(', ')}
       ON CONFLICT (id) DO UPDATE SET
         name = EXCLUDED.name,
         city = EXCLUDED.city,
         cuisine = EXCLUDED.cuisine,
         description = EXCLUDED.description,
         lat = EXCLUDED.lat,
         lng = EXCLUDED.lng,
         rating = EXCLUDED.rating,
         open_hours = EXCLUDED.open_hours,
         is_open = EXCLUDED.is_open,
         price_band = EXCLUDED.price_band`,
      values
    );
  }

  // Batch insert dishes in chunks of 150 (150 * 10 = 1500 params, well within PG limit)
  for (let i = 0; i < dishes.length; i += 150) {
    const chunk = dishes.slice(i, i + 150);
    const values: unknown[] = [];
    const placeholders = chunk.map((d, idx) => {
      const base = idx * 10;
      values.push(
        d.id,
        d.restaurant_id,
        d.name,
        d.veg_type,
        Boolean(d.jain_friendly),
        d.spice_level,
        JSON.stringify(d.allergens ?? []),
        d.price,
        d.prep_minutes,
        d.rating
      );
      return `($${base + 1}, $${base + 2}, $${base + 3}, $${base + 4}, $${base + 5}, $${base + 6}, $${base + 7}::jsonb, $${base + 8}, $${base + 9}, $${base + 10})`;
    });
    await query(
      `INSERT INTO dishes (id, restaurant_id, name, veg_type, jain_friendly, spice_level, allergens, price, prep_minutes, rating)
       VALUES ${placeholders.join(', ')}
       ON CONFLICT (id) DO UPDATE SET
         restaurant_id = EXCLUDED.restaurant_id,
         name = EXCLUDED.name,
         veg_type = EXCLUDED.veg_type,
         jain_friendly = EXCLUDED.jain_friendly,
         spice_level = EXCLUDED.spice_level,
         allergens = EXCLUDED.allergens,
         price = EXCLUDED.price,
         prep_minutes = EXCLUDED.prep_minutes,
         rating = EXCLUDED.rating`,
      values
    );
  }

  // Seed one friendly demo account (idempotent) for quick exploration in the web UI
  const demoEmail = 'demo@twiggy.in';
  const existingDemo = await queryOne<{ id: string }>(
    `SELECT id FROM users WHERE email = $1`,
    [demoEmail]
  );
  if (!existingDemo) {
    await query(
      `INSERT INTO users (id, email, password_hash, name, address, city, lat, lng, diet, allergens, budget, is_eval)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10::jsonb, $11, FALSE)
       ON CONFLICT (email) DO NOTHING`,
      [
        'usr_demo_aarav',
        demoEmail,
        hashPassword('TwiggyDemo2026!'),
        'Aarav Sharma',
        '42 Indiranagar 100 Feet Road, Bengaluru 560038',
        'Bengaluru',
        12.9716,
        77.5946,
        'veg',
        JSON.stringify(['peanut']),
        500,
      ]
    );
  }

  console.log(`[seed] Done! ${restaurants.length} restaurants, ${dishes.length} dishes ready.`);
  return { restaurants: restaurants.length, dishes: dishes.length, skipped: false };
}

// Allow direct CLI execution: tsx src/db/seed.ts
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  seedDatabase({ force: process.argv.includes('--force') })
    .then(async (res) => {
      console.log('[seed] Result:', res);
      await closeDb();
    })
    .catch(async (err) => {
      console.error('[seed] Failed:', err);
      await closeDb();
      process.exit(1);
    });
}
