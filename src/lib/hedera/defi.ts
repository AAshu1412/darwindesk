import { Address, formatUnits, Hex, parseAbi, parseUnits } from 'viem';
import { HEDERA_ASSETS, type TradableHederaSymbol } from '../config/tokens';
import { privateKeyToAccount } from 'viem/accounts';
import {
  createHederaPublicClient,
  createHederaWalletClient,
  ensureSauceTokenAssociated,
  fetchAccountTokenBalance,
  fetchMirrorAccount,
} from './accounts';
import {
  getHederaRuntimeConfig,
  hashscanTxUrl,
  hbarToTinybars,
  SAUCERSWAP_TESTNET,
  tinybarsToWeibars,
} from './config';

function decodeHederaHexError(hexData?: string | null): string | null {
  if (!hexData || hexData === '0x') return null;
  const clean = hexData.startsWith('0x') ? hexData.slice(2) : hexData;
  if (!clean || clean.length % 2 !== 0) return hexData;
  try {
    const buf = Buffer.from(clean, 'hex');
    const ascii = buf.toString('utf8').replace(/[^\x20-\x7E]/g, '').trim();
    return ascii.length >= 3 ? `${ascii} (${hexData})` : hexData;
  } catch {
    return hexData;
  }
}

export async function fetchMirrorRevertSummary(txHash: Hex): Promise<string> {
  const { mirrorUrl } = getHederaRuntimeConfig();
  try {
    const [resMain, resActions] = await Promise.all([
      fetch(`${mirrorUrl}/contracts/results/${txHash}`, {
        signal: AbortSignal.timeout(6_000),
        cache: 'no-store',
      }),
      fetch(`${mirrorUrl}/contracts/results/${txHash}/actions`, {
        signal: AbortSignal.timeout(6_000),
        cache: 'no-store',
      }),
    ]);

    const parts: string[] = [];
    if (resMain.ok) {
      const mainJson = (await resMain.json()) as {
        result?: string;
        error_message?: string;
        gas_used?: number;
        gas_limit?: number;
      };
      if (mainJson.result) parts.push(mainJson.result);
      if (mainJson.gas_used !== undefined && mainJson.gas_limit !== undefined) {
        parts.push(`gas ${mainJson.gas_used}/${mainJson.gas_limit}`);
      }
      const decoded = decodeHederaHexError(mainJson.error_message);
      if (decoded) parts.push(`error=${decoded}`);
    }

    if (resActions.ok) {
      const actionsJson = (await resActions.json()) as {
        actions?: Array<{
          recipient?: string;
          result_data_type?: string;
          result_data?: string;
        }>;
      };
      for (const act of actionsJson.actions ?? []) {
        if (act.result_data_type === 'ERROR' || act.result_data_type === 'REVERT_REASON') {
          const decoded = decodeHederaHexError(act.result_data);
          if (decoded) {
            parts.push(`${act.recipient ?? 'call'}: ${decoded}`);
          }
        }
      }
    }

    return parts.length > 0 ? parts.join(' | ') : 'no Mirror Node error details';
  } catch {
    return 'Mirror Node lookup timed out';
  }
}

export const SAUCERSWAP_V1_ROUTER_ABI = parseAbi([
  'function getAmountsOut(uint256 amountIn, address[] calldata path) external view returns (uint256[] memory amounts)',
  'function swapExactETHForTokens(uint256 amountOutMin, address[] calldata path, address to, uint256 deadline) external payable returns (uint256[] memory amounts)',
  'function swapExactTokensForETH(uint256 amountIn, uint256 amountOutMin, address[] calldata path, address to, uint256 deadline) external returns (uint256[] memory amounts)',
  'function swapExactTokensForTokens(uint256 amountIn, uint256 amountOutMin, address[] calldata path, address to, uint256 deadline) external returns (uint256[] memory amounts)',
]);

const HTS_ERC20_ABI = parseAbi([
  'function approve(address spender, uint256 amount) external returns (bool)',
  'function allowance(address owner, address spender) external view returns (uint256)',
]);

export interface SaucePoolQuote {
  pair: 'HBAR/SAUCE';
  routerId: string;
  routerEvm: Address;
  amountInHbar: string;
  amountInTinybars: string;
  expectedOutSauceRaw: string;
  expectedOutSauce: string;
  impliedPriceHbarPerSauce: number;
}

