import { useEffect, useRef, useState } from 'react';
import {
  Bot,
  ChevronDown,
  ChevronRight,
  Mic,
  MicOff,
  Send,
  ShieldAlert,
  Sparkles,
  Trash2,
  User,
  Volume2,
  VolumeX,
  Wrench,
  Package,
} from 'lucide-react';
import type { ChatMessage, SmartSuggestion, ToolTrace } from '../lib/types';

/**
 * Lightweight, XSS-safe markdown renderer (NO dangerouslySetInnerHTML).
 * Handles bold (**x**), inline code (`x`), bullets (- ), blockquotes (> ), and newlines.
 */
function SafeMarkdown({ text }: { text: string }) {
  const renderInline = (line: string, keyPrefix: string) => {
    const parts = line.split(/(\*\*[^*]+\*\*|`[^`]+`|\*[^*]+\*)/g);
    return parts.map((part, idx) => {
      if (part.startsWith('**') && part.endsWith('**')) {
        return (
          <strong key={`${keyPrefix}-${idx}`} className="font-semibold text-white">
            {part.slice(2, -2)}
          </strong>
        );
      }
      if (part.startsWith('`') && part.endsWith('`')) {
        return (
          <code
            key={`${keyPrefix}-${idx}`}
            className="rounded bg-white/10 px-1.5 py-0.5 font-mono text-[11px] text-orange-200"
          >
            {part.slice(1, -1)}
          </code>
        );
      }
      if (part.startsWith('*') && part.endsWith('*') && part.length > 2) {
        return (
          <em key={`${keyPrefix}-${idx}`} className="italic text-slate-300">
            {part.slice(1, -1)}
          </em>
        );
      }
      return <span key={`${keyPrefix}-${idx}`}>{part}</span>;
    });
  };

  const lines = text.split('\n');
  return (
    <div className="space-y-1 text-[13px] leading-relaxed text-slate-200">
      {lines.map((line, i) => {
        if (line.startsWith('> ')) {
          return (
            <div
              key={i}
              className="my-1.5 rounded-lg border-l-2 border-amber-400 bg-amber-500/10 px-3 py-1.5 text-xs text-amber-100"
            >
              {renderInline(line.slice(2), `q-${i}`)}
            </div>
          );
        }
        if (line.startsWith('- ')) {
          return (
            <div key={i} className="flex items-start gap-2 pl-1">
              <span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-orange-400" />
              <span>{renderInline(line.slice(2), `b-${i}`)}</span>
            </div>
          );
        }
        if (!line.trim()) return <div key={i} className="h-1.5" />;
        return <p key={i}>{renderInline(line, `p-${i}`)}</p>;
      })}
    </div>
  );
}

function ToolCallTraceList({ calls }: { calls: ToolTrace[] }) {
  const [expanded, setExpanded] = useState(false);
  if (!calls || calls.length === 0) return null;

  return (
    <div className="mb-2.5 rounded-xl border border-white/10 bg-[#0B0D12]/90">
      <button
        type="button"
        onClick={() => setExpanded((v) => !v)}
        className="flex w-full items-center justify-between px-3 py-2 text-left text-[11px] text-slate-300 hover:text-white"
      >
        <span className="flex items-center gap-1.5 font-medium">
          <Wrench className="h-3 w-3 text-orange-400" />
          MCP Tool Trace · {calls.length} call{calls.length > 1 ? 's' : ''}
          {calls.some((c) => c.pending) && (
            <span className="h-1.5 w-1.5 rounded-full bg-orange-400 animate-pulse-dot" />
          )}
          {calls.some((c) => c.blocked_by_guardrail) && (
            <span className="ml-1 inline-flex items-center gap-0.5 rounded bg-amber-500/20 px-1.5 py-0.5 text-[10px] text-amber-300">
              <ShieldAlert className="h-2.5 w-2.5" /> Guardrail
            </span>
          )}
        </span>
        {expanded ? <ChevronDown className="h-3.5 w-3.5" /> : <ChevronRight className="h-3.5 w-3.5" />}
      </button>

      {expanded && (
        <div className="space-y-1.5 border-t border-white/5 px-3 py-2">
          {calls.map((c) => (
            <div
              key={c.id}
              className={`rounded-lg border px-2.5 py-1.5 text-[11px] ${
                c.blocked_by_guardrail
                  ? 'border-amber-500/30 bg-amber-500/10'
                  : c.is_error
                    ? 'border-rose-500/30 bg-rose-500/10'
                    : 'border-white/5 bg-white/[0.02]'
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <span className="font-mono font-semibold text-orange-300">{c.name}</span>
                <span className="text-[10px] text-slate-500">
                  {c.pending ? 'running...' : `${c.duration_ms}ms`}
                </span>
              </div>
              <div className="mt-0.5 text-slate-300">
                {c.pending ? 'Calling remote /mcp tool...' : c.result_summary}
              </div>
              {Object.keys(c.args || {}).length > 0 && (
                <div className="mt-1 truncate font-mono text-[10px] text-slate-500">
                  args: {JSON.stringify(c.args)}
                </div>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

interface Props {
  messages: ChatMessage[];
  suggestions: SmartSuggestion[];
  greeting: string;
  llmLabel: string;
  sending: boolean;
  onSend: (text: string) => void;
  onClearHistory: () => void;
}

interface SpeechRecognitionInstance {
  lang: string;
  interimResults: boolean;
  onresult: ((e: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void) | null;
  onerror: (() => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
}

export function ChatPanel({
  messages,
  suggestions,
  greeting,
  llmLabel,
  sending,
  onSend,
  onClearHistory,
}: Props) {
  const [input, setInput] = useState('');
  const [listening, setListening] = useState(false);
  const [speakReplies, setSpeakReplies] = useState(false);
  const recognitionRef = useRef<SpeechRecognitionInstance | null>(null);
  const bottomRef = useRef<HTMLDivElement | null>(null);
  const lastSpokenIdRef = useRef<string | null>(null);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages.length, messages[messages.length - 1]?.content]);

  // Bonus: Speak out Genie replies using Web Speech Synthesis when toggled on
  useEffect(() => {
    if (!speakReplies || typeof window === 'undefined' || !('speechSynthesis' in window)) return;
    const last = messages[messages.length - 1];
    if (last && last.role === 'assistant' && !last.streaming && last.id !== lastSpokenIdRef.current) {
      lastSpokenIdRef.current = last.id;
      const clean = last.content.replace(/[*`>#_]/g, '').slice(0, 320);
      window.speechSynthesis.cancel();
      const utter = new SpeechSynthesisUtterance(clean);
      utter.lang = 'en-IN';
      window.speechSynthesis.speak(utter);
    }
  }, [messages, speakReplies]);

  const toggleVoiceInput = () => {
    const win = window as unknown as {
      SpeechRecognition?: new () => SpeechRecognitionInstance;
      webkitSpeechRecognition?: new () => SpeechRecognitionInstance;
    };
    const SR = win.SpeechRecognition || win.webkitSpeechRecognition;
    if (!SR) {
      alert('Voice input requires a browser supporting the Web Speech API (e.g., Chrome or Edge).');
      return;
    }

    if (listening && recognitionRef.current) {
      recognitionRef.current.stop();
      setListening(false);
      return;
    }

    const rec = new SR();
    rec.lang = 'en-IN';
    rec.interimResults = false;
    rec.onresult = (e) => {
      const transcript = e.results?.[0]?.[0]?.transcript ?? '';
      if (transcript) {
        setInput((prev) => (prev ? `${prev} ${transcript}` : transcript));
      }
    };
    rec.onerror = () => setListening(false);
    rec.onend = () => setListening(false);
    recognitionRef.current = rec;
    setListening(true);
    rec.start();
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = input.trim();
    if (!trimmed || sending) return;
    setInput('');
    onSend(trimmed);
  };

  return (
    <div className="flex h-full flex-col overflow-hidden rounded-2xl border border-white/10 bg-[#10131C]/90 backdrop-blur">
      {/* Header */}
      <div className="flex items-center justify-between border-b border-white/10 px-4 py-3">
        <div className="flex items-center gap-2.5">
          <div className="flex h-8 w-8 items-center justify-center rounded-xl bg-gradient-to-br from-orange-500 to-amber-500 text-white shadow shadow-orange-500/20">
            <Sparkles className="h-4 w-4" />
          </div>
          <div>
            <div className="flex items-center gap-2">
              <h2 className="font-display text-sm font-bold text-white">Genie Assistant</h2>
              <span className="rounded-full bg-emerald-500/15 px-2 py-0.5 text-[10px] font-medium text-emerald-300">
                MCP Connected
              </span>
            </div>
            <p className="text-[11px] text-slate-400">Model: {llmLabel} · English & Hinglish</p>
          </div>
        </div>

        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={() => setSpeakReplies((v) => !v)}
            title={speakReplies ? 'Mute voice output' : 'Speak Genie replies'}
            className={`rounded-lg p-1.5 transition ${
              speakReplies ? 'bg-orange-500/20 text-orange-300' : 'text-slate-400 hover:bg-white/5 hover:text-white'
            }`}
          >
            {speakReplies ? <Volume2 className="h-4 w-4" /> : <VolumeX className="h-4 w-4" />}
          </button>
          <button
            type="button"
            onClick={onClearHistory}
            title="Clear chat history"
            className="rounded-lg p-1.5 text-slate-400 hover:bg-white/5 hover:text-rose-400"
          >
            <Trash2 className="h-4 w-4" />
          </button>
        </div>
      </div>

      {/* Messages */}
      <div className="flex-1 space-y-4 overflow-y-auto px-4 py-4">
        {messages.length === 0 ? (
          <div className="flex h-full flex-col items-center justify-center py-6 text-center">
            <div className="mb-4 flex h-14 w-14 items-center justify-center rounded-2xl bg-gradient-to-br from-orange-500/20 to-amber-500/10 ring-1 ring-orange-500/30">
              <Bot className="h-7 w-7 text-orange-400" />
            </div>
            <h3 className="font-display text-lg font-bold text-white">{greeting}</h3>
            <p className="mt-1 max-w-sm text-xs text-slate-400">
              Every search, menu check, cart edit, and order goes through Twiggy&apos;s authenticated{' '}
              <code className="text-orange-300">/mcp</code> endpoint with hard-coded diet, allergen, and
              confirmation guardrails.
            </p>
            <div className="mt-5 grid w-full max-w-lg grid-cols-1 gap-2 sm:grid-cols-2">
              {suggestions.map((s) => (
                <button
                  key={s.label}
                  onClick={() => onSend(s.prompt)}
                  className="rounded-xl border border-white/10 bg-[#0B0D12] p-3 text-left transition hover:border-orange-500/50 hover:bg-[#141925]"
                >
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-semibold text-white">{s.label}</span>
                    <span className="rounded bg-white/5 px-1.5 py-0.5 text-[9px] uppercase text-slate-400">
                      {s.tag}
                    </span>
                  </div>
                  <div className="mt-1 line-clamp-2 text-[11px] text-slate-400">&ldquo;{s.prompt}&rdquo;</div>
                </button>
              ))}
            </div>
          </div>
        ) : (
          messages.map((msg) =>
            msg.order_event ? (
              <div
                key={msg.id}
                className="mx-auto flex max-w-md items-center gap-3 rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-3.5 py-2.5 text-xs"
              >
                <Package className="h-4 w-4 shrink-0 text-emerald-400" />
                <div>
                  <span className="font-mono font-semibold text-emerald-300">{msg.order_event.order_id}</span>
                  <span className="mx-1.5 text-slate-500">·</span>
                  <span className="font-semibold text-white">{msg.order_event.status.replace(/_/g, ' ')}</span>
                  <div className="text-[11px] text-emerald-100/80">{msg.order_event.message}</div>
                </div>
              </div>
            ) : (
              <div
                key={msg.id}
                className={`flex gap-2.5 ${msg.role === 'user' ? 'justify-end' : 'justify-start'}`}
              >
                {msg.role === 'assistant' && (
                  <div className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-orange-500/20 text-orange-400">
                    <Bot className="h-4 w-4" />
                  </div>
                )}

                <div
                  className={`max-w-[85%] rounded-2xl px-4 py-3 ${
                    msg.role === 'user'
                      ? 'bg-gradient-to-br from-orange-500 to-amber-500 text-[13px] font-medium text-white shadow-lg shadow-orange-500/15'
                      : 'border border-white/10 bg-[#151925]'
                  }`}
                >
                  {msg.role === 'assistant' && <ToolCallTraceList calls={msg.tool_calls} />}
                  {msg.role === 'user' ? (
                    <p>{msg.content}</p>
                  ) : msg.content ? (
                    <SafeMarkdown text={msg.content} />
                  ) : (
                    <span className="inline-flex items-center gap-1 text-xs text-slate-400">
                      Thinking via MCP tools
                      <span className="h-1.5 w-1.5 rounded-full bg-orange-400 animate-pulse-dot" />
                    </span>
                  )}
                </div>

                {msg.role === 'user' && (
                  <div className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-white/10 text-slate-300">
                    <User className="h-4 w-4" />
                  </div>
                )}
              </div>
            )
          )
        )}
        <div ref={bottomRef} />
      </div>

      {/* Quick chips when conversation exists */}
      {messages.length > 0 && (
        <div className="flex gap-1.5 overflow-x-auto border-t border-white/5 px-4 py-2">
          {['make it two', 'swap for something less spicy', 'view cart', 'yes'].map((chip) => (
            <button
              key={chip}
              disabled={sending}
              onClick={() => onSend(chip)}
              className="shrink-0 rounded-full border border-white/10 bg-white/[0.03] px-3 py-1 text-[11px] text-slate-300 hover:border-orange-500/40 hover:text-white disabled:opacity-40"
            >
              {chip}
            </button>
          ))}
        </div>
      )}

      {/* Composer */}
      <form onSubmit={handleSubmit} className="flex items-center gap-2 border-t border-white/10 p-3">
        <button
          type="button"
          onClick={toggleVoiceInput}
          title={listening ? 'Stop listening' : 'Voice order (Web Speech API)'}
          className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border transition ${
            listening
              ? 'border-rose-500 bg-rose-500/20 text-rose-300 animate-pulse'
              : 'border-white/10 bg-[#0B0D12] text-slate-400 hover:text-white'
          }`}
        >
          {listening ? <MicOff className="h-4 w-4" /> : <Mic className="h-4 w-4" />}
        </button>

        <input
          value={input}
          onChange={(e) => setInput(e.target.value)}
          disabled={sending}
          placeholder='Try: "order something spicy under ₹300 in 30 mins, no peanuts"'
          className="flex-1 rounded-xl border border-white/10 bg-[#0B0D12] px-4 py-2.5 text-sm text-white placeholder-slate-500 outline-none focus:border-orange-500/60"
        />

        <button
          type="submit"
          disabled={sending || !input.trim()}
          className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-orange-500 to-amber-500 text-white shadow-lg shadow-orange-500/20 transition hover:brightness-110 disabled:opacity-40"
        >
          <Send className="h-4 w-4" />
        </button>
      </form>
    </div>
  );
}
