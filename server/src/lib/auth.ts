import crypto from 'node:crypto';
import type { Request, Response, NextFunction } from 'express';
import { query, queryOne } from '../db/index.js';
import { config, resolveCity, type Diet } from '../config.js';
import { normalizeAllergens, normalizeDiet } from './guardrails.js';

export interface AuthUser {
  id: string;
  email: string;
  name: string;
  address: string;
  city: string;
  lat: number;
  lng: number;
  diet: Diet;
  allergens: string[];
  budget: number;
  is_eval: boolean;
  created_at: string;
}

export interface AuthedRequest extends Request {
  user?: AuthUser;
  tokenHash?: string;
}

export function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const hash = crypto.scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${hash}`;
}

export function verifyPassword(password: string, stored: string): boolean {
  const [salt, expectedHex] = stored.split(':');
  if (!salt || !expectedHex) return false;
  const derived = crypto.scryptSync(password, salt, 64);
  const expected = Buffer.from(expectedHex, 'hex');
  if (derived.length !== expected.length) return false;
  return crypto.timingSafeEqual(derived, expected);
}

export function hashToken(token: string): string {
  return crypto.createHash('sha256').update(token).digest('hex');
}

export function generateToken(): string {
  return `twg_${crypto.randomBytes(32).toString('base64url')}`;
}

export function mapUserRow(row: Record<string, unknown>): AuthUser {
  const allergensRaw = row.allergens;
  let allergens: string[] = [];
  if (Array.isArray(allergensRaw)) {
    allergens = allergensRaw.map(String);
  } else if (typeof allergensRaw === 'string') {
    try {
      const parsed = JSON.parse(allergensRaw);
      allergens = Array.isArray(parsed) ? parsed.map(String) : [];
    } catch {
      allergens = [];
    }
  }

  return {
    id: String(row.id),
    email: String(row.email),
    name: String(row.name),
    address: String(row.address),
    city: String(row.city),
    lat: Number(row.lat),
    lng: Number(row.lng),
    diet: normalizeDiet(String(row.diet)),
    allergens: normalizeAllergens(allergens),
    budget: Number(row.budget),
    is_eval: Boolean(row.is_eval),
    created_at:
      row.created_at instanceof Date ? row.created_at.toISOString() : String(row.created_at),
  };
}

export async function createSession(userId: string, ttlHours: number): Promise<string> {
  const token = generateToken();
  const tokenHash = hashToken(token);
  const expiresAt = new Date(Date.now() + ttlHours * 3600 * 1000).toISOString();

  await query(
    `INSERT INTO sessions (token_hash, user_id, expires_at) VALUES ($1, $2, $3)`,
    [tokenHash, userId, expiresAt]
  );

  return token;
}

export async function revokeSession(tokenHash: string): Promise<void> {
  await query(`DELETE FROM sessions WHERE token_hash = $1`, [tokenHash]);
}

export async function getUserByToken(token: string | undefined | null): Promise<{
  user: AuthUser;
  tokenHash: string;
} | null> {
  if (!token || typeof token !== 'string') return null;
  const trimmed = token.trim();
  if (!trimmed) return null;
  const tokenHash = hashToken(trimmed);

  const row = await queryOne<Record<string, unknown>>(
    `SELECT u.id, u.email, u.name, u.address, u.city, u.lat, u.lng,
            u.diet, u.allergens, u.budget, u.is_eval, u.created_at, s.expires_at
     FROM sessions s
     JOIN users u ON u.id = s.user_id
     WHERE s.token_hash = $1`,
    [tokenHash]
  );

  if (!row) return null;
  const expiresAt = new Date(String(row.expires_at)).getTime();
  if (Number.isNaN(expiresAt) || expiresAt < Date.now()) {
    await revokeSession(tokenHash);
    return null;
  }

  return { user: mapUserRow(row), tokenHash };
}

export function extractBearerToken(req: Request): string | null {
  const header = req.headers.authorization;
  if (header && header.toLowerCase().startsWith('bearer ')) {
    return header.slice(7).trim() || null;
  }
  // Allow query token ONLY for EventSource (SSE) endpoints which can't send Authorization headers easily
  if (req.method === 'GET' && typeof req.query.token === 'string' && req.query.token.trim()) {
    return req.query.token.trim();
  }
  return null;
}

export async function requireAuth(
  req: AuthedRequest,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const token = extractBearerToken(req);
    if (!token) {
      res.status(401).json({ error: 'Authentication required. Provide Authorization: Bearer <token>.' });
      return;
    }
    const found = await getUserByToken(token);
    if (!found) {
      res.status(401).json({ error: 'Invalid or expired bearer token.' });
      return;
    }
    req.user = found.user;
    req.tokenHash = found.tokenHash;
    next();
  } catch (err) {
    next(err);
  }
}

export async function createEvalUserAndToken(input: {
  diet?: string;
  allergens?: string[];
  city?: string;
  budget?: number;
  name?: string;
  address?: string;
  lat?: number;
  lng?: number;
}): Promise<{ token: string; user: AuthUser }> {
  const id = `usr_${crypto.randomUUID().replace(/-/g, '')}`;
  const email = `eval_${crypto.randomUUID().slice(0, 12)}@twiggy.local`;
  const cityInfo = resolveCity(input.city);
  const diet = normalizeDiet(input.diet);
  const allergens = normalizeAllergens(input.allergens);
  const budget = Math.max(50, Number(input.budget ?? 500) || 500);
  const name = input.name?.trim() || `Eval User (${cityInfo.name})`;
  const address = input.address?.trim() || cityInfo.defaultAddress;
  const lat = typeof input.lat === 'number' && Number.isFinite(input.lat) ? input.lat : cityInfo.lat;
  const lng = typeof input.lng === 'number' && Number.isFinite(input.lng) ? input.lng : cityInfo.lng;
  const passwordHash = hashPassword(crypto.randomBytes(16).toString('hex'));

  await query(
    `INSERT INTO users (id, email, password_hash, name, address, city, lat, lng, diet, allergens, budget, is_eval)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10::jsonb, $11, TRUE)`,
    [
      id,
      email,
      passwordHash,
      name,
      address,
      cityInfo.name,
      lat,
      lng,
      diet,
      JSON.stringify(allergens),
      budget,
    ]
  );

  const userRow = await queryOne<Record<string, unknown>>(`SELECT * FROM users WHERE id = $1`, [id]);
  if (!userRow) throw new Error('Failed to create eval user');

  const token = await createSession(id, config.evalTokenTtlHours);
  return { token, user: mapUserRow(userRow) };
}
