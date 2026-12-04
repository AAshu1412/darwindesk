'use client';

import { useEffect, useRef, type CSSProperties, type ReactNode } from 'react';
import { animate, motion, useInView, useReducedMotion } from 'motion/react';
import { ArrowDownRight, ArrowUpRight } from 'lucide-react';
import { TONE_BG, TONE_TEXT, cx, type Tone } from './kit';

/* ──────────────────────────────────────────────────────────────────────────
   Data-viz primitives (built to the dataviz skill's specs):
   - hero figure ≥ 48px, same sans, proportional digits
   - stat tile: label · value · signed delta (icon + sign, never colour alone)
   - meter: fill carries state, track is a lighter step of the same hue
   - segmented bar: 28px tall, 2px surface gap, 4px corners, legend always
   ────────────────────────────────────────────────────────────────────────── */

/**
 * Counts up to `value` the first time it scrolls into view, then tweens
 * between subsequent values. Server render prints the final value, so there
 * is no hydration mismatch and no layout shift.
 */
export function AnimatedNumber({
  value,
  format,
  duration = 1.1,
  className,
}: {
  value: number;
  format: (n: number) => string;
  duration?: number;
  className?: string;
}) {
  const ref = useRef<HTMLSpanElement>(null);
  const inView = useInView(ref, { once: true, margin: '-40px' });
  const reduce = useReducedMotion();
  const fromRef = useRef<number | null>(null);
  const formatRef = useRef(format);
  formatRef.current = format;

  useEffect(() => {
    const el = ref.current;
    if (!el || !inView) return;
    if (reduce || !Number.isFinite(value)) {
      el.textContent = formatRef.current(value);
      fromRef.current = value;
      return;
    }
    const from = fromRef.current ?? 0;
    fromRef.current = value;
    const controls = animate(from, value, {
      duration,
      ease: [0.16, 1, 0.3, 1],
      onUpdate: (v) => {
        el.textContent = formatRef.current(v);
      },
    });
    return () => controls.stop();
  }, [value, inView, reduce, duration]);

  return (
    <span ref={ref} className={className}>
      {format(value)}
    </span>
  );
}

/** Signed change with direction icon. `goodWhenUp` decides the colour. */
export function Delta({
  value,
  suffix = '%',
  digits = 2,
  goodWhenUp = true,
  className,
  size = 'sm',
}: {
  value: number;
  suffix?: string;
  digits?: number;
  goodWhenUp?: boolean;
  className?: string;
  size?: 'sm' | 'md';
}) {
  const up = value >= 0;
  const good = up === goodWhenUp;
  const Icon = up ? ArrowUpRight : ArrowDownRight;
  return (
    <span
      className={cx(
        'tnum inline-flex items-center gap-0.5 font-medium',
        good ? 'text-up-text' : 'text-down-text',
        size === 'md' ? 'text-[16px]' : 'text-[14px]',
        className,
      )}
    >
      <Icon aria-hidden className={size === 'md' ? 'h-4 w-4' : 'h-3.5 w-3.5'} strokeWidth={2.5} />
      <span className="sr-only">{up ? 'up' : 'down'}</span>
      {up ? '+' : '−'}
      {Math.abs(value).toFixed(digits)}
      {suffix}
    </span>
  );
}

/** The single number a view leads with. */
export function HeroFigure({
  label,
  value,
  unit,
  delta,
  caption,
  className,
}: {
  label: ReactNode;
  value: ReactNode;
  unit?: ReactNode;
  delta?: ReactNode;
  caption?: ReactNode;
  className?: string;
}) {
  return (
    <div className={cx('min-w-0', className)}>
      <div className="text-[14.5px] font-medium text-fg-2">{label}</div>
      <div className="mt-2 flex flex-wrap items-baseline gap-x-3 gap-y-1">
        <span className="bg-gradient-to-b from-white to-white/70 bg-clip-text text-[3.25rem] font-semibold leading-none tracking-[-0.045em] text-transparent sm:text-[4.5rem]">
          {value}
        </span>
        {unit && <span className="text-lg font-medium text-fg-2 sm:text-xl">{unit}</span>}
        {delta}
      </div>
      {caption && <div className="mt-3 text-[14.5px] text-fg-3">{caption}</div>}
    </div>
  );
}

