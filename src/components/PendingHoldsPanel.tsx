'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { Activity, ChevronDown, ChevronUp, Clock, ShieldCheck } from 'lucide-react';
import type { BloxchainTxRecordView } from '@/lib/bloxchain/operations';
import type { RiskWatchDecisionLog, RiskWatchRunResult } from '@/lib/bloxchain/risk-watch';
import { formatCountdown, formatRelative } from '@/lib/format';
import { Button, Card, ExtLink, Pill, cx, type Tone } from './ui/kit';

const COLLAPSED_ROWS = 2;
const WATCH_POLL_INTERVAL_MS = 15_000;

interface DecisionLogEntry extends RiskWatchDecisionLog {
  checkedAt: string;
}

const ACTION_TONE: Record<RiskWatchDecisionLog['action'], Tone> = {
  CANCELLED: 'down',
  APPROVED: 'up',
  READY_FOR_APPROVAL: 'hold',
  MONITORING: 'neutral',
};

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
  const [watching, setWatching] = useState(false);
  const [watchError, setWatchError] = useState<string | null>(null);
  const [lastCheckedAt, setLastCheckedAt] = useState<string | null>(null);
  const [tickerSource, setTickerSource] = useState<string | null>(null);
  const [decisionLog, setDecisionLog] = useState<DecisionLogEntry[]>([]);
  const [settledIds, setSettledIds] = useState<Record<string, boolean>>({});
  const inFlightRef = useRef(false);
  const onChangedRef = useRef(onChanged);
  onChangedRef.current = onChanged;

  useEffect(() => {
    const id = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, []);

  const pending = holds.filter((h) => h.statusName === 'PENDING' && !settledIds[h.txId]);
  const pendingCount = pending.length;

  const runWatch = useCallback(async () => {
    if (inFlightRef.current) return;
    inFlightRef.current = true;
    setWatching(true);
    setWatchError(null);
    try {
      const res = await fetch('/api/risk/watch', {
        method: 'POST',
        cache: 'no-store',
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Autonomous risk check failed');
      const result = data as RiskWatchRunResult;
      setLastCheckedAt(result.checkedAt);
      setTickerSource(result.tickerSource);

      if (result.decisions.length > 0) {
        const newlySettled: string[] = [];
        setDecisionLog((prev) => {
          const terminalHistory = prev.filter(
            (e) => e.action === 'CANCELLED' || e.action === 'APPROVED',
          );
          const fresh = result.decisions.map((d) => {
            if (d.action === 'CANCELLED' || d.action === 'APPROVED') {
              newlySettled.push(d.holdId);
            }
            return { ...d, checkedAt: result.checkedAt };
          });
          // Keep newest evaluation per hold + retain terminal receipts cleanly
          const freshKey = new Set(fresh.map((d) => `${d.holdId}:${d.action}`));
          const merged = [
            ...fresh,
            ...terminalHistory.filter((d) => !freshKey.has(`${d.holdId}:${d.action}`)),
          ];
          return merged.slice(0, 12);
        });

        if (newlySettled.length > 0) {
          setSettledIds((prev) => {
            const next = { ...prev };
            for (const id of newlySettled) next[id] = true;
            return next;
          });
          onChangedRef.current?.();
        }
      }
    } catch (err) {
      setWatchError(err instanceof Error ? err.message : 'Risk watch check failed');
    } finally {
      inFlightRef.current = false;
      setWatching(false);
    }
  }, []);

  // Auto-poll /api/risk/watch every 15s while pending holds exist
  useEffect(() => {
    if (pendingCount === 0) return;
    void runWatch();
    const id = window.setInterval(() => {
      void runWatch();
    }, WATCH_POLL_INTERVAL_MS);
    return () => window.clearInterval(id);
  }, [pendingCount, runWatch]);

  const countFor = (sym: string) =>
    sym === 'All' ? pending.length : pending.filter((h) => h.decodedTransfer?.tokenSymbol === sym).length;
  const visible = pending.filter((h) => filter === 'All' || h.decodedTransfer?.tokenSymbol === filter);
  const shown = expanded ? visible : visible.slice(0, COLLAPSED_ROWS);

  return (
    <Card className="p-6 sm:p-7">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="flex items-center gap-2 text-[17px] font-semibold tracking-[-0.015em] text-fg">
              <Clock className="h-4 w-4 text-hold-text" />
              Pending Timelock Holds ({pending.length})
            </h3>
            <Pill tone="accent" className="font-mono text-[11px]">
              RISK AGENT · Autonomous
            </Pill>
          </div>
          <div className="mt-2 flex flex-wrap items-center gap-2 text-[12.5px] text-fg-3">
            <Pill tone={pending.length > 0 ? 'up' : 'neutral'} dot pulse={pending.length > 0}>
              Autonomous Risk Agent: Active
            </Pill>
            <span className="font-mono">
              {pending.length > 0
                ? `${watching ? 'Scanning live tickers…' : 'Polling every 15s'}${tickerSource ? ` · ${tickerSource}` : ''}`
                : `Monitoring queued holds (${riskEnsName})`}
            </span>
          </div>
        </div>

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

      {watchError && <div className="mt-3 text-[13.5px] text-down-text">{watchError}</div>}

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
                <div className="inline-flex items-center gap-1.5 rounded-full bg-white/[0.04] px-3 py-1 font-mono text-[12px] text-fg-2 ring-1 ring-inset ring-white/10">
                  <ShieldCheck className="h-3.5 w-3.5 text-accent" />
                  Watched by {riskEnsName}
                </div>
              </li>
            );
          })}
        </ul>
      )}

      {/* Autonomous Risk Agent Live Decision Log */}
      <div className="mt-6 border-t border-white/[0.06] pt-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2 text-[13.5px] font-semibold text-fg">
            <Activity className="h-3.5 w-3.5 text-accent" />
            Live Risk Watcher Decision Log
          </div>
          {lastCheckedAt && (
            <span className="tnum font-mono text-[12px] text-fg-3">
              Checked {formatRelative(new Date(lastCheckedAt).getTime(), now)}
            </span>
          )}
        </div>

        {decisionLog.length === 0 ? (
          <p className="mt-2.5 text-[13px] text-fg-3">
            Deterministic rules active (crash &lt; -8%, volatility &gt; 12%, USDC &gt; 1% depeg, ≥ 3 hold velocity).
            Evaluates automatically when a hold is queued.
          </p>
        ) : (
          <ul className="mt-3 max-h-60 space-y-2 overflow-y-auto pr-1">
            {decisionLog.map((d, idx) => (
              <li
                key={`${d.holdId}-${d.action}-${idx}`}
                className="flex flex-wrap items-start justify-between gap-3 rounded-xl bg-white/[0.02] p-3 text-[13px] ring-1 ring-inset ring-white/[0.05]"
              >
                <div className="min-w-0 flex-1 space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <Pill tone={ACTION_TONE[d.action]}>{d.action}</Pill>
                    <span className="font-mono text-fg">txId #{d.holdId}</span>
                    <span className="font-mono text-fg-2">
                      {d.amount} {d.tokenSymbol}
                    </span>
                  </div>
                  <div className="text-[12.5px] leading-relaxed text-fg-2 [overflow-wrap:anywhere]">
                    {d.reason}
                  </div>
                  {d.error && <div className="text-[12px] text-down-text">Note: {d.error}</div>}
                </div>
                {d.explorerUrl && (
                  <ExtLink href={d.explorerUrl} className="shrink-0 text-[12.5px]">
                    Sepolia Etherscan
                  </ExtLink>
                )}
              </li>
            ))}
          </ul>
        )}
      </div>
    </Card>
  );
}
