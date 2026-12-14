import { Loader2 } from 'lucide-react';

const SIZE_CLASSES = {
  sm: 'h-4 w-4',
  md: 'h-6 w-6',
  lg: 'h-9 w-9',
};

export default function Loader({ size = 'md', label = '', fullHeight = false, className = '' }) {
  const sizeClass = SIZE_CLASSES[size] || SIZE_CLASSES.md;

  return (
    <div
      className={`flex flex-col items-center justify-center gap-2.5 text-slate-500 dark:text-slate-400 ${
        fullHeight ? 'min-h-60' : ''
      } ${className}`}
      role="status"
      aria-live="polite"
    >
      <Loader2 className={`${sizeClass} animate-spin text-teal-600 dark:text-teal-400`} />
      {label ? <span className="text-sm font-medium">{label}</span> : null}
    </div>
  );
}
