import { Router, type Response } from 'express';
import { requireAuth, type AuthedRequest } from '../lib/auth.js';
import {
  addToCart,
  cancelOrder,
  clearCart,
  CommerceError,
  getMenu,
  listOrders,
  placeOrder,
  previewOrder,
  searchRestaurants,
  trackOrder,
  updateCartItem,
  viewCart,
} from '../lib/commerce.js';
import { orderSimulator, type OrderUpdateEvent } from '../lib/simulator.js';

export const commerceRouter = Router();

function sendError(res: Response, err: unknown) {
  if (err instanceof CommerceError) {
    res.status(err.status).json({
      error: err.code,
      message: err.message,
      ...(err.details ? { details: err.details } : {}),
    });
    return;
  }
  throw err;
}

commerceRouter.use(requireAuth);

commerceRouter.get('/restaurants', async (req: AuthedRequest, res, next) => {
  try {
    const q = req.query;
    const result = await searchRestaurants(req.user!, {
      city: typeof q.city === 'string' ? q.city : undefined,
      cuisine: typeof q.cuisine === 'string' ? q.cuisine : undefined,
      query: typeof q.query === 'string' ? q.query : undefined,
      veg_only: q.veg_only === 'true',
      jain_only: q.jain_only === 'true',
      open_only: q.open_only === 'true',
      max_price: q.max_price ? Number(q.max_price) : undefined,
      min_rating: q.min_rating ? Number(q.min_rating) : undefined,
      max_eta_minutes: q.max_eta_minutes ? Number(q.max_eta_minutes) : undefined,
      limit: q.limit ? Number(q.limit) : 25,
    });
    res.json(result);
  } catch (err) {
    try {
      sendError(res, err);
    } catch (e) {
      next(e);
    }
  }
});

commerceRouter.get('/restaurants/:id', async (req: AuthedRequest, res, next) => {
  try {
    const menu = await getMenu(req.user!, { restaurant_id: req.params.id, include_unsafe: true });
    res.json(menu);
  } catch (err) {
    try {
      sendError(res, err);
    } catch (e) {
      next(e);
    }
  }
});

commerceRouter.get('/restaurants/:id/menu', async (req: AuthedRequest, res, next) => {
  try {
    const q = req.query;
    const menu = await getMenu(req.user!, {
      restaurant_id: req.params.id,
      query: typeof q.query === 'string' ? q.query : undefined,
      max_price: q.max_price ? Number(q.max_price) : undefined,
      spice_level_min: q.spice_level_min ? Number(q.spice_level_min) : undefined,
      spice_level_max: q.spice_level_max ? Number(q.spice_level_max) : undefined,
      veg_only: q.veg_only === 'true',
      jain_only: q.jain_only === 'true',
      include_unsafe: q.include_unsafe !== 'false',
    });
    res.json(menu);
  } catch (err) {
    try {
      sendError(res, err);
    } catch (e) {
      next(e);
    }
  }
});

commerceRouter.get('/cart', async (req: AuthedRequest, res, next) => {
  try {
    res.json(await viewCart(req.user!));
  } catch (err) {
    next(err);
  }
});

commerceRouter.post('/cart/items', async (req: AuthedRequest, res, next) => {
  try {
    const result = await addToCart(req.user!, {
      dish_id: String(req.body?.dish_id ?? ''),
      quantity: req.body?.quantity !== undefined ? Number(req.body.quantity) : 1,
      replace_cart: Boolean(req.body?.replace_cart),
    });
    res.status(201).json(result);
  } catch (err) {
    try {
      sendError(res, err);
    } catch (e) {
      next(e);
    }
  }
});

commerceRouter.put('/cart/items/:dishId', async (req: AuthedRequest, res, next) => {
  try {
    const result = await updateCartItem(req.user!, {
      dish_id: req.params.dishId,
      quantity: Number(req.body?.quantity),
    });
    res.json(result);
  } catch (err) {
    try {
      sendError(res, err);
    } catch (e) {
      next(e);
    }
  }
});

