import { AlertCircle, CheckCircle2, Info, X } from 'lucide-react';

export default function Toast({ toast, onDismiss }) {
  if (!toast?.message) {
    return null;
  }

  const variantStyles = {
    success:
      'border-emerald-200 bg-emerald-50 text-emerald-900 dark:border-emerald-900/70 dark:bg-emerald-950/90 dark:text-emerald-200',
    error:
      'border-rose-200 bg-rose-50 text-rose-900 dark:border-rose-900/70 dark:bg-rose-950/90 dark:text-rose-200',
    info:
      'border-sky-200 bg-sky-50 text-sky-900 dark:border-sky-900/70 dark:bg-sky-950/90 dark:text-sky-200',
  };

  const Icon =
    toast.type === 'error' ? AlertCircle : toast.type === 'info' ? Info : CheckCircle2;

  return (
    <div
      role="status"
      aria-live="polite"
      className={`fixed right-5 bottom-5 z-50 flex max-w-md items-start gap-2.5 rounded-xl border px-4 py-3 text-sm shadow-lg backdrop-blur-xs ${
        variantStyles[toast.type] || variantStyles.success
      }`}
    >
      <Icon className="mt-0.5 h-4.5 w-4.5 shrink-0" />
      <p className="flex-1 text-xs font-medium leading-relaxed">{toast.message}</p>
      <button
        type="button"
        onClick={onDismiss}
        aria-label="Close notification"
        className="rounded p-0.5 opacity-70 transition-opacity hover:opacity-100"
      >
        <X className="h-4 w-4" />
      </button>
    </div>
  );
}
