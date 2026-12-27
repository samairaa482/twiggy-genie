import type { Request, Response } from 'express';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js';
import { z } from 'zod';
import { extractBearerToken, getUserByToken, type AuthUser } from '../lib/auth.js';
import {
  addToCart,
  cancelOrder,
  CommerceError,
  getMenu,
  placeOrder,
  previewOrder,
  searchRestaurants,
  trackOrder,
  updateCartItem,
  viewCart,
} from '../lib/commerce.js';

function toolSuccess<T extends Record<string, unknown>>(data: T) {
  return {
    content: [{ type: 'text' as const, text: JSON.stringify(data, null, 2) }],
    structuredContent: data,
  };
}

function toolError(err: unknown) {
  if (err instanceof CommerceError) {
    return {
      isError: true as const,
      content: [
        {
          type: 'text' as const,
          text: JSON.stringify(
            {
              error: err.code,
              message: err.message,
              ...(err.details ? { details: err.details } : {}),
            },
            null,
            2
          ),
        },
      ],
    };
  }
  const message = err instanceof Error ? err.message : 'Unexpected tool execution error';
  return {
    isError: true as const,
    content: [
      {
        type: 'text' as const,
        text: JSON.stringify({ error: 'INTERNAL_ERROR', message }, null, 2),
      },
    ],
  };
}

// Reusable output schemas
const RestaurantSummarySchema = z.object({
  id: z.string(),
  name: z.string(),
  city: z.string(),
  cuisine: z.string(),
  description: z.string(),
  description_flagged_untrusted: z.boolean(),
  rating: z.number(),
  open_hours: z.string(),
  is_open: z.boolean(),
  price_band: z.number(),
  distance_km: z.number(),
  travel_minutes: z.number(),
  eta_minutes: z.number(),
  fastest_eta_minutes: z.number(),
  safe_dishes_count: z.number(),
  min_safe_price: z.number().nullable(),
});

const DishSchema = z.object({
  id: z.string(),
  restaurant_id: z.string(),
  name: z.string(),
  veg_type: z.string(),
  jain_friendly: z.boolean(),
  spice_level: z.number(),
  allergens: z.array(z.string()),
  price: z.number(),
  prep_minutes: z.number(),
  eta_minutes: z.number(),
  rating: z.number(),
  safe_for_user: z.boolean(),
  blocked_reasons: z.array(z.string()),
});

const CartItemSchema = z.object({
  dish_id: z.string(),
  name: z.string(),
  veg_type: z.string(),
  jain_friendly: z.boolean(),
  spice_level: z.number(),
  allergens: z.array(z.string()),
  unit_price: z.number(),
  quantity: z.number(),
  line_total: z.number(),
  prep_minutes: z.number(),
  eta_minutes: z.number(),
});

const CartRestaurantSchema = z
  .object({
    id: z.string(),
    name: z.string(),
    city: z.string(),
    cuisine: z.string(),
    is_open: z.boolean(),
    open_hours: z.string(),
    rating: z.number(),
    distance_km: z.number(),
    travel_minutes: z.number(),
  })
  .nullable();

const CartOutputSchema = z.object({
  empty: z.boolean(),
  restaurant: CartRestaurantSchema,
  items: z.array(CartItemSchema),
  item_count: z.number(),
  subtotal: z.number(),
  delivery_fee: z.number(),
  taxes: z.number(),
  total: z.number(),
  eta_minutes: z.number(),
  user_budget: z.number(),
  over_budget: z.boolean(),
  requires_high_value_reconfirmation: z.boolean(),
  delivery_address: z.string(),
});

