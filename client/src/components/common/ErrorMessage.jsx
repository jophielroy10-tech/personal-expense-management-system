import { AlertCircle, RefreshCw } from 'lucide-react';
import Button from './Button';

export default function ErrorMessage({
  title = 'Something went wrong',
  message = 'Unable to load the requested data.',
  onRetry = null,
  className = '',
}) {
  return (
    <div
      role="alert"
      className={`flex flex-col items-start justify-between gap-4 rounded-2xl border border-rose-200 bg-rose-50/80 p-4 text-rose-900 sm:flex-row sm:items-center dark:border-rose-900/60 dark:bg-rose-950/40 dark:text-rose-200 ${className}`}
    >
      <div className="flex items-start gap-3">
        <AlertCircle className="mt-0.5 h-5 w-5 shrink-0 text-rose-600 dark:text-rose-400" />
        <div>
          <h3 className="text-sm font-semibold">{title}</h3>
          <p className="mt-0.5 text-sm text-rose-700 dark:text-rose-300">{message}</p>
        </div>
      </div>

      {onRetry ? (
        <Button variant="outline" size="sm" leftIcon={RefreshCw} onClick={onRetry}>
          Retry
        </Button>
      ) : null}
    </div>
  );
}
