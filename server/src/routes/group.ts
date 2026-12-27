import crypto from 'node:crypto';
import { Router } from 'express';
import { query, queryOne } from '../db/index.js';
import { requireAuth, type AuthedRequest } from '../lib/auth.js';
import { addToCart, viewCart } from '../lib/commerce.js';

export const groupRouter = Router();

/**
 * Bonus feature: Group Orders where friends add items from a shared link (/group/:code).
 */
groupRouter.post('/group', requireAuth, async (req: AuthedRequest, res, next) => {
  try {
    const user = req.user!;
    const restaurantId = String(req.body?.restaurant_id ?? '').trim().toUpperCase();
    const title = String(req.body?.title ?? `${user.name.split(' ')[0]}'s Group Order`).slice(0, 80);

    let rest: Record<string, unknown> | null = null;
    if (restaurantId) {
      rest = await queryOne<Record<string, unknown>>(
        `SELECT id, name, is_open FROM restaurants WHERE UPPER(id) = $1`,
        [restaurantId]
      );
    } else {
      const cart = await viewCart(user);
      if (cart.restaurant) {
        rest = {
          id: cart.restaurant.id,
          name: cart.restaurant.name,
          is_open: cart.restaurant.is_open,
        };
      }
    }

    if (!rest) {
      res.status(400).json({
        error: 'RESTAURANT_REQUIRED',
        message: 'Add an item to your cart or specify a restaurant_id to start a group order.',
      });
      return;
    }
    if (!Boolean(rest.is_open)) {
      res.status(400).json({
        error: 'RESTAURANT_CLOSED',
        message: `${rest.name} is currently closed.`,
      });
      return;
    }

    const code = crypto.randomBytes(3).toString('hex').toUpperCase();
    await query(
      `INSERT INTO group_orders (code, host_user_id, restaurant_id, restaurant_name, title, status)
       VALUES ($1, $2, $3, $4, $5, 'OPEN')`,
      [code, user.id, String(rest.id), String(rest.name), title]
    );

    res.status(201).json({
      code,
      share_path: `/group/${code}`,
      restaurant_id: String(rest.id),
      restaurant_name: String(rest.name),
      title,
      status: 'OPEN',
    });
  } catch (err) {
    next(err);
  }
});

// Public endpoint so friends can open a shared group order link and browse safe menu
groupRouter.get('/group/:code', async (req, res, next) => {
  try {
    const code = req.params.code.trim().toUpperCase();
    const group = await queryOne<Record<string, unknown>>(
      `SELECT code, host_user_id, restaurant_id, restaurant_name, title, status, created_at
       FROM group_orders WHERE code = $1`,
      [code]
    );
    if (!group) {
      res.status(404).json({ error: 'GROUP_NOT_FOUND', message: 'Group order link not found.' });
      return;
    }
    const [itemsRes, dishesRes] = await Promise.all([
      query<Record<string, unknown>>(
        `SELECT id, participant_name, dish_id, dish_name, unit_price, quantity, created_at
         FROM group_order_items WHERE group_code = $1 ORDER BY id ASC`,
        [code]
      ),
      query<Record<string, unknown>>(
        `SELECT id, name, veg_type, jain_friendly, spice_level, allergens, price, rating
         FROM dishes WHERE restaurant_id = $1 ORDER BY rating DESC`,
        [String(group.restaurant_id)]
      ),
    ]);

    const items = itemsRes.rows.map((i) => ({
      id: Number(i.id),
      participant_name: String(i.participant_name),
      dish_id: String(i.dish_id),
      dish_name: String(i.dish_name),
      unit_price: Number(i.unit_price),
      quantity: Number(i.quantity),
      line_total: Number(i.unit_price) * Number(i.quantity),
    }));
    const subtotal = items.reduce((s, i) => s + i.line_total, 0);

    res.json({
      code: String(group.code),
      title: String(group.title),
      restaurant_id: String(group.restaurant_id),
      restaurant_name: String(group.restaurant_name),
      status: String(group.status),
      items,
      subtotal,
      menu: dishesRes.rows.map((d) => ({
        id: String(d.id),
        name: String(d.name),
        veg_type: String(d.veg_type),
        jain_friendly: Boolean(d.jain_friendly),
        spice_level: Number(d.spice_level),
        allergens: Array.isArray(d.allergens) ? d.allergens : [],
        price: Number(d.price),
        rating: Number(d.rating),
      })),
    });
  } catch (err) {
    next(err);
  }
});

