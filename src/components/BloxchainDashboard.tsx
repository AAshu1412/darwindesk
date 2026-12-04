'use client';

import { useCallback, useEffect, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  AlertTriangle,
  Ban,
  CheckCircle2,
  Clock,
  KeyRound,
  RefreshCw,
  Send,
  ShieldAlert,
  ShieldCheck,
  TerminalSquare,
  XCircle,
} from 'lucide-react';
import type {
  AllowedTradeResult,
  BloxchainTreasuryState,
  CancelHoldResult,
  HoldRequestResult,
  RejectedActionProof,
  RejectionDemoMode,
} from '@/lib/bloxchain/operations';
import { sepoliaAddressUrl } from '@/lib/ens/addresses';
import { ActionCard } from './ui/ActionCard';
import {
  Button,
  Card,
  Code,
  CodeBlock,
  Disclosure,
  ExtLink,
  FieldLabel,
  HashChip,
  Notice,
  Pill,
  Reveal,
  SectionTitle,
  Skeleton,
  TextInput,
  TONE_TEXT,
  cx,
  type Tone,
} from './ui/kit';
import { formatDuration, formatNumber, toNumber } from './ui/format';
import { AnimatedNumber, HeroFigure, Meter, SegmentedBar, StatTile, type SegmentPart } from './ui/viz';

type ActionResultBanner =
  | { kind: 'allowed'; data: AllowedTradeResult }
  | { kind: 'rejected'; data: RejectedActionProof }
  | { kind: 'hold'; data: HoldRequestResult }
  | { kind: 'cancel'; data: CancelHoldResult };

const BANNER_STYLE: Record<ActionResultBanner['kind'], { tone: Tone; label: string }> = {
  allowed: { tone: 'up', label: 'Executed' },
  rejected: { tone: 'down', label: 'Reverted' },
  hold: { tone: 'hold', label: 'Held' },
  cancel: { tone: 'hold', label: 'Vetoed' },
};

function txStatusTone(status: string): Tone {
  if (status === 'COMPLETED') return 'up';
  if (status === 'PENDING') return 'hold';
  // A cancellation is the risk officer's veto working as designed — not a failure.
  if (status === 'CANCELLED') return 'neutral';
  return 'down';
}

function titleCase(s: string): string {
  return s.charAt(0) + s.slice(1).toLowerCase().replace(/_/g, ' ');
}

/** Wall clock that ticks every `intervalMs` (client only). */
function useNow(intervalMs: number): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const id = window.setInterval(() => setNow(Date.now()), intervalMs);
    return () => window.clearInterval(id);
  }, [intervalMs]);
  return now;
}

const AMOUNT_HINT = 'font-mono text-[13.5px] text-fg-3';

