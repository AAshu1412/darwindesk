'use client';

import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { motion } from 'motion/react';
import {
  AlertTriangle,
  ArrowRightLeft,
  Check,
  Coins,
  Flame,
  Gauge,
  Layers,
  Minus,
  Newspaper,
  Play,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Trophy,
  Waves,
  X,
  Zap,
} from 'lucide-react';
import type { AutonomousRoundResult } from '@/lib/agents/debate';
import type { RoundScenarioMode } from '@/lib/agents/llm';
import type { FleetSnapshot } from '@/lib/ens/fleet';
import type { DeskHederaAccountView } from '@/lib/hedera/accounts';
import type { SaucePoolQuote } from '@/lib/hedera/defi';
import type { MirrorHcsMessage } from '@/lib/hedera/hcs';
import type { LiveMarketIntelligence, SupportedMarketAsset } from '@/lib/hedera/market-data';
import {
  Button,
  Card,
  Code,
  Disclosure,
  ExtLink,
  Notice,
  Pill,
  Reveal,
  SectionTitle,
  Segmented,
  Skeleton,
  TONE_BG,
  TONE_TEXT,
  cx,
  type Tone,
} from './ui/kit';
import { formatConsensusTime, formatUsd, toNumber } from './ui/format';
import {
  AgentAvatar,
  AnimatedNumber,
  Delta,
  HeroFigure,
  Meter,
  MeterList,
  SegmentedBar,
  StatTile,
  type MeterRow,
  type SegmentPart,
} from './ui/viz';
import { AGENT_ROLES, ROLE_IDENTITY, type AgentRoleKey } from './ui/roles';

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

const SCENARIO_OPTIONS: Array<{
  id: RoundScenarioMode;
  label: string;
  subtitle: string;
  tone: Tone;
}> = [
  {
    id: 'normal',
    label: 'Live Consensus Trade',
    subtitle: 'x402 + LLM Debate + SaucerSwap + Bloxchain Meta-Tx + ENSv2 + HCS',
    tone: 'up',
  },
  {
    id: 'oversized-hold',
    label: 'Oversized Trade -> Bloxchain Hold',
    subtitle: 'Risk holds trade; Bloxchain queues 24h Timelock Hold',
    tone: 'hold',
  },
  {
    id: 'rogue-block',
    label: 'Rogue Agent -> Bloxchain Reject',
    subtitle: 'Simulated rogue contract call rejected on-chain via PolicyGuard',
    tone: 'down',
  },
];

const ASSETS: SupportedMarketAsset[] = ['HBAR', 'ETH', 'BTC'];

const PIPELINE = ['Blocky402 x402 Signal', '4-Agent LLM Debate', 'SaucerSwap + Bloxchain', 'ENSv2 + HCS Proof'];

function stanceTone(stance: 'BUY' | 'SELL' | 'HOLD'): Tone {
  if (stance === 'BUY') return 'up';
  if (stance === 'SELL') return 'down';
  return 'hold';
}

function verdictTone(verdict: AutonomousRoundResult['decision']['verdict']): Tone {
  if (verdict === 'EXECUTE_NORMAL') return 'up';
  if (verdict === 'HOLD_OVERSIZED') return 'hold';
  return 'down';
}

const VERDICT_LABEL: Record<string, string> = {
  EXECUTE_NORMAL: 'Execute',
  HOLD_OVERSIZED: 'Hold for review',
  BLOCK_ROGUE: 'Blocked',
};

function decisionTone(decision: string): Tone {
  if (decision.includes('EXECUTE')) return 'up';
  if (decision.includes('HOLD')) return 'hold';
  if (decision.includes('BLOCK') || decision.includes('REJECT')) return 'down';
  return 'neutral';
}

function formatPrice(n: number): string {
  return n < 1 ? `$${n.toFixed(4)}` : formatUsd(n);
}

function formatSwapNumber(raw: string, decimals?: number): string {
  const numeric = Number.parseFloat(String(raw).trim());
  if (!Number.isFinite(numeric)) return String(raw);
  if (typeof decimals === 'number') return numeric.toFixed(decimals);
  return Number(numeric.toFixed(6)).toString();
}

/**
 * Turns a raw revert message (often hundreds of hex characters) into one
 * readable line plus, when the node returned one, the decoded revert reason.
 */
