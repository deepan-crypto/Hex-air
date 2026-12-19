import { useEffect } from 'react';
import { AnimatePresence, motion } from 'motion/react';

export type ActionState = 'idle' | 'running' | 'done' | 'error';

export type StageVisualState = 'idle' | 'selected' | 'running' | 'done' | 'error';

export interface ToastNotice {
  id: string;
  tone: 'done' | 'error' | 'info';
  message: string;
}

interface ActionButtonProps {
  id?: string;
  state: ActionState;
  idleLabel: string;
  runningLabel: string;
  doneLabel?: string;
  errorLabel?: string;
  variant?: 'primary' | 'secondary';
  title?: string;
  disabled?: boolean;
  onClick: () => void;
  className?: string;
}

export function ActionButton({
  id,
  state,
  idleLabel,
  runningLabel,
  doneLabel = '✓ Completed',
  errorLabel = '✕ Failed',
  variant = 'secondary',
  title,
  disabled = false,
  onClick,
  className = '',
}: ActionButtonProps) {
  const isBusy = state === 'running';

  let stateClasses = '';
  let label = idleLabel;

  if (state === 'running') {
    stateClasses = 'bg-[#FDF5E6] border-2 border-[#B87A14] text-[#7A4E08]';
    label = runningLabel;
  } else if (state === 'done') {
    stateClasses = 'bg-[#EAF4EF] border-2 border-[#1F7A5A] text-[#14553E]';
    label = doneLabel;
  } else if (state === 'error') {
    stateClasses = 'bg-[#F9EDEE] border-2 border-[#8E2F3B] text-[#6B1F29]';
    label = errorLabel;
  } else if (variant === 'primary') {
    stateClasses =
      'bg-[#111315] border border-[#111315] text-[#FFFFFF] hover:opacity-90 hover:-translate-y-[1px] active:scale-[0.98]';
  } else {
    stateClasses =
      'bg-[#FFFFFF] border border-[#111315] text-[#111315] hover:bg-[#F0F1EE] hover:-translate-y-[1px] active:scale-[0.98]';
  }

  return (
    <button
      id={id}
      type="button"
      title={title}
      disabled={disabled || isBusy}
      onClick={onClick}
      className={`inline-flex items-center justify-center gap-sm px-md py-xs rounded-sm font-label text-label-xs transition-all duration-100 cursor-pointer disabled:cursor-not-allowed ${stateClasses} ${className}`}
    >
      {isBusy && (
        <svg
          className="w-3.5 h-3.5 animate-spin shrink-0"
          viewBox="0 0 24 24"
          fill="none"
          aria-hidden="true"
        >
          <circle cx="12" cy="12" r="9" stroke="currentColor" strokeOpacity="0.25" strokeWidth="3" />
          <path d="M21 12a9 9 0 0 0-9-9" stroke="currentColor" strokeWidth="3" strokeLinecap="square" />
        </svg>
      )}
      <span>{label}</span>
    </button>
  );
}

export function IndeterminateBar({ active }: { active: boolean }) {
  if (!active) return null;
  return (
    <div className="w-full h-[2px] bg-[#FDF5E6] overflow-hidden" role="progressbar" aria-label="In progress">
      <div className="h-full bg-[#B87A14] animate-indeterminate" />
    </div>
  );
}

interface StatusBannerProps {
  tone: 'idle' | 'running' | 'done' | 'error' | 'info';
  message: string | null;
  className?: string;
}

export function StatusBanner({ tone, message, className = '' }: StatusBannerProps) {
  if (!message) return null;

  const toneClasses =
    tone === 'running'
      ? 'bg-[#FDF5E6] border-[#B87A14] text-[#7A4E08]'
      : tone === 'done'
        ? 'bg-[#EAF4EF] border-[#1F7A5A] text-[#14553E]'
        : tone === 'error'
          ? 'bg-[#F9EDEE] border-[#8E2F3B] text-[#6B1F29]'
          : tone === 'info'
            ? 'bg-[#FFFFFF] border-2 border-[#111315] text-[#111315]'
            : 'bg-canvas border-outline text-ink-muted';

  return (
    <div
      role="status"
      className={`border px-md py-xs font-mono text-mono-sm tabular-nums ${toneClasses} ${className}`}
    >
      {message}
    </div>
  );
}

export function FloatingToastBar({
  notice,
  onClose,
}: {
  notice: ToastNotice | null;
  onClose: () => void;
}) {
  useEffect(() => {
    if (!notice) return;
    const timer = window.setTimeout(onClose, 5000);
    return () => window.clearTimeout(timer);
  }, [notice, onClose]);

  return (
    <AnimatePresence>
      {notice && (
        <motion.div
          key={notice.id}
          initial={{ opacity: 0, y: 12 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0, y: 12 }}
          transition={{ duration: 0.16 }}
          style={{ bottom: '16px', right: '16px', maxWidth: 'min(440px, calc(100vw - 32px))' }}
          className={`fixed z-50 border-2 px-md py-sm flex items-start justify-between gap-md font-mono text-mono-sm tabular-nums shadow-sm ${
            notice.tone === 'done'
              ? 'bg-[#EAF4EF] border-[#1F7A5A] text-[#14553E]'
              : notice.tone === 'error'
                ? 'bg-[#F9EDEE] border-[#8E2F3B] text-[#6B1F29]'
                : 'bg-[#FFFFFF] border-[#0F172A] text-[#0F172A]'
          }`}
        >
          <span className="min-w-0 break-words leading-snug">{notice.message}</span>
          <button
            type="button"
            aria-label="Close notification"
            onClick={onClose}
            className="px-xs shrink-0 font-bold hover:opacity-70 cursor-pointer"
          >
            ×
          </button>
        </motion.div>
      )}
    </AnimatePresence>
  );
}

export function stageBoxClasses(state: StageVisualState): string {
  switch (state) {
    case 'running':
      return 'bg-[#FDF5E6] border-2 border-[#B87A14] text-[#7A4E08]';
    case 'done':
      return 'bg-[#EAF4EF] border-2 border-[#1F7A5A] text-[#14553E]';
    case 'error':
      return 'bg-[#F9EDEE] border-2 border-[#8E2F3B] text-[#6B1F29]';
    case 'selected':
      return 'bg-[#FFFFFF] border-2 border-[#0F172A] text-[#0F172A]';
    default:
      return 'bg-[#FFFFFF] border border-[#CBD5E1] text-[#0F172A] hover:border-[#0F172A]';
  }
}
