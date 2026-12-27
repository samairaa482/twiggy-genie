import { CheckCircle2, Clock, Package, X, XCircle } from 'lucide-react';
import { api } from '../lib/api';
import type { OrderRecord } from '../lib/types';

const STEPS = ['PLACED', 'ACCEPTED', 'PREPARING', 'OUT_FOR_DELIVERY', 'DELIVERED'] as const;

interface Props {
  open: boolean;
  orders: OrderRecord[];
  onClose: () => void;
  onOrderUpdated: (order: OrderRecord) => void;
  onError: (msg: string) => void;
}

export function OrdersDrawer({ open, orders, onClose, onOrderUpdated, onError }: Props) {
  if (!open) return null;

  const handleCancel = async (orderId: string) => {
    try {
      const updated = await api.cancelOrder(orderId, 'Cancelled from Orders drawer');
      onOrderUpdated(updated);
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Could not cancel order');
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex justify-end bg-black/65 backdrop-blur-sm">
      <div className="flex h-full w-full max-w-md flex-col border-l border-white/10 bg-[#10131C] shadow-2xl">
        <div className="flex items-center justify-between border-b border-white/10 px-5 py-4">
          <div className="flex items-center gap-2.5">
            <Package className="h-5 w-5 text-orange-400" />
            <div>
              <h3 className="font-display text-base font-bold text-white">Live Orders</h3>
              <p className="text-[11px] text-slate-400">Real-time updates via SSE simulator</p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="rounded-lg p-1.5 text-slate-400 hover:bg-white/5 hover:text-white"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="flex-1 space-y-4 overflow-y-auto p-4">
          {orders.length === 0 ? (
            <div className="py-16 text-center text-sm text-slate-400">
              No orders yet. Place your first safe order with Genie!
            </div>
          ) : (
            orders.map((order) => {
              const cancelled = order.status === 'CANCELLED';
              const stepIdx = STEPS.indexOf(order.status as (typeof STEPS)[number]);
              return (
                <div
                  key={order.order_id}
                  className="rounded-2xl border border-white/10 bg-[#0B0D12] p-4"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <div className="flex items-center gap-2">
                        <span className="font-mono text-xs font-bold text-orange-400">
                          {order.order_id}
                        </span>
                        <span
                          className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                            cancelled
                              ? 'bg-rose-500/20 text-rose-300'
                              : order.status === 'DELIVERED'
                                ? 'bg-emerald-500/20 text-emerald-300'
                                : 'bg-amber-500/20 text-amber-200'
                          }`}
                        >
                          {order.status.replace(/_/g, ' ')}
                        </span>
                      </div>
                      <div className="mt-0.5 text-sm font-semibold text-white">
                        {order.restaurant_name}
                      </div>
                    </div>
                    <div className="text-right">
                      <div className="text-sm font-bold text-white">₹{order.total}</div>
                      {!cancelled && order.status !== 'DELIVERED' && (
                        <div className="flex items-center justify-end gap-1 text-[11px] text-emerald-400">
                          <Clock className="h-3 w-3" />~{order.eta_remaining_minutes}m left
                        </div>
                      )}
                    </div>
                  </div>

                  {/* Progress timeline */}
                  {!cancelled ? (
                    <div className="mt-3 flex items-center gap-1">
                      {STEPS.map((st, idx) => {
                        const done = idx <= stepIdx;
                        return (
                          <div key={st} className="flex flex-1 flex-col items-center gap-1">
                            <div
                              className={`h-1.5 w-full rounded-full transition-all ${
                                done ? 'bg-gradient-to-r from-orange-500 to-emerald-400' : 'bg-white/10'
                              }`}
                            />
                            <span
                              className={`text-[9px] font-medium ${
                                idx === stepIdx ? 'text-white' : done ? 'text-slate-400' : 'text-slate-600'
                              }`}
                            >
                              {st.split('_')[0]}
                            </span>
                          </div>
                        );
                      })}
                    </div>
                  ) : (
                    <div className="mt-2 flex items-center gap-1.5 text-xs text-rose-300">
                      <XCircle className="h-3.5 w-3.5" /> Cancelled
                    </div>
                  )}

                  <div className="mt-3 space-y-0.5 border-t border-white/5 pt-2 text-[11px] text-slate-400">
                    {order.items.map((it) => (
                      <div key={it.dish_id} className="flex justify-between">
                        <span>
                          {it.quantity}× {it.name}
                        </span>
                        <span>₹{it.line_total}</span>
                      </div>
                    ))}
                  </div>

                  {order.status === 'DELIVERED' && (
                    <div className="mt-2 flex items-center gap-1.5 text-[11px] text-emerald-400">
                      <CheckCircle2 className="h-3.5 w-3.5" /> Delivered to {order.delivery_address}
                    </div>
                  )}

                  {order.can_cancel && (
                    <button
                      onClick={() => handleCancel(order.order_id)}
                      className="mt-3 w-full rounded-lg border border-rose-500/30 bg-rose-500/10 py-1.5 text-xs font-medium text-rose-300 hover:bg-rose-500/20"
                    >
                      Cancel order
                    </button>
                  )}
                </div>
              );
            })
          )}
        </div>
      </div>
    </div>
  );
}
