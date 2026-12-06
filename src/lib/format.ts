/** "23h 59m 12s"; "Ready" once the release time has passed. */
export function formatCountdown(releaseAtMs: number, nowMs: number): string {
  const remaining = Math.floor((releaseAtMs - nowMs) / 1000);
  if (!(remaining > 0)) return 'Ready';
  const h = Math.floor(remaining / 3600);
  const m = Math.floor((remaining % 3600) / 60);
  const s = remaining % 60;
  return `${h}h ${String(m).padStart(2, '0')}m ${String(s).padStart(2, '0')}s`;
}

/** Formats remaining timelock countdown cleanly for both short (< 1h) and 24h windows. */
export function formatHoldCountdownLabel(releaseAtMs: number, nowMs: number): string {
  const remaining = Math.floor((releaseAtMs - nowMs) / 1000);
  if (!(remaining > 0)) return 'Timer expired — Risk Agent settling on-chain...';
  const h = Math.floor(remaining / 3600);
  const m = Math.floor((remaining % 3600) / 60);
  const s = remaining % 60;
  if (h < 1) {
    return `${String(m).padStart(2, '0')}m ${String(s).padStart(2, '0')}s remaining`;
  }
  return `${h}h ${String(m).padStart(2, '0')}m ${String(s).padStart(2, '0')}s remaining`;
}

export interface TimelockFraming {
  periodSeconds: number;
  durationLabel: string;
  isShortDemo: boolean;
  badgeText: string;
  subtitle: string;
}

/** Derives dynamic timelock display text from BasicAccount.getTimeLockPeriodInSec(). */
export function formatTimelockFraming(periodSecInput: number | string | undefined): TimelockFraming {
  const parsed = Number(periodSecInput);
  const periodSeconds = Number.isFinite(parsed) && parsed > 0 ? Math.round(parsed) : 86_400;

  let durationLabel: string;
  if (periodSeconds % 3600 === 0) {
    durationLabel = `${periodSeconds / 3600}h`;
  } else if (periodSeconds >= 60 && periodSeconds % 60 === 0) {
    durationLabel = `${periodSeconds / 60}m`;
  } else if (periodSeconds >= 3600) {
    durationLabel = `${(periodSeconds / 3600).toFixed(1)}h`;
  } else {
    durationLabel = `${periodSeconds}s`;
  }

  const isShortDemo = periodSeconds < 3600;
  const badgeText = isShortDemo
    ? `On-Chain Timelock: ${durationLabel} Demo Mode (24h in Production)`
    : `On-Chain Timelock: ${durationLabel} (Enforced by BasicAccount.sol)`;

  const subtitle = isShortDemo
    ? `Production vaults enforce a 24-hour settlement window. Configured on-chain to ${durationLabel} on Sepolia so judges can verify live timelock expiry and autonomous Risk Agent execution without waiting a full day.`
    : "ParticleCS's canonical BasicAccount enforces an immutable 24h floor (MIN_TIME_LOCK_PERIOD = 1 days). The autonomous Risk Agent monitors live Binance metrics & hold velocity every 15s (and headlessly via GitHub Actions), auto-cancelling anomalies immediately and auto-approving after expiry.";

  return {
    periodSeconds,
    durationLabel,
    isShortDemo,
    badgeText,
    subtitle,
  };
}

/** "YYYY-MM-DD HH:mm:ss" in local time. */
export function formatTimestamp(ms: number): string {
  const d = new Date(ms);
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}`;
}

/** "5m ago", "3h ago", "2d ago". */
export function formatRelative(ms: number, nowMs: number): string {
  const s = Math.max(0, Math.floor((nowMs - ms) / 1000));
  if (s < 60) return `${s}s ago`;
  if (s < 3600) return `${Math.floor(s / 60)}m ago`;
  if (s < 86_400) return `${Math.floor(s / 3600)}h ago`;
  return `${Math.floor(s / 86_400)}d ago`;
}
