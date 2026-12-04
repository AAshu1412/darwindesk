import type { Metadata } from 'next';
import './globals.css';

export const metadata: Metadata = {
  title: 'DarwinDesk — Evolutionary Multi-Agent DeFi Trading Desk',
  description:
    'Evolutionary, governed multi-agent DeFi trading desk uniting ENSv2 identity on Sepolia, Bloxchain BasicAccount guardrails, and Hedera Testnet (SaucerSwap, Blocky402 x402, HCS).',
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en" className="dark">
      <body className="min-h-screen bg-[#070b12] text-slate-100 antialiased selection:bg-emerald-500/30 selection:text-emerald-200">
        {children}
      </body>
    </html>
  );
}
