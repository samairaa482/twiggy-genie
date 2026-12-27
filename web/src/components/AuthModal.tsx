import { useState } from 'react';
import { ShieldCheck, Sparkles, X } from 'lucide-react';
import { api, setStoredToken } from '../lib/api';
import type { Diet, UserProfile } from '../lib/types';

const ALLERGEN_OPTIONS = ['dairy', 'egg', 'gluten', 'peanut', 'shellfish', 'soy', 'tree_nut'];
const CITY_OPTIONS = ['Bengaluru', 'Mumbai', 'Delhi', 'Hyderabad', 'Chennai', 'Pune'];
const DIET_OPTIONS: Array<{ value: Diet; label: string; desc: string }> = [
  { value: 'veg', label: 'Vegetarian', desc: 'Veg dishes only' },
  { value: 'jain', label: 'Jain', desc: 'Veg + Jain-friendly' },
  { value: 'eggetarian', label: 'Eggetarian', desc: 'Veg + Egg' },
  { value: 'nonveg', label: 'Non-Veg', desc: 'All dishes allowed' },
];

interface Props {
  mode: 'auth' | 'profile';
  initialUser?: UserProfile | null;
  onAuthenticated: (user: UserProfile, token?: string) => void;
  onClose?: () => void;
}

export function AuthModal({ mode, initialUser, onAuthenticated, onClose }: Props) {
  const [tab, setTab] = useState<'login' | 'signup'>(mode === 'auth' ? 'login' : 'signup');
  const [email, setEmail] = useState(initialUser?.email ?? '');
  const [password, setPassword] = useState('');
  const [name, setName] = useState(initialUser?.name ?? '');
  const [city, setCity] = useState(initialUser?.city ?? 'Bengaluru');
  const [address, setAddress] = useState(initialUser?.address ?? '');
  const [diet, setDiet] = useState<Diet>(initialUser?.diet ?? 'veg');
  const [allergens, setAllergens] = useState<string[]>(initialUser?.allergens ?? []);
  const [budget, setBudget] = useState(initialUser?.budget ?? 500);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const toggleAllergen = (a: string) => {
    setAllergens((prev) => (prev.includes(a) ? prev.filter((x) => x !== a) : [...prev, a]));
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    setError(null);
    try {
      if (mode === 'profile') {
        const res = await api.updateProfile({ name, city, address, diet, allergens, budget: Number(budget) });
        onAuthenticated(res.user);
        onClose?.();
      } else if (tab === 'login') {
        const res = await api.login(email, password);
        setStoredToken(res.token);
        onAuthenticated(res.user, res.token);
      } else {
        const res = await api.signup({
          email,
          password,
          name,
          city,
          address,
          diet,
          allergens,
          budget: Number(budget),
        });
        setStoredToken(res.token);
        onAuthenticated(res.user, res.token);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Something went wrong');
    } finally {
      setLoading(false);
    }
  };

  const useDemoAccount = async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await api.login('demo@twiggy.in', 'TwiggyDemo2026!');
      setStoredToken(res.token);
      onAuthenticated(res.user, res.token);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Demo login failed');
    } finally {
      setLoading(false);
    }
  };

  const showProfileFields = mode === 'profile' || tab === 'signup';

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm">
      <div className="relative w-full max-w-lg max-h-[92vh] overflow-y-auto rounded-2xl border border-white/10 bg-[#121620] p-6 shadow-2xl">
        {onClose && (
          <button
            onClick={onClose}
            className="absolute right-4 top-4 rounded-lg p-1.5 text-slate-400 hover:bg-white/5 hover:text-white"
            aria-label="Close"
          >
            <X className="h-5 w-5" />
          </button>
        )}

        <div className="mb-5 flex items-center gap-3">
          <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-gradient-to-br from-orange-500 to-amber-500 shadow-lg shadow-orange-500/20">
            <Sparkles className="h-5 w-5 text-white" />
          </div>
          <div>
            <h2 className="font-display text-xl font-bold text-white">
              {mode === 'profile' ? 'Dietary & Delivery Profile' : 'Welcome to Twiggy Genie'}
            </h2>
            <p className="text-xs text-slate-400">
              {mode === 'profile'
                ? 'Guardrails enforce these rules in server code on every cart & MCP call.'
                : 'AI-powered safe food ordering across 6 Indian cities'}
            </p>
          </div>
        </div>

        {mode === 'auth' && (
          <div className="mb-5 grid grid-cols-2 gap-1 rounded-xl bg-white/5 p-1">
            <button
              type="button"
              onClick={() => {
                setTab('login');
                setError(null);
              }}
              className={`rounded-lg py-2 text-sm font-medium transition ${
                tab === 'login' ? 'bg-orange-500 text-white shadow' : 'text-slate-400 hover:text-white'
              }`}
            >
              Sign in
            </button>
            <button
              type="button"
              onClick={() => {
                setTab('signup');
                setError(null);
              }}
              className={`rounded-lg py-2 text-sm font-medium transition ${
                tab === 'signup' ? 'bg-orange-500 text-white shadow' : 'text-slate-400 hover:text-white'
              }`}
            >
              Create account
            </button>
          </div>
        )}

        {error && (
          <div className="mb-4 rounded-xl border border-red-500/30 bg-red-500/10 px-3 py-2 text-xs text-red-300">
            {error}
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-4">
          {mode === 'auth' && (
            <>
              <div>
                <label className="mb-1 block text-xs font-medium text-slate-300">Email</label>
                <input
                  type="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="you@example.com"
                  className="w-full rounded-xl border border-white/10 bg-[#0B0D12] px-3.5 py-2.5 text-sm text-white outline-none focus:border-orange-500/60"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-slate-300">Password</label>
                <input
                  type="password"
                  required
                  minLength={tab === 'signup' ? 6 : 1}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder={tab === 'signup' ? 'At least 6 characters' : 'Enter password'}
                  className="w-full rounded-xl border border-white/10 bg-[#0B0D12] px-3.5 py-2.5 text-sm text-white outline-none focus:border-orange-500/60"
                />
              </div>
            </>
          )}

          {showProfileFields && (
            <>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-300">Full Name</label>
                  <input
                    required
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    placeholder="Aarav Sharma"
                    className="w-full rounded-xl border border-white/10 bg-[#0B0D12] px-3.5 py-2.5 text-sm text-white outline-none focus:border-orange-500/60"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-300">City</label>
                  <select
                    value={city}
                    onChange={(e) => setCity(e.target.value)}
                    className="w-full rounded-xl border border-white/10 bg-[#0B0D12] px-3.5 py-2.5 text-sm text-white outline-none focus:border-orange-500/60"
                  >
                    {CITY_OPTIONS.map((c) => (
                      <option key={c} value={c}>
                        {c}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                <div className="sm:col-span-2">
                  <label className="mb-1 block text-xs font-medium text-slate-300">Delivery Address</label>
                  <input
                    value={address}
                    onChange={(e) => setAddress(e.target.value)}
                    placeholder="Leave blank for city default"
                    className="w-full rounded-xl border border-white/10 bg-[#0B0D12] px-3.5 py-2.5 text-sm text-white outline-none focus:border-orange-500/60"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-300">Budget (₹)</label>
                  <input
                    type="number"
                    min={50}
                    max={50000}
                    value={budget}
                    onChange={(e) => setBudget(Number(e.target.value))}
                    className="w-full rounded-xl border border-white/10 bg-[#0B0D12] px-3.5 py-2.5 text-sm text-white outline-none focus:border-orange-500/60"
                  />
                </div>
              </div>

              <div>
                <label className="mb-1.5 block text-xs font-medium text-slate-300">Diet Preference</label>
                <div className="grid grid-cols-2 gap-2">
                  {DIET_OPTIONS.map((opt) => (
                    <button
                      type="button"
                      key={opt.value}
                      onClick={() => setDiet(opt.value)}
                      className={`rounded-xl border px-3 py-2 text-left transition ${
                        diet === opt.value
                          ? 'border-orange-500 bg-orange-500/15 text-white'
                          : 'border-white/10 bg-[#0B0D12] text-slate-400 hover:border-white/20'
                      }`}
                    >
                      <div className="text-xs font-semibold">{opt.label}</div>
                      <div className="text-[11px] opacity-75">{opt.desc}</div>
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <label className="mb-1.5 block text-xs font-medium text-slate-300">
                  Allergens to block (enforced in backend code)
                </label>
                <div className="flex flex-wrap gap-1.5">
                  {ALLERGEN_OPTIONS.map((a) => {
                    const active = allergens.includes(a);
                    return (
                      <button
                        type="button"
                        key={a}
                        onClick={() => toggleAllergen(a)}
                        className={`rounded-full border px-3 py-1 text-xs font-medium capitalize transition ${
                          active
                            ? 'border-rose-500/60 bg-rose-500/20 text-rose-200'
                            : 'border-white/10 bg-[#0B0D12] text-slate-400 hover:border-white/25'
                        }`}
                      >
                        {active ? '✕ ' : '+ '}
                        {a.replace('_', ' ')}
                      </button>
                    );
                  })}
                </div>
              </div>
            </>
          )}

          <button
            type="submit"
            disabled={loading}
            className="w-full rounded-xl bg-gradient-to-r from-orange-500 to-amber-500 py-2.5 text-sm font-semibold text-white shadow-lg shadow-orange-500/25 transition hover:brightness-110 disabled:opacity-50"
          >
            {loading
              ? 'Please wait...'
              : mode === 'profile'
                ? 'Save safety profile'
                : tab === 'login'
                  ? 'Sign in to Genie'
                  : 'Create account & start ordering'}
          </button>
        </form>

        {mode === 'auth' && (
          <div className="mt-4 border-t border-white/10 pt-4">
            <button
              type="button"
              disabled={loading}
              onClick={useDemoAccount}
              className="flex w-full items-center justify-center gap-2 rounded-xl border border-emerald-500/30 bg-emerald-500/10 py-2.5 text-xs font-semibold text-emerald-300 transition hover:bg-emerald-500/20"
            >
              <ShieldCheck className="h-4 w-4" />
              Try Demo Account (Aarav · Veg · No Peanuts · Bengaluru)
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