/** Stat tile: label · value · optional delta · optional footer/visual. */
export function StatTile({
  label,
  value,
  unit,
  delta,
  footer,
  children,
  className,
  icon,
}: {
  label: ReactNode;
  value: ReactNode;
  unit?: ReactNode;
  delta?: ReactNode;
  footer?: ReactNode;
  children?: ReactNode;
  className?: string;
  icon?: ReactNode;
}) {
  return (
    <div className={cx('flex min-w-0 flex-col', className)}>
      <div className="flex items-start gap-1.5 text-[14px] font-medium leading-snug text-fg-2">
        {icon && <span className="mt-[3px] shrink-0 text-fg-3">{icon}</span>}
        {label}
      </div>
      <div className="mt-2 flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
        <span className="text-[1.75rem] font-semibold leading-none tracking-[-0.03em] text-fg sm:text-[2rem]">
          {value}
        </span>
        {unit && <span className="text-[14.5px] font-medium text-fg-2">{unit}</span>}
        {delta}
      </div>
      {children && <div className="mt-3">{children}</div>}
      {footer && <div className="mt-2 text-[13.5px] leading-snug text-fg-3">{footer}</div>}
    </div>
  );
}

const TRACK: Record<Tone, string> = {
  up: 'bg-up/20',
  hold: 'bg-hold/20',
  down: 'bg-down/20',
  neutral: 'bg-white/[0.08]',
  accent: 'bg-accent/20',
};

/** Ratio against a limit. The fill grows in when scrolled into view. */
export function Meter({
  value,
  max = 100,
  tone = 'up',
  className,
  label,
  thick = false,
}: {
  value: number;
  max?: number;
  tone?: Tone;
  className?: string;
  label?: string;
  thick?: boolean;
}) {
  const pct = max > 0 ? Math.max(0, Math.min(100, (value / max) * 100)) : 0;
  const ref = useRef<HTMLDivElement>(null);
  const inView = useInView(ref, { once: true, margin: '-30px' });
  return (
    <div
      ref={ref}
      role="meter"
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={max}
      aria-valuenow={value}
      className={cx(
        'relative w-full overflow-hidden rounded-full',
        thick ? 'h-2.5' : 'h-1.5',
        TRACK[tone],
        className,
      )}
    >
      <motion.div
        className={cx('h-full rounded-full', TONE_BG[tone])}
        initial={{ width: 0 }}
        animate={{ width: inView ? `${pct}%` : 0 }}
        transition={{ duration: 1.1, ease: [0.16, 1, 0.3, 1] }}
      />
    </div>
  );
}

export interface MeterRow {
  key: string;
  label: ReactNode;
  value: number;
  max: number;
  display: ReactNode;
  tone: Tone;
  sublabel?: ReactNode;
}

/** A name, a bar and a figure per row — bars aligned. */
export function MeterList({ rows, className }: { rows: MeterRow[]; className?: string }) {
  return (
    <ul className={cx('space-y-4', className)}>
      {rows.map((row, i) => (
        <motion.li
          key={row.key}
          initial={{ opacity: 0, x: -8 }}
          whileInView={{ opacity: 1, x: 0 }}
          viewport={{ once: true }}
          transition={{ duration: 0.6, delay: i * 0.06, ease: [0.16, 1, 0.3, 1] }}
          className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-4 gap-y-2 sm:grid-cols-[11rem_minmax(0,1fr)_5.5rem]"
        >
          <div className="min-w-0 text-[14.5px] text-fg">
            {row.label}
            {row.sublabel && <div className="truncate text-[13px] text-fg-3">{row.sublabel}</div>}
          </div>
          <div className="tnum text-right text-[14.5px] font-medium text-fg sm:order-last">
            {row.display}
          </div>
          <Meter
            value={row.value}
            max={row.max}
            tone={row.tone}
            className="col-span-2 sm:col-span-1"
            label={typeof row.label === 'string' ? row.label : undefined}
          />
        </motion.li>
      ))}
    </ul>
  );
}

