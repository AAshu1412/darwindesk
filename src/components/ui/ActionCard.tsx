'use client';

import type { ReactNode } from 'react';
import { motion } from 'motion/react';
import { Card, TONE_TEXT, cx, type Tone } from './kit';

const ICON_RING: Record<'up' | 'down' | 'hold', string> = {
  up: 'bg-up/15 ring-up/30',
  down: 'bg-down/15 ring-down/30',
  hold: 'bg-hold/15 ring-hold/30',
};

/** A numbered operation: what it proves, its inputs, and one action. */
export function ActionCard({
  step,
  tone,
  icon,
  title,
  outcome,
  description,
  index,
  children,
}: {
  step: string;
  tone: 'up' | 'down' | 'hold';
  icon: ReactNode;
  title: string;
  outcome: string;
  description: ReactNode;
  index: number;
  children: ReactNode;
}) {
  return (
    <motion.div
      className="h-full"
      initial={{ opacity: 0, y: 20 }}
      whileInView={{ opacity: 1, y: 0 }}
      viewport={{ once: true, margin: '-40px' }}
      transition={{ duration: 0.7, delay: index * 0.08, ease: [0.16, 1, 0.3, 1] }}
    >
      <Card as="div" className="flex h-full flex-col p-6">
        <div className="flex items-center justify-between">
          <span
            className={cx(
              'inline-flex h-10 w-10 items-center justify-center rounded-2xl ring-1 ring-inset',
              ICON_RING[tone],
              TONE_TEXT[tone as Tone],
            )}
          >
            {icon}
          </span>
          <span className="tnum text-[13.5px] font-medium text-fg-3">{step}</span>
        </div>
        <h3 className="mt-5 text-[17px] font-semibold tracking-[-0.015em] text-fg">{title}</h3>
        <div className={cx('mt-1 text-[14px] font-medium', TONE_TEXT[tone as Tone])}>{outcome}</div>
        <div className="mt-3 text-[14.5px] leading-relaxed text-fg-2">{description}</div>
        <div className="mt-auto space-y-3 pt-6">{children}</div>
      </Card>
    </motion.div>
  );
}
