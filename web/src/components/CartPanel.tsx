import { useState } from 'react';
import {
  AlertTriangle,
  Clock,
  Minus,
  Plus,
  Share2,
  ShieldCheck,
  ShoppingBag,
  Trash2,
  CheckCircle2,
  X,
} from 'lucide-react';
import { api } from '../lib/api';
import type { CartState, OrderPreview, OrderRecord } from '../lib/types';

interface Props {
  cart: CartState | null;
  preview: OrderPreview | null;
  onCartChange: (cart: CartState) => void;
  onPreviewChange: (preview: OrderPreview | null) => void;
  onOrderPlaced: (order: OrderRecord) => void;
  onError: (msg: string) => void;
}

export function CartPanel({
  cart,
  preview,
  onCartChange,
  onPreviewChange,
  onOrderPlaced,
  onError,
}: Props) {
  const [busy, setBusy] = useState(false);
  const [highValAck, setHighValAck] = useState(false);
  const [paymentMethod, setPaymentMethod] = useState<'upi' | 'card' | 'cod'>('upi');
  const [groupLink, setGroupLink] = useState<string | null>(null);

  const handleQty = async (dishId: string, nextQty: number) => {
    setBusy(true);
    try {
      const res = await api.updateCartItem(dishId, nextQty);
      onCartChange(res.cart);
      onPreviewChange(null);
      setHighValAck(false);
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Failed to update cart');
    } finally {
      setBusy(false);
    }
  };

  const handleClear = async () => {
    setBusy(true);
    try {
      const res = await api.clearCart();
      onCartChange(res.cart);
      onPreviewChange(null);
      setHighValAck(false);
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Failed to clear cart');
    } finally {
      setBusy(false);
    }
  };

  const handlePreview = async () => {
    setBusy(true);
    setHighValAck(false);
    try {
      const prev = await api.previewOrder();
      onPreviewChange(prev);
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Could not preview order');
    } finally {
      setBusy(false);
    }
  };

  const handlePlaceOrder = async () => {
    if (!preview) return;
    if (preview.requires_high_value_confirmation && !highValAck) {
      setHighValAck(true);
      return;
    }
    setBusy(true);
    try {
      const order = await api.placeOrder(
        preview.confirmation_id,
        preview.requires_high_value_confirmation && highValAck,
        paymentMethod
      );
      onPreviewChange(null);
      setHighValAck(false);
      onOrderPlaced(order);
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Failed to place order');
    } finally {
      setBusy(false);
    }
  };

  const handleStartGroup = async () => {
    if (!cart?.restaurant) return;
    setBusy(true);
    try {
      const res = await api.createGroupOrder(cart.restaurant.id);
      const url = `${window.location.origin}${res.share_path}`;
      setGroupLink(url);
      navigator.clipboard?.writeText(url).catch(() => {});
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Failed to create group link');
    } finally {
      setBusy(false);
    }
  };

  const isEmpty = !cart || cart.empty || cart.items.length === 0;

  return (
    <div className="flex h-full flex-col rounded-2xl border border-white/10 bg-[#10131C]/90 backdrop-blur">
      {/* Header */}
      <div className="flex items-center justify-between border-b border-white/10 px-4 py-3.5">
        <div className="flex items-center gap-2.5">
          <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-orange-500/15 text-orange-400">
            <ShoppingBag className="h-4 w-4" />
          </div>
          <div>
            <h3 className="font-display text-sm font-bold text-white">Live Cart</h3>
            <p className="text-[11px] text-slate-400">
              {isEmpty ? 'Synced with MCP tools' : `${cart.item_count} item(s) · ${cart.restaurant?.name}`}
            </p>
          </div>
        </div>
        {!isEmpty && (
          <div className="flex items-center gap-1">
            <button
              onClick={handleStartGroup}
              disabled={busy}
              title="Create shareable group order link"
              className="rounded-lg p-1.5 text-slate-400 hover:bg-white/5 hover:text-orange-300"
            >
              <Share2 className="h-4 w-4" />
            </button>
            <button
              onClick={handleClear}
              disabled={busy}
              title="Clear cart"
              className="rounded-lg p-1.5 text-slate-400 hover:bg-white/5 hover:text-rose-400"
            >
              <Trash2 className="h-4 w-4" />
            </button>
          </div>
        )}
      </div>

      {groupLink && (
        <div className="mx-3 mt-3 rounded-xl border border-indigo-500/30 bg-indigo-500/10 p-2.5 text-[11px] text-indigo-200">
          <div className="flex items-center justify-between font-semibold">
            <span>Group link copied!</span>
            <button onClick={() => setGroupLink(null)}>
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
          <a href={groupLink} target="_blank" rel="noreferrer" className="mt-1 block break-all underline">
            {groupLink}
          </a>
        </div>
      )}

      {/* Body */}
      <div className="flex-1 overflow-y-auto px-4 py-3">
        {isEmpty ? (
          <div className="flex h-full flex-col items-center justify-center py-10 text-center">
            <div className="mb-3 flex h-12 w-12 items-center justify-center rounded-2xl bg-white/5 text-slate-500">
              <ShoppingBag className="h-6 w-6" />
            </div>
            <p className="text-sm font-medium text-slate-300">Your cart is empty</p>
            <p className="mt-1 max-w-[200px] text-xs text-slate-500">
              Ask Genie to pick a safe meal, or add dishes from the Restaurants tab.
            </p>
          </div>
        ) : (
          <div className="space-y-3">
            {/* Restaurant info banner */}
            {cart.restaurant && (
              <div className="flex items-center justify-between rounded-xl border border-white/10 bg-white/[0.03] px-3 py-2">
                <div>
                  <div className="text-xs font-semibold text-white">{cart.restaurant.name}</div>
                  <div className="flex items-center gap-2 text-[11px] text-slate-400">
                    <span>{cart.restaurant.cuisine}</span>
                    <span>·</span>
                    <span className="flex items-center gap-1 text-emerald-400">
                      <Clock className="h-3 w-3" />~{cart.eta_minutes}m
                    </span>
                  </div>
                </div>
                <span className="rounded-full bg-emerald-500/10 px-2 py-0.5 text-[10px] font-medium text-emerald-300">
                  <ShieldCheck className="mr-1 inline h-3 w-3" />
                  Safe
                </span>
              </div>
            )}

            {/* Items */}
            <div className="space-y-2">
              {cart.items.map((item) => (
                <div
                  key={item.dish_id}
                  className="flex items-center justify-between gap-2 rounded-xl border border-white/5 bg-[#0B0D12] p-2.5"
                >
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-1.5">
                      <span
                        className={`h-2 w-2 shrink-0 rounded-full ${
                          item.veg_type === 'veg'
                            ? 'bg-emerald-500'
                            : item.veg_type === 'egg'
                              ? 'bg-amber-400'
                              : 'bg-rose-500'
                        }`}
                      />
                      <span className="truncate text-xs font-medium text-white">{item.name}</span>
                    </div>
                    <div className="mt-0.5 flex items-center gap-2 text-[11px] text-slate-400">
                      <span>₹{item.unit_price} each</span>
                      <span>·</span>
                      <span>{'🌶'.repeat(Math.min(3, Math.ceil(item.spice_level / 2)))}</span>
                      {item.jain_friendly && (
                        <span className="rounded bg-lime-500/15 px-1 text-[10px] text-lime-300">Jain</span>
                      )}
                    </div>
                  </div>
                  <div className="flex flex-col items-end gap-1">
                    <div className="flex items-center rounded-lg border border-white/10 bg-white/5">
                      <button
                        disabled={busy}
                        onClick={() => handleQty(item.dish_id, item.quantity - 1)}
                        className="p-1 text-slate-300 hover:text-white disabled:opacity-40"
                      >
                        <Minus className="h-3 w-3" />
                      </button>
                      <span className="min-w-[20px] text-center text-xs font-semibold text-white">
                        {item.quantity}
                      </span>
                      <button
                        disabled={busy}
                        onClick={() => handleQty(item.dish_id, item.quantity + 1)}
                        className="p-1 text-slate-300 hover:text-white disabled:opacity-40"
                      >
                        <Plus className="h-3 w-3" />
                      </button>
                    </div>
                    <span className="text-[11px] font-semibold text-slate-200">₹{item.line_total}</span>
                  </div>
                </div>
              ))}
            </div>

            {/* Warnings */}
            {cart.requires_high_value_reconfirmation && (
              <div className="flex items-start gap-2 rounded-xl border border-amber-500/40 bg-amber-500/10 p-2.5 text-[11px] text-amber-200">
                <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                <span>High-value order (&gt; ₹2,000). A second explicit confirmation is required before placing.</span>
              </div>
            )}
            {cart.over_budget && !cart.requires_high_value_reconfirmation && (
              <div className="flex items-start gap-2 rounded-xl border border-orange-500/30 bg-orange-500/10 p-2.5 text-[11px] text-orange-200">
                <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                <span>Exceeds your default profile budget of ₹{cart.user_budget}.</span>
              </div>
            )}
          </div>
        )}
      </div>

      {/* Footer / Bill & Confirm */}
      {!isEmpty && (
        <div className="space-y-3 border-t border-white/10 p-4">
          <div className="space-y-1 text-xs">
            <div className="flex justify-between text-slate-400">
              <span>Subtotal</span>
              <span>₹{cart.subtotal}</span>
            </div>
            <div className="flex justify-between text-slate-400">
              <span>Delivery fee</span>
              <span>{cart.delivery_fee === 0 ? <span className="text-emerald-400">FREE</span> : `₹${cart.delivery_fee}`}</span>
            </div>
            <div className="flex justify-between text-slate-400">
              <span>Taxes (5% GST)</span>
              <span>₹{cart.taxes}</span>
            </div>
            <div className="flex justify-between border-t border-white/10 pt-1.5 text-sm font-bold text-white">
              <span>Total</span>
              <span>₹{cart.total}</span>
            </div>
          </div>

          {!preview ? (
            <button
              disabled={busy}
              onClick={handlePreview}
              className="w-full rounded-xl bg-gradient-to-r from-orange-500 to-amber-500 py-2.5 text-sm font-semibold text-white shadow-lg shadow-orange-500/20 transition hover:brightness-110 disabled:opacity-50"
            >
              {busy ? 'Validating safety...' : 'Preview Order'}
            </button>
          ) : (
            <div className="space-y-2 rounded-xl border border-emerald-500/30 bg-emerald-500/5 p-3">
              <div className="flex items-center justify-between text-[11px]">
                <span className="flex items-center gap-1 font-semibold text-emerald-300">
                  <CheckCircle2 className="h-3.5 w-3.5" />
                  Preview Ready
                </span>
                <span className="font-mono text-[10px] text-slate-400">{preview.confirmation_id}</span>
              </div>
              <div className="grid grid-cols-3 gap-1">
                {(['upi', 'card', 'cod'] as const).map((pm) => (
                  <button
                    key={pm}
                    type="button"
                    onClick={() => setPaymentMethod(pm)}
                    className={`rounded-lg py-1 text-[11px] font-medium uppercase transition ${
                      paymentMethod === pm
                        ? 'bg-orange-500 text-white'
                        : 'bg-white/5 text-slate-400 hover:text-white'
                    }`}
                  >
                    {pm}
                  </button>
                ))}
              </div>
              {preview.requires_high_value_confirmation && highValAck && (
                <div className="rounded-lg bg-amber-500/20 px-2.5 py-1.5 text-[11px] font-medium text-amber-200">
                  Final check: Click again to confirm placing this ₹{preview.total} order!
                </div>
              )}
              <button
                disabled={busy}
                onClick={handlePlaceOrder}
                className={`w-full rounded-xl py-2.5 text-xs font-bold text-white shadow-lg transition disabled:opacity-50 ${
                  preview.requires_high_value_confirmation && highValAck
                    ? 'bg-amber-600 hover:bg-amber-500'
                    : 'bg-emerald-600 hover:bg-emerald-500'
                }`}
              >
                {busy
                  ? 'Placing order...'
                  : preview.requires_high_value_confirmation && !highValAck
                    ? `Confirm High-Value Order (₹${preview.total})`
                    : `Place Order · ₹${preview.total}`}
              </button>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
