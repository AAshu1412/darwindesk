import type { Metadata, Viewport } from 'next';
import { Geist, Geist_Mono } from 'next/font/google';
import { Providers } from '@/components/Providers';
import './globals.css';

const geist = Geist({
  subsets: ['latin'],
  variable: '--font-geist',
  display: 'swap',
});

const geistMono = Geist_Mono({
  subsets: ['latin'],
  variable: '--font-geist-mono',
  display: 'swap',
});

export const metadata: Metadata = {
  title: 'DarwinDesk — Evolutionary Multi-Agent DeFi Trading Desk',
  description:
    'Evolutionary, governed multi-agent DeFi trading desk uniting ENSv2 identity on Sepolia, Bloxchain BasicAccount guardrails, and Hedera Testnet (SaucerSwap, Blocky402 x402, HCS).',
};

export const viewport: Viewport = {
  themeColor: '#07080a',
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en" className={`${geist.variable} ${geistMono.variable}`}>
      <body className="grain min-h-screen bg-canvas text-fg antialiased">
        <Providers>{children}</Providers>
      </body>
    </html>
  );
}
