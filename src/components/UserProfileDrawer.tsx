'use client';

import { useCallback, useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { AnimatePresence, motion } from 'motion/react';
import { RefreshCw, UserRound, X } from 'lucide-react';
import { formatRelative, formatTimestamp } from '@/lib/format';
import { readJsonResponse } from '@/lib/http';
import { Button, ExtLink, HashChip, Pill, Skeleton, type Tone } from './ui/kit';

export interface UserProfile {
  label: string;
  role: string;
  evmAddress: string;
  hederaAccountId: string | null;
  links: { hashscan: string; etherscan: string };
  balances: Record<string, string>;
  history: Array<{
    timestampMs: number;
    category: string;
    summary: string;
    network: 'hedera' | 'sepolia';
    explorerUrl: string;
    ok: boolean;
  }>;
}

const BALANCE_ORDER = ['HBAR', 'SAUCE', 'USDC', 'SepoliaETH', 'MockUSDC', 'MockWETH', 'MockWBTC'];

const CATEGORY_TONE: Record<string, Tone> = {
  'x402 Intel': 'accent',
  SaucerSwap: 'up',
  'Bloxchain Hold': 'hold',
  'Hold Cancelled': 'down',
  'Token Transfer': 'neutral',
};

function fmtBalance(v: string | undefined): string {
  const n = Number(v);
  if (!Number.isFinite(n)) return '—';
  return n.toLocaleString('en-US', { maximumFractionDigits: n < 1 ? 6 : 4 });
}

export function UserProfileButton({
  initialProfile = null,
  profile: controlledProfile,
  loading: controlledLoading,
  error: controlledError,
  onRefresh,
}: {
  initialProfile?: UserProfile | null;
  profile?: UserProfile | null;
  loading?: boolean;
  error?: string | null;
  onRefresh?: () => Promise<void> | void;
}) {
  const isControlled = onRefresh !== undefined;
  const [mounted, setMounted] = useState(false);
  const [open, setOpen] = useState(false);
  const [internalProfile, setInternalProfile] = useState<UserProfile | null>(initialProfile);
  const [internalLoading, setInternalLoading] = useState(false);
  const [internalError, setInternalError] = useState<string | null>(null);

  useEffect(() => {
    if (!isControlled && initialProfile) {
      setInternalProfile((prev) => prev ?? initialProfile);
    }
  }, [isControlled, initialProfile]);

  const fetchOwnProfile = useCallback(async () => {
    setInternalLoading(true);
    setInternalError(null);
    try {
      const res = await fetch('/api/user/profile', { cache: 'no-store' });
      const data = await readJsonResponse<UserProfile>(res, 'Profile lookup failed');
      setInternalProfile(data);
    } catch (err) {
      setInternalError(err instanceof Error ? err.message : 'Profile lookup failed');
    } finally {
      setInternalLoading(false);
    }
  }, []);

  const load = useCallback(async () => {
    if (onRefresh) {
      await onRefresh();
      return;
    }
    await fetchOwnProfile();
  }, [onRefresh, fetchOwnProfile]);

  const profile = isControlled ? (controlledProfile ?? null) : internalProfile;
  const loading = isControlled ? Boolean(controlledLoading) : internalLoading;
  const error = isControlled ? (controlledError ?? null) : internalError;

  useEffect(() => {
    setMounted(true);
  }, []);

  useEffect(() => {
    if (!isControlled) {
      void fetchOwnProfile();
    }
  }, [isControlled, fetchOwnProfile]);

  useEffect(() => {
    if (!open) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    window.addEventListener('keydown', onKey);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener('keydown', onKey);
    };
  }, [open]);

  const now = Date.now();

  const drawerPortal = mounted
    ? createPortal(
        <AnimatePresence>
          {open && (
            <>
              <motion.div
                key="scrim"
                className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm"
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                onClick={() => setOpen(false)}
              />
              <motion.aside
                key="drawer"
                role="dialog"
                aria-modal="true"
                aria-label="USER_WALLET profile"
                className="fixed inset-y-0 right-0 z-50 flex h-dvh w-full max-w-[30rem] flex-col overflow-y-auto bg-surface p-6 shadow-2xl ring-1 ring-white/10"
                initial={{ x: '100%' }}
                animate={{ x: 0 }}
                exit={{ x: '100%' }}
                transition={{ duration: 0.45, ease: [0.16, 1, 0.3, 1] }}
              >
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <div className="text-[13px] text-fg-3">Human trader wallet</div>
                    <h2 className="text-[20px] font-semibold tracking-[-0.02em] text-fg">
                      USER_WALLET
                    </h2>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <Button
                      size="sm"
                      variant="ghost"
                      onClick={() => void load()}
                      busy={loading}
                      icon={<RefreshCw className="h-3.5 w-3.5" />}
                    >
                      Refresh
                    </Button>
                    <Button
                      size="sm"
                      variant="ghost"
                      onClick={() => setOpen(false)}
                      icon={<X className="h-4 w-4" />}
                      aria-label="Close profile"
                      className="w-8 px-0"
                    />
                  </div>
                </div>

                {error && (
                  <div className="mt-4 rounded-xl border border-down/30 bg-down/10 px-3.5 py-2.5 text-[13.5px] text-down-text">
                    {error}
                  </div>
                )}

                {profile ? (
                  <>
                    <div className="mt-5 space-y-2 text-[14px] text-fg-2">
                      <div className="flex flex-wrap items-center gap-2">
                        <Pill tone="accent">{profile.role}</Pill>
                        <span className="text-fg-3">Only wallet allowed to request vault holds</span>
                      </div>
                      <div className="flex flex-wrap items-center gap-2">
                        EVM <HashChip value={profile.evmAddress} href={profile.links.etherscan} />
                      </div>
                      <div className="flex flex-wrap items-center gap-2">
                        Hedera{' '}
                        <span className="font-mono text-fg">
                          {profile.hederaAccountId ?? 'not created'}
                        </span>
                        <ExtLink href={profile.links.hashscan} className="text-[13.5px]">
                          HashScan
                        </ExtLink>
                      </div>
                    </div>

                    <h3 className="mt-7 text-[15px] font-semibold text-fg">Balances</h3>
                    <dl className="mt-3 grid grid-cols-2 gap-2">
                      {BALANCE_ORDER.filter((k) => k in profile.balances).map((k) => (
                        <div
                          key={k}
                          className="rounded-xl bg-white/[0.03] p-3 ring-1 ring-inset ring-white/[0.05]"
                        >
                          <dt className="text-[12.5px] text-fg-3">
                            {k === 'SepoliaETH' ? 'Sepolia ETH' : k}
                          </dt>
                          <dd className="tnum mt-0.5 font-mono text-[15px] text-fg">
                            {fmtBalance(profile.balances[k])}
                          </dd>
                        </div>
                      ))}
                    </dl>

                    <h3 className="mt-7 text-[15px] font-semibold text-fg">History</h3>
                    {profile.history.length === 0 ? (
                      <p className="mt-3 text-[14px] text-fg-3">No transactions yet.</p>
                    ) : (
                      <ul className="mt-3 divide-y divide-white/[0.05]">
                        {profile.history.map((h, i) => (
                          <li
                            key={`${h.timestampMs}-${i}`}
                            className="flex items-start justify-between gap-3 py-3"
                          >
                            <div className="min-w-0">
                              <div className="flex flex-wrap items-center gap-2">
                                <Pill tone={CATEGORY_TONE[h.category] ?? 'outline'}>
                                  {h.category}
                                </Pill>
                                {!h.ok && <Pill tone="down">failed</Pill>}
                              </div>
                              <div className="mt-1 text-[13.5px] text-fg-2 [overflow-wrap:anywhere]">
                                {h.summary}
                              </div>
                              <div className="tnum mt-0.5 font-mono text-[12.5px] text-fg-3">
                                {formatTimestamp(h.timestampMs)} · {formatRelative(h.timestampMs, now)}
                              </div>
                            </div>
                            <ExtLink href={h.explorerUrl} className="shrink-0 text-[13px]">
                              {h.network === 'hedera' ? 'HashScan' : 'Etherscan'}
                            </ExtLink>
                          </li>
                        ))}
                      </ul>
                    )}
                  </>
                ) : !error ? (
                  <div className="mt-6 space-y-3">
                    <Skeleton className="h-5 w-64" />
                    <Skeleton className="h-24 w-full" />
                    <Skeleton className="h-40 w-full" />
                  </div>
                ) : null}
              </motion.aside>
            </>
          )}
        </AnimatePresence>,
        document.body,
      )
    : null;

  return (
    <>
      <button
        type="button"
        onClick={() => {
          setOpen(true);
          void load();
        }}
        aria-haspopup="dialog"
        aria-expanded={open}
        className="inline-flex shrink-0 items-center gap-2 whitespace-nowrap rounded-full bg-white/[0.05] px-3 py-1.5 text-[13.5px] font-medium text-fg ring-1 ring-inset ring-white/10 transition-colors hover:bg-white/[0.09]"
      >
        <UserRound className="h-3.5 w-3.5" />
        User Profile
        <span className="tnum font-mono text-[12.5px] text-fg-2">
          {profile ? `${fmtBalance(profile.balances.HBAR)} ℏ` : '…'}
        </span>
      </button>

      {drawerPortal}
    </>
  );
}
