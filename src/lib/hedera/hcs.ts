import {
  TopicCreateTransaction,
  TopicId,
  TopicMessageSubmitTransaction,
} from '@hiero-ledger/sdk';
import type { Client } from '@x402/hedera';
import { getHederaRuntimeConfig, hashscanTopicUrl, hashscanTxUrl } from './config';

export const HCS_SAFE_SINGLE_CHUNK_BYTES = 950;

export interface HcsVoteCompact {
  a: string; // agent label
  id8004?: string;
  s: 'BUY' | 'SELL' | 'HOLD';
  c: number; // confidence 0..100
  hbar: number;
}

export interface HcsDecisionBundleInput {
  roundId: string;
  asset: string;
  mode: string;
  /** Trade decision code (EXECUTE, HOLD_NO_INVENTORY, ...). */
  plan?: string;
  /** Agent label flagged for auto-prune this round. */
  pruneLabel?: string;
  priceUsd: number;
  change24hPct: number;
  x402Tx?: string;
  verdict: string;
  swapTx?: string;
  bloxTx?: string;
  ensTx?: string;
  votes: HcsVoteCompact[];
}

export interface HcsSubmitResult {
  topicId: string;
  sequenceNumber: string;
  transactionId: string;
  topicExplorerUrl: string;
  txExplorerUrl: string;
  payloadBytes: number;
  payloadJson: string;
}

export interface MirrorHcsMessage {
  sequenceNumber: number;
  consensusTimestamp: string;
  topicId: string;
  rawBase64: string;
  decodedText: string;
  parsedJson: Record<string, unknown> | null;
}

/**
 * Compacts a DarwinDesk decision bundle into <= 950 UTF-8 bytes so every audit record fits
 * cleanly inside a single HCS consensus message (< 1024 bytes).
 */
export function compactHcsPayload(input: HcsDecisionBundleInput): string {
  const base = {
    v: 1,
    ts: Math.floor(Date.now() / 1000),
    r: input.roundId.slice(0, 24),
    a: input.asset.slice(0, 10),
    m: input.mode.slice(0, 16),
    pl: input.plan?.slice(0, 20),
    pr: input.pruneLabel?.slice(0, 20),
    p: Number(input.priceUsd.toFixed(6)),
    c: Number(input.change24hPct.toFixed(2)),
    x: input.x402Tx?.slice(0, 48),
    d: input.verdict.slice(0, 24),
    vts: input.votes.slice(0, 4).map((v) => ({
      a: v.a.slice(0, 16),
      id: v.id8004?.slice(0, 12),
      s: v.s,
      c: Math.round(v.c),
      h: Number(v.hbar.toFixed(3)),
    })),
    tx: {
      s: input.swapTx?.slice(0, 68),
      bl: input.bloxTx?.slice(0, 68),
      e: input.ensTx?.slice(0, 68),
    },
  };

  let serialized = JSON.stringify(base);
  if (Buffer.byteLength(serialized, 'utf8') <= HCS_SAFE_SINGLE_CHUNK_BYTES) {
    return serialized;
  }

  // Fallback compaction: drop optional metadata before truncating
  const ultraCompact = {
    v: 1,
    ts: base.ts,
    r: base.r,
    a: base.a,
    m: base.m,
    pl: base.pl,
    pr: base.pr,
    p: base.p,
    d: base.d,
    x: base.x,
    vts: base.vts.map((v) => ({ a: v.a, s: v.s, c: v.c })),
    tx: {
      s: base.tx.s?.slice(0, 20),
      bl: base.tx.bl?.slice(0, 20),
      e: base.tx.e?.slice(0, 20),
    },
  };
  serialized = JSON.stringify(ultraCompact);
  if (Buffer.byteLength(serialized, 'utf8') <= HCS_SAFE_SINGLE_CHUNK_BYTES) {
    return serialized;
  }

  return Buffer.from(serialized, 'utf8').subarray(0, HCS_SAFE_SINGLE_CHUNK_BYTES).toString('utf8');
}

export async function createAuditTopic(
  client: Client,
  memo = 'DarwinDesk Multi-Agent DeFi Audit Trail',
): Promise<{ topicId: string; transactionId: string; explorerUrl: string }> {
  const operatorKey = client.operatorPublicKey;
  const tx = new TopicCreateTransaction().setTopicMemo(memo);
  if (operatorKey) {
    tx.setAdminKey(operatorKey);
  }
  const resp = await tx.execute(client as never);
  const receipt = await resp.getReceipt(client as never);
  if (!receipt.topicId) {
    throw new Error('TopicCreateTransaction completed without returning a topicId.');
  }
  const topicId = receipt.topicId.toString();
  return {
    topicId,
    transactionId: resp.transactionId.toString(),
    explorerUrl: hashscanTopicUrl(topicId),
  };
}

export async function publishDecisionToHcs(params: {
  client: Client;
  topicId?: string;
  bundle: HcsDecisionBundleInput;
}): Promise<HcsSubmitResult> {
  const topicId = params.topicId ?? getHederaRuntimeConfig().hcsTopicId;
  if (!topicId) {
    throw new Error('Missing HEDERA_HCS_TOPIC_ID. Run `pnpm hedera:bootstrap` first.');
  }

  const payloadJson = compactHcsPayload(params.bundle);
  const payloadBytes = Buffer.byteLength(payloadJson, 'utf8');

  const resp = await new TopicMessageSubmitTransaction()
    .setTopicId(TopicId.fromString(topicId))
    .setMessage(payloadJson)
    .setMaxChunks(1)
    .execute(params.client as never);

  const receipt = await resp.getReceipt(params.client as never);
  const seq = receipt.topicSequenceNumber?.toString() ?? '0';
  const txId = resp.transactionId.toString();

  return {
    topicId,
    sequenceNumber: seq,
    transactionId: txId,
    topicExplorerUrl: hashscanTopicUrl(topicId),
    txExplorerUrl: hashscanTxUrl(txId),
    payloadBytes,
    payloadJson,
  };
}

export async function fetchRecentHcsDecisions(
  topicId?: string,
  limit = 8,
): Promise<MirrorHcsMessage[]> {
  const cfg = getHederaRuntimeConfig();
  const targetTopic = topicId ?? cfg.hcsTopicId;
  if (!targetTopic) {
    return [];
  }

  try {
    const res = await fetch(
      `${cfg.mirrorUrl}/topics/${encodeURIComponent(targetTopic)}/messages?order=desc&limit=${limit}`,
      { signal: AbortSignal.timeout(8_000), cache: 'no-store' },
    );
    if (!res.ok) return [];
    const json = (await res.json()) as {
      messages?: Array<{
        sequence_number?: number;
        consensus_timestamp?: string;
        topic_id?: string;
        message?: string;
      }>;
    };

    return (json.messages ?? []).map((msg) => {
      const rawBase64 = msg.message ?? '';
      const decodedText = rawBase64 ? Buffer.from(rawBase64, 'base64').toString('utf8') : '';
      let parsedJson: Record<string, unknown> | null = null;
      try {
        parsedJson = JSON.parse(decodedText) as Record<string, unknown>;
      } catch {
        parsedJson = null;
      }
      return {
        sequenceNumber: msg.sequence_number ?? 0,
        consensusTimestamp: msg.consensus_timestamp ?? '',
        topicId: msg.topic_id ?? targetTopic,
        rawBase64,
        decodedText,
        parsedJson,
      };
    });
  } catch {
    return [];
  }
}
