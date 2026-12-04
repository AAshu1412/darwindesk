import type { Metadata } from 'next';
import './globals.css';

export const metadata: Metadata = {
  title: 'DarwinDesk — ENSv2 Agent Fleet Explorer',
  description:
    'Evolutionary, governed multi-agent DeFi trading desk powered by ENSv2, PermissionedResolver EAC, and ENSIP-25/26/28/31 on Ethereum Sepolia.',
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
