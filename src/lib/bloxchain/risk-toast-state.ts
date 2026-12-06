import type { RiskWatchDecisionLog, RiskWatchRunResult } from './risk-watch';

export interface DecisionLogEntry extends RiskWatchDecisionLog {
  checkedAt: string;
}

export interface RiskToastEvent {
  id: string;
  action: 'APPROVED' | 'CANCELLED';
  holdId: string;
  tokenSymbol: string;
  amount: string;
  reason: string;
  explorerUrl?: string;
  createdAtMs: number;
}

/**
 * Pure state transition helper for Risk Agent watcher poll results.
 * Merges live decision log entries, tracks newly settled hold IDs, and emits
 * deduplicated toast events whenever a hold transitions to APPROVED or CANCELLED.
 */
export function reduceRiskWatchUpdate(params: {
  result: RiskWatchRunResult;
  prevLog: DecisionLogEntry[];
  prevSettledIds: Record<string, boolean>;
  seenToastKeys: Record<string, boolean>;
  nowMs?: number;
}): {
  nextLog: DecisionLogEntry[];
  nextSettledIds: Record<string, boolean>;
  nextSeenToastKeys: Record<string, boolean>;
  newToasts: RiskToastEvent[];
  hasSettlement: boolean;
} {
  const { result, prevLog, prevSettledIds, seenToastKeys } = params;
  const nowMs = params.nowMs ?? Date.now();

  if (result.decisions.length === 0) {
    return {
      nextLog: prevLog,
      nextSettledIds: prevSettledIds,
      nextSeenToastKeys: seenToastKeys,
      newToasts: [],
      hasSettlement: false,
    };
  }

  const nextSettledIds = { ...prevSettledIds };
  const nextSeenToastKeys = { ...seenToastKeys };
  const newToasts: RiskToastEvent[] = [];

  const fresh: DecisionLogEntry[] = result.decisions.map((d) => {
    if (d.action === 'CANCELLED' || d.action === 'APPROVED') {
      nextSettledIds[d.holdId] = true;
      const toastKey = `${d.holdId}:${d.action}:${d.txHash ?? ''}`;
      if (!nextSeenToastKeys[toastKey]) {
        nextSeenToastKeys[toastKey] = true;
        newToasts.push({
          id: toastKey,
          action: d.action,
          holdId: d.holdId,
          tokenSymbol: d.tokenSymbol,
          amount: d.amount,
          reason: d.reason,
          explorerUrl: d.explorerUrl,
          createdAtMs: nowMs,
        });
      }
    }
    return { ...d, checkedAt: result.checkedAt };
  });

  const terminalHistory = prevLog.filter(
    (e) => e.action === 'CANCELLED' || e.action === 'APPROVED',
  );
  const freshKey = new Set(fresh.map((d) => `${d.holdId}:${d.action}`));
  const nextLog = [
    ...fresh,
    ...terminalHistory.filter((d) => !freshKey.has(`${d.holdId}:${d.action}`)),
  ].slice(0, 12);

  return {
    nextLog,
    nextSettledIds,
    nextSeenToastKeys,
    newToasts,
    hasSettlement: newToasts.length > 0,
  };
}
