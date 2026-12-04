'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  ArrowRightLeft,
  Bot,
  CheckCircle2,
  Coins,
  ExternalLink,
  Flame,
  Layers,
  Newspaper,
  Play,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Trophy,
  Zap,
} from 'lucide-react';
import type { AutonomousRoundResult } from '@/lib/agents/debate';
import type { RoundScenarioMode } from '@/lib/agents/llm';
import type { FleetSnapshot } from '@/lib/ens/fleet';
import type { DeskHederaAccountView } from '@/lib/hedera/accounts';
import type { SaucePoolQuote } from '@/lib/hedera/defi';
import type { MirrorHcsMessage } from '@/lib/hedera/hcs';
import type { LiveMarketIntelligence, SupportedMarketAsset } from '@/lib/hedera/market-data';

type AgentRoleKey = 'macro' | 'momentum' | 'contrarian' | 'risk';

interface HederaStateResponse {
  network: string;
  chainId: number;
  hcsTopicId: string | null;
  hcsTopicUrl: string | null;
  routerId: string;
  sauceTokenId: string;
  bootstrapped: boolean;
  hasFundedAccounts: boolean;
  operatorConfigured: boolean;
  blockyFeePayer: string | null;
  accounts: DeskHederaAccountView[];
  poolQuote: SaucePoolQuote | null;
  intelligence: LiveMarketIntelligence | null;
  recentHcsDecisions: MirrorHcsMessage[];
  checkedAt: string;
}

const AGENT_LABELS: Record<AgentRoleKey, { title: string; style: string }> = {
  macro: { title: 'Macro Strategist', style: 'Regime & BTC/ETH Catalysts' },
  momentum: { title: 'Momentum Alpha', style: 'Breakout & Liquidity Flows' },
  contrarian: { title: 'Contrarian Revert', style: 'Crowding & Mean-Reversion' },
  risk: { title: 'Risk Guardian', style: 'Volatility & Treasury Caps' },
};

const SCENARIO_OPTIONS: Array<{
  id: RoundScenarioMode;
  label: string;
  subtitle: string;
}> = [
  {
    id: 'normal',
    label: 'Live Consensus Trade',
    subtitle: 'x402 + LLM Debate + SaucerSwap + Bloxchain Meta-Tx + ENSv2 + HCS',
  },
  {
    id: 'oversized-hold',
    label: 'Oversized Trade -> Bloxchain Hold',
    subtitle: 'Risk holds trade; Bloxchain queues 24h Timelock Hold',
  },
  {
    id: 'rogue-block',
    label: 'Rogue Agent -> Bloxchain Reject',
    subtitle: 'Simulated rogue contract call rejected on-chain via PolicyGuard',
  },
];

function stanceBadgeClass(stance: 'BUY' | 'SELL' | 'HOLD'): string {
  if (stance === 'BUY') return 'border-emerald-500/40 bg-emerald-500/15 text-emerald-300';
  if (stance === 'SELL') return 'border-rose-500/40 bg-rose-500/15 text-rose-300';
  return 'border-amber-500/40 bg-amber-500/15 text-amber-300';
}

function verdictBadgeClass(verdict: AutonomousRoundResult['decision']['verdict']): string {
  if (verdict === 'EXECUTE_NORMAL') {
    return 'border-emerald-500/40 bg-emerald-500/15 text-emerald-300';
  }
  if (verdict === 'HOLD_OVERSIZED') {
    return 'border-amber-500/40 bg-amber-500/15 text-amber-300';
  }
  return 'border-rose-500/40 bg-rose-500/15 text-rose-300';
}

function formatSwapNumber(raw: string, decimals?: number): string {
  const numeric = Number.parseFloat(String(raw).trim());
  if (!Number.isFinite(numeric)) return String(raw);
  if (typeof decimals === 'number') return numeric.toFixed(decimals);
  return Number(numeric.toFixed(6)).toString();
}

