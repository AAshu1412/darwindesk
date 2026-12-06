/**
 * Fixed read-only desk policy constants & parser helpers.
 * Owner kill switch and on-chain policy mutations have been removed.
 */
import { DEFAULT_OWNER_POLICY, type DeskPolicy } from '../config/fleet';

export const DESK_POLICY_TEXT_KEY = 'darwindesk.policy';

/** Validates + clamps a serialized policy string; malformed input falls back to defaults. */
export function parseDeskPolicy(text: string | null | undefined): DeskPolicy {
  const policy: DeskPolicy = { ...DEFAULT_OWNER_POLICY };
  if (!text) return policy;
  try {
    const raw = JSON.parse(text) as { paused?: unknown; cap?: unknown };
    if (typeof raw.paused === 'boolean') policy.paused = raw.paused;
    const cap = Number(raw.cap);
    if (Number.isFinite(cap)) {
      policy.maxInstantTradeHbar = Math.min(policy.maxCap, Math.max(policy.minCap, Number(cap.toFixed(2))));
    }
  } catch {
    // Malformed record: keep defaults.
  }
  return policy;
}

export function serializeDeskPolicy(policy: Pick<DeskPolicy, 'paused' | 'maxInstantTradeHbar'>): string {
  return JSON.stringify({ paused: policy.paused, cap: Number(policy.maxInstantTradeHbar.toFixed(2)) });
}

export function getFixedDeskPolicy(): DeskPolicy {
  return { ...DEFAULT_OWNER_POLICY };
}
