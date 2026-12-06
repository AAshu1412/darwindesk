'use client';

import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { AnimatePresence, motion } from 'motion/react';
import { CheckCircle2, ShieldAlert, X } from 'lucide-react';
import { ExtLink, Pill, cx } from './ui/kit';

export interface RiskToastItem {
  id: string;
  action: 'APPROVED' | 'CANCELLED';
  holdId: string;
  tokenSymbol: string;
  amount: string;
  reason: string;
  explorerUrl?: string;
  createdAtMs: number;
}

const AUTO_DISMISS_MS = 14_000;

function ToastCard({
  item,
  onDismiss,
}: {
  item: RiskToastItem;
  onDismiss: (id: string) => void;
}) {
  useEffect(() => {
    const id = window.setTimeout(() => onDismiss(item.id), AUTO_DISMISS_MS);
    return () => window.clearTimeout(id);
  }, [item.id, onDismiss]);

  const approved = item.action === 'APPROVED';

  return (
    <motion.div
      layout
      initial={{ opacity: 0, y: 18, scale: 0.96 }}
      animate={{ opacity: 1, y: 0, scale: 1 }}
      exit={{ opacity: 0, y: 10, scale: 0.96 }}
      transition={{ duration: 0.35, ease: [0.16, 1, 0.3, 1] }}
      role="status"
      aria-live="polite"
      className={cx(
        'pointer-events-auto w-full max-w-[24rem] rounded-2xl bg-surface/95 p-4 shadow-2xl ring-1 ring-inset backdrop-blur-xl',
        approved ? 'ring-up/35' : 'ring-down/35',
      )}
    >
      <div className="flex items-start justify-between gap-3">
        <div className="flex min-w-0 items-center gap-2">
          {approved ? (
            <CheckCircle2 className="h-4 w-4 shrink-0 text-up-text" />
          ) : (
            <ShieldAlert className="h-4 w-4 shrink-0 text-down-text" />
          )}
          <Pill tone={approved ? 'up' : 'down'}>
            {approved ? 'Risk Agent: Hold Settled (Approved)' : 'Risk Agent: Hold Auto-Cancelled'}
          </Pill>
        </div>
        <button
          type="button"
          onClick={() => onDismiss(item.id)}
          aria-label="Dismiss notification"
          className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-fg-3 transition-colors hover:bg-white/[0.08] hover:text-fg"
        >
          <X className="h-3.5 w-3.5" />
        </button>
      </div>

      <div className="mt-2.5 font-mono text-[13.5px] font-semibold text-fg">
        Hold #{item.holdId} · {item.amount} {item.tokenSymbol}
      </div>
      <p className="mt-1 text-[12.5px] leading-relaxed text-fg-2 [overflow-wrap:anywhere]">
        {item.reason}
      </p>

      {item.explorerUrl && (
        <div className="mt-2.5">
          <ExtLink href={item.explorerUrl} className="text-[12.5px]">
            View on Sepolia Etherscan
          </ExtLink>
        </div>
      )}
    </motion.div>
  );
}

export function RiskToastContainer({
  toasts,
  onDismiss,
}: {
  toasts: RiskToastItem[];
  onDismiss: (id: string) => void;
}) {
  const [mounted, setMounted] = useState(false);

  useEffect(() => {
    setMounted(true);
  }, []);

  if (!mounted || toasts.length === 0) return null;

  return createPortal(
    <div
      aria-label="Autonomous Risk Agent notifications"
      className="pointer-events-none fixed bottom-4 right-4 z-50 flex w-[calc(100vw-2rem)] max-w-[24rem] flex-col gap-2.5 sm:bottom-6 sm:right-6"
    >
      <AnimatePresence initial={false}>
        {toasts.map((item) => (
          <ToastCard key={item.id} item={item} onDismiss={onDismiss} />
        ))}
      </AnimatePresence>
    </div>,
    document.body,
  );
}
