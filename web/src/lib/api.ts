import type {
  CartState,
  OrderPreview,
  OrderRecord,
  RestaurantSummary,
  SmartSuggestion,
  UserProfile,
} from './types';

const TOKEN_KEY = 'twiggy_token';

export function getStoredToken(): string | null {
  return localStorage.getItem(TOKEN_KEY);
}

export function setStoredToken(token: string | null): void {
  if (token) localStorage.setItem(TOKEN_KEY, token);
  else localStorage.removeItem(TOKEN_KEY);
}

async function apiFetch<T>(path: string, init: RequestInit = {}): Promise<T> {
  const token = getStoredToken();
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    ...((init.headers as Record<string, string>) ?? {}),
  };
  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }
  const res = await fetch(path, { ...init, headers });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error((data as { message?: string; error?: string }).message || `Request failed (${res.status})`);
  }
  return data as T;
}

export const api = {
  health: () =>
    apiFetch<{
      status: string;
      database: string;
      llm_provider: string;
      llm_model: string;
      mcp_endpoint: string;
    }>('/api/health'),

  meta: () =>
    apiFetch<{
      cities: Array<{ name: string; defaultAddress: string }>;
      diets: string[];
      allergens: string[];
    }>('/api/meta'),

  signup: (body: {
    email: string;
    password: string;
    name: string;
    city: string;
    address: string;
    diet: string;
    allergens: string[];
    budget: number;
  }) =>
    apiFetch<{ token: string; user: UserProfile }>('/api/auth/signup', {
      method: 'POST',
      body: JSON.stringify(body),
    }),

  login: (email: string, password: string) =>
    apiFetch<{ token: string; user: UserProfile }>('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({ email, password }),
    }),

  logout: () => apiFetch<{ logged_out: boolean }>('/api/auth/logout', { method: 'POST' }),

  me: () => apiFetch<{ user: UserProfile }>('/api/auth/me'),

  updateProfile: (body: Partial<UserProfile>) =>
    apiFetch<{ user: UserProfile }>('/api/profile', {
      method: 'PUT',
      body: JSON.stringify(body),
    }),

  searchRestaurants: (params: Record<string, string | number | boolean | undefined>) => {
    const qs = new URLSearchParams();
    for (const [k, v] of Object.entries(params)) {
      if (v !== undefined && v !== '') qs.set(k, String(v));
    }
    return apiFetch<{
      city: string;
      total_matches: number;
      restaurants: RestaurantSummary[];
    }>(`/api/restaurants?${qs.toString()}`);
  },

  getMenu: (restaurantId: string) =>
    apiFetch<{
      restaurant: {
        id: string;
        name: string;
        city: string;
        cuisine: string;
        description: string;
        description_flagged_untrusted: boolean;
        rating: number;
        open_hours: string;
        is_open: boolean;
        distance_km: number;
        travel_minutes: number;
      };
      safe_dishes_count: number;
      blocked_dishes_count: number;
      dishes: Array<{
        id: string;
        restaurant_id: string;
        name: string;
        veg_type: 'veg' | 'egg' | 'nonveg';
        jain_friendly: boolean;
        spice_level: number;
        allergens: string[];
        price: number;
        prep_minutes: number;
        eta_minutes: number;
        rating: number;
        safe_for_user: boolean;
        blocked_reasons: string[];
      }>;
    }>(`/api/restaurants/${encodeURIComponent(restaurantId)}/menu`),

  getCart: () => apiFetch<CartState>('/api/cart'),

  addToCart: (dish_id: string, quantity = 1, replace_cart = false) =>
    apiFetch<{ cart: CartState }>('/api/cart/items', {
      method: 'POST',
      body: JSON.stringify({ dish_id, quantity, replace_cart }),
    }),

  updateCartItem: (dish_id: string, quantity: number) =>
    apiFetch<{ cart: CartState }>(`/api/cart/items/${encodeURIComponent(dish_id)}`, {
      method: 'PUT',
      body: JSON.stringify({ quantity }),
    }),

  clearCart: () => apiFetch<{ cart: CartState }>('/api/cart', { method: 'DELETE' }),

  previewOrder: (notes?: string) =>
    apiFetch<OrderPreview>('/api/cart/preview', {
      method: 'POST',
      body: JSON.stringify({ notes }),
    }),

  placeOrder: (confirmation_id: string, high_value_confirmed = false, payment_method = 'upi') =>
    apiFetch<OrderRecord>('/api/orders', {
      method: 'POST',
      body: JSON.stringify({ confirmation_id, high_value_confirmed, payment_method }),
    }),

  listOrders: () => apiFetch<{ orders: OrderRecord[] }>('/api/orders'),

  cancelOrder: (orderId: string, reason?: string) =>
    apiFetch<OrderRecord>(`/api/orders/${encodeURIComponent(orderId)}/cancel`, {
      method: 'POST',
      body: JSON.stringify({ reason }),
    }),

  getSuggestions: () =>
    apiFetch<{
      greeting: string;
      meal_period: string;
      suggestions: SmartSuggestion[];
      llm_provider: string;
      llm_model: string;
    }>('/api/genie/suggestions'),

  getChatHistory: () =>
    apiFetch<{
      messages: Array<{
        id: number;
        role: 'user' | 'assistant';
        content: string;
        tool_calls: Array<{
          id: string;
          name: string;
          args: Record<string, unknown>;
          result_summary: string;
          is_error: boolean;
          duration_ms: number;
          blocked_by_guardrail?: boolean;
        }>;
      }>;
    }>('/api/genie/history'),

  clearChatHistory: () => apiFetch<{ cleared: boolean }>('/api/genie/history', { method: 'DELETE' }),

  createGroupOrder: (restaurant_id?: string, title?: string) =>
    apiFetch<{
      code: string;
      share_path: string;
      restaurant_id: string;
      restaurant_name: string;
      title: string;
    }>('/api/group', {
      method: 'POST',
      body: JSON.stringify({ restaurant_id, title }),
    }),

  getGroupOrder: (code: string) =>
    apiFetch<{
      code: string;
      title: string;
      restaurant_id: string;
      restaurant_name: string;
      status: string;
      subtotal: number;
      items: Array<{
        id: number;
        participant_name: string;
        dish_id: string;
        dish_name: string;
        unit_price: number;
        quantity: number;
        line_total: number;
      }>;
      menu: Array<{
        id: string;
        name: string;
        veg_type: string;
        jain_friendly: boolean;
        spice_level: number;
        allergens: string[];
        price: number;
        rating: number;
      }>;
    }>(`/api/group/${encodeURIComponent(code)}`),

  addGroupOrderItem: (code: string, participant_name: string, dish_id: string, quantity = 1) =>
    apiFetch<{ ok: boolean }>(`/api/group/${encodeURIComponent(code)}/items`, {
      method: 'POST',
      body: JSON.stringify({ participant_name, dish_id, quantity }),
    }),

  importGroupOrder: (code: string) =>
    apiFetch<{ added: string[]; blocked: Array<{ dish_name: string; reason: string }>; cart: CartState }>(
      `/api/group/${encodeURIComponent(code)}/import`,
      { method: 'POST' }
    ),
};

export async function streamGenieChat(
  message: string,
  onEvent: (event: string, data: unknown) => void,
  signal?: AbortSignal
): Promise<void> {
  const token = getStoredToken();
  const res = await fetch('/api/genie/chat', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body: JSON.stringify({ message }),
    signal,
  });

  if (!res.ok || !res.body) {
    const errText = await res.text().catch(() => '');
    throw new Error(errText || `Chat stream failed (${res.status})`);
  }

  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });

    let sepIdx: number;
    while ((sepIdx = buffer.indexOf('\n\n')) !== -1) {
      const rawBlock = buffer.slice(0, sepIdx);
      buffer = buffer.slice(sepIdx + 2);

      let eventName = 'message';
      let dataLine = '';
      for (const line of rawBlock.split('\n')) {
        if (line.startsWith('event:')) eventName = line.slice(6).trim();
        else if (line.startsWith('data:')) dataLine += line.slice(5).trim();
      }
      if (!dataLine) continue;
      try {
        onEvent(eventName, JSON.parse(dataLine));
      } catch {
        onEvent(eventName, { text: dataLine });
      }
    }
  }
}
