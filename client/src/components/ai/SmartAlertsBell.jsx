import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { Bell, Check, X } from 'lucide-react';
import { dismissAiAlert, getAiAlerts, markAiAlertRead, markAllAiAlertsRead } from '../../services/api';

const SEVERITY_DOT = {
  critical: 'bg-rose-500',
  warning: 'bg-amber-500',
  info: 'bg-sky-500',
  positive: 'bg-emerald-500',
};

export default function SmartAlertsBell({ refreshTick = 0 }) {
  const [open, setOpen] = useState(false);
  const [alerts, setAlerts] = useState([]);
  const [unreadCount, setUnreadCount] = useState(0);
  const containerRef = useRef(null);

  const loadAlerts = async () => {
    try {
      const res = await getAiAlerts(true);
      setAlerts(res.data?.alerts || []);
      setUnreadCount(res.data?.unreadCount || 0);
    } catch {
      // Keep navbar resilient if offline
    }
  };

  useEffect(() => {
    loadAlerts();
  }, [refreshTick]);

  useEffect(() => {
    const handleClickOutside = (event) => {
      if (containerRef.current && !containerRef.current.contains(event.target)) {
        setOpen(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  const handleMarkRead = async (id) => {
    try {
      await markAiAlertRead(id);
      setAlerts((prev) => prev.map((a) => (a.id === id ? { ...a, isRead: true } : a)));
      setUnreadCount((prev) => Math.max(0, prev - 1));
    } catch {
      // Ignore transient error
    }
  };

  const handleDismiss = async (id) => {
    try {
      await dismissAiAlert(id);
      setAlerts((prev) => {
        const target = prev.find((a) => a.id === id);
        if (target && !target.isRead) {
          setUnreadCount((c) => Math.max(0, c - 1));
        }
        return prev.filter((a) => a.id !== id);
      });
    } catch {
      // Ignore transient error
    }
  };

  const handleMarkAll = async () => {
    try {
      const res = await markAllAiAlertsRead();
      setAlerts(res.data?.alerts || []);
      setUnreadCount(0);
    } catch {
      // Ignore transient error
    }
  };

  return (
    <div ref={containerRef} className="relative">
      <button
        type="button"
        onClick={() => {
          setOpen((prev) => !prev);
          if (!open) loadAlerts();
        }}
        aria-label="Smart financial alerts"
        title="Smart financial alerts"
        className="relative inline-flex h-9 w-9 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-600 transition-colors hover:bg-slate-100 hover:text-slate-900 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300 dark:hover:bg-slate-700 dark:hover:text-white"
      >
        <Bell className="h-4.5 w-4.5" />
        {unreadCount > 0 ? (
          <span className="absolute -right-1 -top-1 flex h-4.5 min-w-4.5 items-center justify-center rounded-full bg-rose-600 px-1 text-[10px] font-bold text-white">
            {unreadCount > 9 ? '9+' : unreadCount}
          </span>
        ) : null}
      </button>

      {open ? (
        <div className="absolute right-0 z-50 mt-2 w-80 sm:w-96 rounded-2xl border border-slate-200 bg-white shadow-xl dark:border-slate-700 dark:bg-slate-900">
          <div className="flex items-center justify-between border-b border-slate-100 px-4 py-3 dark:border-slate-800">
            <div>
              <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                Smart Alerts
              </h3>
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                {unreadCount} unread notification(s)
              </p>
            </div>
            {unreadCount > 0 ? (
              <button
                type="button"
                onClick={handleMarkAll}
                className="text-xs font-semibold text-teal-600 hover:text-teal-700 dark:text-teal-400"
              >
                Mark all read
              </button>
            ) : null}
          </div>

          <div className="max-h-80 divide-y divide-slate-100 overflow-y-auto dark:divide-slate-800">
            {alerts.length === 0 ? (
              <p className="px-4 py-6 text-center text-xs text-slate-500 dark:text-slate-400">
                No active financial alerts right now.
              </p>
            ) : (
              alerts.slice(0, 8).map((alert) => (
                <div
                  key={alert.id}
                  className={`flex items-start justify-between gap-2.5 px-4 py-3 text-xs ${
                    alert.isRead ? 'opacity-70' : 'bg-teal-50/30 dark:bg-teal-950/20'
                  }`}
                >
                  <div className="flex min-w-0 items-start gap-2.5">
                    <span
                      className={`mt-1.5 h-2 w-2 shrink-0 rounded-full ${
                        SEVERITY_DOT[alert.severity] || SEVERITY_DOT.info
                      }`}
                    />
                    <div className="min-w-0">
                      <p className="font-semibold text-slate-900 dark:text-slate-100">
                        {alert.title}
                      </p>
                      <p className="mt-0.5 text-slate-600 dark:text-slate-300">{alert.message}</p>
                    </div>
                  </div>
                  <div className="flex shrink-0 items-center gap-1">
                    {!alert.isRead ? (
                      <button
                        type="button"
                        onClick={() => handleMarkRead(alert.id)}
                        title="Mark read"
                        aria-label="Mark alert read"
                        className="rounded p-1 text-slate-400 hover:bg-slate-100 hover:text-teal-600 dark:hover:bg-slate-800"
                      >
                        <Check className="h-3.5 w-3.5" />
                      </button>
                    ) : null}
                    <button
                      type="button"
                      onClick={() => handleDismiss(alert.id)}
                      title="Dismiss"
                      aria-label="Dismiss alert"
                      className="rounded p-1 text-slate-400 hover:bg-slate-100 hover:text-rose-600 dark:hover:bg-slate-800"
                    >
                      <X className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
              ))
            )}
          </div>

          <div className="border-t border-slate-100 px-4 py-2.5 text-center dark:border-slate-800">
            <Link
              to="/ai-advisor"
              onClick={() => setOpen(false)}
              className="text-xs font-semibold text-teal-600 hover:text-teal-700 dark:text-teal-400"
            >
              Open Full AI Financial Advisor →
            </Link>
          </div>
        </div>
      ) : null}
    </div>
  );
}