// Friends add items via shared link without needing an account
groupRouter.post('/group/:code/items', async (req, res, next) => {
  try {
    const code = req.params.code.trim().toUpperCase();
    const participantName = String(req.body?.participant_name ?? '').trim().slice(0, 40);
    const dishId = String(req.body?.dish_id ?? '').trim().toUpperCase();
    const quantity = Number(req.body?.quantity ?? 1);

    if (!participantName) {
      res.status(400).json({ error: 'NAME_REQUIRED', message: 'Please enter your name.' });
      return;
    }
    if (!Number.isInteger(quantity) || quantity < 1 || quantity > 20) {
      res.status(400).json({ error: 'INVALID_QUANTITY', message: 'Quantity must be 1 to 20.' });
      return;
    }

    const group = await queryOne<{ code: string; restaurant_id: string; status: string }>(
      `SELECT code, restaurant_id, status FROM group_orders WHERE code = $1`,
      [code]
    );
    if (!group || group.status !== 'OPEN') {
      res.status(404).json({ error: 'GROUP_CLOSED', message: 'Group order is closed or not found.' });
      return;
    }

    const dish = await queryOne<{ id: string; name: string; price: number; restaurant_id: string }>(
      `SELECT id, name, price, restaurant_id FROM dishes WHERE UPPER(id) = $1`,
      [dishId]
    );
    if (!dish || dish.restaurant_id !== group.restaurant_id) {
      res.status(400).json({ error: 'INVALID_DISH', message: 'Dish does not belong to this group order restaurant.' });
      return;
    }

    await query(
      `INSERT INTO group_order_items (group_code, participant_name, dish_id, dish_name, unit_price, quantity)
       VALUES ($1, $2, $3, $4, $5, $6)`,
      [code, participantName, dish.id, dish.name, Number(dish.price), quantity]
    );

    res.status(201).json({ ok: true, added: { participant_name: participantName, dish_name: dish.name, quantity } });
  } catch (err) {
    next(err);
  }
});

// Host imports all group items into their Twiggy cart (enforces host's guardrails!)
groupRouter.post('/group/:code/import', requireAuth, async (req: AuthedRequest, res, next) => {
  try {
    const code = req.params.code.trim().toUpperCase();
    const user = req.user!;
    const group = await queryOne<{ code: string; host_user_id: string; status: string }>(
      `SELECT code, host_user_id, status FROM group_orders WHERE code = $1`,
      [code]
    );
    if (!group || group.host_user_id !== user.id) {
      res.status(404).json({ error: 'GROUP_NOT_FOUND', message: 'Group order not found for your account.' });
      return;
    }

    const items = await query<{ dish_id: string; quantity: number; dish_name: string }>(
      `SELECT dish_id, dish_name, SUM(quantity)::int AS quantity
       FROM group_order_items
       WHERE group_code = $1
       GROUP BY dish_id, dish_name`,
      [code]
    );

    const added: string[] = [];
    const blocked: Array<{ dish_name: string; reason: string }> = [];

    for (const item of items.rows) {
      try {
        await addToCart(user, { dish_id: item.dish_id, quantity: Number(item.quantity) });
        added.push(`${item.quantity}x ${item.dish_name}`);
      } catch (err) {
        blocked.push({
          dish_name: item.dish_name,
          reason: err instanceof Error ? err.message : 'Blocked by safety guardrail',
        });
      }
    }

    await query(`UPDATE group_orders SET status = 'LOCKED' WHERE code = $1`, [code]);
    res.json({ added, blocked, cart: await viewCart(user) });
  } catch (err) {
    next(err);
  }
});