export interface SaucerSwapExecutionResult {
  direction: `${TradableHederaSymbol}_TO_${TradableHederaSymbol}`;
  routerId: string;
  txHash: Hex;
  explorerUrl: string;
  traderEvm: Address;
  traderAccountId?: string;
  path: Address[];
  amountIn: string;
  expectedOut: string;
  tokenInSymbol: TradableHederaSymbol;
  tokenOutSymbol: TradableHederaSymbol;
  /** Trader balance of tokenOut after the swap. */
  outBalanceAfter: string;
}

export async function getSaucePoolQuote(amountHbar = '0.1'): Promise<SaucePoolQuote> {
  const client = createHederaPublicClient();
  const tinybarsIn = hbarToTinybars(amountHbar);

  const amounts = await client.readContract({
    address: SAUCERSWAP_TESTNET.v1RouterEvm,
    abi: SAUCERSWAP_V1_ROUTER_ABI,
    functionName: 'getAmountsOut',
    args: [tinybarsIn, [SAUCERSWAP_TESTNET.whbarTokenEvm, SAUCERSWAP_TESTNET.sauceTokenEvm]],
  });

  const rawOut = amounts[amounts.length - 1] ?? 0n;
  const outFormatted = formatUnits(rawOut, SAUCERSWAP_TESTNET.sauceDecimals);
  const outNumeric = Number(outFormatted);
  const inNumeric = Number(amountHbar);

  return {
    pair: 'HBAR/SAUCE',
    routerId: SAUCERSWAP_TESTNET.v1RouterId,
    routerEvm: SAUCERSWAP_TESTNET.v1RouterEvm,
    amountInHbar: amountHbar,
    amountInTinybars: tinybarsIn.toString(),
    expectedOutSauceRaw: rawOut.toString(),
    expectedOutSauce: outFormatted,
    impliedPriceHbarPerSauce: outNumeric > 0 ? Number((inNumeric / outNumeric).toFixed(6)) : 0,
  };
}

export interface SaucerSwapPathQuote {
  path: Address[];
  amountOutRaw: bigint;
}

/** Quotes direct and 2-hop (via WHBAR / SAUCE) V1 routes; returns the best output or null when no pool. */
export async function discoverBestSaucerSwapPath(
  tokenIn: Address,
  tokenOut: Address,
  amountIn: bigint,
): Promise<SaucerSwapPathQuote | null> {
  const client = createHederaPublicClient();
  const same = (a: Address, b: Address) => a.toLowerCase() === b.toLowerCase();
  const hops = [SAUCERSWAP_TESTNET.whbarTokenEvm, SAUCERSWAP_TESTNET.sauceTokenEvm].filter(
    (h) => !same(h, tokenIn) && !same(h, tokenOut),
  );
  const candidates: Address[][] = [[tokenIn, tokenOut], ...hops.map((h) => [tokenIn, h, tokenOut])];

  let best: SaucerSwapPathQuote | null = null;
  for (const path of candidates) {
    try {
      const amounts = await client.readContract({
        address: SAUCERSWAP_TESTNET.v1RouterEvm,
        abi: SAUCERSWAP_V1_ROUTER_ABI,
        functionName: 'getAmountsOut',
        args: [amountIn, path],
      });
      const out = amounts[amounts.length - 1] ?? 0n;
      if (out > 0n && (!best || out > best.amountOutRaw)) best = { path, amountOutRaw: out };
    } catch {
      // No pair for this path on V1.
    }
  }
  return best;
}

/**
 * Generic SaucerSwap V1 swap between any two tradable Hedera tokens (HBAR, SAUCE, USDC).
 * HBAR-in: swapExactETHForTokens. HBAR-out: swapExactTokensForETH. Otherwise swapExactTokensForTokens.
 */
