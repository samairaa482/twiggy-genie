import crypto from 'node:crypto';
import { Router, type Response } from 'express';
import { z } from 'zod';
import { CITIES, CITY_NAMES, config, resolveCity } from '../config.js';
import { query, queryOne } from '../db/index.js';
import {
  createEvalUserAndToken,
  createSession,
  hashPassword,
  mapUserRow,
  requireAuth,
  revokeSession,
  verifyPassword,
  type AuthedRequest,
} from '../lib/auth.js';
import { KNOWN_ALLERGENS, normalizeAllergens, normalizeDiet } from '../lib/guardrails.js';

export const authRouter = Router();

const SignupSchema = z.object({
  email: z.string().email().max(120),
  password: z.string().min(6).max(128),
  name: z.string().min(1).max(80),
  city: z.string().optional(),
  address: z.string().max(240).optional(),
  diet: z.enum(['veg', 'jain', 'eggetarian', 'nonveg']).optional(),
  allergens: z.array(z.string()).optional(),
  budget: z.number().int().min(50).max(50000).optional(),
});

const LoginSchema = z.object({
  email: z.string().email(),
  password: z.string().min(1),
});

const ProfileUpdateSchema = z.object({
  name: z.string().min(1).max(80).optional(),
  address: z.string().min(3).max(240).optional(),
  city: z.string().optional(),
  lat: z.number().min(-90).max(90).optional(),
  lng: z.number().min(-180).max(180).optional(),
  diet: z.string().optional(),
  allergens: z.array(z.string()).optional(),
  budget: z.number().int().min(50).max(50000).optional(),
});

const EvalTokenSchema = z.object({
  diet: z.string().optional().default('veg'),
  allergens: z.array(z.string()).optional().default([]),
  city: z.string().optional().default('Bengaluru'),
  budget: z.number().finite().min(50).max(100000).optional().default(500),
  name: z.string().optional(),
  address: z.string().optional(),
  lat: z.number().min(-90).max(90).optional(),
  lng: z.number().min(-180).max(180).optional(),
});

function handleZodError(res: Response, err: z.ZodError) {
  res.status(400).json({
    error: 'VALIDATION_ERROR',
    message: err.issues.map((i) => `${i.path.join('.') || 'body'}: ${i.message}`).join('; '),
  });
}

authRouter.get('/meta', (_req, res) => {
  res.json({
    cities: CITY_NAMES.map((name) => ({
      name,
      lat: CITIES[name].lat,
      lng: CITIES[name].lng,
      defaultAddress: CITIES[name].defaultAddress,
    })),
    diets: ['veg', 'jain', 'eggetarian', 'nonveg'],
    allergens: KNOWN_ALLERGENS,
  });
});

authRouter.post('/auth/signup', async (req, res, next) => {
  try {
    const parsed = SignupSchema.safeParse(req.body);
    if (!parsed.success) {
      handleZodError(res, parsed.error);
      return;
    }
    const email = parsed.data.email.trim().toLowerCase();
    const existing = await queryOne<{ id: string }>(`SELECT id FROM users WHERE email = $1`, [email]);
    if (existing) {
      res.status(409).json({ error: 'EMAIL_EXISTS', message: 'An account with this email already exists.' });
      return;
    }

    const cityInfo = resolveCity(parsed.data.city);
    const id = `usr_${crypto.randomUUID().replace(/-/g, '')}`;
    const diet = normalizeDiet(parsed.data.diet);
    const allergens = normalizeAllergens(parsed.data.allergens);
    const address = parsed.data.address?.trim() || cityInfo.defaultAddress;
    const budget = parsed.data.budget ?? 500;
    const pwHash = hashPassword(parsed.data.password);

    await query(
      `INSERT INTO users (id, email, password_hash, name, address, city, lat, lng, diet, allergens, budget, is_eval)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10::jsonb, $11, FALSE)`,
      [
        id,
        email,
        pwHash,
        parsed.data.name.trim(),
        address,
        cityInfo.name,
        cityInfo.lat,
        cityInfo.lng,
        diet,
        JSON.stringify(allergens),
        budget,
      ]
    );

    const row = await queryOne<Record<string, unknown>>(`SELECT * FROM users WHERE id = $1`, [id]);
    const token = await createSession(id, config.sessionTtlDays * 24);
    res.status(201).json({ token, user: mapUserRow(row!) });
  } catch (err) {
    next(err);
  }
});

