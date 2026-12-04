'use client';

import Link from 'next/link';
import { cx } from './kit';
import { Glyph } from './viz';

/** Four agents, four primitives, one grid. */
export function BrandMark({ className }: { className?: string }) {
  return (
    <span
      aria-hidden
      className={cx(
        'group/mark grid h-7 w-7 shrink-0 grid-cols-2 grid-rows-2 gap-[3px]',
        className,
      )}
    >
      <Glyph kind="circle" fillClass="bg-bau-blue" className="h-full w-full transition-transform duration-700 ease-out-expo group-hover/mark:rotate-90" />
      <Glyph kind="triangle" fillClass="bg-bau-yellow" className="h-full w-full transition-transform duration-700 ease-out-expo group-hover/mark:-rotate-90" />
      <Glyph kind="square" fillClass="bg-bau-red" className="h-full w-full transition-transform duration-700 ease-out-expo group-hover/mark:rotate-45" />
      <Glyph kind="half" fillClass="bg-fg" className="h-full w-full transition-transform duration-700 ease-out-expo group-hover/mark:rotate-180" />
    </span>
  );
}

export function BrandLink({ href = '/', className }: { href?: string; className?: string }) {
  return (
    <Link href={href} className={cx('group/brand inline-flex items-center gap-2.5', className)}>
      <BrandMark />
      <span className="text-[16px] font-semibold tracking-[-0.02em] text-fg">DarwinDesk</span>
    </Link>
  );
}

/** Slow drifting light behind every page — the "cinematic" layer. */
export function Ambient({ intensity = 'soft' }: { intensity?: 'soft' | 'strong' }) {
  const strong = intensity === 'strong';
  return (
    <div aria-hidden className="pointer-events-none fixed inset-0 -z-10 overflow-hidden">
      <div
        className={cx(
          'absolute -left-[20%] -top-[30%] h-[70vh] w-[70vw] animate-aurora rounded-full blur-[120px]',
          strong ? 'bg-bau-blue/25' : 'bg-bau-blue/[0.12]',
        )}
      />
      <div
        className={cx(
          'absolute -right-[15%] top-[10%] h-[55vh] w-[50vw] animate-aurora rounded-full blur-[130px]',
          strong ? 'bg-bau-red/[0.16]' : 'bg-bau-red/[0.06]',
        )}
        style={{ animationDelay: '-7s' }}
      />
      <div
        className={cx(
          'absolute bottom-[-30%] left-[25%] h-[50vh] w-[45vw] animate-aurora rounded-full blur-[140px]',
          strong ? 'bg-bau-yellow/[0.12]' : 'bg-bau-yellow/[0.04]',
        )}
        style={{ animationDelay: '-12s' }}
      />
    </div>
  );
}