export async function executeSaucerSwap(params: {
  privateKey: Hex;
  tokenIn: TradableHederaSymbol;
  tokenOut: TradableHederaSymbol;
  /** Human amount of tokenIn, e.g. "0.1". */
  amountIn: string;
  slippageBps?: number;
}): Promise<SaucerSwapExecutionResult> {
  const { tokenIn, tokenOut } = params;
  if (tokenIn === tokenOut) throw new Error(`Cannot swap ${tokenIn} into itself.`);
  const inAsset = HEDERA_ASSETS[tokenIn];
  const outAsset = HEDERA_ASSETS[tokenOut];
  const slippageBps = params.slippageBps ?? 300; // 3% testnet slippage buffer
  const publicClient = createHederaPublicClient();
  const walletClient = createHederaWalletClient(params.privateKey);
  const traderEvm = privateKeyToAccount(params.privateKey).address;
  const mirror = await fetchMirrorAccount(traderEvm);
  if (!mirror.accountId) throw new Error(`Trader ${traderEvm} does not have a Hedera testnet account.`);

  const amountInRaw = parseUnits(params.amountIn, inAsset.decimals);
  if (amountInRaw <= 0n) throw new Error(`Swap amount must be > 0 (got ${params.amountIn} ${tokenIn}).`);

  if (tokenOut !== 'HBAR') {
    await ensureSauceTokenAssociated({
      accountId: mirror.accountId,
      rawPrivateKey: params.privateKey,
      tokenId: outAsset.tokenId!,
    });
  }

  const route = await discoverBestSaucerSwapPath(inAsset.evm!, outAsset.evm!, amountInRaw);
  if (!route) throw new Error(`No SaucerSwap V1 route for ${tokenIn} -> ${tokenOut}.`);
  const amountOutMin = (route.amountOutRaw * BigInt(10_000 - slippageBps)) / 10_000n;
  const deadline = BigInt(Math.floor(Date.now() / 1000) + 600);
  const router = SAUCERSWAP_TESTNET.v1RouterEvm;

  if (tokenIn !== 'HBAR') {
    const allowance = await publicClient.readContract({
      address: inAsset.evm!,
      abi: HTS_ERC20_ABI,
      functionName: 'allowance',
      args: [traderEvm, router],
    });
    if (allowance < amountInRaw) {
      const approveHash = await walletClient.writeContract({
        address: inAsset.evm!,
        abi: HTS_ERC20_ABI,
        functionName: 'approve',
        args: [router, amountInRaw * 10n],
        gas: 500_000n,
      });
      await publicClient.waitForTransactionReceipt({ hash: approveHash });
    }
  }

  const gas = 1_200_000n;
  let functionName: string;
  let txHash: Hex;
  if (tokenIn === 'HBAR') {
    functionName = 'swapExactETHForTokens';
    txHash = await walletClient.writeContract({
      address: router,
      abi: SAUCERSWAP_V1_ROUTER_ABI,
      functionName: 'swapExactETHForTokens',
      args: [amountOutMin, route.path, traderEvm, deadline],
      value: tinybarsToWeibars(amountInRaw),
      gas,
    });
  } else if (tokenOut === 'HBAR') {
    functionName = 'swapExactTokensForETH';
    txHash = await walletClient.writeContract({
      address: router,
      abi: SAUCERSWAP_V1_ROUTER_ABI,
      functionName: 'swapExactTokensForETH',
      args: [amountInRaw, amountOutMin, route.path, traderEvm, deadline],
      gas,
    });
  } else {
    functionName = 'swapExactTokensForTokens';
    txHash = await walletClient.writeContract({
      address: router,
      abi: SAUCERSWAP_V1_ROUTER_ABI,
      functionName: 'swapExactTokensForTokens',
      args: [amountInRaw, amountOutMin, route.path, traderEvm, deadline],
      gas,
    });
  }

  const receipt = await publicClient.waitForTransactionReceipt({ hash: txHash });
  if (receipt.status !== 'success') {
    const detail = await fetchMirrorRevertSummary(txHash);
    throw new Error(`SaucerSwap ${functionName} ${tokenIn} -> ${tokenOut} reverted (${txHash}): ${detail}`);
  }

  const outBalanceAfter =
    tokenOut === 'HBAR'
      ? (await fetchMirrorAccount(traderEvm)).hbarBalance
      : (await fetchAccountTokenBalance(mirror.accountId, outAsset.tokenId!, outAsset.decimals)).balance;

  return {
    direction: `${tokenIn}_TO_${tokenOut}`,
    routerId: SAUCERSWAP_TESTNET.v1RouterId,
    txHash,
    explorerUrl: hashscanTxUrl(txHash),
    traderEvm,
    traderAccountId: mirror.accountId,
    path: route.path,
    amountIn: formatUnits(amountInRaw, inAsset.decimals),
    expectedOut: formatUnits(route.amountOutRaw, outAsset.decimals),
    tokenInSymbol: tokenIn,
    tokenOutSymbol: tokenOut,
    outBalanceAfter,
  };
}