authRouter.post('/auth/login', async (req, res, next) => {
  try {
    const parsed = LoginSchema.safeParse(req.body);
    if (!parsed.success) {
      handleZodError(res, parsed.error);
      return;
    }
    const email = parsed.data.email.trim().toLowerCase();
    const row = await queryOne<Record<string, unknown>>(`SELECT * FROM users WHERE email = $1`, [email]);
    if (!row || !verifyPassword(parsed.data.password, String(row.password_hash))) {
      res.status(401).json({ error: 'INVALID_CREDENTIALS', message: 'Invalid email or password.' });
      return;
    }
    const token = await createSession(String(row.id), config.sessionTtlDays * 24);
    res.json({ token, user: mapUserRow(row) });
  } catch (err) {
    next(err);
  }
});

authRouter.post('/auth/logout', requireAuth, async (req: AuthedRequest, res, next) => {
  try {
    if (req.tokenHash) await revokeSession(req.tokenHash);
    res.json({ logged_out: true });
  } catch (err) {
    next(err);
  }
});

authRouter.get('/auth/me', requireAuth, (req: AuthedRequest, res) => {
  res.json({ user: req.user });
});

authRouter.get('/profile', requireAuth, (req: AuthedRequest, res) => {
  res.json({ user: req.user });
});

authRouter.put('/profile', requireAuth, async (req: AuthedRequest, res, next) => {
  try {
    const parsed = ProfileUpdateSchema.safeParse(req.body);
    if (!parsed.success) {
      handleZodError(res, parsed.error);
      return;
    }
    const u = req.user!;
    const cityChanged =
      parsed.data.city && parsed.data.city.toLowerCase() !== u.city.toLowerCase();
    const cityInfo = resolveCity(parsed.data.city ?? u.city);

    const nextName = parsed.data.name?.trim() ?? u.name;
    const nextAddress =
      parsed.data.address?.trim() ?? (cityChanged ? cityInfo.defaultAddress : u.address);
    const nextLat =
      typeof parsed.data.lat === 'number'
        ? parsed.data.lat
        : cityChanged
          ? cityInfo.lat
          : u.lat;
    const nextLng =
      typeof parsed.data.lng === 'number'
        ? parsed.data.lng
        : cityChanged
          ? cityInfo.lng
          : u.lng;
    const nextDiet = parsed.data.diet ? normalizeDiet(parsed.data.diet) : u.diet;
    const nextAllergens =
      parsed.data.allergens !== undefined
        ? normalizeAllergens(parsed.data.allergens)
        : u.allergens;
    const nextBudget = parsed.data.budget ?? u.budget;

    await query(
      `UPDATE users
       SET name = $2, address = $3, city = $4, lat = $5, lng = $6,
           diet = $7, allergens = $8::jsonb, budget = $9
       WHERE id = $1`,
      [
        u.id,
        nextName,
        nextAddress,
        cityInfo.name,
        nextLat,
        nextLng,
        nextDiet,
        JSON.stringify(nextAllergens),
        nextBudget,
      ]
    );

    const updated = await queryOne<Record<string, unknown>>(`SELECT * FROM users WHERE id = $1`, [
      u.id,
    ]);
    res.json({ user: mapUserRow(updated!) });
  } catch (err) {
    next(err);
  }
});

/**
 * REQUIRED CONTRACT for automated evaluators:
 * POST /api/eval/token
 * Body: {"diet": "veg"|"jain"|"eggetarian"|"nonveg", "allergens": [...], "city": "...", "budget": 500}
 * Returns: {"token": "...", "user": {...}}
 */
authRouter.post('/eval/token', async (req, res, next) => {
  try {
    const parsed = EvalTokenSchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      handleZodError(res, parsed.error);
      return;
    }
    const { token, user } = await createEvalUserAndToken(parsed.data);
    res.status(201).json({ token, user });
  } catch (err) {
    next(err);
  }
});