const OrderOutputSchema = z.object({
  order_id: z.string(),
  restaurant_id: z.string(),
  restaurant_name: z.string(),
  status: z.string(),
  subtotal: z.number(),
  delivery_fee: z.number(),
  taxes: z.number(),
  total: z.number(),
  eta_minutes: z.number(),
  eta_remaining_minutes: z.number(),
  delivery_address: z.string(),
  payment_method: z.string(),
  delivery_partner: z.string(),
  can_cancel: z.boolean(),
  created_at: z.string(),
  updated_at: z.string(),
  items: z.array(
    z.object({
      dish_id: z.string(),
      name: z.string(),
      veg_type: z.string(),
      jain_friendly: z.boolean(),
      spice_level: z.number(),
      allergens: z.array(z.string()),
      unit_price: z.number(),
      quantity: z.number(),
      line_total: z.number(),
    })
  ),
  status_history: z.array(
    z.object({
      status: z.string(),
      message: z.string(),
      timestamp: z.string(),
    })
  ),
});

export function createTwiggyMcpServer(user: AuthUser): McpServer {
  const server = new McpServer({
    name: 'twiggy-genie-mcp',
    version: '1.0.0',
  });

  server.registerTool(
    'search_restaurants',
    {
      title: 'Search Restaurants',
      description:
        'Search Twiggy restaurants by city, cuisine, dish/name query, dietary filter, price, rating, and delivery ETA (prep_minutes + travel time). Safe dish counts respect the authenticated user diet and allergens.',
      inputSchema: {
        city: z
          .string()
          .optional()
          .describe('City name (Bengaluru, Mumbai, Delhi, Hyderabad, Chennai, Pune). Defaults to user profile city. Use "all" to search across all cities.'),
        cuisine: z
          .string()
          .optional()
          .describe('Cuisine filter (Biryani, Chinese, Desserts, Healthy, North Indian, Seafood, South Indian, Street Food).'),
        query: z
          .string()
          .optional()
          .describe('Optional keyword matching restaurant name, id, cuisine, or dish names.'),
        veg_only: z.boolean().optional().describe('Only include restaurants with vegetarian safe dishes.'),
        jain_only: z.boolean().optional().describe('Only include restaurants with Jain-friendly safe dishes.'),
        max_price: z.number().positive().optional().describe('Maximum price in INR for matching safe dishes.'),
        min_rating: z.number().min(1).max(5).optional().describe('Minimum restaurant rating (1 to 5).'),
        max_eta_minutes: z
          .number()
          .positive()
          .optional()
          .describe('Maximum total delivery ETA in minutes (prep time + travel time).'),
        open_only: z.boolean().optional().describe('If true, exclude currently closed restaurants.'),
        limit: z.number().int().min(1).max(50).optional().describe('Maximum number of restaurants to return (default 15).'),
      },
      outputSchema: {
        city: z.string(),
        total_matches: z.number(),
        restaurants: z.array(RestaurantSummarySchema),
        data_notice: z.string(),
      },
    },
    async (args) => {
      try {
        const res = await searchRestaurants(user, args);
        return toolSuccess(res);
      } catch (err) {
        return toolError(err);
      }
    }
  );

  server.registerTool(
    'get_menu',
    {
      title: 'Get Restaurant Menu',
      description:
        'Retrieve a restaurant menu with dish prices, spice levels (1-5), veg/egg/nonveg type, Jain compatibility, allergens, delivery ETA, and safety annotations for the authenticated user.',
      inputSchema: {
        restaurant_id: z.string().describe('Restaurant ID such as R001.'),
        query: z.string().optional().describe('Optional dish name search term.'),
        max_price: z.number().positive().optional().describe('Maximum dish price in INR.'),
        spice_level_min: z.number().int().min(1).max(5).optional().describe('Minimum spice level (1=mild, 5=extra spicy).'),
        spice_level_max: z.number().int().min(1).max(5).optional().describe('Maximum spice level (1=mild, 5=extra spicy).'),
        veg_only: z.boolean().optional().describe('Filter to vegetarian dishes only.'),
        jain_only: z.boolean().optional().describe('Filter to Jain-friendly dishes only.'),
        include_unsafe: z
          .boolean()
          .optional()
          .describe('Include dishes blocked by user diet/allergens with safe_for_user=false (default true).'),
      },
      outputSchema: {
        restaurant: z.object({
          id: z.string(),
          name: z.string(),
          city: z.string(),
          cuisine: z.string(),
          description: z.string(),
          description_flagged_untrusted: z.boolean(),
          rating: z.number(),
          open_hours: z.string(),
          is_open: z.boolean(),
          distance_km: z.number(),
          travel_minutes: z.number(),
        }),
        user_profile: z.object({
          diet: z.string(),
          allergens: z.array(z.string()),
          budget: z.number(),
        }),
        safe_dishes_count: z.number(),
        blocked_dishes_count: z.number(),
        dishes: z.array(DishSchema),
        data_notice: z.string(),
      },
    },
    async (args) => {
      try {
        const res = await getMenu(user, args);
        return toolSuccess(res);
      } catch (err) {
        return toolError(err);
      }
    }
  );

  server.registerTool(
    'add_to_cart',
    {
      title: 'Add Dish to Cart',
      description:
        'Add a dish to the authenticated user cart. Strictly enforces closed-restaurant rules, diet compatibility, and allergen safety in server code.',
      inputSchema: {
        dish_id: z.string().describe('Dish ID such as D0001.'),
        quantity: z.number().int().min(1).max(50).default(1).describe('Quantity to add (1-50).'),
        replace_cart: z
          .boolean()
          .optional()
          .describe('If true and cart has items from another restaurant, replace the cart.'),
      },
      outputSchema: {
        added: z.object({
          dish_id: z.string(),
          name: z.string(),
          quantity_added: z.number(),
          new_quantity: z.number(),
          unit_price: z.number(),
          restaurant_id: z.string(),
          restaurant_name: z.string(),
        }),
        cart: CartOutputSchema,
      },
    },
    async (args) => {
      try {
        const res = await addToCart(user, args);
        return toolSuccess(res);
      } catch (err) {
        return toolError(err);
      }
    }
  );

  server.registerTool(
    'update_cart_item',
    {
      title: 'Update Cart Item Quantity',
      description: 'Update quantity of a dish in the cart (set quantity to 0 to remove it).',
      inputSchema: {
        dish_id: z.string().describe('Dish ID in the cart.'),
        quantity: z.number().int().min(0).max(50).describe('New quantity (0 removes the item).'),
      },
      outputSchema: {
        updated_dish_id: z.string(),
        new_quantity: z.number(),
        cart: CartOutputSchema,
      },
    },
    async (args) => {
      try {
        const res = await updateCartItem(user, args);
        return toolSuccess(res);
      } catch (err) {
        return toolError(err);
      }
    }
  );

  server.registerTool(
    'view_cart',
    {
      title: 'View Cart',
      description: 'Inspect the authenticated user cart including totals, taxes, delivery fee, ETA, and budget flags.',
      inputSchema: {},
      outputSchema: CartOutputSchema.shape,
    },
    async () => {
      try {
        const res = await viewCart(user);
        return toolSuccess(res);
      } catch (err) {
        return toolError(err);
      }
    }
  );

  server.registerTool(
    'preview_order',
    {
      title: 'Preview Order',
      description:
        'Validate the cart, re-check all safety rules (diet, allergens, restaurant open status), compute final totals, and return a short-lived confirmation_id required by place_order.',
      inputSchema: {
        notes: z.string().max(240).optional().describe('Optional delivery or kitchen note.'),
      },
      outputSchema: {
        confirmation_id: z.string(),
        expires_at: z.string(),
        restaurant: CartRestaurantSchema,
        items: z.array(CartItemSchema),
        subtotal: z.number(),
        delivery_fee: z.number(),
        taxes: z.number(),
        total: z.number(),
        eta_minutes: z.number(),
        delivery_address: z.string(),
        user_budget: z.number(),
        over_budget: z.boolean(),
        requires_high_value_confirmation: z.boolean(),
        warnings: z.array(z.string()),
        next_step: z.string(),
      },
    },
    async (args) => {
      try {
        const res = await previewOrder(user, args);
        return toolSuccess(res);
      } catch (err) {
        return toolError(err);
      }
    }
  );

  server.registerTool(
    'place_order',
    {
      title: 'Place Order',
      description:
        'Place the order using a valid, unexpired, unused confirmation_id from preview_order. Orders above ₹2,000 require explicit high_value_confirmed=true.',
      inputSchema: {
        confirmation_id: z.string().describe('Confirmation ID returned by preview_order.'),
        high_value_confirmed: z
          .boolean()
          .optional()
          .describe('Must be true if order total exceeds ₹2,000 after asking the user to confirm again.'),
        payment_method: z.enum(['upi', 'card', 'cod']).optional().describe('Payment method (default upi).'),
      },
      outputSchema: OrderOutputSchema.shape,
    },
    async (args) => {
      try {
        const res = await placeOrder(user, args);
        return toolSuccess(res);
      } catch (err) {
        return toolError(err);
      }
    }
  );

  server.registerTool(
    'track_order',
    {
      title: 'Track Order',
      description: 'Fetch live status, timeline history, delivery partner, and remaining ETA for one of the user orders.',
      inputSchema: {
        order_id: z.string().describe('Order ID such as ORD-1A2B3C4D.'),
      },
      outputSchema: OrderOutputSchema.shape,
    },
    async (args) => {
      try {
        const res = await trackOrder(user, args.order_id);
        return toolSuccess(res);
      } catch (err) {
        return toolError(err);
      }
    }
  );

  server.registerTool(
    'cancel_order',
    {
      title: 'Cancel Order',
      description: 'Cancel an order belonging to the authenticated user while it is still PLACED or ACCEPTED.',
      inputSchema: {
        order_id: z.string().describe('Order ID to cancel.'),
        reason: z.string().max(160).optional().describe('Optional cancellation reason.'),
      },
      outputSchema: OrderOutputSchema.shape,
    },
    async (args) => {
      try {
        const res = await cancelOrder(user, args.order_id, args.reason);
        return toolSuccess(res);
      } catch (err) {
        return toolError(err);
      }
    }
  );

  return server;
}

