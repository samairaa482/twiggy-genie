export type Diet = 'veg' | 'jain' | 'eggetarian' | 'nonveg';

export interface UserProfile {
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
  is_eval?: boolean;
}

export interface RestaurantSummary {
  id: string;
  name: string;
  city: string;
  cuisine: string;
  description: string;
  description_flagged_untrusted: boolean;
  rating: number;
  open_hours: string;
  is_open: boolean;
  price_band: number;
  distance_km: number;
  travel_minutes: number;
  eta_minutes: number;
  fastest_eta_minutes: number;
  safe_dishes_count: number;
  min_safe_price: number | null;
}

export interface Dish {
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
}

export interface CartItem {
  dish_id: string;
  name: string;
  veg_type: string;
  jain_friendly: boolean;
  spice_level: number;
  allergens: string[];
  unit_price: number;
  quantity: number;
  line_total: number;
  prep_minutes: number;
  eta_minutes: number;
}

export interface CartState {
  empty: boolean;
  restaurant: {
    id: string;
    name: string;
    city: string;
    cuisine: string;
    is_open: boolean;
    open_hours: string;
    rating: number;
    distance_km: number;
    travel_minutes: number;
  } | null;
  items: CartItem[];
  item_count: number;
  subtotal: number;
  delivery_fee: number;
  taxes: number;
  total: number;
  eta_minutes: number;
  user_budget: number;
  over_budget: boolean;
  requires_high_value_reconfirmation: boolean;
  delivery_address: string;
}

export interface OrderPreview {
  confirmation_id: string;
  expires_at: string;
  restaurant: CartState['restaurant'];
  items: CartItem[];
  subtotal: number;
  delivery_fee: number;
  taxes: number;
  total: number;
  eta_minutes: number;
  delivery_address: string;
  user_budget: number;
  over_budget: boolean;
  requires_high_value_confirmation: boolean;
  warnings: string[];
  next_step: string;
}

export interface OrderRecord {
  order_id: string;
  restaurant_id: string;
  restaurant_name: string;
  status: 'PLACED' | 'ACCEPTED' | 'PREPARING' | 'OUT_FOR_DELIVERY' | 'DELIVERED' | 'CANCELLED';
  subtotal: number;
  delivery_fee: number;
  taxes: number;
  total: number;
  eta_minutes: number;
  eta_remaining_minutes: number;
  delivery_address: string;
  payment_method: string;
  delivery_partner: string;
  can_cancel: boolean;
  created_at: string;
  updated_at: string;
  items: Array<{
    dish_id: string;
    name: string;
    veg_type: string;
    quantity: number;
    unit_price: number;
    line_total: number;
  }>;
  status_history: Array<{
    status: string;
    message: string;
    timestamp: string;
  }>;
}

export interface ToolTrace {
  id: string;
  name: string;
  args: Record<string, unknown>;
  result_summary: string;
  is_error: boolean;
  duration_ms: number;
  blocked_by_guardrail?: boolean;
  pending?: boolean;
}

export interface ChatMessage {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  tool_calls: ToolTrace[];
  streaming?: boolean;
  order_event?: {
    order_id: string;
    status: string;
    message: string;
  };
}

export interface SmartSuggestion {
  label: string;
  prompt: string;
  tag: 'time' | 'memory' | 'diet' | 'hinglish';
}
