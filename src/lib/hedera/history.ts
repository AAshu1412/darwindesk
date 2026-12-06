/** Pure categorisation of Mirror Node transactions for the USER_WALLET profile history (unit-tested). */

export type HistoryCategory =
  | 'x402 Intel'
  | 'SaucerSwap'
  | 'Token Transfer'
  | 'Token Associate'
  | 'HCS Audit'
  | 'HBAR Transfer'
  | 'Bloxchain Hold'
  | 'Hold Cancelled'
  | 'Other';

export interface MirrorTransaction {
  consensus_timestamp: string;
  name: string;
  transaction_id: string;
  result?: string;
  entity_id?: string | null;
  transfers?: Array<{ account: string; amount: number }>;
  token_transfers?: Array<{ token_id: string; account: string; amount: number }>;
}

export function categorizeMirrorTx(
  tx: MirrorTransaction,
  ctx: { accountId: string; routerId: string; x402FeePayer: string },
): HistoryCategory {
  switch (tx.name) {
    case 'CRYPTOTRANSFER':
      // Blocky402 is the fee payer of every x402 settlement it submits.
      if (tx.transaction_id.startsWith(`${ctx.x402FeePayer}-`)) return 'x402 Intel';
      return tx.token_transfers?.some((t) => t.account === ctx.accountId) ? 'Token Transfer' : 'HBAR Transfer';
    case 'ETHEREUMTRANSACTION':
    case 'CONTRACTCALL':
      return tx.entity_id === ctx.routerId ? 'SaucerSwap' : 'Other';
    case 'TOKENASSOCIATE':
      return 'Token Associate';
    case 'CONSENSUSSUBMITMESSAGE':
      return 'HCS Audit';
    default:
      return 'Other';
  }
}

/** Mirror "1733299999.123456789" -> epoch ms. */
export function mirrorTimestampToMs(ts: string): number {
  return Math.round(Number(ts) * 1000);
}
