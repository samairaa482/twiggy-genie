import { useEffect, useState } from 'react';
import {
  LogOut,
  MapPin,
  Package,
  ShieldCheck,
  Sparkles,
  Store,
  UserCheck,
  X,
} from 'lucide-react';
import { api, getStoredToken, setStoredToken, streamGenieChat } from './lib/api';
import type {
  CartState,
  ChatMessage,
  OrderPreview,
  OrderRecord,
  SmartSuggestion,
  ToolTrace,
  UserProfile,
} from './lib/types';
import { AuthModal } from './components/AuthModal';
import { CartPanel } from './components/CartPanel';
import { CatalogView } from './components/CatalogView';
import { ChatPanel } from './components/ChatPanel';
import { GroupOrderView } from './components/GroupOrderView';
import { OrdersDrawer } from './components/OrdersDrawer';

export function App() {
  // Handle shared group order route (/group/:code) without heavy router dependency
  const groupMatch = window.location.pathname.match(/^\/group\/([a-zA-Z0-9]+)/);
  const [user, setUser] = useState<UserProfile | null>(null);
  const [authChecked, setAuthChecked] = useState(false);
  const [showProfileModal, setShowProfileModal] = useState(false);
  const [activeTab, setActiveTab] = useState<'chat' | 'restaurants'>('chat');
  const [showOrders, setShowOrders] = useState(false);

  const [cart, setCart] = useState<CartState | null>(null);
  const [preview, setPreview] = useState<OrderPreview | null>(null);
  const [orders, setOrders] = useState<OrderRecord[]>([]);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [suggestions, setSuggestions] = useState<SmartSuggestion[]>([]);
  const [greeting, setGreeting] = useState('What are you craving today?');
  const [llmLabel, setLlmLabel] = useState('loading...');
  const [sending, setSending] = useState(false);
  const [toast, setToast] = useState<{ kind: 'error' | 'success'; text: string } | null>(null);

  const notify = (text: string, kind: 'error' | 'success' = 'error') => {
    setToast({ kind, text });
    setTimeout(() => {
      setToast((prev) => (prev?.text === text ? null : prev));
    }, 4500);
  };

  const loadWorkspaceData = async () => {
    try {
      const [c, o, h, s] = await Promise.all([
        api.getCart(),
        api.listOrders(),
        api.getChatHistory(),
        api.getSuggestions(),
      ]);
      setCart(c);
      setOrders(o.orders);
      setMessages(
        h.messages.map((m) => ({
          id: `db_${m.id}`,
          role: m.role,
          content: m.content,
          tool_calls: m.tool_calls ?? [],
        }))
      );
      setSuggestions(s.suggestions);
      setGreeting(s.greeting);
      setLlmLabel(`${s.llm_provider} (${s.llm_model})`);
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Failed to load workspace data');
    }
  };

  useEffect(() => {
    const token = getStoredToken();
    if (!token) {
      setAuthChecked(true);
      return;
    }
    api
      .me()
      .then((res) => {
        setUser(res.user);
        setAuthChecked(true);
      })
      .catch(() => {
        setStoredToken(null);
        setAuthChecked(true);
      });
  }, []);

  useEffect(() => {
    if (!user) return;
    loadWorkspaceData();

    // Subscribe to live order tracking SSE (G3!)
    const token = getStoredToken();
    if (!token) return;
    const es = new EventSource(`/api/orders/events/stream?token=${encodeURIComponent(token)}`);

    es.addEventListener('order_update', (ev) => {
      try {
        const evt = JSON.parse((ev as MessageEvent).data) as {
          order_id: string;
          status: OrderRecord['status'];
          message: string;
          timestamp: string;
        };
        // Update orders list live
        api.listOrders().then((res) => setOrders(res.orders)).catch(() => {});
        // Push status event right into Genie chat stream
        setMessages((prev) => [
          ...prev,
          {
            id: `evt_${evt.order_id}_${evt.status}_${Date.now()}`,
            role: 'assistant',
            content: '',
            tool_calls: [],
            order_event: {
              order_id: evt.order_id,
              status: evt.status,
              message: evt.message,
            },
          },
        ]);
      } catch {
        // ignore malformed SSE chunk
      }
    });

    return () => {
      es.close();
    };
  }, [user?.id]);

  const handleSend = async (text: string) => {
    if (sending) return;
    setSending(true);
    const userMsgId = `u_${Date.now()}`;
    const assistantMsgId = `a_${Date.now() + 1}`;

    setMessages((prev) => [
      ...prev,
      { id: userMsgId, role: 'user', content: text, tool_calls: [] },
      { id: assistantMsgId, role: 'assistant', content: '', tool_calls: [], streaming: true },
    ]);

    try {
      await streamGenieChat(text, (event, data) => {
        if (event === 'tool_start') {
          const d = data as { id: string; name: string; args: Record<string, unknown> };
          const pending: ToolTrace = {
            id: d.id,
            name: d.name,
            args: d.args,
            result_summary: '',
            is_error: false,
            duration_ms: 0,
            pending: true,
          };
          setMessages((prev) =>
            prev.map((m) =>
              m.id === assistantMsgId ? { ...m, tool_calls: [...m.tool_calls, pending] } : m
            )
          );
        } else if (event === 'tool_end') {
          const trace = data as ToolTrace;
          setMessages((prev) =>
            prev.map((m) =>
              m.id === assistantMsgId
                ? {
                    ...m,
                    tool_calls: m.tool_calls.map((tc) => (tc.id === trace.id ? trace : tc)),
                  }
                : m
            )
          );
        } else if (event === 'token') {
          const d = data as { text: string };
          setMessages((prev) =>
            prev.map((m) => (m.id === assistantMsgId ? { ...m, content: m.content + d.text } : m))
          );
        } else if (event === 'cart_update') {
          setCart(data as CartState);
        } else if (event === 'preview') {
          setPreview(data as OrderPreview);
        } else if (event === 'order_placed') {
          const ord = data as OrderRecord;
          setPreview(null);
          setOrders((prev) => [ord, ...prev.filter((x) => x.order_id !== ord.order_id)]);
          notify(`Order ${ord.order_id} placed!`, 'success');
        } else if (event === 'done') {
          setMessages((prev) =>
            prev.map((m) => (m.id === assistantMsgId ? { ...m, streaming: false } : m))
          );
        } else if (event === 'error') {
          const d = data as { message?: string };
          notify(d.message || 'Genie error');
        }
      });
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Chat stream failed');
      setMessages((prev) =>
        prev.map((m) =>
          m.id === assistantMsgId
            ? {
                ...m,
                streaming: false,
                content: m.content || 'Sorry, I hit an error reaching the server. Please try again.',
              }
            : m
        )
      );
    } finally {
      setSending(false);
    }
  };

  const handleLogout = async () => {
    try {
      await api.logout();
    } catch {
      // ignore
    }
    setStoredToken(null);
    setUser(null);
    setCart(null);
    setOrders([]);
    setMessages([]);
    setPreview(null);
  };

  const handleClearChat = async () => {
    try {
      await api.clearChatHistory();
      setMessages([]);
      notify('Conversation cleared', 'success');
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Could not clear history');
    }
  };

  if (groupMatch) {
    return (
      <div className="min-h-screen bg-[#0B0D12]">
        <GroupOrderView
          code={groupMatch[1].toUpperCase()}
          isAuthed={Boolean(user)}
          onImported={() => api.getCart().then(setCart).catch(() => {})}
        />
      </div>
    );
  }

  if (!authChecked) {
    return (
      <div className="flex h-screen items-center justify-center bg-[#0B0D12] text-sm text-slate-400">
        Loading Twiggy Genie...
      </div>
    );
  }

  if (!user) {
    return (
      <div className="min-h-screen bg-[radial-gradient(ellipse_at_top,_rgba(249,115,22,0.14),_transparent_55%),#0B0D12]">
        <AuthModal mode="auth" onAuthenticated={(u) => setUser(u)} />
      </div>
    );
  }

  const activeOrderCount = orders.filter(
    (o) => o.status !== 'DELIVERED' && o.status !== 'CANCELLED'
  ).length;

  return (
    <div className="flex h-screen flex-col overflow-hidden bg-[radial-gradient(ellipse_at_top_left,_rgba(249,115,22,0.08),_transparent_45%),#0B0D12]">
      {/* Toast */}
      {toast && (
        <div
          className={`fixed right-4 top-16 z-50 flex items-center gap-2 rounded-xl border px-4 py-2.5 text-xs font-medium shadow-2xl ${
            toast.kind === 'error'
              ? 'border-rose-500/40 bg-rose-950/95 text-rose-200'
              : 'border-emerald-500/40 bg-emerald-950/95 text-emerald-200'
          }`}
        >
          <span>{toast.text}</span>
          <button onClick={() => setToast(null)}>
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      {/* Top Navigation */}
      <header className="flex shrink-0 flex-wrap items-center justify-between gap-3 border-b border-white/10 bg-[#0B0D12]/90 px-4 py-3 backdrop-blur sm:px-6">
        <div className="flex items-center gap-3">
          <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-gradient-to-br from-orange-500 to-amber-500 shadow-lg shadow-orange-500/20">
            <Sparkles className="h-5 w-5 text-white" />
          </div>
          <div>
            <div className="flex items-center gap-2">
              <h1 className="font-display text-base font-extrabold tracking-tight text-white">
                Twiggy <span className="text-orange-400">Genie</span>
              </h1>
              <span className="hidden rounded-full border border-white/10 bg-white/5 px-2 py-0.5 text-[10px] text-slate-300 sm:inline">
                6 cities · 120 kitchens
              </span>
            </div>
            <div className="flex items-center gap-2 text-[11px] text-slate-400">
              <span className="flex items-center gap-1">
                <MapPin className="h-3 w-3 text-orange-400" />
                {user.city}
              </span>
              <span>·</span>
              <span className="inline-flex items-center gap-1 uppercase text-emerald-400">
                <ShieldCheck className="h-3 w-3" />
                {user.diet}
              </span>
              {user.allergens.length > 0 && (
                <>
                  <span>·</span>
                  <span className="text-rose-300">No {user.allergens.join(', ')}</span>
                </>
              )}
            </div>
          </div>
        </div>

        {/* Center tab switcher */}
        <div className="flex items-center gap-1 rounded-xl border border-white/10 bg-white/[0.03] p-1">
          <button
            onClick={() => setActiveTab('chat')}
            className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
              activeTab === 'chat'
                ? 'bg-orange-500 text-white shadow'
                : 'text-slate-400 hover:text-white'
            }`}
          >
            <Sparkles className="h-3.5 w-3.5" /> Genie Chat
          </button>
          <button
            onClick={() => setActiveTab('restaurants')}
            className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
              activeTab === 'restaurants'
                ? 'bg-orange-500 text-white shadow'
                : 'text-slate-400 hover:text-white'
            }`}
          >
            <Store className="h-3.5 w-3.5" /> Restaurants
          </button>
        </div>

        {/* Right actions */}
        <div className="flex items-center gap-2">
          <button
            onClick={() => setShowOrders(true)}
            className="relative inline-flex items-center gap-1.5 rounded-xl border border-white/10 bg-white/[0.04] px-3 py-1.5 text-xs font-medium text-slate-200 hover:border-orange-500/40"
          >
            <Package className="h-3.5 w-3.5 text-orange-400" />
            Orders
            {activeOrderCount > 0 && (
              <span className="flex h-4 min-w-[16px] items-center justify-center rounded-full bg-emerald-500 px-1 text-[10px] font-bold text-black">
                {activeOrderCount}
              </span>
            )}
          </button>
          <button
            onClick={() => setShowProfileModal(true)}
            className="inline-flex items-center gap-1.5 rounded-xl border border-white/10 bg-white/[0.04] px-3 py-1.5 text-xs font-medium text-slate-200 hover:border-orange-500/40"
            title="Edit diet, allergens, budget & address"
          >
            <UserCheck className="h-3.5 w-3.5 text-emerald-400" />
            <span className="hidden sm:inline">{user.name.split(' ')[0]}</span>
          </button>
          <button
            onClick={handleLogout}
            title="Sign out"
            className="rounded-xl border border-white/10 bg-white/[0.04] p-1.5 text-slate-400 hover:text-rose-300"
          >
            <LogOut className="h-4 w-4" />
          </button>
        </div>
      </header>

      {/* Main Split Workspace */}
      <main className="grid min-h-0 flex-1 grid-cols-1 gap-4 p-4 lg:grid-cols-12">
        <div className="min-h-0 lg:col-span-8">
          {activeTab === 'chat' ? (
            <ChatPanel
              messages={messages}
              suggestions={suggestions}
              greeting={greeting}
              llmLabel={llmLabel}
              sending={sending}
              onSend={handleSend}
              onClearHistory={handleClearChat}
            />
          ) : (
            <CatalogView
              user={user}
              onCartUpdate={(c) => {
                setCart(c);
                setPreview(null);
              }}
              onError={(msg) => notify(msg)}
            />
          )}
        </div>
        <div className="min-h-0 lg:col-span-4">
          <CartPanel
            cart={cart}
            preview={preview}
            onCartChange={setCart}
            onPreviewChange={setPreview}
            onOrderPlaced={(ord) => {
              setOrders((prev) => [ord, ...prev]);
              api.getCart().then(setCart).catch(() => {});
              setShowOrders(true);
              notify(`Order ${ord.order_id} placed!`, 'success');
            }}
            onError={(msg) => notify(msg)}
          />
        </div>
      </main>

      {showProfileModal && (
        <AuthModal
          mode="profile"
          initialUser={user}
          onAuthenticated={(u) => {
            setUser(u);
            api.getSuggestions().then((s) => {
              setSuggestions(s.suggestions);
              setGreeting(s.greeting);
            });
            notify('Profile & guardrails updated!', 'success');
          }}
          onClose={() => setShowProfileModal(false)}
        />
      )}

      <OrdersDrawer
        open={showOrders}
        orders={orders}
        onClose={() => setShowOrders(false)}
        onOrderUpdated={(updated) => {
          setOrders((prev) => prev.map((o) => (o.order_id === updated.order_id ? updated : o)));
          notify(`Order ${updated.order_id} updated: ${updated.status}`, 'success');
        }}
        onError={(msg) => notify(msg)}
      />
    </div>
  );
}