function summarizeError(raw: string): { headline: string; reason: string | null } {
  const shortHex = (h: string) => `${h.slice(0, 8)}…${h.slice(-4)}`;
  const first = raw.split('|')[0] ?? raw;
  let headline = first
    .replace(/\(\s*0x[0-9a-fA-F]{24,}\s*\)/g, '')
    .replace(/0x[0-9a-fA-F]{24,}/g, shortHex)
    .replace(/\s+/g, ' ')
    .trim();
  if (headline.length > 140) headline = `${headline.slice(0, 139)}…`;
  const match = raw.match(/error=([^|(]+)/i);
  const reason = match
    ? match[1]
        .replace(/^\S\s+(?=[A-Z])/, '') // drop a stray ABI length byte before the decoded string
        .trim()
    : null;
  return { headline: headline || 'Transaction failed', reason: reason && reason !== headline ? reason : null };
}

/** Failed receipt: readable summary, explicit "no receipt" note, raw error tucked away. */
function FailureDetail({ message }: { message: string }) {
  const { headline, reason } = summarizeError(message);
  // Only offer the raw text when it holds more than the summary already shows.
  const hasMoreDetail = message.trim() !== headline && message.trim() !== reason;
  return (
    <div className="space-y-2">
      <div className="rounded-xl bg-down/10 p-3 ring-1 ring-inset ring-down/25">
        <div className="text-[14px] font-medium leading-snug text-down-text">{reason ?? headline}</div>
        {reason && <div className="mt-1 text-[13px] leading-snug text-fg-2">{headline}</div>}
        <div className="mt-2 text-[13px] text-fg-3">No explorer receipt — this step did not settle.</div>
      </div>
      {hasMoreDetail && (
      <Disclosure label="Raw error">
        <pre className="max-h-44 overflow-auto whitespace-pre-wrap break-all rounded-lg bg-black/30 p-3 font-mono text-[12.5px] leading-relaxed text-fg-2">
          {message}
        </pre>
      </Disclosure>
      )}
    </div>
  );
}

/** One node of the five-step on-chain receipt pipeline. */
function ReceiptStep({
  step,
  state,
  icon,
  title,
  index,
  last = false,
  children,
}: {
  step: number;
  state: 'ok' | 'skipped' | 'failed';
  icon: ReactNode;
  title: string;
  index: number;
  last?: boolean;
  children: ReactNode;
}) {
  const tone: Tone = state === 'ok' ? 'up' : state === 'skipped' ? 'hold' : 'down';
  const StatusIcon = state === 'ok' ? Check : state === 'skipped' ? Minus : X;
  return (
    <motion.li
      className="relative min-w-0"
      initial={{ opacity: 0, y: 16 }}
      whileInView={{ opacity: 1, y: 0 }}
      viewport={{ once: true }}
      transition={{ duration: 0.6, delay: index * 0.1, ease: [0.16, 1, 0.3, 1] }}
    >
      <div className="flex items-center">
        <span
          className={cx(
            'relative z-10 inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-full ring-1 ring-inset',
            state === 'ok' && 'bg-up/15 ring-up/40',
            state === 'skipped' && 'bg-hold/15 ring-hold/40',
            state === 'failed' && 'bg-down/15 ring-down/40',
            TONE_TEXT[tone],
          )}
          role="img"
          aria-label={`Step ${step}: ${state}`}
        >
          <StatusIcon className="h-4 w-4" strokeWidth={2.5} />
        </span>
        {!last && (
          <motion.span
            aria-hidden
            className="hidden h-px flex-1 origin-left bg-gradient-to-r from-white/25 to-white/5 xl:block"
            initial={{ scaleX: 0 }}
            whileInView={{ scaleX: 1 }}
            viewport={{ once: true }}
            transition={{ duration: 0.8, delay: 0.2 + index * 0.1, ease: [0.16, 1, 0.3, 1] }}
          />
        )}
      </div>
      <div className="mt-4 pr-4">
        <div className="flex items-center gap-1.5 text-[13.5px] text-fg-3">
          {icon}
          Step {step}
        </div>
        <div className="mt-1 text-[15.5px] font-semibold text-fg">{title}</div>
        <div className="mt-2 min-w-0 space-y-2 text-[14px] text-fg-2 [overflow-wrap:anywhere]">{children}</div>
      </div>
    </motion.li>
  );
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
  const headlines = activeIntel?.headlines.slice(0, 3) ?? [];

  const quote = activeIntel ? activeIntel.prices[selectedAsset] : null;
  const otherAssets = ASSETS.filter((a) => a !== selectedAsset);
  const alignRate = backingStats.rounds > 0 ? backingStats.aligned / backingStats.rounds : 0;

  const voteParts: SegmentPart[] = lastRound
    ? (['BUY', 'HOLD', 'SELL'] as const).map((stance) => ({
        key: stance,
        label: stance === 'BUY' ? 'Buy' : stance === 'HOLD' ? 'Hold' : 'Sell',
        value: lastRound.votes.filter((v) => v.stance === stance).length,
        tone: stanceTone(stance),
      }))
    : [];

  const confidenceRows: MeterRow[] = lastRound
    ? lastRound.votes.map((v) => ({
        key: v.agent,
        label: (
          <span className="flex items-center gap-2.5">
            <AgentAvatar kind={ROLE_IDENTITY[v.agent].shape} size="sm" />
            <span className="capitalize">{v.agent}</span>
          </span>
        ),
        sublabel: `${v.stance} · ${v.proposedAmountHbar} HBAR`,
        value: v.confidence,
        max: 100,
        display: `${v.confidence}%`,
        tone: stanceTone(v.stance),
      }))
    : [];

  const walletAccounts = AGENT_ROLES.map((role) => ({
    role,
    acct: hederaState?.accounts.find((a) => a.roleKey === role),
  }));
  const maxHbar = Math.max(1, ...walletAccounts.map((w) => toNumber(w.acct?.hbarBalance)));
  const walletRows: MeterRow[] = walletAccounts.map(({ role, acct }) => ({
    key: role,
    label: (
      <span className="flex items-center gap-2.5">
        <AgentAvatar kind={ROLE_IDENTITY[role].shape} size="sm" />
        <span className="capitalize">{role}</span>
      </span>
    ),
    sublabel: (
      <span className="font-mono">
        {acct?.accountId ?? 'Unfunded'}
        {acct && toNumber(acct.sauceBalance) > 0 ? ` · ${toNumber(acct.sauceBalance).toFixed(4)} SAUCE` : ''}
      </span>
    ),
    value: toNumber(acct?.hbarBalance),
    max: maxHbar,
    display: acct ? `${toNumber(acct.hbarBalance).toFixed(2)} ℏ` : '0 ℏ',
    tone: 'neutral',
  }));

  return (
    <div className="space-y-12">
      {/* ── Header ─────────────────────────────────────────────────────── */}
      <div className="space-y-5">
        <SectionTitle
          size="lg"
          eyebrow="DarwinDesk · Tri-protocol autonomous desk"
          title="Live Autonomous Trading Desk"
          description="AI trading desk agents pay for live market intelligence via Blocky402 x402 on Hedera testnet, debate across 4 independent strategies, execute swaps on SaucerSwap under Sepolia Bloxchain guardrails, update ENSv2 signals, and anchor proofs to HCS."
          actions={
            <>
              <Button
                onClick={() => void loadHederaState()}
                disabled={loadingState}
                busy={loadingState}
                icon={<RefreshCw className="h-4 w-4" />}
              >
                Refresh desk
              </Button>
              {hederaState?.hcsTopicId && hederaState.hcsTopicUrl && (
                <ExtLink href={hederaState.hcsTopicUrl} className="px-2">
                  HCS Topic {hederaState.hcsTopicId}
                </ExtLink>
              )}
            </>
          }
        />
        <div className="flex flex-wrap gap-2">
          <Pill tone="neutral" dot>
            <Layers className="h-3 w-3" />
            ENSv2 Sepolia · {ensAgents.length} agents · {verifiedEnsip25Count} ENSIP-25
          </Pill>
          <Pill tone="neutral" dot>
            <ShieldCheck className="h-3 w-3" />
            Bloxchain BasicAccount PolicyGuard
          </Pill>
          <Pill tone="neutral" dot>
            <Zap className="h-3 w-3" />
            Hedera Testnet · SaucerSwap + Blocky402 + HCS
          </Pill>
        </div>
      </div>

      {stateError && <Notice tone="down" title="Hedera state error">{stateError}</Notice>}

      {/* Setup Banner if Hedera accounts or HCS topic are not yet bootstrapped */}
      {!loadingState && hederaState && !hederaState.bootstrapped && (
        <Notice
          tone="hold"
          icon={<AlertTriangle className="h-4 w-4" />}
          title="Hedera Testnet bootstrap required before running live swaps & HCS rounds"
        >
          Fund <Code>DESK_OWNER</Code> (EVM alias) at{' '}
          <a
            href="https://portal.hedera.com/faucet"
            target="_blank"
            rel="noreferrer"
            className="text-accent underline underline-offset-2"
          >
            portal.hedera.com/faucet
          </a>{' '}
          (or set <Code>HEDERA_OPERATOR_ID</Code> &amp; <Code>HEDERA_OPERATOR_KEY</Code>), then run{' '}
          <Code>pnpm hedera:bootstrap</Code> and add the printed <Code>HEDERA_HCS_TOPIC_ID</Code> to{' '}
          <Code>.env</Code>.
        </Notice>
      )}

      {/* ── Market ─────────────────────────────────────────────────────── */}
      <Reveal>
        <Card className="overflow-hidden">
          <div className="grid lg:grid-cols-[1.55fr_1fr]">
            <div className="p-6 sm:p-9">
              <div className="flex flex-wrap items-center justify-between gap-4">
                <div className="flex items-center gap-2 text-[14.5px] text-fg-2">
                  <span className="relative inline-flex h-2 w-2">
                    <span className="absolute inset-0 animate-ping rounded-full bg-up opacity-60" />
                    <span className="relative h-2 w-2 rounded-full bg-up" />
                  </span>
                  Live spot feed
                </div>
                <Segmented
                  ariaLabel="Target asset"
                  layoutId="asset-pick"
                  size="sm"
                  value={selectedAsset}
                  onChange={setSelectedAsset}
                  options={ASSETS.map((a) => ({ value: a, label: a }))}
                />
              </div>

              <div className="mt-8">
                {quote ? (
                  <HeroFigure
                    label={`${selectedAsset} / USD · target asset for the next round`}
                    value={<AnimatedNumber key={selectedAsset} value={quote.priceUsd} format={formatPrice} />}
                    delta={<Delta value={quote.change24hPct} size="md" />}
                    caption="24h change · CoinGecko / Binance"
                  />
                ) : (
                  <div className="space-y-4" aria-label="Fetching CoinGecko / Binance ticker...">
                    <Skeleton className="h-4 w-48" />
                    <Skeleton className="h-16 w-72" />
                    <p className="text-[14px] text-fg-3">Fetching CoinGecko / Binance ticker...</p>
                  </div>
                )}
              </div>

              {activeIntel && (
                <div className="mt-8 grid grid-cols-2 gap-3">
                  {otherAssets.map((sym) => {
                    const q = activeIntel.prices[sym];
                    return (
                      <button
                        key={sym}
                        type="button"
                        onClick={() => setSelectedAsset(sym)}
                        className="group/asset rounded-2xl bg-white/[0.025] p-4 text-left ring-1 ring-inset ring-white/[0.05] transition-colors hover:bg-white/[0.05]"
                      >
                        <div className="flex items-center justify-between text-[14px] text-fg-2">
                          {sym}
                          <Delta value={q.change24hPct} />
                        </div>
                        <div className="mt-1.5 text-[22px] font-semibold tracking-[-0.025em] text-fg">
                          {formatPrice(q.priceUsd)}
                        </div>
                      </button>
                    );
                  })}
                </div>
              )}
            </div>

            <div className="grid grid-cols-2 gap-px border-t border-white/[0.06] bg-white/[0.06] lg:border-l lg:border-t-0">
              <div className="bg-surface p-6">
                <StatTile
                  icon={<Gauge className="h-3.5 w-3.5" />}
                  label="Market regime"
                  value={activeIntel ? activeIntel.sentiment.charAt(0) + activeIntel.sentiment.slice(1).toLowerCase() : '—'}
                  footer="Derived from 24h moves & headlines"
                />
              </div>
              <div className="bg-surface p-6">
                <StatTile
                  icon={<Waves className="h-3.5 w-3.5" />}
                  label="Realized volatility"
                  value={
                    activeIntel ? (
                      <AnimatedNumber value={activeIntel.realizedVolatilityPct} format={(n) => n.toFixed(2)} />
                    ) : (
                      '—'
                    )
                  }
                  unit={activeIntel ? '%' : undefined}
                  footer="Vol estimate feeding the risk agent"
                />
              </div>
              <div className="bg-surface p-6">
                <StatTile
                  icon={<ArrowRightLeft className="h-3.5 w-3.5" />}
                  label="SaucerSwap V1 · 0.1 HBAR buys"
                  value={activePool ? Number(activePool.expectedOutSauce).toFixed(4) : '—'}
                  unit={activePool ? 'SAUCE' : undefined}
                  footer={
                    <span className="font-mono">
                      Router {hederaState?.routerId ?? '0.0.19264'} · Token {hederaState?.sauceTokenId ?? '0.0.1183558'}
                    </span>
                  }
                />
              </div>
              <div className="bg-surface p-6">
                <StatTile
                  icon={<Coins className="h-3.5 w-3.5" />}
                  label="Blocky402 x402 · price per signal"
                  value="0.001"
                  unit="HBAR"
                  footer={
                    <span className="font-mono">
                      {hederaState?.blockyFeePayer ? `Fee payer ${hederaState.blockyFeePayer}` : 'hedera:testnet ready'}
                    </span>
                  }
                />
              </div>
            </div>
          </div>

          {headlines.length > 0 && (
            <div className="border-t border-white/[0.06] px-6 py-5 sm:px-9">
              <div className="mb-3 flex items-center gap-1.5 text-[13.5px] text-fg-3">
                <Newspaper className="h-3.5 w-3.5" /> RSS catalysts
              </div>
              <ul className="grid gap-x-6 gap-y-2 md:grid-cols-3">
                {headlines.map((headline, idx) => (
                  <li key={`${headline.source}-${idx}`} className="min-w-0">
                    <a
                      href={headline.link || '#'}
                      target="_blank"
                      rel="noreferrer"
                      className="group/news block rounded-xl p-2 -m-2 transition-colors hover:bg-white/[0.03]"
                    >
                      <span className="text-[13px] font-medium text-fg-3">{headline.source}</span>
                      <span className="mt-0.5 line-clamp-2 block text-[14.5px] leading-snug text-fg-2 transition-colors group-hover/news:text-fg">
                        {headline.title}
                      </span>
                    </a>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </Card>
      </Reveal>

      {/* ── Round composer ─────────────────────────────────────────────── */}
      <Reveal>
        <Card>
          <div className="grid lg:grid-cols-[1.1fr_1fr_0.85fr]">
            {/* Back an agent */}
            <div className="p-6 sm:p-8">
              <h3 className="text-[16px] font-semibold text-fg">Back an agent</h3>
              <p className="mt-1 text-[14px] text-fg-3">Your conviction pick for this round</p>
              <div role="radiogroup" aria-label="Back an agent" className="mt-5 grid grid-cols-2 gap-2.5">
                {AGENT_ROLES.map((role) => {
                  const active = backedAgent === role;
                  return (
                    <button
                      key={role}
                      type="button"
                      role="radio"
                      aria-checked={active}
                      onClick={() => setBackedAgent(role)}
                      className={cx(
                        'relative flex items-center gap-3 rounded-2xl p-3 text-left ring-1 ring-inset transition-[background-color,box-shadow] duration-300',
                        active ? 'bg-white/[0.07] ring-white/30' : 'bg-white/[0.02] ring-white/[0.06] hover:bg-white/[0.05]',
                      )}
                    >
                      <AgentAvatar kind={ROLE_IDENTITY[role].shape} size="sm" />
                      <span className="min-w-0">
                        <span className="block text-[14.5px] font-medium capitalize text-fg">{role}</span>
                        <span className="block truncate text-[12.5px] text-fg-3">{ROLE_IDENTITY[role].title}</span>
                      </span>
                      {active && (
                        <motion.span
                          layoutId="backed-check"
                          className="absolute right-2.5 top-2.5 inline-flex h-4 w-4 items-center justify-center rounded-full bg-fg text-canvas"
                        >
                          <Check className="h-2.5 w-2.5" strokeWidth={3} />
                        </motion.span>
                      )}
                    </button>
                  );
                })}
              </div>

              <div className="mt-7 border-t border-white/[0.06] pt-6">
                <StatTile
                  icon={<Trophy className="h-3.5 w-3.5" />}
                  label="Backed agent alignment score"
                  value={
                    <>
                      <AnimatedNumber value={backingStats.aligned} format={(n) => Math.round(n).toString()} />
                      <span className="text-fg-3"> / {backingStats.rounds}</span>
                    </>
                  }
                  unit="aligned rounds"
                  footer={
                    <>
                      Currently backing{' '}
                      <span className="font-mono text-fg-2">
                        {backedAgent}.{fleetSnapshot?.parentDomain ?? 'darwindesk.eth'}
                      </span>
                    </>
                  }
                >
                  <Meter value={alignRate * 100} tone="up" label="Alignment rate" />
                </StatTile>
              </div>
            </div>

            {/* Scenario */}
            <div className="border-t border-white/[0.06] p-6 sm:p-8 lg:border-l lg:border-t-0">
              <h3 className="text-[16px] font-semibold text-fg">Execution & guardrail scenario</h3>
              <p className="mt-1 text-[14px] text-fg-3">The policy decides — this picks what to test</p>
              <div role="radiogroup" aria-label="Execution scenario" className="mt-5 space-y-2.5">
                {SCENARIO_OPTIONS.map((opt) => {
                  const active = selectedMode === opt.id;
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      role="radio"
                      aria-checked={active}
                      onClick={() => setSelectedMode(opt.id)}
                      className={cx(
                        'flex w-full items-start gap-3.5 rounded-2xl p-4 text-left ring-1 ring-inset transition-[background-color,box-shadow] duration-300',
                        active ? 'bg-white/[0.07] ring-white/30' : 'bg-white/[0.02] ring-white/[0.06] hover:bg-white/[0.05]',
                      )}
                    >
                      <span
                        aria-hidden
                        className={cx(
                          'mt-0.5 inline-flex h-4 w-4 shrink-0 items-center justify-center rounded-full ring-1 ring-inset',
                          active ? 'ring-white/60' : 'ring-white/20',
                        )}
                      >
                        {active && (
                          <motion.span
                            layoutId="scenario-dot"
                            className={cx('h-2 w-2 rounded-full', TONE_BG[opt.tone])}
                          />
                        )}
                      </span>
                      <span className="min-w-0">
                        <span className="flex items-center gap-2 text-[15px] font-medium text-fg">
                          {opt.label}
                        </span>
                        <span className="mt-1 block text-[13.5px] leading-relaxed text-fg-3">{opt.subtitle}</span>
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Run */}
            <div className="flex flex-col border-t border-white/[0.06] bg-white/[0.015] p-6 sm:p-8 lg:border-l lg:border-t-0">
              <h3 className="text-[16px] font-semibold text-fg">End-to-end pipeline</h3>
              <ol className="mt-5 space-y-3.5">
                {PIPELINE.map((label, i) => (
                  <li key={label} className="flex items-center gap-3 text-[14.5px] text-fg-2">
                    <span
                      className={cx(
                        'tnum inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-[12.5px] font-medium ring-1 ring-inset transition-colors',
                        runningRound ? 'animate-pulse-soft bg-accent/15 text-accent ring-accent/40' : 'text-fg-3 ring-white/15',
                      )}
                      style={runningRound ? { animationDelay: `${i * 300}ms` } : undefined}
                    >
                      {i + 1}
                    </span>
                    {label}
                  </li>
                ))}
              </ol>

              <div className="mt-auto pt-8">
                <Button
                  variant="primary"
                  size="lg"
                  className="w-full"
                  onClick={() => void handleRunAutonomousRound()}
                  disabled={runningRound}
                  busy={runningRound}
                  icon={<Play className="h-4 w-4 fill-current" />}
                >
                  {runningRound ? 'Executing round…' : `Run live round · ${selectedAsset}`}
                </Button>
                <div className="mt-3 flex flex-wrap justify-center gap-1">
                  <Button variant="ghost" size="sm" onClick={onOpenBloxchainTab} icon={<ShieldCheck className="h-3.5 w-3.5" />}>
                    Inspect guardrails
                  </Button>
                  <Button variant="ghost" size="sm" onClick={onOpenEnsTab} icon={<Flame className="h-3.5 w-3.5" />}>
                    Prune worst agent & spawn v2
                  </Button>
                </div>
              </div>
            </div>
          </div>

          {roundError && (
            <div className="border-t border-white/[0.06] p-5">
              <Notice tone="down" title="Round execution error">
                {roundError}
              </Notice>
            </div>
          )}
        </Card>
      </Reveal>

      {/* ── Consensus ──────────────────────────────────────────────────── */}
      <section className="space-y-6">
        <SectionTitle
          eyebrow="Four strategies · one verdict"
          title="Agent debate"
          actions={
            lastRound && (
              <Pill tone="neutral">
                <Sparkles className="h-3 w-3" /> LLM: {lastRound.llmProvider}
              </Pill>
            )
          }
        />

        {lastRound ? (
          <motion.div
            key={lastRound.roundId}
            initial={{ opacity: 0, y: 16 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.7, ease: [0.16, 1, 0.3, 1] }}
          >
            <Card className="grid lg:grid-cols-[1fr_1.35fr]">
              <div className="p-6 sm:p-9">
                <div className="text-[14.5px] text-fg-2">Consensus verdict · round {lastRound.roundId}</div>
                <motion.div
                  initial={{ opacity: 0, scale: 0.92, filter: 'blur(8px)' }}
                  animate={{ opacity: 1, scale: 1, filter: 'blur(0px)' }}
                  transition={{ duration: 0.7, delay: 0.1, ease: [0.16, 1, 0.3, 1] }}
                  className={cx(
                    'mt-3 origin-left text-[3rem] font-semibold leading-none tracking-[-0.045em] sm:text-[3.75rem]',
                    TONE_TEXT[verdictTone(lastRound.decision.verdict)],
                  )}
                >
                  {VERDICT_LABEL[lastRound.decision.verdict] ?? lastRound.decision.verdict}
                </motion.div>
                <div className="mt-3 font-mono text-[13.5px] text-fg-3">{lastRound.decision.verdict}</div>

                <div className="mt-8 grid grid-cols-2 gap-6 border-t border-white/[0.06] pt-6">
                  <StatTile
                    label="Direction"
                    value={
                      <span className={TONE_TEXT[stanceTone(lastRound.decision.direction)]}>
                        {lastRound.decision.direction}
                      </span>
                    }
                  />
                  <StatTile
                    label="Approved size"
                    value={
                      <AnimatedNumber
                        value={toNumber(lastRound.decision.approvedAmountHbar)}
                        format={(n) => n.toLocaleString('en-US', { maximumFractionDigits: 2 })}
                      />
                    }
                    unit="HBAR"
                  />
                </div>
                <p className="mt-6 text-[14.5px] leading-relaxed text-fg-2">{lastRound.decision.rationale}</p>
              </div>

              <div className="border-t border-white/[0.06] p-6 sm:p-9 lg:border-l lg:border-t-0">
                <div className="text-[14.5px] font-medium text-fg">Vote split</div>
                <SegmentedBar parts={voteParts} className="mt-3" unitLabel=" votes" />
                <div className="mt-8 text-[14.5px] font-medium text-fg">Conviction by agent</div>
                <p className="mb-4 mt-0.5 text-[13.5px] text-fg-3">Bar = confidence · colour = stance</p>
                <MeterList rows={confidenceRows} />
              </div>
            </Card>
          </motion.div>
        ) : (
          <Card className="flex flex-col items-center px-6 py-14 text-center">
            <div className="flex gap-3" aria-hidden>
              {AGENT_ROLES.map((role, i) => (
                <motion.span
                  key={role}
                  animate={{ y: [0, -6, 0] }}
                  transition={{ duration: 2.4, repeat: Infinity, delay: i * 0.2, ease: 'easeInOut' }}
                >
                  <AgentAvatar kind={ROLE_IDENTITY[role].shape} />
                </motion.span>
              ))}
            </div>
            <h3 className="mt-6 text-[17px] font-semibold text-fg">The desk is waiting for its first round</h3>
            <p className="mt-2 max-w-md text-[14.5px] leading-relaxed text-fg-2">
              Run a live round to pay 0.001 HBAR via Blocky402 x402 and see all four agents argue, vote and
              reach a guarded verdict.
            </p>
          </Card>
        )}

        <div className="grid gap-5 md:grid-cols-2 xl:grid-cols-4">
          {AGENT_ROLES.map((role, cardIndex) => {
            const vote = lastRound?.votes.find((v) => v.agent === role);
            const ensAgent = ensAgents.find((a) => a.label === role || a.label.startsWith(`${role}-`));
            const isBacked = backedAgent === role;
            const meta = ROLE_IDENTITY[role];
            const ensip25Verified = vote?.ensip25Verified ?? ensAgent?.ensip25?.verified ?? false;
            const erc8004Id = vote?.erc8004Id ?? ensAgent?.ensip25?.agentId;

            return (
              <motion.div
                key={role}
                initial={{ opacity: 0, y: 20 }}
                whileInView={{ opacity: 1, y: 0 }}
                viewport={{ once: true, margin: '-40px' }}
                transition={{ duration: 0.7, delay: cardIndex * 0.08, ease: [0.16, 1, 0.3, 1] }}
              >
                <Card as="article" className={cx('flex h-full flex-col p-6', isBacked && 'ring-1 ring-white/25')}>
                  <div className="flex items-start justify-between gap-3">
                    <AgentAvatar kind={meta.shape} />
                    {vote ? (
                      <Pill key={`${lastRound?.roundId}-${role}`} tone={stanceTone(vote.stance)} className="text-[13.5px]">
                        {vote.stance}
                      </Pill>
                    ) : (
                      <Pill tone="outline">Ready</Pill>
                    )}
                  </div>
                  <div className="mt-4 flex items-center gap-2">
                    <h3 className="text-[16.5px] font-semibold text-fg">{meta.title}</h3>
                    {isBacked && <Pill tone="accent">Backed</Pill>}
                  </div>
                  <div className="mt-0.5 break-all font-mono text-[13px] text-fg-3">
                    {vote?.ensName ?? ensAgent?.fullName ?? `${role}.darwindesk.eth`}
                  </div>
                  <div className="mt-0.5 text-[13.5px] text-fg-3">{meta.style}</div>

                  {vote ? (
                    <div key={lastRound?.roundId} className="mt-6 flex flex-1 flex-col">
                      <div className="flex items-baseline gap-2">
                        <span className="text-[2.5rem] font-semibold leading-none tracking-[-0.04em] text-fg">
                          <AnimatedNumber value={vote.confidence} format={(n) => `${Math.round(n)}`} />
                          <span className="text-[1.25rem] text-fg-2">%</span>
                        </span>
                        <span className="text-[13.5px] text-fg-3">confidence</span>
                      </div>
                      <Meter value={vote.confidence} tone={stanceTone(vote.stance)} className="mt-3" label="Confidence" />
                      <div className="tnum mt-2 text-[13.5px] text-fg-2">
                        Proposes <span className="font-medium text-fg">{vote.proposedAmountHbar} HBAR</span>
                      </div>
                      <p className="mt-5 text-[14.5px] leading-relaxed text-fg-2">{vote.thesis}</p>
                      <div className="mt-4 rounded-xl bg-white/[0.03] px-3.5 py-2.5 text-[13.5px] leading-relaxed text-fg-2 ring-1 ring-inset ring-white/[0.05]">
                        <span className="font-medium text-fg">Catalyst · </span>
                        {vote.keyCatalyst}
                      </div>
                    </div>
                  ) : (
                    <p className="mt-6 flex-1 text-[14.5px] leading-relaxed text-fg-3">
                      Click <span className="text-fg">Run live round</span> above to pay 0.001 HBAR via Blocky402 x402
                      and trigger {role}&apos;s live market analysis.
                    </p>
                  )}

                  <div className="mt-5 flex flex-wrap gap-1.5 border-t border-white/[0.05] pt-4">
                    {ensip25Verified && (
                      <Pill tone="up">
                        <Check className="h-3 w-3" /> ENSIP-25
                      </Pill>
                    )}
                    {erc8004Id && <Pill tone="outline">ERC-8004 #{erc8004Id}</Pill>}
                    {vote && <Pill tone="neutral">{vote.provider}</Pill>}
                  </div>
                </Card>
              </motion.div>
            );
          })}
        </div>
      </section>

      {/* ── On-chain receipts ──────────────────────────────────────────── */}
      {lastRound && (
        <Reveal key={`receipts-${lastRound.roundId}`}>
          <Card className="p-6 sm:p-9">
            <SectionTitle
              eyebrow="Five chains of evidence"
              title={`Round ${lastRound.roundId} — on-chain receipts`}
              description="Every step of the round leaves a verifiable transaction."
            />
            <ol className="mt-9 grid gap-8 md:grid-cols-2 xl:grid-cols-5 xl:gap-0">
              <ReceiptStep index={0} step={1} state="ok" icon={<Coins className="h-3.5 w-3.5" />} title="Blocky402 x402">
                <div className="font-mono">0.001 HBAR settled ({lastRound.x402Payment.flow})</div>
                <ExtLink href={lastRound.x402Payment.explorerUrl} className="font-mono text-[13.5px]">
                  {lastRound.x402Payment.transaction.slice(0, 18)}...
                </ExtLink>
              </ReceiptStep>

              <ReceiptStep
                index={1}
                step={2}
                state={lastRound.hederaSwap.executed && lastRound.hederaSwap.result ? 'ok' : lastRound.hederaSwap.error ? 'failed' : 'skipped'}
                icon={<ArrowRightLeft className="h-3.5 w-3.5" />}
                title="SaucerSwap V1"
              >
                {lastRound.hederaSwap.executed && lastRound.hederaSwap.result ? (
                  <>
                    <div className="font-mono">
                      {formatSwapNumber(lastRound.hederaSwap.result.amountIn)} {lastRound.hederaSwap.result.tokenInSymbol} →{' '}
                      {formatSwapNumber(lastRound.hederaSwap.result.expectedOut, 4)}{' '}
                      {lastRound.hederaSwap.result.tokenOutSymbol}
                    </div>
                    <ExtLink href={lastRound.hederaSwap.result.explorerUrl} className="font-mono text-[13.5px]">
                      {lastRound.hederaSwap.result.txHash.slice(0, 18)}...
                    </ExtLink>
                  </>
                ) : lastRound.hederaSwap.error ? (
                  <FailureDetail message={lastRound.hederaSwap.error} />
                ) : (
                  <div>{lastRound.hederaSwap.skippedReason ?? 'Skipped'}</div>
                )}
              </ReceiptStep>

              <ReceiptStep
                index={2}
                step={3}
                state={lastRound.sepoliaBloxchain.error ? 'failed' : 'ok'}
                icon={<ShieldAlert className="h-3.5 w-3.5" />}
                title="Bloxchain Sepolia"
              >
                {lastRound.sepoliaBloxchain.error && !lastRound.sepoliaBloxchain.detail ? (
                  <FailureDetail message={lastRound.sepoliaBloxchain.error} />
                ) : (
                  <div className="break-words">
                    {lastRound.sepoliaBloxchain.detail ??
                      lastRound.sepoliaBloxchain.error ??
                      lastRound.sepoliaBloxchain.actionType}
                  </div>
                )}
                {lastRound.sepoliaBloxchain.explorerUrl && lastRound.sepoliaBloxchain.txHash && (
                  <ExtLink href={lastRound.sepoliaBloxchain.explorerUrl} className="font-mono text-[13.5px]">
                    {lastRound.sepoliaBloxchain.txHash.slice(0, 18)}...
                  </ExtLink>
                )}
              </ReceiptStep>

              <ReceiptStep
                index={3}
                step={4}
                state={lastRound.sepoliaEnsSignal.updated ? 'ok' : lastRound.sepoliaEnsSignal.error ? 'failed' : 'skipped'}
                icon={<Layers className="h-3.5 w-3.5" />}
                title="ENSv2 Signal"
              >
                {!lastRound.sepoliaEnsSignal.updated && lastRound.sepoliaEnsSignal.error ? (
                  <FailureDetail message={lastRound.sepoliaEnsSignal.error} />
                ) : (
                  <div className="break-words">
                    {lastRound.sepoliaEnsSignal.updated
                      ? `${lastRound.sepoliaEnsSignal.agentEnsName} → ${lastRound.sepoliaEnsSignal.signalText}`
                      : 'Skipped'}
                  </div>
                )}
                {lastRound.sepoliaEnsSignal.explorerUrl && lastRound.sepoliaEnsSignal.txHash && (
                  <ExtLink href={lastRound.sepoliaEnsSignal.explorerUrl} className="font-mono text-[13.5px]">
                    {lastRound.sepoliaEnsSignal.txHash.slice(0, 18)}...
                  </ExtLink>
                )}
              </ReceiptStep>

              <ReceiptStep
                index={4}
                step={5}
                last
                state={lastRound.hcsAudit.published && lastRound.hcsAudit.result ? 'ok' : 'failed'}
                icon={<Zap className="h-3.5 w-3.5" />}
                title="Hedera HCS Log"
              >
                {lastRound.hcsAudit.published && lastRound.hcsAudit.result ? (
                  <>
                    <div className="tnum font-mono">
                      Topic {lastRound.hcsAudit.result.topicId} · Seq #{lastRound.hcsAudit.result.sequenceNumber} (
                      {lastRound.hcsAudit.result.payloadBytes}B)
                    </div>
                    <ExtLink href={lastRound.hcsAudit.result.txExplorerUrl} className="text-[13.5px]">
                      HashScan HCS proof
                    </ExtLink>
                  </>
                ) : (
                  <FailureDetail message={lastRound.hcsAudit.error ?? 'Not published'} />
                )}
              </ReceiptStep>
            </ol>
          </Card>
        </Reveal>
      )}

      {/* ── Wallets + audit trail ──────────────────────────────────────── */}
      <div className="grid gap-5 lg:grid-cols-[1fr_1.6fr]">
        <Reveal>
          <Card className="h-full p-6 sm:p-7">
            <h3 className="text-[17px] font-semibold tracking-[-0.015em] text-fg">Agent wallets on Hedera</h3>
            <p className="mb-6 mt-1 text-[14px] text-fg-3">HBAR balance per agent · scaled to the largest</p>
            {hederaState ? (
              <MeterList rows={walletRows} />
            ) : (
              <div className="space-y-5">
                {AGENT_ROLES.map((r) => (
                  <Skeleton key={r} className="h-7 w-full" />
                ))}
              </div>
            )}
          </Card>
        </Reveal>

        <Reveal delay={0.08}>
          <Card className="h-full p-6 sm:p-7">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <h3 className="text-[17px] font-semibold tracking-[-0.015em] text-fg">
                  Hedera Consensus Service audit trail
                </h3>
                <p className="mt-1 text-[14px] text-fg-3">
                  Live Mirror Node feed of consensus decision bundles anchored by DarwinDesk agents.
                </p>
              </div>
              {hederaState?.hcsTopicUrl && (
                <ExtLink href={hederaState.hcsTopicUrl}>Topic {hederaState.hcsTopicId} on HashScan</ExtLink>
              )}
            </div>

            {hederaState && hederaState.recentHcsDecisions.length > 0 ? (
              <div className="-mx-2 mt-5 overflow-x-auto">
                <table className="w-full min-w-[34rem] text-[14px]">
                  <caption className="sr-only">Recent HCS consensus decisions</caption>
                  <thead>
                    <tr className="text-left text-[13px] text-fg-3">
                      <th className="px-2 pb-2.5 font-medium">Seq</th>
                      <th className="px-2 pb-2.5 font-medium">Round</th>
                      <th className="px-2 pb-2.5 font-medium">Asset</th>
                      <th className="px-2 pb-2.5 text-right font-medium">Price</th>
                      <th className="px-2 pb-2.5 font-medium">Decision</th>
                      <th className="px-2 pb-2.5 text-right font-medium">Time</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-white/[0.05]">
                    {hederaState.recentHcsDecisions.map((msg, i) => {
                      const p = msg.parsedJson;
                      const decision = p ? String(p.d ?? '') : '';
                      return (
                        <motion.tr
                          key={`${msg.topicId}-${msg.sequenceNumber}`}
                          initial={{ opacity: 0 }}
                          animate={{ opacity: 1 }}
                          transition={{ duration: 0.4, delay: i * 0.04 }}
                          className="transition-colors hover:bg-white/[0.02]"
                        >
                          <td className="tnum px-2 py-3 font-mono text-fg-2">#{msg.sequenceNumber}</td>
                          {p ? (
                            <>
                              <td className="max-w-[9rem] truncate px-2 py-3 font-mono text-fg-2" title={String(p.r ?? '')}>
                                {String(p.r ?? '')}
                              </td>
                              <td className="px-2 py-3 font-medium text-fg">{String(p.a ?? '')}</td>
                              <td className="tnum px-2 py-3 text-right text-fg">${String(p.p ?? '')}</td>
                              <td className="px-2 py-3">
                                <Pill tone={decisionTone(decision)}>{decision}</Pill>
                              </td>
                            </>
                          ) : (
                            <td colSpan={4} className="max-w-0 truncate px-2 py-3 font-mono text-fg-2">
                              {msg.decodedText}
                            </td>
                          )}
                          <td className="tnum px-2 py-3 text-right text-fg-3" title={`ts ${msg.consensusTimestamp}`}>
                            {formatConsensusTime(msg.consensusTimestamp)}
                          </td>
                        </motion.tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            ) : (
              <div className="mt-6 rounded-2xl border border-dashed border-white/10 p-6 text-center text-[14.5px] text-fg-3">
                No HCS messages recorded on Mirror Node yet. Run <Code>pnpm hedera:verify</Code> or click{' '}
                <span className="text-fg">Run live round</span> to anchor the first audit bundle.
              </div>
            )}
          </Card>
        </Reveal>
      </div>
    </div>
  );
}
