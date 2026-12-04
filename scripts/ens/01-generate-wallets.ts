import 'dotenv/config';
import { config as loadEnv } from 'dotenv';
import { generatePrivateKey, privateKeyToAccount } from 'viem/accounts';

loadEnv({ path: '.env.local', override: true });

const force = process.argv.includes('--force');

function resolveOrCreateKey(envName: string) {
  const existing = process.env[envName]?.trim();
  if (!force && existing && /^(0x)?[0-9a-fA-F]{64}$/.test(existing)) {
    const key = (existing.startsWith('0x') ? existing : `0x${existing}`) as `0x${string}`;
    return { key, address: privateKeyToAccount(key).address, status: 'existing' as const };
  }
  const key = generatePrivateKey();
  return { key, address: privateKeyToAccount(key).address, status: 'generated' as const };
}

const roles = [
  'DESK_OWNER_PRIVATE_KEY',
  'AGENT_MACRO_PRIVATE_KEY',
  'AGENT_MOMENTUM_PRIVATE_KEY',
  'AGENT_CONTRARIAN_PRIVATE_KEY',
  'AGENT_RISK_PRIVATE_KEY',
] as const;

console.log('\n=== DarwinDesk Sepolia Wallet Setup ===\n');
const results = roles.map((envName) => ({ envName, ...resolveOrCreateKey(envName) }));

for (const item of results) {
  console.log(`${item.envName.padEnd(30)} -> ${item.address} (${item.status})`);
}

console.log('\nCopy the block below into your .env.local (or .env):\n');
console.log('# --- DarwinDesk Sepolia Keys ---');
for (const item of results) {
  console.log(`${item.envName}=${item.key}`);
}

const owner = results[0];
console.log(`
Next steps:
1. Fund DESK_OWNER (${owner.address}) with >= 0.15 Sepolia ETH via a free faucet:
   - https://cloud.google.com/application/web3/faucet/ethereum/sepolia
   - https://www.alchemy.com/faucets/ethereum-sepolia
   - https://sepolia-faucet.pk910.de/
   (Note: MockUSDC for .eth registration is minted for free automatically by ens:bootstrap,
    and ens:bootstrap will auto-drip 0.01 Sepolia ETH to each agent wallet!)
2. Run: pnpm ens:bootstrap
`);
