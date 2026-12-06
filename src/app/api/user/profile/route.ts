import { NextResponse } from 'next/server';
import { formatEther, formatUnits, type Address } from 'viem';
import { privateKeyToAccount } from 'viem/accounts';
import { getTreasuryState } from '@/lib/bloxchain/operations';
import { getUserWalletPrivateKey } from '@/lib/config/env';
import { getWhitelistedVaultTokens, HEDERA_ASSETS } from '@/lib/config/tokens';
import { MOCK_ERC20_ABI } from '@/lib/ens/abis';
import { sepoliaAddressUrl, sepoliaTxUrl } from '@/lib/ens/addresses';
import { createSepoliaPublicClient } from '@/lib/ens/clients';
import { fetchAccountTokenBalance, fetchMirrorAccount } from '@/lib/hedera/accounts';
import { getHederaRuntimeConfig, hashscanAccountUrl, hashscanTxUrl, SAUCERSWAP_TESTNET } from '@/lib/hedera/config';
import {
  categorizeMirrorTx,
  type HistoryCategory,
  type MirrorTransaction,
  mirrorTimestampToMs,
} from '@/lib/hedera/history';
import { DEFAULT_BLOCKY_TESTNET_FEE_PAYER } from '@/lib/hedera/x402';

export const dynamic = 'force-dynamic';
export const maxDuration = 60;

export interface UserHistoryItem {
  timestampMs: number;
  category: HistoryCategory;
  summary: string;
  network: 'hedera' | 'sepolia';
  explorerUrl: string;
  ok: boolean;
}

async function fetchMirrorHistory(accountId: string): Promise<MirrorTransaction[]> {
  const { mirrorUrl } = getHederaRuntimeConfig();
  try {
    const res = await fetch(`${mirrorUrl}/transactions?account.id=${accountId}&limit=40&order=desc`, {
      signal: AbortSignal.timeout(8_000),
      cache: 'no-store',
    });
    if (!res.ok) return [];
    const json = (await res.json()) as { transactions?: MirrorTransaction[] };
    return json.transactions ?? [];
  } catch {
    return [];
  }
}

function summarize(tx: MirrorTransaction, accountId: string, category: HistoryCategory): string {
  const hbarDelta = (tx.transfers ?? []).find((t) => t.account === accountId)?.amount ?? 0;
  const tokenParts = (tx.token_transfers ?? [])
    .filter((t) => t.account === accountId)
    .map((t) => {
      const asset = Object.values(HEDERA_ASSETS).find((a) => a.tokenId === t.token_id);
      const amount = formatUnits(BigInt(t.amount), asset?.decimals ?? 0);
      return `${t.amount > 0 ? '+' : ''}${amount} ${asset?.symbol ?? t.token_id}`;
    });
  const hbarPart = hbarDelta ? `${hbarDelta > 0 ? '+' : ''}${formatUnits(BigInt(hbarDelta), 8)} HBAR` : '';
  return [category, hbarPart, ...tokenParts].filter(Boolean).join(' · ');
}

export async function GET() {
  try {
    const userAddress: Address = privateKeyToAccount(getUserWalletPrivateKey()).address;
    const sepolia = createSepoliaPublicClient();
    const vaultTokens = getWhitelistedVaultTokens();

    const mirror = await fetchMirrorAccount(userAddress);
    const accountId = mirror.accountId;
    const tokenBal = (sym: 'SAUCE' | 'USDC') =>
      accountId
        ? fetchAccountTokenBalance(accountId, HEDERA_ASSETS[sym].tokenId!, HEDERA_ASSETS[sym].decimals).then((b) => b.balance)
        : Promise.resolve('0');

    const [sauce, usdc, ethWei, vaultBalances, mirrorTxs, treasury] = await Promise.all([
      tokenBal('SAUCE'),
      tokenBal('USDC'),
      sepolia.getBalance({ address: userAddress }).catch(() => 0n),
      Promise.all(
        vaultTokens.map((t) =>
          sepolia
            .readContract({ address: t.address, abi: MOCK_ERC20_ABI, functionName: 'balanceOf', args: [userAddress] })
            .then((raw) => ({ symbol: t.symbol, balance: formatUnits(raw, t.decimals) }))
            .catch(() => ({ symbol: t.symbol, balance: '0' })),
        ),
      ),
      accountId ? fetchMirrorHistory(accountId) : Promise.resolve([]),
      getTreasuryState().catch(() => null),
    ]);

    const ctx = {
      accountId: accountId ?? '',
      routerId: SAUCERSWAP_TESTNET.v1RouterId,
      x402FeePayer: DEFAULT_BLOCKY_TESTNET_FEE_PAYER,
    };
    const hederaHistory: UserHistoryItem[] = mirrorTxs.map((tx) => {
      const category = categorizeMirrorTx(tx, ctx);
      return {
        timestampMs: mirrorTimestampToMs(tx.consensus_timestamp),
        category,
        summary: summarize(tx, ctx.accountId, category),
        network: 'hedera',
        explorerUrl: hashscanTxUrl(tx.consensus_timestamp),
        ok: !tx.result || tx.result === 'SUCCESS',
      };
    });

    // Vault holds requested by USER_WALLET (created at releaseTime - timelock).
    const timelock = Number(treasury?.timeLockPeriodSec ?? 86_400);
    const seen = new Set<string>();
    const holdHistory: UserHistoryItem[] = [...(treasury?.pendingTransactions ?? []), ...(treasury?.recentTransactions ?? [])]
      .filter((r) => r.requester.toLowerCase() === userAddress.toLowerCase() && !seen.has(r.txId) && seen.add(r.txId))
      .filter((r) => r.statusName === 'PENDING' || r.statusName === 'CANCELLED')
      .map((r) => ({
        timestampMs: (Number(r.releaseTime) - timelock) * 1000,
        category: r.statusName === 'CANCELLED' ? 'Hold Cancelled' : 'Bloxchain Hold',
        summary: `txId #${r.txId} · ${r.decodedTransfer ? `${r.decodedTransfer.amount} ${r.decodedTransfer.tokenSymbol}` : 'vault transfer'} · ${r.statusName}`,
        network: 'sepolia',
        explorerUrl: treasury?.accountAddress ? sepoliaAddressUrl(treasury.accountAddress) : sepoliaTxUrl('0x'),
        ok: true,
      }));

    const history = [...hederaHistory, ...holdHistory]
      .filter((h) => Number.isFinite(h.timestampMs) && h.timestampMs > 0)
      .sort((a, b) => b.timestampMs - a.timestampMs)
      .slice(0, 60);

    return NextResponse.json({
      label: 'USER_WALLET',
      role: 'DESK_REQUESTER',
      evmAddress: userAddress,
      hederaAccountId: accountId ?? null,
      links: {
        hashscan: hashscanAccountUrl(accountId ?? userAddress),
        etherscan: sepoliaAddressUrl(userAddress),
      },
      balances: {
        HBAR: mirror.hbarBalance,
        SAUCE: sauce,
        USDC: usdc,
        SepoliaETH: formatEther(ethWei),
        ...Object.fromEntries(vaultBalances.map((v) => [v.symbol, v.balance])),
      },
      history,
      fetchedAt: new Date().toISOString(),
    });
  } catch (err) {
    return NextResponse.json({ error: err instanceof Error ? err.message : 'Profile lookup failed' }, { status: 500 });
  }
}