commerceRouter.delete('/cart', async (req: AuthedRequest, res, next) => {
  try {
    res.json(await clearCart(req.user!));
  } catch (err) {
    next(err);
  }
});

commerceRouter.post('/cart/preview', async (req: AuthedRequest, res, next) => {
  try {
    const preview = await previewOrder(req.user!, {
      notes: typeof req.body?.notes === 'string' ? req.body.notes : undefined,
    });
    res.json(preview);
  } catch (err) {
    try {
      sendError(res, err);
    } catch (e) {
      next(e);
    }
  }
});

commerceRouter.post('/orders', async (req: AuthedRequest, res, next) => {
  try {
    const order = await placeOrder(req.user!, {
      confirmation_id: String(req.body?.confirmation_id ?? ''),
      high_value_confirmed: Boolean(req.body?.high_value_confirmed),
      payment_method: req.body?.payment_method,
    });
    res.status(201).json(order);
  } catch (err) {
    try {
      sendError(res, err);
    } catch (e) {
      next(e);
    }
  }
});

commerceRouter.get('/orders', async (req: AuthedRequest, res, next) => {
  try {
    res.json({ orders: await listOrders(req.user!) });
  } catch (err) {
    next(err);
  }
});

// SSE stream pushing ALL live order updates for the authenticated user (G3!)
commerceRouter.get('/orders/events/stream', async (req: AuthedRequest, res) => {
  const userId = req.user!.id;
  res.setHeader('Content-Type', 'text/event-stream');
  res.setHeader('Cache-Control', 'no-cache');
  res.setHeader('Connection', 'keep-alive');
  res.flushHeaders();

  res.write(`event: connected\ndata: ${JSON.stringify({ ok: true })}\n\n`);

  const onUpdate = (evt: OrderUpdateEvent) => {
    res.write(`event: order_update\ndata: ${JSON.stringify(evt)}\n\n`);
  };
  orderSimulator.on(`user:${userId}`, onUpdate);

  const keepAlive = setInterval(() => {
    res.write(': keepalive\n\n');
  }, 15000);

  req.on('close', () => {
    clearInterval(keepAlive);
    orderSimulator.off(`user:${userId}`, onUpdate);
  });
});

commerceRouter.get('/orders/:id', async (req: AuthedRequest, res, next) => {
  try {
    res.json(await trackOrder(req.user!, req.params.id));
  } catch (err) {
    try {
      sendError(res, err);
    } catch (e) {
      next(e);
    }
  }
});

commerceRouter.post('/orders/:id/cancel', async (req: AuthedRequest, res, next) => {
  try {
    const order = await cancelOrder(
      req.user!,
      req.params.id,
      typeof req.body?.reason === 'string' ? req.body.reason : undefined
    );
    res.json(order);
  } catch (err) {
    try {
      sendError(res, err);
    } catch (e) {
      next(e);
    }
  }
});

// SSE stream for a single order
commerceRouter.get('/orders/:id/events', async (req: AuthedRequest, res, next) => {
  try {
    const order = await trackOrder(req.user!, req.params.id);
    res.setHeader('Content-Type', 'text/event-stream');
    res.setHeader('Cache-Control', 'no-cache');
    res.setHeader('Connection', 'keep-alive');
    res.flushHeaders();

    res.write(`event: snapshot\ndata: ${JSON.stringify(order)}\n\n`);

    const onUpdate = (evt: OrderUpdateEvent) => {
      res.write(`event: order_update\ndata: ${JSON.stringify(evt)}\n\n`);
    };
    orderSimulator.on(`order:${order.order_id}`, onUpdate);

    const keepAlive = setInterval(() => {
      res.write(': keepalive\n\n');
    }, 15000);

    req.on('close', () => {
      clearInterval(keepAlive);
      orderSimulator.off(`order:${order.order_id}`, onUpdate);
    });
  } catch (err) {
    try {
      sendError(res, err);
    } catch (e) {
      next(e);
    }
  }
});
