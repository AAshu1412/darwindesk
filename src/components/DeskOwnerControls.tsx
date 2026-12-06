'use client';

import { useCallback, useEffect, useState } from 'react';
import { OctagonAlert, Power, Save, ShieldCheck } from 'lucide-react';
import { DEFAULT_OWNER_POLICY, type DeskPolicy } from '@/lib/config/fleet';
import { HEDERA_ASSETS, HEDERA_ASSET_SYMBOLS } from '@/lib/config/tokens';
import { Button, Card, ExtLink, Notice, Pill, cx } from './ui/kit';

/** Owner policy lives on-chain (`darwindesk.policy` on darwindesk.eth); every save is one Sepolia tx. */
export function DeskOwnerControls({ onPolicy }: { onPolicy: (policy: DeskPolicy) => void }) {
  const [policy, setPolicy] = useState<DeskPolicy>(DEFAULT_OWNER_POLICY);
  const [capDraft, setCapDraft] = useState(DEFAULT_OWNER_POLICY.maxInstantTradeHbar);
  const [saving, setSaving] = useState<'cap' | 'pause' | null>(null);
  const [lastTx, setLastTx] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const apply = useCallback(
    (p: DeskPolicy) => {
      setPolicy(p);
      setCapDraft(p.maxInstantTradeHbar);
      onPolicy(p);
    },
    [onPolicy],
  );

  useEffect(() => {
    fetch('/api/desk/policy', { cache: 'no-store' })
      .then((r) => r.json())
      .then((d) => d.policy && apply(d.policy as DeskPolicy))
      .catch(() => undefined);
  }, [apply]);

  async function save(update: { paused?: boolean; maxInstantTradeHbar?: number }, kind: 'cap' | 'pause') {
    setSaving(kind);
    setError(null);
    try {
      const res = await fetch('/api/desk/policy', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(update),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Policy update failed');
      apply(data.policy as DeskPolicy);
      setLastTx(data.etherscanUrl as string);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Policy update failed');
    } finally {
      setSaving(null);
    }
  }

  return (
    <div className="space-y-4">
      {policy.paused && (
        <Notice tone="down" icon={<OctagonAlert className="h-4 w-4" />} title="DESK PAUSED — Emergency kill switch engaged">
          Every round returns 423 Locked before any x402 payment, swap or Sepolia call. Resume the desk to trade again.
        </Notice>
      )}
      <Card className="p-5 sm:p-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="flex items-center gap-2 text-[16px] font-semibold text-fg">
              <ShieldCheck className="h-4 w-4" /> Desk Owner Risk Controls
            </h3>
            <p className="mt-0.5 text-[13.5px] text-fg-3">
              Stored on-chain as <span className="font-mono">darwindesk.policy</span> on darwindesk.eth, enforced server-side.
            </p>
          </div>
          {lastTx && (
            <ExtLink href={lastTx} className="text-[13.5px]">
              Last policy tx
            </ExtLink>
          )}
        </div>

        <div className="mt-5 grid gap-5 lg:grid-cols-[1.3fr_0.8fr_1.2fr_auto] lg:items-end">
          <div>
            <label htmlFor="cap-slider" className="text-[13.5px] text-fg-2">
              Max instant trade cap ·{' '}
              <span className="tnum font-mono text-fg">{capDraft.toFixed(2)} HBAR</span>
            </label>
            <div className="mt-2 flex items-center gap-3">
              <input
                id="cap-slider"
                type="range"
                min={policy.minCap}
                max={policy.maxCap}
                step={0.01}
                value={capDraft}
                onChange={(e) => setCapDraft(Number(e.target.value))}
                className="w-full accent-current"
              />
              <Button
                size="sm"
                onClick={() => void save({ maxInstantTradeHbar: capDraft }, 'cap')}
                disabled={saving !== null || capDraft === policy.maxInstantTradeHbar}
                busy={saving === 'cap'}
                icon={<Save className="h-3.5 w-3.5" />}
              >
                Save
              </Button>
            </div>
            <div className="mt-1 text-[12.5px] text-fg-3">
              Range {policy.minCap}–{policy.maxCap} HBAR · larger consensus escalates to a vault hold
            </div>
          </div>

          <div>
            <div className="text-[13.5px] text-fg-2">Vault Auto-Hold Threshold</div>
            <div className="tnum mt-1 font-mono text-[18px] text-fg">≥ {policy.vaultAutoHoldThreshold}</div>
            <div className="text-[12.5px] text-fg-3">tokens → 24h timelock</div>
          </div>

          <div>
            <div className="text-[13.5px] text-fg-2">Allowed Markets</div>
            <div className="mt-2 flex flex-wrap gap-1.5">
              {HEDERA_ASSET_SYMBOLS.map((sym) => (
                <Pill
                  key={sym}
                  tone={HEDERA_ASSETS[sym].tradableOnTestnet ? 'up' : 'outline'}
                  title={HEDERA_ASSETS[sym].tradableOnTestnet ? 'Live SaucerSwap V1 route' : 'Analysis & debate only'}
                >
                  {sym}
                  {!HEDERA_ASSETS[sym].tradableOnTestnet && <span className="text-fg-3">· analysis</span>}
                </Pill>
              ))}
            </div>
          </div>

          <div className="flex flex-col items-start gap-1.5">
            <span className={cx('text-[12.5px] font-semibold tracking-wide', policy.paused ? 'text-down-text' : 'text-up-text')}>
              {policy.paused ? 'DESK PAUSED' : 'DESK ACTIVE'}
            </span>
            <Button
              size="sm"
              variant={policy.paused ? 'primary' : 'secondary'}
              onClick={() => void save({ paused: !policy.paused }, 'pause')}
              disabled={saving !== null}
              busy={saving === 'pause'}
              icon={<Power className="h-3.5 w-3.5" />}
            >
              {policy.paused ? 'Resume desk' : 'Emergency Kill Switch'}
            </Button>
          </div>
        </div>
        {error && <div className="mt-3 text-[13.5px] text-down-text">{error}</div>}
      </Card>
    </div>
  );
}
