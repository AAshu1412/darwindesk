/**
 * PnL scoring from the HCS audit trail (pure, no I/O).
 * Rule: a BUY/SELL call wins when the next recorded price for the same asset moved in its direction.
 * PnL% = sum of signed returns; HOLD scores 0 and does not affect W/L or streaks.
 */
import { RETIRED_AGENTS, type DeskPolicy } from '../config/fleet';

export interface HcsRoundRecord {
  ts: number;
  asset: string;
  priceUsd: number;
  votes: Array<{ label: string; stance: 'BUY' | 'SELL' | 'HOLD'; confidence: number }>;
}

export interface AgentScore {
  label: string;
  rounds: number;
  wins: number;
  losses: number;
  pnlPct: number;
  /** Losses in a row at the end of the scored history. */
  consecutiveMisses: number;
  /** Confidence-weighted (+c/100 win, -c/100 loss) sum over the last 10 scored calls. */
  rollingScore: number;
  scoredCalls: number;
}

export interface PruneDecision {
  label: string;
  reason: string;
  score: AgentScore;
}

const ROLLING_WINDOW = 10;
const MIN_SCORED_CALLS_TO_PRUNE = 3;

/** Parses compact HCS JSON payloads (v1 schema from compactHcsPayload) into round records. */
export function parseHcsRounds(payloads: Array<Record<string, unknown> | null>): HcsRoundRecord[] {
  const rounds: HcsRoundRecord[] = [];
  for (const p of payloads) {
    if (!p || !Array.isArray(p.vts)) continue;
    const ts = Number(p.ts);
    const priceUsd = Number(p.p);
    const asset = typeof p.a === 'string' ? p.a : '';
    if (!asset || !Number.isFinite(ts) || !(priceUsd > 0)) continue;
    const votes = (p.vts as Array<Record<string, unknown>>)
      .filter((v) => typeof v.a === 'string' && ['BUY', 'SELL', 'HOLD'].includes(String(v.s)))
      .map((v) => ({
        label: String(v.a),
        stance: v.s as 'BUY' | 'SELL' | 'HOLD',
        confidence: Number(v.c) || 0,
      }));
    rounds.push({ ts, asset, priceUsd, votes });
  }
  return rounds.sort((a, b) => a.ts - b.ts);
}

function isRetired(label: string): boolean {
  const base = label.replace(/-v\d+$/, '');
  return (RETIRED_AGENTS as readonly string[]).includes(base);
}

/**
 * Scores every agent label (generation labels like "momentum-v2" score separately).
 * `current` (this round's live price) resolves the most recent recorded calls.
 */
export function scoreAgentsFromHistory(
  history: HcsRoundRecord[],
  current?: { asset: string; priceUsd: number; ts: number },
): Record<string, AgentScore> {
  const points = [...history].sort((a, b) => a.ts - b.ts);
  const pricePoints: Array<{ asset: string; priceUsd: number; ts: number }> = points.map((r) => ({
    asset: r.asset,
    priceUsd: r.priceUsd,
    ts: r.ts,
  }));
  if (current && current.priceUsd > 0) pricePoints.push(current);

  const calls: Record<string, Array<{ ret: number; weight: number }>> = {};
  const scores: Record<string, AgentScore> = {};

  for (const round of points) {
    const next = pricePoints.find((pp) => pp.asset === round.asset && pp.ts > round.ts);
    const ret = next ? ((next.priceUsd - round.priceUsd) / round.priceUsd) * 100 : null;
    for (const vote of round.votes) {
      if (isRetired(vote.label)) continue;
      const s = (scores[vote.label] ??= {
        label: vote.label,
        rounds: 0,
        wins: 0,
        losses: 0,
        pnlPct: 0,
        consecutiveMisses: 0,
        rollingScore: 0,
        scoredCalls: 0,
      });
      s.rounds += 1;
      if (ret === null || vote.stance === 'HOLD') continue;
      const signed = vote.stance === 'BUY' ? ret : -ret;
      if (signed === 0) continue;
      s.scoredCalls += 1;
      s.pnlPct += signed;
      const weight = Math.max(0.1, Math.min(1, vote.confidence / 100));
      if (signed > 0) {
        s.wins += 1;
        s.consecutiveMisses = 0;
      } else {
        s.losses += 1;
        s.consecutiveMisses += 1;
      }
      (calls[vote.label] ??= []).push({ ret: signed, weight });
    }
  }

  for (const [label, list] of Object.entries(calls)) {
    const recent = list.slice(-ROLLING_WINDOW);
    scores[label].rollingScore = Number(
      recent.reduce((acc, c) => acc + (c.ret > 0 ? c.weight : -c.weight), 0).toFixed(2),
    );
  }
  for (const s of Object.values(scores)) s.pnlPct = Number(s.pnlPct.toFixed(2)) || 0;
  return scores;
}

/** "+1.40% | 5 rounds | 4W-1L" */
export function formatPnl(score: Pick<AgentScore, 'pnlPct' | 'rounds' | 'wins' | 'losses'> | undefined): string {
  if (!score) return '0.00% | 0 rounds | 0W-0L';
  const sign = score.pnlPct > 0 ? '+' : '';
  return `${sign}${score.pnlPct.toFixed(2)}% | ${score.rounds} rounds | ${score.wins}W-${score.losses}L`;
}

/** At most one prune per round: the worst-scoring active agent that breaches the owner policy. */
export function pickPruneCandidate(
  scores: Record<string, AgentScore>,
  policy: Pick<DeskPolicy, 'autoPruneConsecutiveMisses' | 'autoPruneScoreFloor'>,
  activeLabels: readonly string[],
): PruneDecision | null {
  const breaching = activeLabels
    .map((l) => scores[l])
    .filter(
      (s): s is AgentScore =>
        Boolean(s) &&
        s.scoredCalls >= MIN_SCORED_CALLS_TO_PRUNE &&
        (s.consecutiveMisses >= policy.autoPruneConsecutiveMisses || s.rollingScore <= policy.autoPruneScoreFloor),
    )
    .sort((a, b) => a.rollingScore - b.rollingScore);
  const worst = breaching[0];
  if (!worst) return null;
  const reason =
    worst.consecutiveMisses >= policy.autoPruneConsecutiveMisses
      ? `${worst.consecutiveMisses} consecutive misses (limit ${policy.autoPruneConsecutiveMisses})`
      : `rolling score ${worst.rollingScore.toFixed(2)} <= ${policy.autoPruneScoreFloor.toFixed(1)}`;
  return { label: worst.label, reason, score: worst };
}
