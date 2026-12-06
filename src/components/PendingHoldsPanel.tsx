'use client';

import { useEffect, useState } from 'react';
import { ChevronDown, ChevronUp, Clock, XCircle } from 'lucide-react';
import type { BloxchainTxRecordView } from '@/lib/bloxchain/operations';
import { formatCountdown } from '@/lib/format';
import { Button, Card, ExtLink, Pill, cx } from './ui/kit';

const COLLAPSED_ROWS = 2;

export function PendingHoldsPanel({
  holds,
  vaultSymbols,
  riskEnsName,
  accountExplorerUrl,
  onChanged,
}: {
  /** Pending timelock records (any vault token). */
  holds: BloxchainTxRecordView[];
  vaultSymbols: string[];
  riskEnsName: string;
  accountExplorerUrl?: string;
  onChanged?: () => void;
}) {
  const [filter, setFilter] = useState<string>('All');
  const [expanded, setExpanded] = useState(false);
  const [now, setNow] = useState(() => Date.now());
  const [cancelling, setCancelling] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [cancelled, setCancelled] = useState<Record<string, string>>({});

  useEffect(() => {
    const id = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, []);

  const pending = holds.filter((h) => h.statusName === 'PENDING' && !cancelled[h.txId]);
  const countFor = (sym: string) =>
    sym === 'All' ? pending.length : pending.filter((h) => h.decodedTransfer?.tokenSymbol === sym).length;
  const visible = pending.filter((h) => filter === 'All' || h.decodedTransfer?.tokenSymbol === filter);
  const shown = expanded ? visible : visible.slice(0, COLLAPSED_ROWS);

  async function cancelHold(txId: string) {
    setCancelling(txId);
    setError(null);
    try {
      const res = await fetch('/api/bloxchain/cancel', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ txId }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Cancel failed');
      setCancelled((prev) => ({ ...prev, [txId]: data.explorerUrl }));
      onChanged?.();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Cancel failed');
    } finally {
      setCancelling(null);
    }
  }

  return (
    <Card className="p-6 sm:p-7">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h3 className="flex items-center gap-2 text-[17px] font-semibold tracking-[-0.015em] text-fg">
          <Clock className="h-4 w-4 text-hold-text" />
          Pending Timelock Holds ({pending.length})
        </h3>
        {visible.length > COLLAPSED_ROWS && (
          <Button
            size="sm"
            variant="ghost"
            onClick={() => setExpanded((v) => !v)}
            icon={expanded ? <ChevronUp className="h-3.5 w-3.5" /> : <ChevronDown className="h-3.5 w-3.5" />}
          >
            {expanded ? 'Collapse' : `Expand (${visible.length})`}
          </Button>
        )}
      </div>

      <div role="radiogroup" aria-label="Filter holds by token" className="mt-4 flex flex-wrap gap-1.5">
        {['All', ...vaultSymbols].map((sym) => (
          <button
            key={sym}
            type="button"
            role="radio"
            aria-checked={filter === sym}
            onClick={() => setFilter(sym)}
            className={cx(
              'rounded-full px-3 py-1 text-[13px] font-medium ring-1 ring-inset transition-colors',
              filter === sym ? 'bg-white/[0.1] text-fg ring-white/30' : 'text-fg-3 ring-white/10 hover:text-fg-2',
            )}
          >
            {sym} <span className="tnum text-fg-3">{countFor(sym)}</span>
          </button>
        ))}
      </div>

      {error && <div className="mt-3 text-[13.5px] text-down-text">{error}</div>}
      {Object.entries(cancelled).map(([txId, url]) => (
        <div key={txId} className="mt-3 text-[13.5px] text-up-text">
          Hold #{txId} cancelled by {riskEnsName}.{' '}
          {url && (
            <ExtLink href={url} className="text-[13.5px]">
              Etherscan
            </ExtLink>
          )}
        </div>
      ))}

      {shown.length === 0 ? (
        <div className="mt-5 rounded-2xl border border-dashed border-white/10 p-5 text-center text-[14px] text-fg-3">
          No pending holds{filter !== 'All' ? ` for ${filter}` : ''}. Run Scenario 2 (Oversized → Hold) to queue one.
        </div>
      ) : (
        <ul className={cx('mt-5 space-y-2.5', expanded && 'max-h-64 overflow-y-auto pr-1')}>
          {shown.map((h) => {
            const releaseMs = Number(h.releaseTime) * 1000;
            return (
              <li
                key={h.txId}
                className="flex flex-wrap items-center justify-between gap-3 rounded-2xl bg-white/[0.025] p-4 ring-1 ring-inset ring-white/[0.05]"
              >
                <div className="min-w-0 space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <Pill tone="hold">{h.decodedTransfer?.tokenSymbol ?? 'Unknown'}</Pill>
                    <span className="tnum text-[15px] font-semibold text-fg">
                      {h.decodedTransfer ? h.decodedTransfer.amount : '—'}
                    </span>
                    <span className="font-mono text-[13px] text-fg-3">txId #{h.txId}</span>
                  </div>
                  <div className="text-[13px] text-fg-3">
                    Requested by <span className="font-mono text-fg-2">{h.requesterEnsName}</span> · releases in{' '}
                    <span className="tnum font-mono text-hold-text">{formatCountdown(releaseMs, now)}</span>
                    {accountExplorerUrl && (
                      <>
                        {' · '}
                        <ExtLink href={accountExplorerUrl} className="text-[13px]">
                          Vault
                        </ExtLink>
                      </>
                    )}
                  </div>
                </div>
                <Button
                  size="sm"
                  variant="secondary"
                  onClick={() => void cancelHold(h.txId)}
                  disabled={cancelling !== null}
                  busy={cancelling === h.txId}
                  icon={<XCircle className="h-3.5 w-3.5" />}
                >
                  Cancel Hold ({riskEnsName})
                </Button>
              </li>
            );
          })}
        </ul>
      )}
    </Card>
  );
}
