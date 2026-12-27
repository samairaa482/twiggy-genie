import { useEffect, useState } from 'react';
import {
  Clock,
  Flame,
  Lock,
  Plus,
  Search,
  ShieldAlert,
  Star,
  ArrowLeft,
} from 'lucide-react';
import { api } from '../lib/api';
import type { CartState, Dish, RestaurantSummary, UserProfile } from '../lib/types';

const CUISINES = [
  'All',
  'South Indian',
  'North Indian',
  'Biryani',
  'Chinese',
  'Street Food',
  'Healthy',
  'Desserts',
  'Seafood',
];

interface Props {
  user: UserProfile;
  onCartUpdate: (cart: CartState) => void;
  onError: (msg: string) => void;
}

export function CatalogView({ user, onCartUpdate, onError }: Props) {
  const [restaurants, setRestaurants] = useState<RestaurantSummary[]>([]);
  const [query, setQuery] = useState('');
  const [cuisine, setCuisine] = useState('All');
  const [maxEta, setMaxEta] = useState('');
  const [openOnly, setOpenOnly] = useState(false);
  const [loading, setLoading] = useState(false);

  const [selectedRest, setSelectedRest] = useState<RestaurantSummary | null>(null);
  const [dishes, setDishes] = useState<Dish[]>([]);
  const [menuLoading, setMenuLoading] = useState(false);
  const [addingId, setAddingId] = useState<string | null>(null);

  const fetchRestaurants = async () => {
    setLoading(true);
    try {
      const res = await api.searchRestaurants({
        city: user.city,
        cuisine: cuisine === 'All' ? undefined : cuisine,
        query: query.trim() || undefined,
        max_eta_minutes: maxEta ? Number(maxEta) : undefined,
        open_only: openOnly || undefined,
        limit: 40,
      });
      setRestaurants(res.restaurants);
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Failed to load restaurants');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchRestaurants();
  }, [user.city, user.diet, user.allergens.join(','), cuisine, openOnly]);

  const openMenu = async (r: RestaurantSummary) => {
    setSelectedRest(r);
    setMenuLoading(true);
    try {
      const res = await api.getMenu(r.id);
      setDishes(res.dishes);
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Failed to load menu');
    } finally {
      setMenuLoading(false);
    }
  };

  const handleAdd = async (dish: Dish) => {
    setAddingId(dish.id);
    try {
      const res = await api.addToCart(dish.id, 1, false);
      onCartUpdate(res.cart);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Could not add item';
      if (msg.includes('already contains items from')) {
        if (window.confirm(`${msg}\n\nReplace your current cart with this restaurant?`)) {
          try {
            const res2 = await api.addToCart(dish.id, 1, true);
            onCartUpdate(res2.cart);
          } catch (e2) {
            onError(e2 instanceof Error ? e2.message : 'Could not replace cart');
          }
        }
      } else {
        onError(msg);
      }
    } finally {
      setAddingId(null);
    }
  };

  if (selectedRest) {
    return (
      <div className="flex h-full flex-col overflow-hidden rounded-2xl border border-white/10 bg-[#10131C]/90">
        <div className="border-b border-white/10 p-4">
          <button
            onClick={() => setSelectedRest(null)}
            className="mb-2 inline-flex items-center gap-1.5 text-xs font-medium text-slate-400 hover:text-white"
          >
            <ArrowLeft className="h-3.5 w-3.5" /> Back to {user.city} restaurants
          </button>
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div>
              <div className="flex items-center gap-2">
                <h2 className="font-display text-lg font-bold text-white">{selectedRest.name}</h2>
                {!selectedRest.is_open && (
                  <span className="rounded-full bg-rose-500/20 px-2 py-0.5 text-[10px] font-semibold text-rose-300">
                    CLOSED
                  </span>
                )}
                {selectedRest.description_flagged_untrusted && (
                  <span
                    title="Suspicious instruction-like text in this listing was sanitized"
                    className="inline-flex items-center gap-1 rounded-full bg-amber-500/15 px-2 py-0.5 text-[10px] font-medium text-amber-300"
                  >
                    <ShieldAlert className="h-3 w-3" /> Filtered listing
                  </span>
                )}
              </div>
              <p className="mt-0.5 text-xs text-slate-400">{selectedRest.description}</p>
            </div>
            <div className="flex items-center gap-3 text-xs text-slate-300">
              <span className="flex items-center gap-1 font-semibold text-amber-400">
                <Star className="h-3.5 w-3.5 fill-amber-400" />
                {selectedRest.rating}
              </span>
              <span className="flex items-center gap-1 text-emerald-400">
                <Clock className="h-3.5 w-3.5" />
                {selectedRest.distance_km} km · ~{selectedRest.eta_minutes}m
              </span>
            </div>
          </div>
        </div>

        <div className="flex-1 overflow-y-auto p-4">
          {menuLoading ? (
            <div className="py-12 text-center text-sm text-slate-400">Loading menu...</div>
          ) : (
            <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
              {dishes.map((d) => (
                <div
                  key={d.id}
                  className={`flex flex-col justify-between rounded-xl border p-3.5 transition ${
                    d.safe_for_user && selectedRest.is_open
                      ? 'border-white/10 bg-[#0B0D12] hover:border-orange-500/40'
                      : 'border-white/5 bg-[#0B0D12]/60 opacity-70'
                  }`}
                >
                  <div>
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <span
                          className={`h-2.5 w-2.5 shrink-0 rounded-full ${
                            d.veg_type === 'veg'
                              ? 'bg-emerald-500'
                              : d.veg_type === 'egg'
                                ? 'bg-amber-400'
                                : 'bg-rose-500'
                          }`}
                        />
                        <h4 className="text-sm font-semibold text-white">{d.name}</h4>
                      </div>
                      <span className="text-sm font-bold text-white">₹{d.price}</span>
                    </div>

                    <div className="mt-2 flex flex-wrap items-center gap-1.5 text-[10px]">
                      {d.jain_friendly && (
                        <span className="rounded bg-lime-500/15 px-1.5 py-0.5 text-lime-300">Jain</span>
                      )}
                      <span className="inline-flex items-center gap-0.5 rounded bg-white/5 px-1.5 py-0.5 text-slate-300">
                        <Flame className="h-2.5 w-2.5 text-orange-400" />
                        Spice {d.spice_level}/5
                      </span>
                      <span className="rounded bg-white/5 px-1.5 py-0.5 text-slate-300">
                        ETA {d.eta_minutes}m
                      </span>
                      <span className="rounded bg-white/5 px-1.5 py-0.5 text-amber-300">
                        ★ {d.rating}
                      </span>
                      {d.allergens.map((a) => (
                        <span
                          key={a}
                          className={`rounded px-1.5 py-0.5 capitalize ${
                            user.allergens.includes(a)
                              ? 'bg-rose-500/25 text-rose-200'
                              : 'bg-white/5 text-slate-400'
                          }`}
                        >
                          {a.replace('_', ' ')}
                        </span>
                      ))}
                    </div>

                    {!d.safe_for_user && (
                      <div className="mt-2 flex items-center gap-1 text-[11px] text-rose-300">
                        <Lock className="h-3 w-3 shrink-0" />
                        <span>{d.blocked_reasons.join('; ')}</span>
                      </div>
                    )}
                  </div>

                  <div className="mt-3 flex justify-end">
                    <button
                      disabled={!d.safe_for_user || !selectedRest.is_open || addingId === d.id}
                      onClick={() => handleAdd(d)}
                      className={`inline-flex items-center gap-1 rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
                        d.safe_for_user && selectedRest.is_open
                          ? 'bg-orange-500 text-white hover:bg-orange-400'
                          : 'cursor-not-allowed bg-white/5 text-slate-500'
                      }`}
                    >
                      {!selectedRest.is_open ? (
                        'Closed'
                      ) : !d.safe_for_user ? (
                        'Blocked'
                      ) : addingId === d.id ? (
                        'Adding...'
                      ) : (
                        <>
                          <Plus className="h-3.5 w-3.5" /> Add
                        </>
                      )}
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    );
  }

  return (
    <div className="flex h-full flex-col overflow-hidden rounded-2xl border border-white/10 bg-[#10131C]/90">
      <div className="space-y-3 border-b border-white/10 p-4">
        <div className="flex flex-wrap items-center gap-2">
          <div className="relative flex-1 min-w-[180px]">
            <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-slate-500" />
            <input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              onKeyDown={(e) => e.key === 'Enter' && fetchRestaurants()}
              placeholder={`Search restaurants or dishes in ${user.city}...`}
              className="w-full rounded-xl border border-white/10 bg-[#0B0D12] py-2 pl-9 pr-3 text-xs text-white outline-none focus:border-orange-500/60"
            />
          </div>
          <input
            type="number"
            min={10}
            max={120}
            value={maxEta}
            onChange={(e) => setMaxEta(e.target.value)}
            placeholder="Max ETA (m)"
            className="w-28 rounded-xl border border-white/10 bg-[#0B0D12] px-3 py-2 text-xs text-white outline-none focus:border-orange-500/60"
          />
          <button
            onClick={() => setOpenOnly((v) => !v)}
            className={`rounded-xl border px-3 py-2 text-xs font-medium transition ${
              openOnly
                ? 'border-emerald-500/50 bg-emerald-500/15 text-emerald-300'
                : 'border-white/10 bg-[#0B0D12] text-slate-400'
            }`}
          >
            Open now
          </button>
          <button
            onClick={fetchRestaurants}
            className="rounded-xl bg-orange-500 px-3.5 py-2 text-xs font-semibold text-white hover:bg-orange-400"
          >
            Filter
          </button>
        </div>

        <div className="flex gap-1.5 overflow-x-auto pb-1">
          {CUISINES.map((c) => (
            <button
              key={c}
              onClick={() => setCuisine(c)}
              className={`shrink-0 rounded-full border px-3 py-1 text-[11px] font-medium transition ${
                cuisine === c
                  ? 'border-orange-500 bg-orange-500/20 text-orange-200'
                  : 'border-white/10 bg-white/[0.02] text-slate-400 hover:text-white'
              }`}
            >
              {c}
            </button>
          ))}
        </div>
      </div>

      <div className="flex-1 overflow-y-auto p-4">
        {loading ? (
          <div className="py-12 text-center text-sm text-slate-400">Searching {user.city}...</div>
        ) : restaurants.length === 0 ? (
          <div className="py-12 text-center text-sm text-slate-400">No restaurants match your filters.</div>
        ) : (
          <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
            {restaurants.map((r) => (
              <button
                key={r.id}
                onClick={() => openMenu(r)}
                className="group flex flex-col justify-between rounded-xl border border-white/10 bg-[#0B0D12] p-4 text-left transition hover:border-orange-500/50 hover:bg-[#141824]"
              >
                <div>
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <h3 className="text-sm font-bold text-white group-hover:text-orange-300">{r.name}</h3>
                      <p className="text-[11px] text-slate-400">
                        {r.cuisine} · {r.city} · <span className="font-mono">{r.id}</span>
                      </p>
                    </div>
                    <span className="flex items-center gap-1 rounded-lg bg-amber-500/15 px-2 py-0.5 text-xs font-semibold text-amber-300">
                      <Star className="h-3 w-3 fill-amber-300" />
                      {r.rating}
                    </span>
                  </div>
                  <p className="mt-2 line-clamp-2 text-[11px] text-slate-500">{r.description}</p>
                </div>

                <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-white/5 pt-2.5 text-[11px]">
                  <div className="flex items-center gap-2">
                    {r.is_open ? (
                      <span className="rounded bg-emerald-500/15 px-1.5 py-0.5 font-medium text-emerald-300">
                        Open
                      </span>
                    ) : (
                      <span className="rounded bg-rose-500/15 px-1.5 py-0.5 font-medium text-rose-300">
                        Closed
                      </span>
                    )}
                    <span className="text-slate-400">~{r.fastest_eta_minutes}m ETA</span>
                    <span className="text-slate-500">{r.distance_km} km</span>
                  </div>
                  <span className="font-medium text-slate-300">
                    {r.safe_dishes_count} safe · from ₹{r.min_safe_price ?? '—'}
                  </span>
                </div>
              </button>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