export interface SegmentPart {
  key: string;
  label: string;
  value: number;
  tone: Tone;
}

/** One whole split into ≤ 6 parts, read at a glance. */
export function SegmentedBar({
  parts,
  className,
  unitLabel = '',
}: {
  parts: SegmentPart[];
  className?: string;
  unitLabel?: string;
}) {
  const total = parts.reduce((s, p) => s + p.value, 0);
  const visible = parts.filter((p) => p.value > 0);
  const summary = parts
    .map((p) => `${p.label}: ${p.value}${unitLabel}${total ? ` (${Math.round((p.value / total) * 100)}%)` : ''}`)
    .join(', ');

  return (
    <div className={className}>
      <div role="img" aria-label={summary} className="flex h-7 w-full gap-[2px]">
        {total === 0 ? (
          <div className="h-full w-full rounded bg-white/[0.06]" />
        ) : (
          visible.map((p, i) => {
            const share = p.value / total;
            const labelFits = share >= 0.18;
            return (
              <motion.div
                key={p.key}
                title={`${p.label}: ${p.value}${unitLabel}`}
                className={cx(
                  'flex h-full min-w-[6px] items-center overflow-hidden rounded px-2 text-[13px] font-semibold',
                  TONE_BG[p.tone],
                  p.tone === 'hold' ? 'text-black' : 'text-white',
                )}
                initial={{ flexGrow: 0, opacity: 0 }}
                animate={{ flexGrow: p.value, opacity: 1 }}
                style={{ flexBasis: 0 } as CSSProperties}
                transition={{ duration: 0.9, delay: i * 0.08, ease: [0.16, 1, 0.3, 1] }}
              >
                {labelFits && <span className="tnum whitespace-nowrap">{Math.round(share * 100)}%</span>}
              </motion.div>
            );
          })
        )}
      </div>
      <ul className="mt-3 flex flex-wrap gap-x-5 gap-y-1.5">
        {parts.map((p) => (
          <li key={p.key} className="flex items-center gap-2 text-[14px] text-fg-2">
            <span aria-hidden className={cx('h-2.5 w-2.5 rounded-[3px]', TONE_BG[p.tone])} />
            {p.label}
            <span className="tnum font-medium text-fg">{p.value}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

/* ─── Agent glyphs (identity by shape, monochrome) ──────────────────────── */

export type GlyphKind = 'circle' | 'triangle' | 'square' | 'half';

export function Glyph({
  kind,
  className,
  fillClass = 'bg-fg',
  style,
}: {
  kind: GlyphKind;
  className?: string;
  fillClass?: string;
  style?: CSSProperties;
}) {
  const shape =
    kind === 'circle'
      ? 'h-full rounded-full'
      : kind === 'half'
        ? 'h-1/2 self-end rounded-t-full'
        : kind === 'triangle'
          ? 'h-full [clip-path:polygon(50%_6%,100%_94%,0_94%)]'
          : 'h-full rounded-[18%]';
  return (
    <span aria-hidden className={cx('inline-flex h-4 w-4 shrink-0', className)} style={style}>
      <span className={cx('block w-full', fillClass, shape)} />
    </span>
  );
}

/** Glyph seated in a soft tile — the agent's avatar. */
export function AgentAvatar({ kind, size = 'md' }: { kind: GlyphKind; size?: 'sm' | 'md' | 'lg' }) {
  return (
    <span
      className={cx(
        'inline-flex shrink-0 items-center justify-center rounded-2xl bg-white/[0.06] ring-1 ring-inset ring-white/10',
        size === 'sm' && 'h-8 w-8 rounded-xl',
        size === 'md' && 'h-11 w-11',
        size === 'lg' && 'h-14 w-14',
      )}
    >
      <Glyph kind={kind} className={size === 'sm' ? 'h-3.5 w-3.5' : size === 'lg' ? 'h-6 w-6' : 'h-5 w-5'} />
    </span>
  );
}

export { TONE_TEXT };
