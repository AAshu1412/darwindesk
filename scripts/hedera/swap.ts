import { config as loadEnv } from 'dotenv';
loadEnv({ path: '.env' });
loadEnv({ path: '.env.local', override: true });

import { stdin as input, stdout as output } from 'node:process';
import { createInterface } from 'node:readline/promises';
import { formatUnits, parseUnits, type Address } from 'viem';
import { privateKeyToAccount } from 'viem/accounts';
import { getUserWalletPrivateKey } from '../../src/lib/config/env';
import {
  HEDERA_ASSETS,
  isTradableHederaSymbol,
  type TradableHederaSymbol,
} from '../../src/lib/config/tokens';
import { fetchAccountTokenBalance, fetchMirrorAccount } from '../../src/lib/hedera/accounts';
import { discoverBestSaucerSwapPath, executeSaucerSwap } from '../../src/lib/hedera/defi';

function printUsage(error?: string): never {
  if (error) {
    console.error(`\n[hedera:swap] Error: ${error}`);
  }
  console.error(`
Usage:
  pnpm hedera:swap <FROM> <TO> <AMOUNT> [--yes]

Supported tokens:
  HBAR, SAUCE, USDC (case-insensitive)

Examples:
  pnpm hedera:swap SAUCE HBAR 5
  pnpm hedera:swap HBAR USDC 1
  pnpm hedera:swap SAUCE USDC 5 --yes
  pnpm hedera:swap USDC HBAR 0.01
`);
  process.exit(1);
}

function parseArgs(argv: string[]): {
  from: TradableHederaSymbol;
  to: TradableHederaSymbol;
  amount: string;
  autoYes: boolean;
} {
  let autoYes = false;
  const positional: string[] = [];

  for (const arg of argv) {
    if (arg === '--') continue;
    if (arg === '--yes' || arg === '-y') {
      autoYes = true;
      continue;
    }
    positional.push(arg);
  }

  if (positional.length !== 3) {
    printUsage(`Expected 3 arguments (<FROM> <TO> <AMOUNT>), got ${positional.length}.`);
  }

  const [rawFrom, rawTo, rawAmount] = positional as [string, string, string];
  const upperFrom = rawFrom.trim().toUpperCase();
  const upperTo = rawTo.trim().toUpperCase();

  if (!isTradableHederaSymbol(upperFrom)) {
    printUsage(`Unsupported <FROM> token "${rawFrom}". Use HBAR, SAUCE, or USDC.`);
  }
  if (!isTradableHederaSymbol(upperTo)) {
    printUsage(`Unsupported <TO> token "${rawTo}". Use HBAR, SAUCE, or USDC.`);
  }
  if (upperFrom === upperTo) {
    printUsage(`Cannot swap ${upperFrom} into itself; <FROM> and <TO> must differ.`);
  }

  const amountStr = rawAmount.trim();
  const numAmount = Number(amountStr);
  if (!amountStr || !Number.isFinite(numAmount) || numAmount <= 0) {
    printUsage(`Invalid <AMOUNT> "${rawAmount}". Must be a positive number.`);
  }

  try {
    const rawUnits = parseUnits(amountStr, HEDERA_ASSETS[upperFrom].decimals);
    if (rawUnits <= 0n) {
      printUsage(`<AMOUNT> "${amountStr}" rounds to 0 base units for ${upperFrom}.`);
    }
  } catch {
    printUsage(`Invalid decimal format for <AMOUNT> "${rawAmount}" (${upperFrom}).`);
  }

  return {
    from: upperFrom,
    to: upperTo,
    amount: amountStr,
    autoYes,
  };
}

function addressLabel(addr: Address): string {
  const lower = addr.toLowerCase();
  if (lower === HEDERA_ASSETS.HBAR.evm?.toLowerCase()) return 'WHBAR';
  if (lower === HEDERA_ASSETS.SAUCE.evm?.toLowerCase()) return 'SAUCE';
  if (lower === HEDERA_ASSETS.USDC.evm?.toLowerCase()) return 'USDC';
  return addr;
}