export function BloxchainDashboard() {
  const [state, setState] = useState<BloxchainTreasuryState | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [amountUsdc, setAmountUsdc] = useState('5');
  const [holdAmountUsdc, setHoldAmountUsdc] = useState('10');
  const [banner, setBanner] = useState<ActionResultBanner | null>(null);

  const loadState = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch('/api/bloxchain/state', { cache: 'no-store' });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to load Bloxchain state');
      setState(data as BloxchainTreasuryState);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load Sepolia Bloxchain state');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadState();
  }, [loadState]);

  async function runAllowedTrade() {
    setBusyAction('allowed');
    setError(null);
    try {
      const res = await fetch('/api/bloxchain/allowed', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ amountUsdc }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Allowed trade failed');
      setBanner({ kind: 'allowed', data: data as AllowedTradeResult });
      await loadState();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Allowed trade execution failed');
    } finally {
      setBusyAction(null);
    }
  }

  async function runRejectProof(mode: RejectionDemoMode) {
    setBusyAction(`reject:${mode}`);
    setError(null);
    try {
      const res = await fetch('/api/bloxchain/reject', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ mode, amountUsdc: '25', broadcast: true }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Rejection proof failed');
      setBanner({ kind: 'rejected', data: data as RejectedActionProof });
      await loadState();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Rejection proof failed');
    } finally {
      setBusyAction(null);
    }
  }

  async function runHoldSubmit() {
    setBusyAction('hold');
    setError(null);
    try {
      const res = await fetch('/api/bloxchain/hold', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ amountUsdc: holdAmountUsdc }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Timelock hold failed');
      setBanner({ kind: 'hold', data: data as HoldRequestResult });
      await loadState();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Timelock hold failed');
    } finally {
      setBusyAction(null);
    }
  }

  async function runCancelHold(txId: string) {
    setBusyAction(`cancel:${txId}`);
    setError(null);
    try {
      const res = await fetch('/api/bloxchain/cancel', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ txId }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Cancel hold failed');
      setBanner({ kind: 'cancel', data: data as CancelHoldResult });
      await loadState();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Cancel hold failed');
    } finally {
      setBusyAction(null);
    }
  }

  const now = useNow(1000);
  const periodSec = toNumber(state?.timeLockPeriodSec);
  const ledgerParts: SegmentPart[] = (() => {
    if (!state) return [];
    const counts = new Map<string, number>();
    for (const tx of state.recentTransactions) counts.set(tx.statusName, (counts.get(tx.statusName) ?? 0) + 1);
    const order = (s: string) => (s === 'COMPLETED' ? 0 : s === 'PENDING' ? 1 : s === 'CANCELLED' ? 2 : 3);
    return [...counts.entries()]
      .sort((a, b) => order(a[0]) - order(b[0]))
      .slice(0, 6)
      .map(([status, value]) => ({ key: status, label: titleCase(status), value, tone: txStatusTone(status) }));
  })();

  return (
    <div className="space-y-12">
      <SectionTitle
        size="lg"
        eyebrow="Phase 2 · Bloxchain Protocol (BasicAccount · RuntimeRBAC · GuardController) · Sepolia"
        title="Treasury Guardrails"
        description={
          <>
            Shared institutional treasury inside an official Bloxchain <Code>BasicAccount</Code> clone
            enforcing EIP-712 risk-officer cosigning, broadcaster relay, target allowlists, and a 24h
            timelock review queue.
          </>
        }
        actions={
          <Button
            onClick={() => void loadState()}
            disabled={loading || busyAction !== null}
            busy={loading}
            icon={<RefreshCw className="h-4 w-4" />}
          >
            {loading ? 'Syncing Bloxchain…' : 'Refresh treasury'}
          </Button>
        }
      />

      {/* First-load skeleton */}
      {loading && !state && (
        <Card className="p-9" spotlight={false}>
          <div aria-hidden className="grid gap-10 lg:grid-cols-[1.4fr_1fr_1fr]">
            <div className="space-y-4">
              <Skeleton className="h-4 w-36" />
              <Skeleton className="h-16 w-64" />
            </div>
            <div className="space-y-4">
              <Skeleton className="h-4 w-28" />
              <Skeleton className="h-9 w-40" />
            </div>
            <div className="space-y-4">
              <Skeleton className="h-4 w-28" />
              <Skeleton className="h-9 w-32" />
            </div>
          </div>
        </Card>
      )}

      {/* Treasury KPI band */}
      {state && state.configured && (
        <Reveal>
          <Card className="p-6 sm:p-9">
            <div className="grid gap-10 lg:grid-cols-[1.4fr_1fr_1fr]">
              <HeroFigure
                label="Treasury balance · Sepolia"
                value={
                  <AnimatedNumber
                    value={toNumber(state.mockUsdcBalance)}
                    format={(n) => formatNumber(n, 2)}
                  />
                }
                unit="MockUSDC"
                caption={
                  <span className="flex flex-wrap items-center gap-2">
                    {state.accountAddress && (
                      <HashChip
                        label="BasicAccount"
                        value={state.accountAddress}
                        href={state.accountExplorerUrl ?? null}
                        head={8}
                        tail={6}
                      />
                    )}
                    <span>EngineBlox v{state.protocolVersion || '1.1.0'}</span>
                  </span>
                }
              />
              <StatTile
                label="Gas reserve"
                value={
                  <AnimatedNumber
                    value={toNumber(state.sepoliaEthBalance)}
                    format={(n) => n.toFixed(4)}
                  />
                }
                unit="ETH"
                footer="Sepolia ETH held by the treasury account"
              />
              <StatTile
                icon={<Clock className="h-3.5 w-3.5" />}
                label="Timelock review window"
                value={formatDuration(periodSec)}
                footer={`${state.timeLockPeriodSec}s (24h min) · queued holds require time-delay or veto`}
              />
            </div>

            <div className="mt-9 flex flex-wrap items-center gap-x-8 gap-y-3 border-t border-white/[0.06] pt-6 text-[14.5px] text-fg-2">
              <span className="flex items-center gap-2">
                Guardrail flow
                {state.readiness?.open ? (
                  <Pill tone="up" dot>
                    <CheckCircle2 className="h-3 w-3" /> Open &amp; enforced
                  </Pill>
                ) : (
                  <Pill tone="hold" dot>
                    <AlertTriangle className="h-3 w-3" /> Needs policy config
                  </Pill>
                )}
              </span>
              <span>
                <span className="tnum text-[16px] font-semibold text-fg">{state.whitelistedTargets.length}</span>{' '}
                target(s) allowlisted
              </span>
              <span>
                <span className="tnum text-[16px] font-semibold text-fg">{state.pendingTransactions.length}</span>{' '}
                held for review
              </span>
              <span>
                <span className="tnum text-[16px] font-semibold text-fg">{state.recentTransactions.length}</span>{' '}
                recent records
              </span>
            </div>
          </Card>
        </Reveal>
      )}

      {error && (
        <Notice tone="down" icon={<ShieldAlert className="h-4 w-4" />} title="Bloxchain operation error">
          {error}
        </Notice>
      )}

      {/* Not Deployed Instructions */}
      {state && !state.configured && (
        <Notice tone="hold" icon={<TerminalSquare className="h-4 w-4" />} title="Bloxchain treasury not deployed yet">
          {state.setupReason}
          <CodeBlock>
            {`pnpm blox:deploy\n# Add BLOXCHAIN_ACCOUNT_ADDRESS=... to .env.local\npnpm blox:configure\npnpm blox:verify`}
          </CodeBlock>
        </Notice>
      )}

      {/* Live Execution Proof Banner */}
      <AnimatePresence mode="popLayout">
        {banner && (
          <motion.div
            key={`${banner.kind}-${'txId' in banner.data ? banner.data.txId : ''}-${'explorerUrl' in banner.data ? banner.data.explorerUrl : ''}`}
            initial={{ opacity: 0, y: 16, scale: 0.98 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: -8 }}
            transition={{ duration: 0.55, ease: [0.16, 1, 0.3, 1] }}
          >
            <Card className="p-6" aria-live="polite">
              <div className="flex flex-col gap-5 sm:flex-row sm:items-center">
                <div
                  className={cx(
                    'inline-flex shrink-0 items-center gap-2 text-[26px] font-semibold tracking-[-0.03em]',
                    TONE_TEXT[BANNER_STYLE[banner.kind].tone],
                  )}
                >
                  {banner.kind === 'allowed' && <CheckCircle2 className="h-6 w-6" />}
                  {banner.kind === 'rejected' && <Ban className="h-6 w-6" />}
                  {banner.kind === 'hold' && <Clock className="h-6 w-6" />}
                  {banner.kind === 'cancel' && <XCircle className="h-6 w-6" />}
                  {BANNER_STYLE[banner.kind].label}
                </div>
                <div className="min-w-0 flex-1 sm:border-l sm:border-white/[0.07] sm:pl-5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="text-[15.5px] font-medium text-fg">
                      {banner.kind === 'allowed' && 'Allowed Consensus Trade Executed via EIP-712 Meta-Tx'}
                      {banner.kind === 'rejected' && <>Guardrail Blocked Attack ({banner.data.errorName})</>}
                      {banner.kind === 'hold' && <>Sensitive Trade Queued in 24h Timelock (txId #{banner.data.txId})</>}
                      {banner.kind === 'cancel' && (
                        <>
                          Held Trade #{banner.data.txId} Cancelled by {banner.data.cancelledByEnsName}
                        </>
                      )}
                    </div>
                    {'explorerUrl' in banner.data && banner.data.explorerUrl && (
                      <ExtLink href={banner.data.explorerUrl}>Sepolia Etherscan</ExtLink>
                    )}
                  </div>
                  {banner.kind === 'allowed' && (
                    <p className="mt-2 [overflow-wrap:anywhere] font-mono text-[13.5px] leading-relaxed text-fg-2">
                      Signer: {banner.data.signerEnsName} → Broadcaster: {banner.data.broadcasterEnsName} | Sent{' '}
                      {banner.data.amountUsdc} MockUSDC | Treasury: {banner.data.treasuryBalanceBefore} →{' '}
                      {banner.data.treasuryBalanceAfter} MockUSDC
                    </p>
                  )}
                  {banner.kind === 'rejected' && (
                    <p className="mt-2 [overflow-wrap:anywhere] font-mono text-[13.5px] leading-relaxed text-fg-2">
                      Caller: {banner.data.callerEnsName} → Target: {banner.data.targetLabel} | Receipt:{' '}
                      {banner.data.onChainReceiptStatus ?? 'simulated'} | {banner.data.explanation}
                    </p>
                  )}
                  {banner.kind === 'hold' && (
                    <p className="mt-2 [overflow-wrap:anywhere] font-mono text-[13.5px] leading-relaxed text-fg-2">
                      Requester: {banner.data.requesterEnsName} | Amount: {banner.data.amountUsdc} MockUSDC | Release
                      Time: {banner.data.releaseAtIso}
                    </p>
                  )}
                </div>
              </div>
            </Card>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Interactive Guardrail Console */}
      {state && state.configured && (
        <section className="space-y-6">
          <SectionTitle
            eyebrow="GuardController · live Sepolia"
            title="Guardrail console"
            description="Each action broadcasts a real transaction. The policy decides the outcome — not the UI."
          />
          <div className="grid gap-5 lg:grid-cols-3">
            {/* Card 1: Allowed Meta-Tx Execution */}
            <ActionCard
              index={0}
              step="01"
              tone="up"
              icon={<ShieldCheck className="h-[18px] w-[18px]" />}
              title="Allowed consensus trade"
              outcome="Expected: executes via EIP-712 meta-tx"
              description={
                <>
                  <Code>{state.actors.risk.ensName}</Code> signs raw EIP-712 approval;{' '}
                  <Code>{state.actors.momentum.ensName}</Code> broadcasts{' '}
                  <Code>requestAndApproveExecution</Code> on whitelisted MockUSDC.
                </>
              }
            >
              <div>
                <FieldLabel htmlFor="blox-allowed-amount">Amount</FieldLabel>
                <div className="relative">
                  <TextInput
                    id="blox-allowed-amount"
                    type="text"
                    inputMode="decimal"
                    value={amountUsdc}
                    onChange={(e) => setAmountUsdc(e.target.value)}
                    aria-label="Allowed trade MockUSDC amount"
                    className="tnum pr-24 text-[16px] font-medium"
                  />
                  <span className={cx('absolute right-3.5 top-1/2 -translate-y-1/2', AMOUNT_HINT)}>MockUSDC</span>
                </div>
              </div>
              <Button
                variant="up"
                className="w-full"
                onClick={() => void runAllowedTrade()}
                disabled={busyAction !== null || !state.readiness?.open}
                busy={busyAction === 'allowed'}
                icon={<Send className="h-4 w-4" />}
              >
                {busyAction === 'allowed' ? 'Signing & Broadcasting…' : 'Execute allowed consensus trade'}
              </Button>
            </ActionCard>

            {/* Card 2: Rejected Attacks */}
            <ActionCard
              index={1}
              step="02"
              tone="down"
              icon={<Ban className="h-[18px] w-[18px]" />}
              title="Rogue action proofs"
              outcome="Expected: reverted on-chain"
              description={
                <>
                  Broadcast real Sepolia transactions proving <Code>GuardController</Code> blocks
                  non-whitelisted contracts (<Code>TargetNotWhitelisted</Code>) and rogue callers (
                  <Code>NoPermission</Code>).
                </>
              }
            >
              <Button
                variant="down"
                className="w-full"
                onClick={() => void runRejectProof('rogue-target')}
                disabled={busyAction !== null}
                busy={busyAction === 'reject:rogue-target'}
                icon={<ShieldAlert className="h-4 w-4" />}
              >
                {busyAction === 'reject:rogue-target' ? 'Broadcasting Rogue Target…' : 'Trigger rogue target (MockDAI)'}
              </Button>
              <Button
                variant="secondary"
                className="w-full"
                onClick={() => void runRejectProof('unauthorized-caller')}
                disabled={busyAction !== null}
                busy={busyAction === 'reject:unauthorized-caller'}
                icon={<KeyRound className="h-4 w-4" />}
              >
                <span className="min-w-0 break-words">
                  {busyAction === 'reject:unauthorized-caller'
                    ? 'Broadcasting Unauthorized…'
                    : `Trigger unauthorized (${state.actors.contrarian.ensName})`}
                </span>
              </Button>
            </ActionCard>

            {/* Card 3: Timelock Hold */}
            <ActionCard
              index={2}
              step="03"
              tone="hold"
              icon={<Clock className="h-[18px] w-[18px]" />}
              title="Review-before-settle hold"
              outcome="Expected: queued for 24h review"
              description={
                <>
                  <Code>{state.actors.macro.ensName}</Code> submits a trade into <Code>executeWithTimeLock</Code>,
                  holding funds for 86,400s until risk approval or cancellation.
                </>
              }
            >
              <div>
                <FieldLabel htmlFor="blox-hold-amount">Amount</FieldLabel>
                <div className="relative">
                  <TextInput
                    id="blox-hold-amount"
                    type="text"
                    inputMode="decimal"
                    value={holdAmountUsdc}
                    onChange={(e) => setHoldAmountUsdc(e.target.value)}
                    aria-label="Timelock hold MockUSDC amount"
                    className="tnum pr-24 text-[16px] font-medium"
                  />
                  <span className={cx('absolute right-3.5 top-1/2 -translate-y-1/2', AMOUNT_HINT)}>MockUSDC</span>
                </div>
              </div>
              <Button
                variant="hold"
                className="w-full"
                onClick={() => void runHoldSubmit()}
                disabled={busyAction !== null || !state.readiness?.open}
                busy={busyAction === 'hold'}
                icon={<Clock className="h-4 w-4" />}
              >
                {busyAction === 'hold' ? 'Submitting Timelock Hold…' : 'Submit sensitive trade for review'}
              </Button>
            </ActionCard>
          </div>
        </section>
      )}

      {/* Timelock queue + ledger */}
      {state && state.configured && (
        <div className="grid gap-5 lg:grid-cols-[1.45fr_1fr]">
          <Reveal>
            <Card className="h-full p-6 sm:p-7">
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <h3 className="text-[17px] font-semibold tracking-[-0.015em] text-fg">
                  Timelock review queue{' '}
                  <span className="tnum text-fg-3">({state.pendingTransactions.length})</span>
                </h3>
                <span className="text-[13.5px] text-fg-3">
                  Risk officer ({state.actors.risk.ensName}) holds veto power
                </span>
              </div>

              {state.pendingTransactions.length === 0 ? (
                <div className="mt-8 flex flex-col items-center py-8 text-center">
                  <span className="inline-flex h-12 w-12 items-center justify-center rounded-full bg-white/[0.04] ring-1 ring-inset ring-white/[0.08]">
                    <Clock className="h-5 w-5 text-fg-3" />
                  </span>
                  <p className="mt-4 max-w-sm text-[14.5px] leading-relaxed text-fg-2">
                    No trades currently held in timelock. Submit a sensitive trade above to inspect a live{' '}
                    <Code>TxStatus.PENDING</Code> record.
                  </p>
                </div>
              ) : (
                <ul className="mt-5 space-y-3">
                  {state.pendingTransactions.map((tx) => {
                    const releaseMs = Date.parse(tx.releaseAtIso);
                    const remainingSec = Math.max(0, (releaseMs - now) / 1000);
                    const elapsed = periodSec > 0 ? Math.min(periodSec, Math.max(0, periodSec - remainingSec)) : 0;
                    return (
                      <motion.li
                        key={tx.txId}
                        layout
                        initial={{ opacity: 0, y: 10 }}
                        animate={{ opacity: 1, y: 0 }}
                        className="rounded-2xl bg-white/[0.025] p-4 ring-1 ring-inset ring-white/[0.05]"
                      >
                        <div className="flex flex-wrap items-start justify-between gap-4">
                          <div className="min-w-0">
                            <div className="flex flex-wrap items-center gap-2">
                              <span className="tnum font-mono text-[14.5px] text-fg-2">txId #{tx.txId}</span>
                              <Pill tone="hold" dot pulse>
                                {tx.statusName}
                              </Pill>
                            </div>
                            {tx.decodedTransfer && (
                              <div className="mt-2 text-[26px] font-semibold leading-none tracking-[-0.03em] text-fg">
                                {tx.decodedTransfer.amountUsdc}{' '}
                                <span className="text-[14.5px] font-medium tracking-normal text-fg-2">MockUSDC</span>
                              </div>
                            )}
                            <div className="mt-2 text-[13.5px] text-fg-3">Requester: {tx.requesterEnsName}</div>
                          </div>
                          <div className="text-right">
                            <div className="text-[13px] text-fg-3">Releases in</div>
                            <div className="tnum mt-1 text-[20px] font-semibold tracking-[-0.02em] text-hold-text">
                              {remainingSec > 0 ? formatDuration(remainingSec) : 'Ready'}
                            </div>
                            <div className="tnum mt-0.5 text-[12.5px] text-fg-3" title={tx.releaseAtIso}>
                              {new Date(releaseMs).toLocaleString()}
                            </div>
                          </div>
                        </div>
                        {periodSec > 0 && (
                          <Meter
                            value={elapsed}
                            max={periodSec}
                            tone="hold"
                            className="mt-4"
                            label="Share of the review window elapsed"
                          />
                        )}
                        <div className="mt-4 flex justify-end">
                          <Button
                            variant="down"
                            size="sm"
                            onClick={() => void runCancelHold(tx.txId)}
                            disabled={busyAction !== null}
                            busy={busyAction === `cancel:${tx.txId}`}
                            icon={<XCircle className="h-3.5 w-3.5" />}
                          >
                            {busyAction === `cancel:${tx.txId}` ? 'Cancelling…' : 'Cancel held trade (risk veto)'}
                          </Button>
                        </div>
                      </motion.li>
                    );
                  })}
                </ul>
              )}
            </Card>
          </Reveal>

          <Reveal delay={0.08}>
            <Card className="h-full p-6 sm:p-7">
              <h3 className="text-[17px] font-semibold tracking-[-0.015em] text-fg">
                TxRecord ledger <span className="tnum text-fg-3">({state.recentTransactions.length})</span>
              </h3>
              <p className="mt-1 text-[14px] text-fg-3">Outcome of recent treasury records</p>
              <SegmentedBar parts={ledgerParts} className="mt-5" />
              {state.recentTransactions.length === 0 ? (
                <p className="mt-6 text-[14.5px] text-fg-3">No executed/queued records yet.</p>
              ) : (
                <table className="mt-6 w-full text-[14px]">
                  <caption className="sr-only">Recent treasury transaction records</caption>
                  <thead>
                    <tr className="text-left text-[13px] text-fg-3">
                      <th className="pb-2 font-medium">Tx</th>
                      <th className="pb-2 font-medium">Requester</th>
                      <th className="pb-2 text-right font-medium">Status</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-white/[0.05]">
                    {state.recentTransactions.slice(0, 6).map((tx) => (
                      <tr key={`hist-${tx.txId}`} className="transition-colors hover:bg-white/[0.02]">
                        <td className="tnum py-2.5 font-mono text-fg-2">#{tx.txId}</td>
                        <td className="max-w-0 truncate py-2.5 text-fg">{tx.requesterEnsName}</td>
                        <td className="py-2.5 text-right">
                          <Pill tone={txStatusTone(tx.statusName)}>{titleCase(tx.statusName)}</Pill>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </Card>
          </Reveal>
        </div>
      )}

      {/* Roles + allowlist */}
      {state && state.configured && (
        <div className="grid gap-5 lg:grid-cols-[1.45fr_1fr]">
          <Reveal>
            <Card className="h-full p-6 sm:p-7">
              <h3 className="text-[17px] font-semibold tracking-[-0.015em] text-fg">
                RuntimeRBAC role &amp; ENSv2 identity matrix
              </h3>
              <p className="mt-1 text-[14px] text-fg-3">Who can do what — expand a role for its function selectors</p>
              <ul className="mt-5 divide-y divide-white/[0.05]">
                {state.roles.map((role) => (
                  <li key={role.roleHash} className="py-3.5">
                    <div className="flex flex-wrap items-center justify-between gap-3">
                      <div className="flex min-w-0 items-center gap-2">
                        <span className="font-mono text-[14.5px] font-medium text-fg">{role.roleName}</span>
                        {role.isProtected && <Pill tone="outline">Protected</Pill>}
                      </div>
                      <span className="tnum text-[13.5px] text-fg-3">
                        {role.permissions.length} permission{role.permissions.length === 1 ? '' : 's'}
                      </span>
                    </div>
                    <div className="mt-1 text-[14px] text-up-text">
                      {role.members.map((m) => m.ensName).join(', ') || <span className="text-fg-3">No members</span>}
                    </div>
                    {role.permissions.length > 0 && (
                      <Disclosure label="Function selectors" className="mt-1">
                        <ul className="space-y-1.5 pb-1">
                          {role.permissions.map((perm) => (
                            <li
                              key={`${role.roleHash}-${perm.functionSelector}`}
                              className="grid grid-cols-[6.5rem_minmax(0,1fr)] gap-3 font-mono text-[13px]"
                            >
                              <span className="text-fg">{perm.functionSelector}</span>
                              <span className="break-words text-fg-3">{perm.actions.join(', ')}</span>
                            </li>
                          ))}
                        </ul>
                      </Disclosure>
                    )}
                  </li>
                ))}
              </ul>

              {/* Isolated Contrarian Proof */}
              <div className="mt-3 flex gap-3.5 rounded-2xl bg-down/[0.07] p-4 ring-1 ring-inset ring-down/20">
                <Ban className="mt-0.5 h-4 w-4 shrink-0 text-down-text" />
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-mono text-[14.5px] font-medium text-fg">
                      {state.contrarianStatus.ensName} <span className="text-down-text">(Isolated / Restricted)</span>
                    </span>
                    <Pill tone="down">{state.contrarianStatus.assignedRoleCount} roles</Pill>
                  </div>
                  <p className="mt-1 text-[14px] leading-relaxed text-fg-2">{state.contrarianStatus.note}</p>
                </div>
              </div>
            </Card>
          </Reveal>

          <Reveal delay={0.08}>
            <Card className="h-full p-6 sm:p-7">
              <h3 className="text-[17px] font-semibold tracking-[-0.015em] text-fg">GuardController target allowlist</h3>
              <p className="mt-1 font-mono text-[13px] text-fg-3">
                Selector 0xa9059cbb (transfer(address,uint256))
              </p>
              <ul className="mt-5 space-y-2.5">
                {state.whitelistedTargets.map((target) => (
                  <li
                    key={target}
                    className="flex items-center justify-between gap-3 rounded-2xl bg-up/[0.07] p-3.5 ring-1 ring-inset ring-up/20"
                  >
                    <span className="flex min-w-0 items-center gap-2.5">
                      <CheckCircle2 className="h-4 w-4 shrink-0 text-up-text" aria-label="allowed" />
                      <span className="min-w-0">
                        <span className="block text-[14.5px] font-medium text-fg">MockUSDC</span>
                        <span className="block truncate font-mono text-[12.5px] text-fg-3">{target}</span>
                      </span>
                    </span>
                    <ExtLink href={sepoliaAddressUrl(target)} iconOnly />
                  </li>
                ))}
                <li className="flex items-center gap-2.5 rounded-2xl bg-down/[0.07] p-3.5 ring-1 ring-inset ring-down/20">
                  <Ban className="h-4 w-4 shrink-0 text-down-text" aria-label="blocked" />
                  <span className="min-w-0 flex-1">
                    <span className="block text-[14.5px] font-medium text-fg">
                      MockDAI <span className="text-down-text">— Blocked</span>
                    </span>
                    <span className="block truncate font-mono text-[12.5px] text-fg-3">{state.mockDaiAddress}</span>
                  </span>
                </li>
              </ul>
            </Card>
          </Reveal>
        </div>
      )}
    </div>
  );
}
