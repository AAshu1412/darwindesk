import type { NextConfig } from 'next';

const nextConfig: NextConfig = {
  reactStrictMode: true,
  serverExternalPackages: ['@hiero-ledger/sdk', '@x402/hedera', '@x402/core', '@x402/fetch'],
};

export default nextConfig;
