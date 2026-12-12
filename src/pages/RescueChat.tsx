import { useEffect, useRef, useState } from 'react';
import { Send, Sparkles, Bot, User, Trash2, Sparkle, Check, X, Wrench, AlertCircle } from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { useAuth } from '@/lib/auth';
import type { ChatMessage, ProposedAgentAction } from '@/lib/types';
import type { ProductRow } from '@/lib/useInventory';
import { Button, Card, Spinner, Alert, Badge } from '@/components/ui';
import { RISK_STYLES, getExpiryInfo } from '@/lib/intelligence';

const SUGGESTED_QUESTIONS_HH = [
  'What should I use first?',
  'How can I use this product before it expires?',
  'Give me recipes using my available ingredients.',
  'How can I reduce household wastage?',
];

const SUGGESTED_QUESTIONS_BIZ = [
  'What should I use first?',
  'What can I do with my surplus stock?',
  'Which products should I discount or promote?',
  'How can I reduce wastage in my store?',
];

export function RescueChat({ rows, focusProductId, onClearFocus }: {
  rows: ProductRow[];
  focusProductId: string | null;
  onClearFocus: () => void;
}) {
  const { session, profile } = useAuth();
  const isBusiness = profile?.account_type === 'business';
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [input, setInput] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [conversationId, setConversationId] = useState<string | null>(null);
  const bottomRef = useRef<HTMLDivElement>(null);
  const focusRow = focusProductId ? rows.find((r) => r.product.id === focusProductId) ?? null : null;

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages, busy]);

  // Load latest conversation once
  useEffect(() => {
    if (!session) return;
    (async () => {
      const { data } = await supabase
        .from('ai_conversations')
        .select('*')
        .order('updated_at', { ascending: false })
        .limit(1)
        .maybeSingle();
      if (data && Array.isArray(data.messages) && data.messages.length > 0) {
        setConversationId(data.id);
        setMessages(data.messages);
      }
    })();
  }, [session]);

  const saveConversation = async (msgs: ChatMessage[], productId: string | null): Promise<boolean> => {
    if (!session) return false;
    if (conversationId) {
      const { error: updErr } = await supabase
        .from('ai_conversations')
        .update({ messages: msgs, product_id: productId, updated_at: new Date().toISOString() })
        .eq('id', conversationId);
      if (updErr) {
        setError(`Could not save conversation: ${updErr.message}`);
        return false;
      }
      return true;
    } else {
      const { data, error: insErr } = await supabase
        .from('ai_conversations')
        .insert({ messages: msgs, product_id: productId })
        .select('id')
        .maybeSingle();
      if (insErr) {
        setError(`Could not save conversation: ${insErr.message}`);
        return false;
      }
      if (data) setConversationId(data.id);
      return true;
    }
  };

  const ask = async (question: string, productId: string | null) => {
    const q = question.trim();
    if (!q || busy || !session) return;
    setError('');
    setInput('');
    const userMsg: ChatMessage = { role: 'user', content: q, created_at: new Date().toISOString() };
    const next = [...messages, userMsg];
    setMessages(next);
    setBusy(true);
    try {
      const res = await fetch(`${import.meta.env.VITE_SUPABASE_URL}/functions/v1/rescue-assistant`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${session.access_token}`,
          'Content-Type': 'application/json',
          apikey: import.meta.env.VITE_SUPABASE_ANON_KEY,
        },
        body: JSON.stringify({
          question: q,
          productId,
          history: messages.slice(-8).map((m) => ({ role: m.role, content: m.content })),
        }),
      });
      const json = await res.json().catch(() => null) as {
        answer?: unknown;
        source?: ChatMessage['source'];
        toolTrace?: ChatMessage['toolTrace'];
        proposedActions?: ProposedAgentAction[];
        error?: string;
      } | null;
      if (!res.ok) throw new Error(json?.error || `Request failed (${res.status})`);
      if (!json || typeof json.answer !== 'string' || !json.answer.trim()) throw new Error('Unexpected empty response');
      const aiMsg: ChatMessage = {
        role: 'assistant',
        content: json.answer,
        source: json.source,
        toolTrace: Array.isArray(json.toolTrace) ? json.toolTrace : undefined,
        proposedActions: Array.isArray(json.proposedActions) ? json.proposedActions : undefined,
        created_at: new Date().toISOString(),
      };
      const withAi = [...next, aiMsg];
      setMessages(withAi);
      await saveConversation(withAi, productId);
    } catch (err) {
      setError(err instanceof Error && err.message ? err.message : 'Could not reach the assistant. Please check your connection and try again.');
    } finally {
      setBusy(false);
    }
  };

  const handleActionDecision = async (msgIdx: number, actionId: string, decision: 'approve' | 'reject') => {
    if (!session || busy) return;
    const msg = messages[msgIdx];
    const action = msg?.proposedActions?.find((a) => a.id === actionId);
    if (!action || action.status !== 'pending') return;

    if (decision === 'reject') {
      const updated = messages.map((m, i) =>
        i !== msgIdx
          ? m
          : {
              ...m,
              proposedActions: m.proposedActions?.map((a) =>
                a.id === actionId ? { ...a, status: 'rejected' as const, resultMessage: 'Rejected by user — no database changes made.' } : a,
              ),
            },
      );
      setMessages(updated);
      await saveConversation(updated, focusProductId);
      return;
    }

    setBusy(true);
    setError('');
    try {
      const res = await fetch(`${import.meta.env.VITE_SUPABASE_URL}/functions/v1/rescue-assistant`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${session.access_token}`,
          'Content-Type': 'application/json',
          apikey: import.meta.env.VITE_SUPABASE_ANON_KEY,
        },
        body: JSON.stringify({
          executeAction: { tool: action.tool, params: action.params },
        }),
      });
      const json = await res.json().catch(() => null) as { ok?: boolean; resultMessage?: string; error?: string } | null;
      const ok = res.ok && json?.ok === true;
      const updated = messages.map((m, i) =>
        i !== msgIdx
          ? m
          : {
              ...m,
              proposedActions: m.proposedActions?.map((a) =>
                a.id === actionId
                  ? {
                      ...a,
                      status: ok ? ('executed' as const) : ('failed' as const),
                      resultMessage: ok ? (json?.resultMessage || 'Action completed.') : undefined,
                      errorMessage: ok ? undefined : (json?.error || `Execution failed (${res.status})`),
                    }
                  : a,
              ),
            },
      );
      setMessages(updated);
      await saveConversation(updated, focusProductId);
    } catch (err) {
      const errMsg = err instanceof Error ? err.message : 'Action execution failed.';
      const updated = messages.map((m, i) =>
        i !== msgIdx
          ? m
          : {
              ...m,
              proposedActions: m.proposedActions?.map((a) =>
                a.id === actionId ? { ...a, status: 'failed' as const, errorMessage: errMsg } : a,
              ),
            },
      );
      setMessages(updated);
      await saveConversation(updated, focusProductId);
    } finally {
      setBusy(false);
    }
  };

  const clearChat = async () => {
    setMessages([]);
    setConversationId(null);
  };

  const suggestions = isBusiness ? SUGGESTED_QUESTIONS_BIZ : SUGGESTED_QUESTIONS_HH;

  return (
    <div className="max-w-3xl mx-auto space-y-4">
      <Card className="bg-gradient-to-br from-green-600 to-emerald-700 text-white border-0">
        <div className="flex items-start gap-3">
          <span className="w-10 h-10 rounded-xl bg-white/15 flex items-center justify-center shrink-0">
            <Sparkles size={20} />
          </span>
          <div>
            <h1 className="text-lg font-bold">Rescue My Stock</h1>
            <p className="text-sm text-green-100">Don't waste it. Discover what you can do with it.</p>
          </div>
        </div>
      </Card>

      {focusRow && (
        <Card className="border-green-200 bg-green-50/60">
          <div className="flex items-center justify-between gap-3 flex-wrap">
            <div className="flex items-center gap-3">
              <span className="w-9 h-9 rounded-xl bg-white flex items-center justify-center text-green-600 font-bold text-sm">
                {focusRow.product.name.slice(0, 2).toUpperCase()}
              </span>
              <div>
                <div className="text-sm font-semibold text-gray-900">Asking about: {focusRow.product.name}</div>
                <div className="text-xs text-gray-500">
                  {focusRow.totalRemaining} {focusRow.product.unit} in stock
                  {focusRow.nextExpiry && ` · expires ${focusRow.nextExpiry}`}
                </div>
              </div>
            </div>
            <Button variant="secondary" onClick={onClearFocus}>Clear context</Button>
          </div>
        </Card>
      )}

      <Card className="p-0 overflow-hidden">
        <div className="h-[440px] overflow-y-auto p-4 space-y-4 bg-[#fafcf9]">
          {messages.length === 0 && !busy && (
            <div className="text-center py-10">
              <Bot size={36} className="mx-auto text-gray-300" />
              <p className="mt-3 text-sm text-gray-500 max-w-sm mx-auto">
                Ask me anything about your inventory — what to use first, practical uses, recipes, storage, or business promotions.
                I can see your actual stock and expiry dates.
              </p>
            </div>
          )}
          {messages.map((m, i) => (
            <div key={i} className={`flex gap-3 ${m.role === 'user' ? 'justify-end' : ''}`}>
              {m.role === 'assistant' && (
                <span className="w-8 h-8 rounded-full bg-green-100 text-green-700 flex items-center justify-center shrink-0 mt-0.5">
                  <Bot size={16} />
                </span>
              )}
              <div
                className={`max-w-[80%] rounded-2xl px-4 py-2.5 text-sm whitespace-pre-wrap ${
                  m.role === 'user' ? 'bg-green-600 text-white rounded-br-md' : 'bg-white border border-gray-100 text-gray-800 rounded-bl-md shadow-sm'
                }`}
              >
                {m.role === 'assistant' && m.toolTrace && m.toolTrace.length > 0 && (
                  <div className="mb-2 pb-2 border-b border-gray-100 space-y-1">
                    <div className="text-[11px] font-semibold text-gray-500 flex items-center gap-1">
                      <Wrench size={11} /> Agent analysis
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      {m.toolTrace.map((t, ti) => (
                        <span
                          key={ti}
                          className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-medium border ${
                            t.status === 'ok'
                              ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                              : 'bg-red-50 text-red-700 border-red-200'
                          }`}
                          title={t.summary}
                        >
                          {t.tool}: {t.summary}
                        </span>
                      ))}
                    </div>
                  </div>
                )}
                {m.content}
                {m.role === 'assistant' && m.proposedActions && m.proposedActions.length > 0 && (
                  <div className="mt-3 space-y-2">
                    {m.proposedActions.map((act) => (
                      <div key={act.id} className="rounded-xl border border-gray-200 bg-gray-50 p-3 text-xs space-y-2">
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-semibold text-gray-900">{act.title}</span>
                          <Badge
                            className={
                              act.status === 'executed'
                                ? 'bg-green-100 text-green-700 border-green-200'
                                : act.status === 'rejected'
                                  ? 'bg-gray-100 text-gray-600 border-gray-200'
                                  : act.status === 'failed'
                                    ? 'bg-red-100 text-red-700 border-red-200'
                                    : 'bg-amber-100 text-amber-700 border-amber-200'
                            }
                          >
                            {act.status}
                          </Badge>
                        </div>
                        <p className="text-gray-600">{act.summary}</p>
                        {act.resultMessage && <p className="text-green-700 font-medium">{act.resultMessage}</p>}
                        {act.errorMessage && (
                          <p className="text-red-600 font-medium flex items-center gap-1">
                            <AlertCircle size={12} /> {act.errorMessage}
                          </p>
                        )}
                        {act.status === 'pending' && (
                          <div className="flex items-center gap-2 pt-1">
                            <Button
                              variant="primary"
                              disabled={busy}
                              className="!px-2.5 !py-1 !text-xs"
                              onClick={() => handleActionDecision(i, act.id, 'approve')}
                            >
                              <Check size={12} /> Approve
                            </Button>
                            <Button
                              variant="secondary"
                              disabled={busy}
                              className="!px-2.5 !py-1 !text-xs"
                              onClick={() => handleActionDecision(i, act.id, 'reject')}
                            >
                              <X size={12} /> Reject
                            </Button>
                          </div>
                        )}
                      </div>
                    ))}
                  </div>
                )}
                {m.role === 'assistant' && m.source === 'rules' && (
                  <span className="block mt-2 text-[11px] text-amber-600 flex items-center gap-1">
                    <Sparkle size={11} /> Rule-based response
                  </span>
                )}
              </div>
              {m.role === 'user' && (
                <span className="w-8 h-8 rounded-full bg-gray-200 text-gray-600 flex items-center justify-center shrink-0 mt-0.5">
                  <User size={16} />
                </span>
              )}
            </div>
          ))}
          {busy && (
            <div className="flex gap-3">
              <span className="w-8 h-8 rounded-full bg-green-100 text-green-700 flex items-center justify-center shrink-0">
                <Bot size={16} />
              </span>
              <div className="bg-white border border-gray-100 rounded-2xl rounded-bl-md px-4 py-3 shadow-sm">
                <Spinner className="text-green-600" />
              </div>
            </div>
          )}
          <div ref={bottomRef} />
        </div>

        {error && <div className="px-4 py-2"><Alert kind="error">{error}</Alert></div>}

        <div className="border-t border-gray-100 bg-white p-3">
          {messages.length === 0 && (
            <div className="flex flex-wrap gap-2 mb-3">
              {suggestions.map((s) => (
                <button
                  key={s}
                  onClick={() => ask(s, focusProductId)}
                  className="px-3 py-1.5 rounded-full text-xs font-medium bg-gray-100 text-gray-600 hover:bg-green-50 hover:text-green-700 transition"
                >
                  {s}
                </button>
              ))}
            </div>
          )}
          <form
            onSubmit={(e) => { e.preventDefault(); ask(input, focusProductId); }}
            className="flex items-center gap-2"
          >
            <input
              value={input}
              onChange={(e) => setInput(e.target.value)}
              placeholder={isBusiness ? 'Ask about stock, promotions, rotation…' : 'Ask about your products…'}
              className="flex-1 rounded-xl border border-gray-200 px-4 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-green-500 placeholder:text-gray-400"
            />
            <Button type="submit" disabled={busy || !input.trim()} className="!px-3">
              {busy ? <Spinner /> : <Send size={16} />}
            </Button>
            {messages.length > 0 && (
              <Button variant="ghost" onClick={clearChat} title="Clear conversation" className="!px-2.5">
                <Trash2 size={16} />
              </Button>
            )}
          </form>
        </div>
      </Card>

      {/* at-risk products quick ask */}
      {rows.filter((r) => r.risk && r.risk.level !== 'low' && r.totalRemaining > 0).length > 0 && (
        <Card>
          <h3 className="text-sm font-semibold text-gray-900 mb-3">Products needing attention — ask about one</h3>
          <div className="flex flex-wrap gap-2">
            {rows
              .filter((r) => r.risk && r.risk.level !== 'low' && r.totalRemaining > 0)
              .sort((a, b) => (b.risk?.score ?? 0) - (a.risk?.score ?? 0))
              .slice(0, 6)
              .map((r) => {
                const info = getExpiryInfo(r.nextExpiry ?? r.product.created_at);
                return (
                  <button
                    key={r.product.id}
                    onClick={() => { ask(`How can I use my ${r.product.name} (${r.totalRemaining} ${r.product.unit}) before it expires?`, r.product.id); }}
                    className="flex items-center gap-2 rounded-xl border border-gray-200 bg-white px-3 py-2 text-sm hover:border-green-300 hover:bg-green-50/50 transition"
                  >
                    <span className={`w-2 h-2 rounded-full ${RISK_STYLES[info.level].dot}`} />
                    <span className="font-medium text-gray-800">{r.product.name}</span>
                    <Badge className={RISK_STYLES[info.level].badge}>{r.risk?.level}</Badge>
                  </button>
                );
              })}
          </div>
        </Card>
      )}
    </div>
  );
}