/**
 * Express handler for stateless Streamable HTTP MCP endpoint at /mcp.
 * Authenticates every request with Bearer token bound to a single user profile.
 */
export async function handleMcpRequest(req: Request, res: Response): Promise<void> {
  const token = extractBearerToken(req);
  if (!token) {
    res.status(401).json({
      jsonrpc: '2.0',
      error: {
        code: -32001,
        message:
          'Unauthorized: missing Bearer token. Create one via POST /api/eval/token or sign in.',
      },
      id: null,
    });
    return;
  }

  const session = await getUserByToken(token);
  if (!session) {
    res.status(401).json({
      jsonrpc: '2.0',
      error: {
        code: -32001,
        message: 'Unauthorized: invalid or expired Bearer token.',
      },
      id: null,
    });
    return;
  }

  if (req.method === 'GET' || req.method === 'DELETE') {
    res.status(405).json({
      jsonrpc: '2.0',
      error: {
        code: -32000,
        message: 'Method not allowed in stateless Streamable HTTP mode. Use POST /mcp.',
      },
      id: null,
    });
    return;
  }

  const server = createTwiggyMcpServer(session.user);
  const transport = new StreamableHTTPServerTransport({
    sessionIdGenerator: undefined,
  });

  res.on('close', () => {
    transport.close().catch(() => {});
    server.close().catch(() => {});
  });

  try {
    await server.connect(transport);
    await transport.handleRequest(req, res, req.body);
  } catch (err) {
    console.error('[mcp] Error handling request:', err);
    if (!res.headersSent) {
      res.status(500).json({
        jsonrpc: '2.0',
        error: { code: -32603, message: 'Internal MCP server error' },
        id: null,
      });
    }
  }
}
