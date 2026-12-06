import type { FleetAgentId } from '../config/fleet';
import type { MirrorHcsMessage } from './hcs';

export interface HcsReplayVote {
  agent?: FleetAgentId;
  label: string;
  erc8004Id?: string;
  stance: 'BUY' | 'SELL' | 'HOLD';
  confidence: number;
  proposedAmountHbar?: number;
}

export interface ParsedHcsReplay {
  sequenceNumber: number;
  topicId: string;
  consensusTimestamp: string;
  roundId: string;
  asset: string;
  mode: string;
  decisionCode: string;
  verdictRaw: string;
  direction: 'BUY' | 'SELL' | 'HOLD';
  priceUsd?: number;
  change24hPct?: number;
  avgNotionalHbar?: number;
  pruneLabel?: string;
  x402Tx?: string;
  swapTx?: string;
  bloxTx?: string;
  ensTx?: string;
  votes: HcsReplayVote[];
  prettyJson: string;
  isCompactPayload: boolean;
}

const KNOWN_ROLES: FleetAgentId[] = ['regime', 'momentum', 'contrarian', 'risk'];

function inferAgentRole(label: string): FleetAgentId | undefined {
  const normalized = label.trim().toLowerCase();
  return KNOWN_ROLES.find((role) => normalized === role || normalized.startsWith(`${role}-`));
}

function parseStance(value: unknown): 'BUY' | 'SELL' | 'HOLD' {
  const s = typeof value === 'string' ? value.toUpperCase() : '';
  if (s === 'BUY' || s === 'SELL' || s === 'HOLD') return s;
  return 'HOLD';
}

function inferDirection(verdictRaw: string, votes: HcsReplayVote[]): 'BUY' | 'SELL' | 'HOLD' {
  const upper = verdictRaw.toUpperCase();
  if (upper.includes(':BUY') || upper === 'BUY') return 'BUY';
  if (upper.includes(':SELL') || upper === 'SELL') return 'SELL';
  if (upper.includes(':HOLD') || upper === 'HOLD') return 'HOLD';

  let buyWeight = 0;
  let sellWeight = 0;
  for (const v of votes) {
    if (v.stance === 'BUY') buyWeight += Math.max(1, v.confidence);
    if (v.stance === 'SELL') sellWeight += Math.max(1, v.confidence);
  }
  if (buyWeight > sellWeight) return 'BUY';
  if (sellWeight > buyWeight) return 'SELL';
  return 'HOLD';
}

/**
 * Normalizes a Mirror Node HCS message into a read-only debate replay bundle.
 * Gracefully handles full v1 audit bundles, older partial bundles, and non-JSON records.
 */
export function parseHcsReplayMessage(
  msg: MirrorHcsMessage,
  fallbackTopicId = '',
): ParsedHcsReplay {
  const p = msg.parsedJson;
  const topicId = msg.topicId || fallbackTopicId;

  if (!p) {
    return {
      sequenceNumber: msg.sequenceNumber,
      topicId,
      consensusTimestamp: msg.consensusTimestamp,
      roundId: `hcs-seq-${msg.sequenceNumber}`,
      asset: 'HCS',
      mode: 'raw-record',
      decisionCode: 'RAW_RECORD',
      verdictRaw: msg.decodedText.slice(0, 48) || 'Raw HCS Record',
      direction: 'HOLD',
      votes: [],
      prettyJson: msg.decodedText || '(empty payload)',
      isCompactPayload: false,
    };
  }

  const rawVotes = Array.isArray(p.vts) ? p.vts : [];
  const votes: HcsReplayVote[] = rawVotes
    .filter((item): item is Record<string, unknown> => Boolean(item) && typeof item === 'object')
    .map((item, idx) => {
      const label = typeof item.a === 'string' && item.a.trim() ? item.a.trim() : `agent-${idx + 1}`;
      const confNum = Number(item.c);
      const hbarNum = Number(item.h ?? item.hbar);
      return {
        agent: inferAgentRole(label),
        label,
        erc8004Id: typeof item.id === 'string' ? item.id : typeof item.id8004 === 'string' ? item.id8004 : undefined,
        stance: parseStance(item.s),
        confidence: Number.isFinite(confNum) ? Math.max(0, Math.min(100, Math.round(confNum))) : 0,
        proposedAmountHbar: Number.isFinite(hbarNum) && hbarNum > 0 ? hbarNum : undefined,
      };
    });

  const verdictRaw = typeof p.d === 'string' && p.d.trim() ? p.d.trim() : 'HCS_RECORD';
  const decisionCode =
    typeof p.pl === 'string' && p.pl.trim() ? p.pl.trim() : verdictRaw;
  const priceNum = Number(p.p);
  const changeNum = Number(p.c);
  const sizedVotes = votes.filter((v) => typeof v.proposedAmountHbar === 'number');
  const avgNotionalHbar =
    sizedVotes.length > 0
      ? Number(
          (
            sizedVotes.reduce((sum, v) => sum + (v.proposedAmountHbar ?? 0), 0) / sizedVotes.length
          ).toFixed(3),
        )
      : undefined;

  const txObj =
    p.tx && typeof p.tx === 'object' ? (p.tx as Record<string, unknown>) : undefined;

  return {
    sequenceNumber: msg.sequenceNumber,
    topicId,
    consensusTimestamp: msg.consensusTimestamp,
    roundId: typeof p.r === 'string' && p.r.trim() ? p.r.trim() : `hcs-seq-${msg.sequenceNumber}`,
    asset: typeof p.a === 'string' && p.a.trim() ? p.a.trim() : 'HBAR',
    mode: typeof p.m === 'string' && p.m.trim() ? p.m.trim() : 'audit',
    decisionCode,
    verdictRaw,
    direction: inferDirection(verdictRaw, votes),
    priceUsd: Number.isFinite(priceNum) && priceNum > 0 ? priceNum : undefined,
    change24hPct: Number.isFinite(changeNum) ? changeNum : undefined,
    avgNotionalHbar,
    pruneLabel: typeof p.pr === 'string' && p.pr.trim() ? p.pr.trim() : undefined,
    x402Tx: typeof p.x === 'string' && p.x.trim() ? p.x.trim() : undefined,
    swapTx: typeof txObj?.s === 'string' && txObj.s.trim() ? txObj.s.trim() : undefined,
    bloxTx: typeof txObj?.bl === 'string' && txObj.bl.trim() ? txObj.bl.trim() : undefined,
    ensTx: typeof txObj?.e === 'string' && txObj.e.trim() ? txObj.e.trim() : undefined,
    votes,
    prettyJson: JSON.stringify(p, null, 2),
    isCompactPayload: true,
  };
}
