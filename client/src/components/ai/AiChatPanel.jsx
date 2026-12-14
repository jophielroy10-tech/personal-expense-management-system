import { useCallback, useEffect, useRef, useState } from 'react';
import { Bot, MessageSquarePlus, Send, Sparkles, Trash2, User } from 'lucide-react';
import Button from '../common/Button';
import ErrorMessage from '../common/ErrorMessage';
import Loader from '../common/Loader';
import {
  deleteAiChatSession,
  getAiChatSessionHistory,
  getAiChatSessions,
  sendAiChatMessage,
} from '../../services/api';

const SUGGESTED_QUESTIONS = [
  'Where am I spending the most money?',
  'How much did I spend on food this month?',
  'Why are my expenses increasing?',
  'How much can I save this month?',
  'Am I exceeding my monthly budget?',
  'Compare this month with last month.',
  'Which category should I reduce?',
  'How can I achieve my savings target?',
  'Predict my expenses for next month.',
];

export default function AiChatPanel() {
  const [sessions, setSessions] = useState([]);
  const [activeSessionId, setActiveSessionId] = useState(null);
  const [messages, setMessages] = useState([]);
  const [input, setInput] = useState('');
  const [loadingSessions, setLoadingSessions] = useState(true);
  const [loadingMessages, setLoadingMessages] = useState(false);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState('');

  const bottomRef = useRef(null);

  const loadSessions = useCallback(async () => {
    setLoadingSessions(true);
    try {
      const res = await getAiChatSessions();
      const list = res.data || [];
      setSessions(list);
      if (list.length > 0 && !activeSessionId) {
        setActiveSessionId(list[0].id);
      }
    } catch {
      // Handled gracefully
    } finally {
      setLoadingSessions(false);
    }
  }, [activeSessionId]);

  useEffect(() => {
    loadSessions();
  }, [loadSessions]);

  useEffect(() => {
    if (!activeSessionId) {
      setMessages([]);
      return;
    }

    let active = true;
    async function loadHistory() {
      setLoadingMessages(true);
      setError('');
      try {
        const res = await getAiChatSessionHistory(activeSessionId);
        if (active) {
          setMessages(res.data?.messages || []);
        }
      } catch (err) {
        if (active) setError(err.message || 'Could not load chat history.');
      } finally {
        if (active) setLoadingMessages(false);
      }
    }

    loadHistory();
    return () => {
      active = false;
    };
  }, [activeSessionId]);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages, sending]);

  const handleStartNewChat = () => {
    setActiveSessionId(null);
    setMessages([]);
    setError('');
  };

  const handleDeleteSession = async (sessionId, event) => {
    event.stopPropagation();
    try {
      await deleteAiChatSession(sessionId);
      const remaining = sessions.filter((s) => s.id !== sessionId);
      setSessions(remaining);
      if (activeSessionId === sessionId) {
        setActiveSessionId(remaining[0]?.id || null);
      }
    } catch (err) {
      setError(err.message || 'Failed to delete session.');
    }
  };

  const handleSendMessage = async (questionText) => {
    const trimmed = (questionText ?? input).trim();
    if (!trimmed || sending) return;

    setError('');
    setInput('');
    setSending(true);

    const optimisticUserMsg = {
      id: `temp-${Date.now()}`,
      role: 'user',
      content: trimmed,
      createdAt: new Date().toISOString(),
    };
    setMessages((prev) => [...prev, optimisticUserMsg]);

    try {
      const res = await sendAiChatMessage({
        sessionId: activeSessionId,
        message: trimmed,
      });
      const payload = res.data;
      if (!activeSessionId && payload?.session?.id) {
        setActiveSessionId(payload.session.id);
        setSessions((prev) => [payload.session, ...prev]);
      }

      setMessages((prev) => [
        ...prev.filter((m) => m.id !== optimisticUserMsg.id),
        payload.userMessage,
        payload.assistantMessage,
      ]);
    } catch (err) {
      setMessages((prev) => prev.filter((m) => m.id !== optimisticUserMsg.id));
      setError(err.message || 'Unable to process your financial question.');
    } finally {
      setSending(false);
    }
  };

  const handleSubmit = (event) => {
    event.preventDefault();
    handleSendMessage();
  };

  return (
    <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
      <aside className="rounded-2xl border border-slate-200 bg-white p-4 shadow-xs lg:col-span-4 xl:col-span-3 dark:border-slate-800 dark:bg-slate-900">
        <div className="flex items-center justify-between gap-2">
          <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
            Conversations
          </h3>
          <Button size="sm" variant="outline" leftIcon={MessageSquarePlus} onClick={handleStartNewChat}>
            New
          </Button>
        </div>

        <div className="mt-3 space-y-1.5">
          {loadingSessions ? (
            <Loader size="sm" label="Loading..." className="py-4" />
          ) : sessions.length === 0 ? (
            <p className="py-4 text-xs text-slate-500 dark:text-slate-400">
              Ask a question to start your first saved financial chat session.
            </p>
          ) : (
            sessions.map((s) => (
              <div
                key={s.id}
                role="button"
                tabIndex={0}
                onClick={() => setActiveSessionId(s.id)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') setActiveSessionId(s.id);
                }}
                className={`flex cursor-pointer items-center justify-between gap-2 rounded-xl px-3 py-2 text-xs transition-colors ${
                  activeSessionId === s.id
                    ? 'bg-teal-50 font-semibold text-teal-700 dark:bg-teal-950/60 dark:text-teal-300'
                    : 'text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800'
                }`}
              >
                <span className="truncate">{s.title}</span>
                <button
                  type="button"
                  onClick={(e) => handleDeleteSession(s.id, e)}
                  aria-label={`Delete chat ${s.title}`}
                  className="rounded p-1 text-slate-400 hover:bg-rose-50 hover:text-rose-600 dark:hover:bg-rose-950/40"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              </div>
            ))
          )}
        </div>
      </aside>

      <section className="flex min-h-[520px] flex-col rounded-2xl border border-slate-200 bg-white shadow-xs lg:col-span-8 xl:col-span-9 dark:border-slate-800 dark:bg-slate-900">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 px-5 py-3.5 dark:border-slate-800">
          <div className="flex items-center gap-2.5">
            <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-teal-50 text-teal-600 dark:bg-teal-950/60 dark:text-teal-400">
              <Sparkles className="h-4.5 w-4.5" />
            </div>
            <div>
              <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                AI Financial Assistant
              </h3>
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                Answers strictly grounded in your SQLite records using predefined secure tools
              </p>
            </div>
          </div>
        </div>

        <div className="flex-1 space-y-4 overflow-y-auto p-5">
          {error ? <ErrorMessage message={error} /> : null}

          {loadingMessages ? (
            <Loader fullHeight label="Loading conversation..." />
          ) : messages.length === 0 ? (
            <div className="space-y-4 py-4">
              <div className="rounded-xl border border-slate-200 bg-slate-50 p-4 text-sm text-slate-600 dark:border-slate-800 dark:bg-slate-800/50 dark:text-slate-300">
                Ask anything about your income, category expenses, monthly comparisons, remaining budget,
                savings goals, or spending forecasts. Try one of the prompts below:
              </div>
              <div className="flex flex-wrap gap-2">
                {SUGGESTED_QUESTIONS.map((q) => (
                  <button
                    key={q}
                    type="button"
                    onClick={() => handleSendMessage(q)}
                    className="rounded-full border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 transition-colors hover:border-teal-400 hover:bg-teal-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-teal-950/40"
                  >
                    {q}
                  </button>
                ))}
              </div>
            </div>
          ) : (
            messages.map((msg) => {
              const isUser = msg.role === 'user';
              return (
                <div
                  key={msg.id}
                  className={`flex gap-3 ${isUser ? 'justify-end' : 'justify-start'}`}
                >
                  {!isUser ? (
                    <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-teal-100 text-teal-700 dark:bg-teal-950/80 dark:text-teal-300">
                      <Bot className="h-4 w-4" />
                    </div>
                  ) : null}

                  <div
                    className={`max-w-[85%] space-y-2.5 rounded-2xl px-4 py-3 text-sm ${
                      isUser
                        ? 'bg-teal-600 text-white dark:bg-teal-500 dark:text-slate-950'
                        : 'border border-slate-200 bg-slate-50 text-slate-800 dark:border-slate-800 dark:bg-slate-800/70 dark:text-slate-100'
                    }`}
                  >
                    <p className="whitespace-pre-wrap leading-relaxed">{msg.content}</p>

                    {!isUser && msg.supportingData?.metrics?.length > 0 ? (
                      <dl className="grid grid-cols-2 gap-2 rounded-xl border border-slate-200/80 bg-white p-2.5 text-xs sm:grid-cols-3 dark:border-slate-700 dark:bg-slate-900">
                        {msg.supportingData.metrics.map((metric) => (
                          <div key={metric.label}>
                            <dt className="text-[11px] text-slate-500 dark:text-slate-400">
                              {metric.label}
                            </dt>
                            <dd className="font-semibold text-slate-900 tabular-nums dark:text-slate-100">
                              {metric.value}
                            </dd>
                          </div>
                        ))}
                      </dl>
                    ) : null}

                    {!isUser && msg.supportingData?.items?.length > 0 ? (
                      <div className="space-y-1 rounded-xl border border-slate-200/80 bg-white p-2.5 text-xs dark:border-slate-700 dark:bg-slate-900">
                        {msg.supportingData.items.map((item, idx) => (
                          <div key={`${item.date}-${idx}`} className="flex justify-between gap-3">
                            <span className="truncate text-slate-600 dark:text-slate-300">
                              {item.date} • {item.description}
                            </span>
                            <span className="shrink-0 font-semibold tabular-nums">
                              {item.amount}
                            </span>
                          </div>
                        ))}
                      </div>
                    ) : null}

                    {!isUser && msg.providerMode ? (
                      <p className="text-[10px] uppercase tracking-wider text-slate-400 dark:text-slate-500">
                        Source: {msg.providerMode === 'local-fallback' ? 'Local Analytical Engine' : msg.providerMode}
                      </p>
                    ) : null}
                  </div>

                  {isUser ? (
                    <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-slate-200 text-slate-700 dark:bg-slate-800 dark:text-slate-200">
                      <User className="h-4 w-4" />
                    </div>
                  ) : null}
                </div>
              );
            })
          )}

          {sending ? (
            <div className="flex items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
              <Loader size="sm" />
              <span>Analyzing your SQLite records...</span>
            </div>
          ) : null}
          <div ref={bottomRef} />
        </div>

        <form
          onSubmit={handleSubmit}
          className="flex items-center gap-2 border-t border-slate-200 p-4 dark:border-slate-800"
        >
          <input
            type="text"
            value={input}
            onChange={(e) => setInput(e.target.value)}
            placeholder="Ask a question about your expenses, budgets, savings, or forecasts..."
            maxLength={1000}
            className="h-10 flex-1 rounded-xl border border-slate-300 bg-white px-3.5 text-sm text-slate-900 placeholder-slate-400 focus:border-teal-500 focus:outline-none focus:ring-2 focus:ring-teal-500/20 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
          />
          <Button type="submit" leftIcon={Send} loading={sending} disabled={!input.trim()}>
            Ask
          </Button>
        </form>
      </section>
    </div>
  );
}
