import { useEffect, useState } from 'react';
import { Plus, Users, ArrowLeft, CheckCircle2 } from 'lucide-react';
import { api } from '../lib/api';

interface Props {
  code: string;
  isAuthed: boolean;
  onImported?: () => void;
}

export function GroupOrderView({ code, isAuthed, onImported }: Props) {
  const [data, setData] = useState<Awaited<ReturnType<typeof api.getGroupOrder>> | null>(null);
  const [name, setName] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const load = async () => {
    try {
      const res = await api.getGroupOrder(code);
      setData(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Group order not found');
    }
  };

  useEffect(() => {
    load();
    const timer = setInterval(load, 5000);
    return () => clearInterval(timer);
  }, [code]);

  const handleAdd = async (dishId: string) => {
    if (!name.trim()) {
      setError('Enter your name first so the host knows what you picked!');
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await api.addGroupOrderItem(code, name.trim(), dishId, 1);
      setNotice('Added to group order!');
      await load();
      setTimeout(() => setNotice(null), 2500);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not add item');
    } finally {
      setBusy(false);
    }
  };

  const handleImport = async () => {
    setBusy(true);
    setError(null);
    try {
      const res = await api.importGroupOrder(code);
      const blockedMsg = res.blocked.length
        ? ` Blocked ${res.blocked.length} unsafe item(s) per your diet/allergen profile.`
        : '';
      setNotice(`Imported ${res.added.length} item(s) into your Twiggy cart.${blockedMsg}`);
      onImported?.();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not import group order');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="mx-auto max-w-4xl p-4 sm:p-8">
      <a href="/" className="mb-4 inline-flex items-center gap-1.5 text-xs text-slate-400 hover:text-white">
        <ArrowLeft className="h-3.5 w-3.5" /> Back to Twiggy Genie
      </a>

      <div className="rounded-2xl border border-white/10 bg-[#10131C] p-6">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-white/10 pb-4">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-indigo-500/20 text-indigo-300">
              <Users className="h-5 w-5" />
            </div>
            <div>
              <h1 className="font-display text-xl font-bold text-white">{data?.title ?? `Group Order ${code}`}</h1>
              <p className="text-xs text-slate-400">
                {data?.restaurant_name ?? 'Loading...'} · Code <span className="font-mono text-indigo-300">{code}</span>
              </p>
            </div>
          </div>
          {isAuthed && data?.status === 'OPEN' && (
            <button
              disabled={busy || (data?.items.length ?? 0) === 0}
              onClick={handleImport}
              className="rounded-xl bg-orange-500 px-4 py-2 text-xs font-semibold text-white hover:bg-orange-400 disabled:opacity-40"
            >
              Import to my cart (with safety checks)
            </button>
          )}
        </div>

        {error && (
          <div className="mt-4 rounded-xl border border-rose-500/30 bg-rose-500/10 px-3 py-2 text-xs text-rose-300">
            {error}
          </div>
        )}
        {notice && (
          <div className="mt-4 flex items-center gap-2 rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-3 py-2 text-xs text-emerald-300">
            <CheckCircle2 className="h-4 w-4" /> {notice}
          </div>
        )}

        {data && (
          <div className="mt-5 grid grid-cols-1 gap-6 md:grid-cols-3">
            <div className="md:col-span-2 space-y-3">
              <input
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="Your name (e.g. Priya)"
                className="w-full rounded-xl border border-white/10 bg-[#0B0D12] px-3.5 py-2.5 text-sm text-white outline-none focus:border-indigo-500"
              />
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                {data.menu.map((d) => (
                  <div
                    key={d.id}
                    className="flex items-center justify-between rounded-xl border border-white/10 bg-[#0B0D12] p-3"
                  >
                    <div className="min-w-0 pr-2">
                      <div className="truncate text-xs font-semibold text-white">{d.name}</div>
                      <div className="text-[11px] text-slate-400">
                        ₹{d.price} · {d.veg_type} {d.jain_friendly ? '· Jain' : ''}
                      </div>
                    </div>
                    <button
                      disabled={busy || data.status !== 'OPEN'}
                      onClick={() => handleAdd(d.id)}
                      className="inline-flex shrink-0 items-center gap-1 rounded-lg bg-indigo-500/20 px-2.5 py-1 text-xs font-medium text-indigo-200 hover:bg-indigo-500/35 disabled:opacity-40"
                    >
                      <Plus className="h-3 w-3" /> Add
                    </button>
                  </div>
                ))}
              </div>
            </div>

            <div className="rounded-xl border border-white/10 bg-[#0B0D12] p-4">
              <h3 className="text-sm font-bold text-white">Added so far</h3>
              <div className="mt-3 space-y-2 text-xs">
                {data.items.length === 0 ? (
                  <p className="text-slate-500">No items yet — be the first to pick!</p>
                ) : (
                  data.items.map((it) => (
                    <div key={it.id} className="flex justify-between border-b border-white/5 pb-1.5">
                      <div>
                        <span className="font-semibold text-indigo-300">{it.participant_name}</span>
                        <div className="text-slate-300">
                          {it.quantity}× {it.dish_name}
                        </div>
                      </div>
                      <span className="text-slate-200">₹{it.line_total}</span>
                    </div>
                  ))
                )}
              </div>
              <div className="mt-3 flex justify-between border-t border-white/10 pt-2 text-sm font-bold text-white">
                <span>Subtotal</span>
                <span>₹{data.subtotal}</span>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