export function TradingDesk({
  fleetSnapshot,
  onOpenEnsTab,
  onOpenBloxchainTab,
}: {
  fleetSnapshot: FleetSnapshot | null;
  onOpenEnsTab: () => void;
  onOpenBloxchainTab: () => void;
}) {
  const [hederaState, setHederaState] = useState<HederaStateResponse | null>(null);
  const [loadingState, setLoadingState] = useState(true);
  const [stateError, setStateError] = useState<string | null>(null);

  const [selectedAsset, setSelectedAsset] = useState<SupportedMarketAsset>('HBAR');
  const [selectedMode, setSelectedMode] = useState<RoundScenarioMode>('normal');
  const [backedAgent, setBackedAgent] = useState<AgentRoleKey>('macro');

  const [runningRound, setRunningRound] = useState(false);
  const [roundError, setRoundError] = useState<string | null>(null);
  const [lastRound, setLastRound] = useState<AutonomousRoundResult | null>(null);
  const [backingStats, setBackingStats] = useState({ rounds: 0, aligned: 0 });
  const syncTimerRef = useRef<number | null>(null);

  const loadHederaState = useCallback(async () => {
    setLoadingState(true);
    setStateError(null);
    try {
      const res = await fetch('/api/hedera/state', { cache: 'no-store' });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to load Hedera testnet state');
      setHederaState((prev) => {
        const incoming = data as HederaStateResponse;
        if (!prev?.recentHcsDecisions.length) return incoming;
        const incomingSeqs = new Set(incoming.recentHcsDecisions.map((m) => m.sequenceNumber));
        const pendingLocal = prev.recentHcsDecisions.filter(
          (m) => !incomingSeqs.has(m.sequenceNumber),
        );
        if (pendingLocal.length === 0) return incoming;
        return {
          ...incoming,
          recentHcsDecisions: [...pendingLocal, ...incoming.recentHcsDecisions].slice(0, 8),
        };
      });
    } catch (err) {
      setStateError(err instanceof Error ? err.message : 'Failed to load Hedera state');
    } finally {
      setLoadingState(false);
    }
  }, []);

  useEffect(() => {
    void loadHederaState();
    return () => {
      if (syncTimerRef.current !== null) {
        window.clearTimeout(syncTimerRef.current);
      }
    };
  }, [loadHederaState]);

  async function handleRunAutonomousRound() {
    setRunningRound(true);
    setRoundError(null);
    try {
      const res = await fetch('/api/desk/run-round', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          asset: selectedAsset,
          mode: selectedMode,
          backedAgent,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'Autonomous round failed');
      }
      const round = data as AutonomousRoundResult;
      setLastRound(round);
      setBackingStats((prev) => ({
        rounds: prev.rounds + 1,
        aligned: prev.aligned + (round.backedAgentAligned ? 1 : 0),
      }));

      // Optimistically prepend newly submitted HCS audit record before Mirror Node finishes indexing
      if (round.hcsAudit.published && round.hcsAudit.result) {
        const hcs = round.hcsAudit.result;
        let parsedJson: Record<string, unknown> | null = null;
        try {
          parsedJson = JSON.parse(hcs.payloadJson) as Record<string, unknown>;
        } catch {
          parsedJson = {
            r: round.roundId,
            a: round.asset,
            p: round.intelligence.prices[round.asset].priceUsd,
            d: `${round.decision.verdict}:${round.decision.direction}`,
          };
        }

        const seqNum = Number(hcs.sequenceNumber) || Date.now();
        const immediateEntry: MirrorHcsMessage = {
          sequenceNumber: seqNum,
          consensusTimestamp: `${Math.floor(Date.now() / 1000)}.000000000`,
          topicId: hcs.topicId,
          rawBase64: '',
          decodedText: hcs.payloadJson,
          parsedJson,
        };

        setHederaState((prev) => {
          if (!prev) return prev;
          const remaining = prev.recentHcsDecisions.filter(
            (m) => m.sequenceNumber !== seqNum,
          );
          return {
            ...prev,
            intelligence: round.intelligence,
            poolQuote: round.poolQuote ?? prev.poolQuote,
            recentHcsDecisions: [immediateEntry, ...remaining].slice(0, 8),
          };
        });
      }

      if (syncTimerRef.current !== null) {
        window.clearTimeout(syncTimerRef.current);
      }
      syncTimerRef.current = window.setTimeout(() => {
        void loadHederaState();
      }, 4000);
    } catch (err) {
      setRoundError(err instanceof Error ? err.message : 'Autonomous round failed');
    } finally {
      setRunningRound(false);
    }
  }

  const activeIntel = lastRound?.intelligence ?? hederaState?.intelligence ?? null;
  const activePool = lastRound?.poolQuote ?? hederaState?.poolQuote ?? null;
  const ensAgents = fleetSnapshot?.agents ?? [];
  const verifiedEnsip25Count = ensAgents.filter((a) => a.ensip25?.verified).length;

  return (
    <div className="space-y-6">
      {/* Unified Tri-Protocol Header */}
      <section className="rounded-2xl border border-slate-800 bg-gradient-to-br from-slate-900 via-slate-900 to-emerald-950/25 p-6 shadow-xl">
        <div className="flex flex-col gap-5 lg:flex-row lg:items-center lg:justify-between">
          <div>
            <div className="mb-2 flex flex-wrap items-center gap-2 text-[11px] font-medium">
              <span className="inline-flex items-center gap-1 rounded-full border border-emerald-500/30 bg-emerald-500/10 px-2.5 py-0.5 text-emerald-300">
                <Layers className="h-3 w-3" />
                ENSv2 Sepolia ({ensAgents.length} agents · {verifiedEnsip25Count} ENSIP-25)
              </span>
              <span className="inline-flex items-center gap-1 rounded-full border border-cyan-500/30 bg-cyan-500/10 px-2.5 py-0.5 text-cyan-300">
                <ShieldCheck className="h-3 w-3" />
                Bloxchain BasicAccount PolicyGuard
              </span>
              <span className="inline-flex items-center gap-1 rounded-full border border-violet-500/30 bg-violet-500/10 px-2.5 py-0.5 text-violet-300">
                <Zap className="h-3 w-3" />
                Hedera Testnet (SaucerSwap + Blocky402 + HCS)
              </span>
            </div>

            <h1 className="text-2xl font-bold tracking-tight text-white sm:text-3xl">
              DarwinDesk <span className="text-emerald-400">Live Autonomous Trading Desk</span>
            </h1>
            <p className="mt-1 max-w-3xl text-sm text-slate-400">
              AI trading desk agents pay for live market intelligence via Blocky402 x402 on Hedera
              testnet, debate across 4 independent strategies, execute swaps on SaucerSwap under
              Sepolia Bloxchain guardrails, update ENSv2 signals, and anchor proofs to HCS.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <button
              type="button"
              onClick={() => void loadHederaState()}
              disabled={loadingState}
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-700 bg-slate-800/80 px-3.5 py-2 text-xs font-semibold text-slate-200 transition hover:bg-slate-800 disabled:opacity-50"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${loadingState ? 'animate-spin' : ''}`} />
              Refresh Desk
            </button>
            {hederaState?.hcsTopicId && hederaState.hcsTopicUrl && (
              <a
                href={hederaState.hcsTopicUrl}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1.5 rounded-xl border border-violet-500/40 bg-violet-500/10 px-3.5 py-2 text-xs font-semibold text-violet-300 transition hover:bg-violet-500/20"
              >
                HCS Topic {hederaState.hcsTopicId}
                <ExternalLink className="h-3 w-3" />
              </a>
            )}
          </div>
        </div>

        {/* Network Diagnostics Strip */}
        <div className="mt-5 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <div className="rounded-xl border border-slate-800 bg-slate-950/60 p-3">
            <div className="text-[11px] uppercase tracking-wider text-slate-500">
              SaucerSwap V1 Pool (HBAR/SAUCE)
            </div>
            <div className="mt-1 font-mono text-sm font-semibold text-white">
              {activePool
                ? `0.1 HBAR = ${Number(activePool.expectedOutSauce).toFixed(4)} SAUCE`
                : 'Loading pool quote...'}
            </div>
            <div className="mt-0.5 font-mono text-[11px] text-slate-400">
              Router {hederaState?.routerId ?? '0.0.19264'} · Token {hederaState?.sauceTokenId ?? '0.0.1183558'}
            </div>
          </div>

          <div className="rounded-xl border border-slate-800 bg-slate-950/60 p-3">
            <div className="text-[11px] uppercase tracking-wider text-slate-500">
              Blocky402 x402 Facilitator
            </div>
            <div className="mt-1 font-mono text-sm font-semibold text-emerald-300">
              {hederaState?.blockyFeePayer
                ? `Fee Payer ${hederaState.blockyFeePayer}`
                : 'hedera:testnet ready'}
            </div>
            <div className="mt-0.5 font-mono text-[11px] text-slate-400">
              Paywall: GET /api/intel/signal (0.001 HBAR)
            </div>
          </div>

          <div className="rounded-xl border border-slate-800 bg-slate-950/60 p-3">
            <div className="text-[11px] uppercase tracking-wider text-slate-500">
              Backed Agent Alignment Score
            </div>
            <div className="mt-1 flex items-center gap-2 font-mono text-sm font-semibold text-amber-300">
              <Trophy className="h-4 w-4 text-amber-400" />
              {backingStats.aligned} / {backingStats.rounds} aligned rounds
            </div>
            <div className="mt-0.5 text-[11px] text-slate-400">
              Currently backing{' '}
              <span className="font-mono text-emerald-300">
                {backedAgent}.{fleetSnapshot?.parentDomain ?? 'darwindesk.eth'}
              </span>
            </div>
          </div>

          <div className="rounded-xl border border-slate-800 bg-slate-950/60 p-3">
            <div className="text-[11px] uppercase tracking-wider text-slate-500">
              Dual-Chain Guardrails & Evolution
            </div>
            <div className="mt-1.5 flex flex-wrap gap-2">
              <button
                type="button"
                onClick={onOpenBloxchainTab}
                className="inline-flex items-center gap-1 rounded-lg border border-cyan-500/40 bg-cyan-500/10 px-2.5 py-1 text-[11px] font-semibold text-cyan-300 hover:bg-cyan-500/20"
              >
                <ShieldCheck className="h-3 w-3" />
                Inspect Guardrails
              </button>
              <button
                type="button"
                onClick={onOpenEnsTab}
                className="inline-flex items-center gap-1 rounded-lg border border-rose-500/40 bg-rose-500/10 px-2.5 py-1 text-[11px] font-semibold text-rose-300 hover:bg-rose-500/20"
              >
                <Flame className="h-3 w-3" />
                Prune Worst Agent & Spawn v2
              </button>
            </div>
          </div>
        </div>
      </section>

      {stateError && (
        <div className="rounded-xl border border-rose-500/40 bg-rose-950/30 p-4 text-xs text-rose-200">
          {stateError}
        </div>
      )}

      {/* Setup Banner if Hedera accounts or HCS topic are not yet bootstrapped */}
      {!loadingState && hederaState && !hederaState.bootstrapped && (
        <section className="rounded-2xl border border-amber-500/40 bg-amber-950/20 p-5">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
            <div className="flex items-start gap-3">
              <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-amber-400" />
              <div className="space-y-1.5 text-xs text-amber-100">
                <div className="text-sm font-semibold text-amber-200">
                  Hedera Testnet Bootstrap Required Before Running Live Swaps & HCS Rounds
                </div>
                <p className="text-amber-200/80">
                  Fund <code className="font-mono">DESK_OWNER</code> (EVM alias) at{' '}
                  <a
                    href="https://portal.hedera.com/faucet"
                    target="_blank"
                    rel="noreferrer"
                    className="underline"
                  >
                    portal.hedera.com/faucet
                  </a>{' '}
                  (or set <code className="font-mono">HEDERA_OPERATOR_ID</code> &{' '}
                  <code className="font-mono">HEDERA_OPERATOR_KEY</code>), then run{' '}
                  <code className="rounded bg-slate-900 px-1.5 py-0.5 font-mono">
                    pnpm hedera:bootstrap
                  </code>{' '}
                  and add the printed <code className="font-mono">HEDERA_HCS_TOPIC_ID</code> to{' '}
                  <code className="font-mono">.env</code>.
                </p>
              </div>
            </div>
          </div>
        </section>
      )}

      {/* Live Market & RSS Ticker */}
      <section className="rounded-2xl border border-slate-800 bg-slate-900/70 p-4">
        <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
          <div className="flex flex-wrap items-center gap-3">
            <span className="inline-flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-slate-400">
              <Activity className="h-3.5 w-3.5 text-emerald-400" />
              Live Spot Feed
            </span>
            {activeIntel ? (
              (['HBAR', 'ETH', 'BTC'] as SupportedMarketAsset[]).map((sym) => {
                const quote = activeIntel.prices[sym];
                const positive = quote.change24hPct >= 0;
                return (
                  <div
                    key={sym}
                    className="inline-flex items-center gap-2 rounded-xl border border-slate-800 bg-slate-950/70 px-3 py-1.5 text-xs"
                  >
                    <span className="font-mono font-semibold text-white">{sym}</span>
                    <span className="font-mono text-slate-200">
                      ${quote.priceUsd < 1 ? quote.priceUsd.toFixed(4) : quote.priceUsd.toLocaleString()}
                    </span>
                    <span
                      className={`font-mono text-[11px] font-semibold ${
                        positive ? 'text-emerald-400' : 'text-rose-400'
                      }`}
                    >
                      {positive ? '+' : ''}
                      {quote.change24hPct.toFixed(2)}%
                    </span>
                  </div>
                );
              })
            ) : (
              <span className="text-xs text-slate-500">Fetching CoinGecko / Binance ticker...</span>
            )}
          </div>

          {activeIntel && (
            <div className="flex flex-wrap items-center gap-2 text-xs text-slate-400">
              <span className="rounded-full border border-slate-700 bg-slate-950 px-2.5 py-0.5 font-mono text-[11px]">
                Regime: <strong className="text-white">{activeIntel.sentiment}</strong>
              </span>
              <span className="rounded-full border border-slate-700 bg-slate-950 px-2.5 py-0.5 font-mono text-[11px]">
                Vol Est: {activeIntel.realizedVolatilityPct}%
              </span>
            </div>
          )}
        </div>

        {activeIntel && activeIntel.headlines.length > 0 && (
          <div className="mt-3 flex flex-wrap items-center gap-2 border-t border-slate-800/80 pt-3">
            <span className="inline-flex items-center gap-1 text-[11px] font-semibold uppercase tracking-wider text-slate-500">
              <Newspaper className="h-3 w-3" />
              RSS Catalysts:
            </span>
            {activeIntel.headlines.slice(0, 3).map((headline, idx) => (
              <a
                key={`${headline.source}-${idx}`}
                href={headline.link || '#'}
                target="_blank"
                rel="noreferrer"
                className="inline-flex max-w-md items-center gap-1.5 truncate rounded-lg border border-slate-800 bg-slate-950/60 px-2.5 py-1 text-[11px] text-slate-300 transition hover:border-emerald-500/40 hover:text-emerald-300"
              >
                <span className="font-semibold text-cyan-400">[{headline.source}]</span>
                <span className="truncate">{headline.title}</span>
              </a>
            ))}
          </div>
        )}
      </section>

      {/* Round Controls & Trigger */}
      <section className="rounded-2xl border border-slate-800 bg-slate-900/90 p-5">
        <div className="grid gap-5 lg:grid-cols-12">
          {/* Asset + Backed Agent */}
          <div className="space-y-4 lg:col-span-5">
            <div>
              <div className="mb-1.5 text-xs font-semibold uppercase tracking-wider text-slate-400">
                1. Choose Target Asset
              </div>
              <div className="flex gap-2">
                {(['HBAR', 'ETH', 'BTC'] as SupportedMarketAsset[]).map((asset) => (
                  <button
                    key={asset}
                    type="button"
                    onClick={() => setSelectedAsset(asset)}
                    className={`flex-1 rounded-xl border px-3 py-2 font-mono text-xs font-semibold transition ${
                      selectedAsset === asset
                        ? 'border-emerald-500/60 bg-emerald-500/15 text-emerald-300'
                        : 'border-slate-800 bg-slate-950/70 text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    {asset}
                  </button>
                ))}
              </div>
            </div>

            <div>
              <div className="mb-1.5 text-xs font-semibold uppercase tracking-wider text-slate-400">
                2. Back an Agent (User Conviction Pick)
              </div>
              <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                {(['macro', 'momentum', 'contrarian', 'risk'] as AgentRoleKey[]).map((role) => (
                  <button
                    key={role}
                    type="button"
                    onClick={() => setBackedAgent(role)}
                    className={`rounded-xl border px-2.5 py-2 text-xs font-semibold capitalize transition ${
                      backedAgent === role
                        ? 'border-amber-500/60 bg-amber-500/15 text-amber-300'
                        : 'border-slate-800 bg-slate-950/70 text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    {role}
                  </button>
                ))}
              </div>
            </div>
          </div>

          {/* Scenario Picker */}
          <div className="space-y-2 lg:col-span-5">
            <div className="text-xs font-semibold uppercase tracking-wider text-slate-400">
              3. Execution & Guardrail Scenario
            </div>
            <div className="grid gap-2">
              {SCENARIO_OPTIONS.map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => setSelectedMode(opt.id)}
                  className={`rounded-xl border px-3.5 py-2 text-left transition ${
                    selectedMode === opt.id
                      ? 'border-cyan-500/60 bg-cyan-500/10 text-white'
                      : 'border-slate-800 bg-slate-950/60 text-slate-400 hover:border-slate-700 hover:text-slate-200'
                  }`}
                >
                  <div className="text-xs font-semibold">{opt.label}</div>
                  <div className="mt-0.5 text-[11px] text-slate-400">{opt.subtitle}</div>
                </button>
              ))}
            </div>
          </div>

          {/* Primary Launch Button */}
          <div className="flex flex-col justify-between gap-3 lg:col-span-2">
            <div className="rounded-xl border border-slate-800 bg-slate-950/60 p-3 text-[11px] text-slate-400">
              <div className="font-semibold text-slate-200">End-to-End Pipeline</div>
              <ul className="mt-1 space-y-0.5">
                <li>1. Blocky402 x402 Signal</li>
                <li>2. 4-Agent LLM Debate</li>
                <li>3. SaucerSwap + Bloxchain</li>
                <li>4. ENSv2 + HCS Proof</li>
              </ul>
            </div>

            <button
              type="button"
              onClick={() => void handleRunAutonomousRound()}
              disabled={runningRound}
              className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-emerald-500 px-4 py-3 text-sm font-bold text-slate-950 shadow-lg shadow-emerald-950/60 transition hover:bg-emerald-400 disabled:cursor-not-allowed disabled:opacity-60"
            >
              {runningRound ? (
                <>
                  <RefreshCw className="h-4 w-4 animate-spin" />
                  Executing Round...
                </>
              ) : (
                <>
                  <Play className="h-4 w-4 fill-current" />
                  Run Live Round
                </>
              )}
            </button>
          </div>
        </div>

        {roundError && (
          <div className="mt-4 rounded-xl border border-rose-500/40 bg-rose-950/30 p-3.5 text-xs text-rose-200">
            <strong>Round Execution Error:</strong> {roundError}
          </div>
        )}
      </section>

      {/* 4-Card Live Adversarial Debate Arena */}
      <section className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="flex items-center gap-2 text-sm font-semibold uppercase tracking-wider text-slate-300">
            <Bot className="h-4 w-4 text-emerald-400" />
            4-Agent Adversarial Debate Arena
          </h2>
          {lastRound && (
            <div className="flex flex-wrap items-center gap-2 text-xs">
              <span
                className={`rounded-full border px-3 py-0.5 font-mono font-semibold ${verdictBadgeClass(
                  lastRound.decision.verdict,
                )}`}
              >
                {lastRound.decision.verdict} · {lastRound.decision.direction} (
                {lastRound.decision.approvedAmountHbar} HBAR)
              </span>
              <span className="inline-flex items-center gap-1 rounded-full border border-slate-700 bg-slate-900 px-2.5 py-0.5 font-mono text-[11px] text-slate-300">
                <Sparkles className="h-3 w-3 text-cyan-400" />
                LLM: {lastRound.llmProvider}
              </span>
            </div>
          )}
        </div>

        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-4">
          {(['macro', 'momentum', 'contrarian', 'risk'] as AgentRoleKey[]).map((role) => {
            const vote = lastRound?.votes.find((v) => v.agent === role);
            const ensAgent = ensAgents.find(
              (a) => a.label === role || a.label.startsWith(`${role}-`),
            );
            const hederaAcct = hederaState?.accounts.find((a) => a.roleKey === role);
            const isBacked = backedAgent === role;
            const meta = AGENT_LABELS[role];
            const ensip25Verified = vote?.ensip25Verified ?? ensAgent?.ensip25?.verified ?? false;
            const erc8004Id = vote?.erc8004Id ?? ensAgent?.ensip25?.agentId;

            return (
              <div
                key={role}
                className={`flex flex-col justify-between rounded-2xl border p-4 transition ${
                  isBacked
                    ? 'border-amber-500/50 bg-slate-900/95 shadow-lg shadow-amber-950/20'
                    : 'border-slate-800 bg-slate-900/80'
                }`}
              >
                <div>
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <div className="flex items-center gap-1.5">
                        <span className="font-mono text-sm font-bold text-white">
                          {vote?.ensName ?? ensAgent?.fullName ?? `${role}.darwindesk.eth`}
                        </span>
                        {isBacked && (
                          <span className="rounded bg-amber-500/20 px-1.5 py-0.5 text-[10px] font-semibold text-amber-300">
                            BACKED
                          </span>
                        )}
                      </div>
                      <div className="text-[11px] text-slate-400">
                        {meta.title} · {meta.style}
                      </div>
                    </div>

                    {vote ? (
                      <span
                        className={`rounded-lg border px-2 py-0.5 font-mono text-[11px] font-bold ${stanceBadgeClass(
                          vote.stance,
                        )}`}
                      >
                        {vote.stance}
                      </span>
                    ) : (
                      <span className="rounded-lg border border-slate-700 bg-slate-950 px-2 py-0.5 font-mono text-[10px] text-slate-400">
                        READY
                      </span>
                    )}
                  </div>

                  {/* Badges */}
                  <div className="mt-2.5 flex flex-wrap gap-1.5 text-[10px]">
                    {ensip25Verified && (
                      <span className="inline-flex items-center gap-1 rounded border border-emerald-500/30 bg-emerald-500/10 px-1.5 py-0.5 text-emerald-300">
                        <CheckCircle2 className="h-2.5 w-2.5" />
                        ENSIP-25
                      </span>
                    )}
                    {erc8004Id && (
                      <span className="rounded border border-slate-700 bg-slate-950 px-1.5 py-0.5 font-mono text-slate-300">
                        ERC-8004 #{erc8004Id}
                      </span>
                    )}
                    {vote && (
                      <span className="rounded border border-cyan-500/30 bg-cyan-500/10 px-1.5 py-0.5 font-mono text-cyan-300">
                        {vote.provider}
                      </span>
                    )}
                  </div>

                  {/* Vote Thesis & Confidence */}
                  {vote ? (
                    <div className="mt-3 space-y-2.5">
                      <div>
                        <div className="mb-1 flex items-center justify-between text-[11px] text-slate-400">
                          <span>Confidence</span>
                          <span className="font-mono font-semibold text-white">
                            {vote.confidence}% · {vote.proposedAmountHbar} HBAR
                          </span>
                        </div>
                        <div className="h-1.5 w-full overflow-hidden rounded-full bg-slate-800">
                          <div
                            className="h-full rounded-full bg-emerald-400 transition-all"
                            style={{ width: `${vote.confidence}%` }}
                          />
                        </div>
                      </div>
                      <p className="text-xs leading-relaxed text-slate-200">{vote.thesis}</p>
                      <div className="rounded-lg border border-slate-800 bg-slate-950/60 px-2.5 py-1.5 text-[11px] text-slate-400">
                        <span className="font-semibold text-slate-300">Catalyst:</span>{' '}
                        {vote.keyCatalyst}
                      </div>
                    </div>
                  ) : (
                    <p className="mt-3 text-xs leading-relaxed text-slate-500">
                      Click <strong className="text-slate-300">Run Live Round</strong> above to pay
                      0.001 HBAR via Blocky402 x402 and trigger {role}&apos;s live market analysis.
                    </p>
                  )}
                </div>

                {/* Hedera Wallet Footer */}
                <div className="mt-4 border-t border-slate-800/80 pt-2.5 text-[11px] text-slate-400">
                  <div className="flex items-center justify-between font-mono">
                    <span>Hedera {hederaAcct?.accountId ?? 'Unfunded'}</span>
                    <span>
                      {hederaAcct
                        ? `${Number(hederaAcct.hbarBalance).toFixed(2)} HBAR`
                        : '0 HBAR'}
                    </span>
                  </div>
                  {hederaAcct && Number(hederaAcct.sauceBalance) > 0 && (
                    <div className="mt-0.5 flex items-center justify-between font-mono text-emerald-400">
                      <span>SAUCE Balance</span>
                      <span>{Number(hederaAcct.sauceBalance).toFixed(4)} SAUCE</span>
                    </div>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      </section>

      {/* On-Chain Proof Receipt Strip */}
      {lastRound && (
        <section className="rounded-2xl border border-emerald-500/30 bg-slate-900/90 p-5">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <h3 className="flex items-center gap-2 text-sm font-semibold text-white">
              <CheckCircle2 className="h-4 w-4 text-emerald-400" />
              Round {lastRound.roundId} — Multi-Chain On-Chain Receipts
            </h3>
            <span className="font-mono text-xs text-slate-400">
              {lastRound.decision.rationale}
            </span>
          </div>

          <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-5">
            {/* 1. Blocky402 x402 */}
            <div className="rounded-xl border border-slate-800 bg-slate-950/80 p-3 text-xs">
              <div className="flex items-center gap-1.5 font-semibold text-violet-300">
                <Coins className="h-3.5 w-3.5" />
                1. Blocky402 x402
              </div>
              <div className="mt-1 font-mono text-[11px] text-slate-300">
                0.001 HBAR settled ({lastRound.x402Payment.flow})
              </div>
              <a
                href={lastRound.x402Payment.explorerUrl}
                target="_blank"
                rel="noreferrer"
                className="mt-2 inline-flex items-center gap-1 font-mono text-[11px] text-emerald-400 hover:underline"
              >
                {lastRound.x402Payment.transaction.slice(0, 18)}...
                <ExternalLink className="h-3 w-3" />
              </a>
            </div>

            {/* 2. SaucerSwap DeFi Swap */}
            <div className="rounded-xl border border-slate-800 bg-slate-950/80 p-3 text-xs">
              <div className="flex items-center gap-1.5 font-semibold text-emerald-300">
                <ArrowRightLeft className="h-3.5 w-3.5" />
                2. SaucerSwap V1
              </div>
              {lastRound.hederaSwap.executed && lastRound.hederaSwap.result ? (
                <>
                  <div className="mt-1 font-mono text-[11px] text-slate-300">
                    {formatSwapNumber(lastRound.hederaSwap.result.amountIn)}{' '}
                    {lastRound.hederaSwap.result.tokenInSymbol} -&gt;{' '}
                    {formatSwapNumber(lastRound.hederaSwap.result.expectedOut, 4)}{' '}
                    {lastRound.hederaSwap.result.tokenOutSymbol}
                  </div>
                  <a
                    href={lastRound.hederaSwap.result.explorerUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="mt-2 inline-flex items-center gap-1 font-mono text-[11px] text-emerald-400 hover:underline"
                  >
                    {lastRound.hederaSwap.result.txHash.slice(0, 18)}...
                    <ExternalLink className="h-3 w-3" />
                  </a>
                </>
              ) : (
                <div className="mt-1 text-[11px] text-amber-300">
                  {lastRound.hederaSwap.skippedReason ??
                    lastRound.hederaSwap.error ??
                    'Skipped'}
                </div>
              )}
            </div>

            {/* 3. Bloxchain Guardrail */}
            <div className="rounded-xl border border-slate-800 bg-slate-950/80 p-3 text-xs">
              <div className="flex items-center gap-1.5 font-semibold text-cyan-300">
                <ShieldAlert className="h-3.5 w-3.5" />
                3. Bloxchain Sepolia
              </div>
              <div className="mt-1 font-mono text-[11px] text-slate-300">
                {lastRound.sepoliaBloxchain.detail ??
                  lastRound.sepoliaBloxchain.error ??
                  lastRound.sepoliaBloxchain.actionType}
              </div>
              {lastRound.sepoliaBloxchain.explorerUrl && lastRound.sepoliaBloxchain.txHash && (
                <a
                  href={lastRound.sepoliaBloxchain.explorerUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="mt-2 inline-flex items-center gap-1 font-mono text-[11px] text-cyan-400 hover:underline"
                >
                  {lastRound.sepoliaBloxchain.txHash.slice(0, 18)}...
                  <ExternalLink className="h-3 w-3" />
                </a>
              )}
            </div>

            {/* 4. ENSv2 Signal */}
            <div className="rounded-xl border border-slate-800 bg-slate-950/80 p-3 text-xs">
              <div className="flex items-center gap-1.5 font-semibold text-emerald-300">
                <Layers className="h-3.5 w-3.5" />
                4. ENSv2 Signal
              </div>
              <div className="mt-1 font-mono text-[11px] text-slate-300">
                {lastRound.sepoliaEnsSignal.updated
                  ? `${lastRound.sepoliaEnsSignal.agentEnsName} -> ${lastRound.sepoliaEnsSignal.signalText}`
                  : lastRound.sepoliaEnsSignal.error ?? 'Skipped'}
              </div>
              {lastRound.sepoliaEnsSignal.explorerUrl && lastRound.sepoliaEnsSignal.txHash && (
                <a
                  href={lastRound.sepoliaEnsSignal.explorerUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="mt-2 inline-flex items-center gap-1 font-mono text-[11px] text-emerald-400 hover:underline"
                >
                  {lastRound.sepoliaEnsSignal.txHash.slice(0, 18)}...
                  <ExternalLink className="h-3 w-3" />
                </a>
              )}
            </div>

            {/* 5. HCS Audit Topic */}
            <div className="rounded-xl border border-slate-800 bg-slate-950/80 p-3 text-xs">
              <div className="flex items-center gap-1.5 font-semibold text-violet-300">
                <Zap className="h-3.5 w-3.5" />
                5. Hedera HCS Log
              </div>
              {lastRound.hcsAudit.published && lastRound.hcsAudit.result ? (
                <>
                  <div className="mt-1 font-mono text-[11px] text-slate-300">
                    Topic {lastRound.hcsAudit.result.topicId} · Seq #
                    {lastRound.hcsAudit.result.sequenceNumber} (
                    {lastRound.hcsAudit.result.payloadBytes}B)
                  </div>
                  <a
                    href={lastRound.hcsAudit.result.txExplorerUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="mt-2 inline-flex items-center gap-1 font-mono text-[11px] text-violet-400 hover:underline"
                  >
                    HashScan HCS Proof
                    <ExternalLink className="h-3 w-3" />
                  </a>
                </>
              ) : (
                <div className="mt-1 text-[11px] text-rose-300">
                  {lastRound.hcsAudit.error ?? 'Not published'}
                </div>
              )}
            </div>
          </div>
        </section>
      )}

      {/* Live HCS Mirror Node Audit Stream */}
      <section className="rounded-2xl border border-slate-800 bg-slate-900/75 p-5">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-sm font-semibold text-white">
              Immutable Hedera Consensus Service (HCS) Audit Trail
            </h3>
            <p className="text-xs text-slate-400">
              Live Mirror Node feed of consensus decision bundles anchored by DarwinDesk agents.
            </p>
          </div>
          {hederaState?.hcsTopicUrl && (
            <a
              href={hederaState.hcsTopicUrl}
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1 font-mono text-xs text-violet-300 hover:underline"
            >
              Topic {hederaState.hcsTopicId} on HashScan
              <ExternalLink className="h-3 w-3" />
            </a>
          )}
        </div>

        {hederaState && hederaState.recentHcsDecisions.length > 0 ? (
          <div className="space-y-2">
            {hederaState.recentHcsDecisions.map((msg) => {
              const p = msg.parsedJson;
              return (
                <div
                  key={`${msg.topicId}-${msg.sequenceNumber}`}
                  className="flex flex-col gap-2 rounded-xl border border-slate-800 bg-slate-950/70 p-3 text-xs sm:flex-row sm:items-center sm:justify-between"
                >
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="rounded bg-violet-500/20 px-2 py-0.5 font-mono text-[11px] font-semibold text-violet-300">
                      Seq #{msg.sequenceNumber}
                    </span>
                    {p ? (
                      <span className="font-mono text-slate-200">
                        Round {String(p.r ?? '')} · {String(p.a ?? '')} @ ${String(p.p ?? '')} ·{' '}
                        <strong className="text-emerald-300">{String(p.d ?? '')}</strong>
                      </span>
                    ) : (
                      <span className="truncate font-mono text-slate-300">{msg.decodedText}</span>
                    )}
                  </div>
                  <div className="font-mono text-[11px] text-slate-500">
                    ts {msg.consensusTimestamp}
                  </div>
                </div>
              );
            })}
          </div>
        ) : (
          <div className="rounded-xl border border-dashed border-slate-800 p-4 text-center text-xs text-slate-500">
            No HCS messages recorded on Mirror Node yet. Run{' '}
            <code className="font-mono text-slate-300">pnpm hedera:verify</code> or click{' '}
            <strong className="text-slate-300">Run Live Round</strong> to anchor the first audit
            bundle.
          </div>
        )}
      </section>
    </div>
  );
}