async function readUserBalances(accountId: string, evmAddress: string) {
  const [mirror, sauce, usdc] = await Promise.all([
    fetchMirrorAccount(accountId),
    fetchAccountTokenBalance(accountId, HEDERA_ASSETS.SAUCE.tokenId!, HEDERA_ASSETS.SAUCE.decimals),
    fetchAccountTokenBalance(accountId, HEDERA_ASSETS.USDC.tokenId!, HEDERA_ASSETS.USDC.decimals),
  ]);
  return {
    hbar: mirror.hbarBalance,
    sauce: sauce.balance,
    sauceAssociated: sauce.associated,
    usdc: usdc.balance,
    usdcAssociated: usdc.associated,
  };
}

async function main() {
  const { from, to, amount, autoYes } = parseArgs(process.argv.slice(2));
  const rawKey = getUserWalletPrivateKey();
  const pk = (rawKey.startsWith('0x') ? rawKey : `0x${rawKey}`) as `0x${string}`;
  const evmAddress = privateKeyToAccount(pk).address;
  const fallbackAccountId = process.env.USER_WALLET_HEDERA_ACCOUNT_ID?.trim() || '0.0.11755632';

  let mirror = await fetchMirrorAccount(evmAddress.toLowerCase());
  if (!mirror.exists || !mirror.accountId) {
    mirror = await fetchMirrorAccount(fallbackAccountId);
  }
  if (!mirror.exists || !mirror.accountId) {
    throw new Error(`Mirror Node could not resolve USER_WALLET (${fallbackAccountId} / ${evmAddress}). Check network/Mirror Node status.`);
  }

  const inAsset = HEDERA_ASSETS[from];
  const outAsset = HEDERA_ASSETS[to];
  const amountInRaw = parseUnits(amount, inAsset.decimals);

  console.log('\n============================================================');
  console.log(` DarwinDesk — SaucerSwap V1 CLI Swap (${from} -> ${to})`);
  console.log('============================================================');
  console.log(`Wallet:    USER_WALLET (${mirror.accountId} / ${evmAddress})`);

  const before = await readUserBalances(mirror.accountId, evmAddress);
  console.log('Balances before swap:');
  console.log(`  HBAR:  ${before.hbar}`);
  console.log(`  SAUCE: ${before.sauce}${before.sauceAssociated ? '' : ' (not associated)'}`);
  console.log(`  USDC:  ${before.usdc}${before.usdcAssociated ? '' : ' (not associated)'}`);

  const route = await discoverBestSaucerSwapPath(inAsset.evm!, outAsset.evm!, amountInRaw);
  if (!route) {
    throw new Error(`No active SaucerSwap V1 route found for ${from} -> ${to} on Hedera Testnet.`);
  }

  const quotedOut = formatUnits(route.amountOutRaw, outAsset.decimals);
  const routeLabel = route.path.map(addressLabel).join(' -> ');

  console.log('\nLive SaucerSwap V1 Quote:');
  console.log(`  Route:  ${routeLabel}`);
  console.log(`  Input:  ${amount} ${from}`);
  console.log(`  Output: ~${quotedOut} ${to}`);

  if (!autoYes) {
    const rl = createInterface({ input, output });
    try {
      const answer = (await rl.question('\nProceed? (y/N) ')).trim().toLowerCase();
      if (answer !== 'y' && answer !== 'yes') {
        console.log('Aborted. No transaction sent.');
        return;
      }
    } finally {
      rl.close();
    }
  } else {
    console.log('\n--yes passed: executing swap without prompt...');
  }

  console.log(`\nExecuting ${amount} ${from} -> ${to} on SaucerSwap V1...`);
  const result = await executeSaucerSwap({
    privateKey: pk,
    tokenIn: from,
    tokenOut: to,
    amountIn: amount,
  });

  console.log('\nPASS -> Swap confirmed!');
  console.log(`  Tx Hash:  ${result.txHash}`);
  console.log(`  HashScan: ${result.explorerUrl}`);
  console.log(`  Swapped:  ${result.amountIn} ${result.tokenInSymbol} -> ~${result.expectedOut} ${result.tokenOutSymbol}`);

  const after = await readUserBalances(mirror.accountId, evmAddress);
  console.log('\nBalances after swap:');
  console.log(`  HBAR:  ${after.hbar}`);
  console.log(`  SAUCE: ${after.sauce}${after.sauceAssociated ? '' : ' (not associated)'}`);
  console.log(`  USDC:  ${after.usdc}${after.usdcAssociated ? '' : ' (not associated)'}\n`);
}

main().catch((err) => {
  console.error('\n[hedera:swap FAILED]', err instanceof Error ? err.message : err);
  process.exit(1);
});
