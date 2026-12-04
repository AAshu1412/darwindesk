'use client';

import { useCallback, useEffect, useState } from 'react';
import {
  AlertTriangle,
  Ban,
  CheckCircle2,
  Clock,
  ExternalLink,
  KeyRound,
  Lock,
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

type ActionResultBanner =
  | { kind: 'allowed'; data: AllowedTradeResult }
  | { kind: 'rejected'; data: RejectedActionProof }
  | { kind: 'hold'; data: HoldRequestResult }
  | { kind: 'cancel'; data: CancelHoldResult };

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

  return (
    <div className="space-y-6">
      {/* Header Banner */}
      <header className="rounded-2xl border border-slate-800 bg-gradient-to-br from-slate-900 via-slate-900/95 to-cyan-950/30 p-6 shadow-2xl shadow-black/50">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <div className="inline-flex items-center gap-2 rounded-full border border-cyan-500/30 bg-cyan-500/10 px-3 py-1 text-xs font-medium text-cyan-300">
              <Lock className="h-3.5 w-3.5" />
              Phase 2 · Bloxchain Protocol (BasicAccount · RuntimeRBAC · GuardController) · Sepolia
            </div>
            <h1 className="mt-3 text-2xl font-bold tracking-tight text-white sm:text-3xl">
              DarwinDesk — Governed Agent Treasury
            </h1>
            <p className="mt-1 max-w-2xl text-sm text-slate-400">
              Shared institutional treasury inside an official Bloxchain{' '}
              <code className="text-slate-200">BasicAccount</code> clone enforcing EIP-712 risk-officer
              cosigning, broadcaster relay, target allowlists, and a 24h timelock review queue.
            </p>
          </div>

          <button
            onClick={() => void loadState()}
            disabled={loading || busyAction !== null}
            className="inline-flex items-center gap-2 rounded-xl border border-slate-700 bg-slate-800/80 px-4 py-2.5 text-xs font-semibold text-slate-200 transition hover:border-cyan-500/60 hover:text-white disabled:opacity-50"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
            {loading ? 'Syncing Bloxchain…' : 'Refresh Treasury State'}
          </button>
        </div>

        {/* Treasury Telemetry Strip */}
        {state && state.configured && (
          <div className="mt-5 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <div className="rounded-xl border border-slate-800/90 bg-slate-950/60 p-3 text-xs">
              <div className="text-slate-400">Official BasicAccount Treasury</div>
              <div className="mt-1 flex items-center justify-between gap-2">
                <span className="truncate font-mono text-slate-200">{state.accountAddress}</span>
                {state.accountExplorerUrl && (
                  <a
                    href={state.accountExplorerUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="shrink-0 text-cyan-400 hover:text-cyan-300"
                  >
                    <ExternalLink className="h-3.5 w-3.5" />
                  </a>
                )}
              </div>
              <div className="mt-1 text-[11px] text-slate-500">
                EngineBlox v{state.protocolVersion || '1.1.0'}
              </div>
            </div>

            <div className="rounded-xl border border-slate-800/90 bg-slate-950/60 p-3 text-xs">
              <div className="text-slate-400">Treasury Balances (Sepolia)</div>
              <div className="mt-1 font-mono text-sm font-bold text-emerald-300">
                {state.mockUsdcBalance ?? '0'} MockUSDC
              </div>
              <div className="mt-0.5 font-mono text-[11px] text-slate-400">
                {Number(state.sepoliaEthBalance ?? '0').toFixed(4)} ETH gas reserve
              </div>
            </div>

            <div className="rounded-xl border border-slate-800/90 bg-slate-950/60 p-3 text-xs">
              <div className="text-slate-400">TimeLock Review Window</div>
              <div className="mt-1 flex items-center gap-1.5 font-mono font-bold text-white">
                <Clock className="h-3.5 w-3.5 text-amber-400" />
                {state.timeLockPeriodSec}s (24h min)
              </div>
              <div className="mt-0.5 text-[11px] text-slate-500">
                Queued holds require time-delay or veto
              </div>
            </div>

            <div className="rounded-xl border border-slate-800/90 bg-slate-950/60 p-3 text-xs">
              <div className="text-slate-400">Guardrail Flow Readiness</div>
              <div className="mt-1 flex items-center gap-1.5 font-semibold">
                {state.readiness?.open ? (
                  <>
                    <CheckCircle2 className="h-4 w-4 text-emerald-400" />
                    <span className="text-emerald-300">OPEN &amp; ENFORCED</span>
                  </>
                ) : (
                  <>
                    <AlertTriangle className="h-4 w-4 text-amber-400" />
                    <span className="text-amber-300">Needs Policy Config</span>
                  </>
                )}
              </div>
              <div className="mt-0.5 text-[11px] text-slate-500">
                {state.whitelistedTargets.length} target(s) allowlisted
              </div>
            </div>
          </div>
        )}
      </header>

      {error && (
        <section className="rounded-xl border border-rose-500/40 bg-rose-950/30 p-4 text-sm text-rose-200">
          <div className="flex items-center gap-2 font-semibold">
            <ShieldAlert className="h-4 w-4 text-rose-400" />
            Bloxchain Operation Error
          </div>
          <p className="mt-1 text-xs text-rose-200/90">{error}</p>
        </section>
      )}

      {/* Not Deployed Instructions */}
      {state && !state.configured && (
        <section className="rounded-2xl border border-amber-500/40 bg-amber-950/20 p-6">
          <div className="flex items-center gap-2 text-amber-300">
            <TerminalSquare className="h-5 w-5" />
            <h2 className="font-semibold">Bloxchain Treasury Not Deployed Yet</h2>
          </div>
          <p className="mt-2 text-sm text-slate-300">{state.setupReason}</p>
          <pre className="mt-4 overflow-x-auto rounded-xl border border-slate-800 bg-slate-950 p-4 text-xs text-cyan-300">
            {`pnpm blox:deploy\n# Add BLOXCHAIN_ACCOUNT_ADDRESS=... to .env.local\npnpm blox:configure\npnpm blox:verify`}
          </pre>
        </section>
      )}

      {/* Live Execution Proof Banner */}
      {banner && (
        <section
          className={`rounded-2xl border p-4 text-xs ${
            banner.kind === 'allowed'
              ? 'border-emerald-500/40 bg-emerald-950/25 text-emerald-100'
              : banner.kind === 'rejected'
                ? 'border-rose-500/40 bg-rose-950/25 text-rose-100'
                : 'border-amber-500/40 bg-amber-950/25 text-amber-100'
          }`}
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-sm font-semibold">
              {banner.kind === 'allowed' && (
                <>
                  <CheckCircle2 className="h-4 w-4 text-emerald-400" />
                  Allowed Consensus Trade Executed via EIP-712 Meta-Tx
                </>
              )}
              {banner.kind === 'rejected' && (
                <>
                  <Ban className="h-4 w-4 text-rose-400" />
                  Guardrail Blocked Attack ({banner.data.errorName})
                </>
              )}
              {banner.kind === 'hold' && (
                <>
                  <Clock className="h-4 w-4 text-amber-400" />
                  Sensitive Trade Queued in 24h Timelock (txId #{banner.data.txId})
                </>
              )}
              {banner.kind === 'cancel' && (
                <>
                  <XCircle className="h-4 w-4 text-amber-300" />
                  Held Trade #{banner.data.txId} Cancelled by {banner.data.cancelledByEnsName}
                </>
              )}
            </div>

            {'explorerUrl' in banner.data && banner.data.explorerUrl && (
              <a
                href={banner.data.explorerUrl}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1 rounded-lg border border-white/15 bg-black/30 px-2.5 py-1 font-mono text-[11px] hover:bg-black/50"
              >
                Sepolia Etherscan <ExternalLink className="h-3 w-3" />
              </a>
            )}
          </div>

          {banner.kind === 'allowed' && (
            <p className="mt-2 font-mono text-[11px] text-emerald-200/90">
              Signer: {banner.data.signerEnsName} → Broadcaster: {banner.data.broadcasterEnsName} |
              Sent {banner.data.amountUsdc} MockUSDC | Treasury: {banner.data.treasuryBalanceBefore}{' '}
              → {banner.data.treasuryBalanceAfter} MockUSDC
            </p>
          )}
          {banner.kind === 'rejected' && (
            <p className="mt-2 font-mono text-[11px] text-rose-200/90">
              Caller: {banner.data.callerEnsName} → Target: {banner.data.targetLabel} | Receipt:{' '}
              {banner.data.onChainReceiptStatus ?? 'simulated'} | {banner.data.explanation}
            </p>
          )}
          {banner.kind === 'hold' && (
            <p className="mt-2 font-mono text-[11px] text-amber-200/90">
              Requester: {banner.data.requesterEnsName} | Amount: {banner.data.amountUsdc} MockUSDC
              | Release Time: {banner.data.releaseAtIso}
            </p>
          )}
        </section>
      )}

      {/* Interactive Guardrail Console */}
      {state && state.configured && (
        <section className="grid gap-4 lg:grid-cols-3">
          {/* Card 1: Allowed Meta-Tx Execution */}
          <div className="rounded-2xl border border-emerald-500/30 bg-slate-900/90 p-5">
            <div className="flex items-center gap-2 text-sm font-semibold text-emerald-300">
              <ShieldCheck className="h-4 w-4" />
              1. Allowed Consensus Trade
            </div>
            <p className="mt-1.5 text-xs text-slate-400">
              <code className="text-slate-200">{state.actors.risk.ensName}</code> signs raw EIP-712
              approval; <code className="text-slate-200">{state.actors.momentum.ensName}</code>{' '}
              broadcasts <code className="text-slate-200">requestAndApproveExecution</code> on
              whitelisted MockUSDC.
            </p>
            <div className="mt-4 flex items-center gap-2">
              <input
                type="text"
                value={amountUsdc}
                onChange={(e) => setAmountUsdc(e.target.value)}
                aria-label="Allowed trade MockUSDC amount"
                className="w-24 rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 font-mono text-xs text-white focus:border-emerald-500 focus:outline-none"
              />
              <span className="text-xs text-slate-400">MockUSDC</span>
            </div>
            <button
              onClick={() => void runAllowedTrade()}
              disabled={busyAction !== null || !state.readiness?.open}
              className="mt-4 inline-flex w-full items-center justify-center gap-2 rounded-xl bg-emerald-600 px-4 py-2.5 text-xs font-semibold text-white transition hover:bg-emerald-500 disabled:opacity-50"
            >
              <Send className="h-3.5 w-3.5" />
              {busyAction === 'allowed'
                ? 'Signing & Broadcasting…'
                : 'Execute Allowed Consensus Trade'}
            </button>
          </div>

          {/* Card 2: Rejected Attacks */}
          <div className="rounded-2xl border border-rose-500/30 bg-slate-900/90 p-5">
            <div className="flex items-center gap-2 text-sm font-semibold text-rose-300">
              <Ban className="h-4 w-4" />
              2. Rogue Action Proofs (Reverted)
            </div>
            <p className="mt-1.5 text-xs text-slate-400">
              Broadcast real Sepolia transactions proving{' '}
              <code className="text-slate-200">GuardController</code> blocks non-whitelisted
              contracts (<code className="text-slate-200">TargetNotWhitelisted</code>) and rogue
              callers (<code className="text-slate-200">NoPermission</code>).
            </p>
            <div className="mt-4 space-y-2.5">
              <button
                onClick={() => void runRejectProof('rogue-target')}
                disabled={busyAction !== null}
                className="inline-flex w-full items-center justify-center gap-2 rounded-xl border border-rose-500/40 bg-rose-950/40 px-3 py-2 text-xs font-semibold text-rose-200 transition hover:bg-rose-900/50 disabled:opacity-50"
              >
                <ShieldAlert className="h-3.5 w-3.5" />
                {busyAction === 'reject:rogue-target'
                  ? 'Broadcasting Rogue Target…'
                  : 'Trigger Rogue Target (MockDAI)'}
              </button>
              <button
                onClick={() => void runRejectProof('unauthorized-caller')}
                disabled={busyAction !== null}
                className="inline-flex w-full items-center justify-center gap-2 rounded-xl border border-rose-500/40 bg-rose-950/40 px-3 py-2 text-xs font-semibold text-rose-200 transition hover:bg-rose-900/50 disabled:opacity-50"
              >
                <KeyRound className="h-3.5 w-3.5" />
                {busyAction === 'reject:unauthorized-caller'
                  ? 'Broadcasting Unauthorized…'
                  : `Trigger Unauthorized (${state.actors.contrarian.ensName})`}
              </button>
            </div>
          </div>

          {/* Card 3: Timelock Hold */}
          <div className="rounded-2xl border border-amber-500/30 bg-slate-900/90 p-5">
            <div className="flex items-center gap-2 text-sm font-semibold text-amber-300">
              <Clock className="h-4 w-4" />
              3. Review-Before-Settle Hold
            </div>
            <p className="mt-1.5 text-xs text-slate-400">
              <code className="text-slate-200">{state.actors.macro.ensName}</code> submits a trade
              into <code className="text-slate-200">executeWithTimeLock</code>, holding funds for
              86,400s until risk approval or cancellation.
            </p>
            <div className="mt-4 flex items-center gap-2">
              <input
                type="text"
                value={holdAmountUsdc}
                onChange={(e) => setHoldAmountUsdc(e.target.value)}
                aria-label="Timelock hold MockUSDC amount"
                className="w-24 rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 font-mono text-xs text-white focus:border-amber-500 focus:outline-none"
              />
              <span className="text-xs text-slate-400">MockUSDC</span>
            </div>
            <button
              onClick={() => void runHoldSubmit()}
              disabled={busyAction !== null || !state.readiness?.open}
              className="mt-4 inline-flex w-full items-center justify-center gap-2 rounded-xl bg-amber-600 px-4 py-2.5 text-xs font-semibold text-white transition hover:bg-amber-500 disabled:opacity-50"
            >
              <Clock className="h-3.5 w-3.5" />
              {busyAction === 'hold'
                ? 'Submitting Timelock Hold…'
                : 'Submit Sensitive Trade (Hold for Review)'}
            </button>
          </div>
        </section>
      )}

      {/* Pending Timelock Queue */}
      {state && state.configured && (
        <section className="rounded-2xl border border-slate-800 bg-slate-900/80 p-5">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-semibold uppercase tracking-wider text-slate-300">
              Pending Timelock Review Queue ({state.pendingTransactions.length})
            </h2>
            <span className="font-mono text-xs text-slate-500">
              Risk Officer ({state.actors.risk.ensName}) holds veto power
            </span>
          </div>

          {state.pendingTransactions.length === 0 ? (
            <p className="mt-3 text-xs text-slate-500">
              No trades currently held in timelock. Submit a sensitive trade above to inspect a live{' '}
              <code className="text-slate-300">TxStatus.PENDING</code> record.
            </p>
          ) : (
            <div className="mt-3 space-y-2.5">
              {state.pendingTransactions.map((tx) => (
                <div
                  key={tx.txId}
                  className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-amber-500/30 bg-slate-950/70 p-3.5 text-xs"
                >
                  <div>
                    <div className="flex items-center gap-2 font-mono font-semibold text-amber-300">
                      <span>txId #{tx.txId}</span>
                      <span className="rounded bg-amber-500/15 px-2 py-0.5 text-[10px]">
                        {tx.statusName}
                      </span>
                      {tx.decodedTransfer && (
                        <span className="text-white">{tx.decodedTransfer.amountUsdc} MockUSDC</span>
                      )}
                    </div>
                    <div className="mt-1 font-mono text-[11px] text-slate-400">
                      Requester: {tx.requesterEnsName} | Release: {tx.releaseAtIso}
                    </div>
                  </div>
                  <button
                    onClick={() => void runCancelHold(tx.txId)}
                    disabled={busyAction !== null}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-rose-500/50 bg-rose-950/50 px-3 py-1.5 text-xs font-semibold text-rose-200 transition hover:bg-rose-900/60 disabled:opacity-50"
                  >
                    <XCircle className="h-3.5 w-3.5" />
                    {busyAction === `cancel:${tx.txId}`
                      ? 'Cancelling…'
                      : 'Cancel Held Trade (Risk Veto)'}
                  </button>
                </div>
              ))}
            </div>
          )}
        </section>
      )}

      {/* Role & Whitelist Matrix */}
      {state && state.configured && (
        <section className="grid gap-5 lg:grid-cols-3">
          <div className="rounded-2xl border border-slate-800 bg-slate-900/80 p-5 lg:col-span-2">
            <h2 className="text-sm font-semibold uppercase tracking-wider text-slate-300">
              RuntimeRBAC Role &amp; ENSv2 Identity Matrix
            </h2>
            <div className="mt-3 space-y-3">
              {state.roles.map((role) => (
                <div
                  key={role.roleHash}
                  className="rounded-xl border border-slate-800 bg-slate-950/60 p-3.5 text-xs"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <span className="font-mono font-bold text-white">{role.roleName}</span>
                      {role.isProtected && (
                        <span className="rounded-full border border-cyan-500/30 bg-cyan-500/10 px-2 py-0.5 text-[10px] text-cyan-300">
                          PROTECTED
                        </span>
                      )}
                    </div>
                    <div className="font-mono text-[11px] text-emerald-300">
                      {role.members.map((m) => m.ensName).join(', ') || 'No members'}
                    </div>
                  </div>
                  <div className="mt-2 space-y-1">
                    {role.permissions.map((perm) => (
                      <div
                        key={`${role.roleHash}-${perm.functionSelector}`}
                        className="flex flex-wrap items-center gap-2 font-mono text-[11px] text-slate-400"
                      >
                        <span className="text-slate-300">{perm.functionSelector}</span>
                        <span>→</span>
                        <span className="text-cyan-300">{perm.actions.join(', ')}</span>
                      </div>
                    ))}
                  </div>
                </div>
              ))}

              {/* Isolated Contrarian Proof Card */}
              <div className="rounded-xl border border-rose-500/30 bg-rose-950/15 p-3.5 text-xs">
                <div className="flex items-center justify-between">
                  <span className="font-mono font-bold text-rose-300">
                    {state.contrarianStatus.ensName} (Isolated / Restricted)
                  </span>
                  <span className="font-mono text-[11px] text-rose-300">
                    {state.contrarianStatus.assignedRoleCount} roles
                  </span>
                </div>
                <p className="mt-1 text-[11px] text-slate-400">{state.contrarianStatus.note}</p>
              </div>
            </div>
          </div>

          {/* Allowlisted Targets & Recent History */}
          <div className="space-y-5">
            <div className="rounded-2xl border border-slate-800 bg-slate-900/80 p-5 text-xs">
              <h2 className="text-sm font-semibold uppercase tracking-wider text-slate-300">
                GuardController Target Allowlist
              </h2>
              <p className="mt-1 text-[11px] text-slate-500">
                Selector <code className="text-slate-300">0xa9059cbb</code> (
                <code className="text-slate-300">transfer(address,uint256)</code>)
              </p>
              <div className="mt-3 space-y-2">
                {state.whitelistedTargets.map((target) => (
                  <div
                    key={target}
                    className="flex items-center justify-between gap-2 rounded-lg border border-emerald-500/30 bg-emerald-950/20 px-3 py-2 font-mono text-[11px]"
                  >
                    <span className="truncate text-emerald-300">MockUSDC ({target})</span>
                    <a
                      href={sepoliaAddressUrl(target)}
                      target="_blank"
                      rel="noreferrer"
                      className="shrink-0 text-emerald-400"
                    >
                      <ExternalLink className="h-3 w-3" />
                    </a>
                  </div>
                ))}
                <div className="flex items-center justify-between gap-2 rounded-lg border border-rose-500/30 bg-rose-950/20 px-3 py-2 font-mono text-[11px]">
                  <span className="truncate text-rose-300">
                    MockDAI ({state.mockDaiAddress}) — Blocked
                  </span>
                </div>
              </div>
            </div>

            <div className="rounded-2xl border border-slate-800 bg-slate-900/80 p-5 text-xs">
              <h2 className="text-sm font-semibold uppercase tracking-wider text-slate-300">
                Recent TxRecord Ledger ({state.recentTransactions.length})
              </h2>
              <div className="mt-3 space-y-2">
                {state.recentTransactions.length === 0 ? (
                  <p className="text-slate-500">No executed/queued records yet.</p>
                ) : (
                  state.recentTransactions.slice(0, 6).map((tx) => (
                    <div
                      key={`hist-${tx.txId}`}
                      className="flex items-center justify-between rounded-lg border border-slate-800 bg-slate-950/60 px-3 py-2 font-mono text-[11px]"
                    >
                      <span className="text-slate-300">
                        #{tx.txId} · {tx.requesterEnsName}
                      </span>
                      <span
                        className={
                          tx.statusName === 'COMPLETED'
                            ? 'text-emerald-400'
                            : tx.statusName === 'PENDING'
                              ? 'text-amber-400'
                              : 'text-rose-400'
                        }
                      >
                        {tx.statusName}
                      </span>
                    </div>
                  ))
                )}
              </div>
            </div>
          </div>
        </section>
      )}
    </div>
  );
}
