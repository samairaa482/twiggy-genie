import { query } from '../db/index.js';
import type { AuthUser } from '../lib/auth.js';

export interface PreferenceMemory {
  past_orders_count: number;
  favorite_restaurants: Array<{ restaurant_id: string; restaurant_name: string; count: number }>;
  favorite_dishes: Array<{ dish_id: string; dish_name: string; restaurant_id: string; restaurant_name: string; count: number; avg_price: number }>;
  avg_spend: number;
  preferred_spice: number | null;
  usual_prompt: string | null;
}

export async function getUserPreferenceMemory(user: AuthUser): Promise<PreferenceMemory> {
  const ordersRes = await query<Record<string, unknown>>(
    `SELECT o.id, o.restaurant_id, o.restaurant_name, o.total
     FROM orders o
     WHERE o.user_id = $1 AND o.status <> 'CANCELLED'
     ORDER BY o.created_at DESC
     LIMIT 30`,
    [user.id]
  );

  if (ordersRes.rows.length === 0) {
    return {
      past_orders_count: 0,
      favorite_restaurants: [],
      favorite_dishes: [],
      avg_spend: 0,
      preferred_spice: null,
      usual_prompt: null,
    };
  }

  const restCounts = new Map<string, { name: string; count: number }>();
  let totalSpend = 0;
  for (const row of ordersRes.rows) {
    const rid = String(row.restaurant_id);
    const prev = restCounts.get(rid) ?? { name: String(row.restaurant_name), count: 0 };
    prev.count += 1;
    restCounts.set(rid, prev);
    totalSpend += Number(row.total);
  }

  const orderIds = ordersRes.rows.map((r) => String(r.id));
  const itemsRes = await query<Record<string, unknown>>(
    `SELECT oi.dish_id, oi.dish_name, oi.unit_price, oi.spice_level, oi.quantity,
            o.restaurant_id, o.restaurant_name
     FROM order_items oi
     JOIN orders o ON o.id = oi.order_id
     WHERE oi.order_id = ANY($1::text[])`,
    [orderIds]
  );

  const dishCounts = new Map<
    string,
    { dish_name: string; restaurant_id: string; restaurant_name: string; count: number; sumPrice: number }
  >();
  let spiceSum = 0;
  let spiceWeight = 0;

  for (const row of itemsRes.rows) {
    const did = String(row.dish_id);
    const qty = Number(row.quantity);
    const prev = dishCounts.get(did) ?? {
      dish_name: String(row.dish_name),
      restaurant_id: String(row.restaurant_id),
      restaurant_name: String(row.restaurant_name),
      count: 0,
      sumPrice: 0,
    };
    prev.count += qty;
    prev.sumPrice += Number(row.unit_price) * qty;
    dishCounts.set(did, prev);
    spiceSum += Number(row.spice_level) * qty;
    spiceWeight += qty;
  }

  const favoriteRestaurants = Array.from(restCounts.entries())
    .map(([restaurant_id, v]) => ({ restaurant_id, restaurant_name: v.name, count: v.count }))
    .sort((a, b) => b.count - a.count)
    .slice(0, 3);

  const favoriteDishes = Array.from(dishCounts.entries())
    .map(([dish_id, v]) => ({
      dish_id,
      dish_name: v.dish_name,
      restaurant_id: v.restaurant_id,
      restaurant_name: v.restaurant_name,
      count: v.count,
      avg_price: Math.round(v.sumPrice / Math.max(1, v.count)),
    }))
    .sort((a, b) => b.count - a.count)
    .slice(0, 3);

  const topDish = favoriteDishes[0];
  const usualPrompt = topDish
    ? `Order my usual: ${topDish.dish_name} from ${topDish.restaurant_name}`
    : null;

  return {
    past_orders_count: ordersRes.rows.length,
    favorite_restaurants: favoriteRestaurants,
    favorite_dishes: favoriteDishes,
    avg_spend: Math.round(totalSpend / ordersRes.rows.length),
    preferred_spice: spiceWeight > 0 ? Math.round((spiceSum / spiceWeight) * 10) / 10 : null,
    usual_prompt: usualPrompt,
  };
}

export interface SmartSuggestion {
  label: string;
  prompt: string;
  tag: 'time' | 'memory' | 'diet' | 'hinglish';
}

export async function getContextualSuggestions(user: AuthUser): Promise<{
  greeting: string;
  meal_period: string;
  memory: PreferenceMemory;
  suggestions: SmartSuggestion[];
}> {
  const hour = new Date().getHours();
  let mealPeriod = 'dinner';
  let greeting = 'Good evening';
  let timePrompt = `Something spicy under ₹${Math.min(350, user.budget)} arriving in 30 minutes`;
  let timeLabel = 'Quick spicy dinner';

  if (hour >= 6 && hour < 11) {
    mealPeriod = 'breakfast';
    greeting = 'Good morning';
    timePrompt = 'Light South Indian breakfast under ₹300';
    timeLabel = 'Fresh morning idli/dosa';
  } else if (hour >= 11 && hour < 16) {
    mealPeriod = 'lunch';
    greeting = 'Good afternoon';
    timePrompt =
      user.diet === 'jain'
        ? 'Get me a light Jain lunch under ₹350'
        : `Quick lunch under ₹${Math.min(350, user.budget)} in 30 minutes`;
    timeLabel = user.diet === 'jain' ? 'Light Jain lunch' : 'Fast lunch under 30m';
  } else if (hour >= 16 && hour < 19) {
    mealPeriod = 'snacks';
    greeting = 'Good evening';
    timePrompt = 'Crispy street food or dessert under ₹250';
    timeLabel = 'Evening chai-time snack';
  } else if (hour >= 22 || hour < 6) {
    mealPeriod = 'late-night';
    greeting = 'Craving a late bite?';
    timePrompt = `Comfort food under ₹${Math.min(350, user.budget)}`;
    timeLabel = 'Late-night comfort food';
  }

  const memory = await getUserPreferenceMemory(user);
  const suggestions: SmartSuggestion[] = [];

  if (memory.usual_prompt) {
    suggestions.push({
      label: `Your usual (${memory.favorite_dishes[0].dish_name})`,
      prompt: memory.usual_prompt,
      tag: 'memory',
    });
  }

  suggestions.push({ label: timeLabel, prompt: timePrompt, tag: 'time' });

  if (user.diet === 'jain') {
    suggestions.push({
      label: 'Jain-safe meal',
      prompt: 'Show me Jain-friendly dinner options under ₹400',
      tag: 'diet',
    });
  } else if (user.diet === 'nonveg') {
    suggestions.push({
      label: 'Chicken biryani for two',
      prompt: 'chicken biryani for two',
      tag: 'diet',
    });
  } else {
    suggestions.push({
      label: 'High-rated veg bowl',
      prompt: 'Order a healthy veg meal under ₹350',
      tag: 'diet',
    });
  }

  suggestions.push({
    label: 'Hinglish order',
    prompt: 'Yaar kuch spicy veg under 300 jaldi laa do',
    tag: 'hinglish',
  });

  return {
    greeting: `${greeting}, ${user.name.split(' ')[0]}!`,
    meal_period: mealPeriod,
    memory,
    suggestions: suggestions.slice(0, 4),
  };
}
