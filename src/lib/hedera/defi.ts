import {
  AccountAllowanceApproveTransaction,
  AccountId as HieroAccountId,
  Client as HieroClient,
  PrivateKey as HieroPrivateKey,
  TokenId as HieroTokenId,
} from '@hiero-ledger/sdk';
import { Address, formatUnits, Hex, parseAbi, parseUnits } from 'viem';
import { HEDERA_ASSETS, type TradableHederaSymbol } from '../config/tokens';
import { privateKeyToAccount } from 'viem/accounts';
import {
  createHederaPublicClient,
  createHederaWalletClient,
  ensureHederaAccountKeyPopulated,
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

const HTS_ERC20_ALLOWANCE_ABI = parseAbi([
  'function allowance(address owner, address spender) external view returns (uint256)',
]);

export const HEDERA_INT64_MAX = 9_223_372_036_854_775_807n;
export const DEFAULT_SAUCERSWAP_GAS_LIMIT = 600_000n;
const DEFAULT_HTS_APPROVAL_FLOOR = 100_000_000_000n;

/**
 * HTS token allowances are signed 64-bit integers (int64), never uint256.max.
 * Approves max(amountIn * 10, 100_000_000_000n) clamped safely below int64.MAX.
 */
export function computeHtsApprovalAmount(amountInRaw: bigint): bigint {
  if (amountInRaw <= 0n) {
    throw new Error(`Approval amount must be > 0 (got ${amountInRaw}).`);
  }
  const scaled = amountInRaw * 10n;
  const candidate = scaled > DEFAULT_HTS_APPROVAL_FLOOR ? scaled : DEFAULT_HTS_APPROVAL_FLOOR;
  return candidate > HEDERA_INT64_MAX ? HEDERA_INT64_MAX : candidate;
}

/** Dynamic gas estimation helper: +25% buffer, falling back to 600,000 gas. */
export function computeBufferedGasLimit(estimatedGas?: bigint | null): bigint {
  if (estimatedGas !== undefined && estimatedGas !== null && estimatedGas > 0n) {
    return (estimatedGas * 125n) / 100n;
  }
  return DEFAULT_SAUCERSWAP_GAS_LIMIT;
}

async function resolveSwapGasLimit(estimate: () => Promise<bigint>): Promise<bigint> {
  try {
    return computeBufferedGasLimit(await estimate());
  } catch {
    return DEFAULT_SAUCERSWAP_GAS_LIMIT;
  }
}

function parseHieroPrivateKey(rawKey: string): HieroPrivateKey {
  const trimmed = rawKey.trim();
  const cleanHex = trimmed.startsWith('0x') ? trimmed.slice(2) : trimmed;
  if (/^[0-9a-fA-F]{64}$/.test(cleanHex)) {
    return HieroPrivateKey.fromStringECDSA(cleanHex);
  }
  return HieroPrivateKey.fromString(trimmed);
}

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
    const currentAllowance = await publicClient.readContract({
      address: inAsset.evm!,
      abi: HTS_ERC20_ALLOWANCE_ABI,
      functionName: 'allowance',
      args: [traderEvm, router],
    });

    if (currentAllowance < amountInRaw) {
      if (!mirror.hasKey) {
        await ensureHederaAccountKeyPopulated({
          accountId: mirror.accountId,
          rawPrivateKey: params.privateKey,
        });
      }

      const approvalAmount = computeHtsApprovalAmount(amountInRaw);
      const sdkPk = parseHieroPrivateKey(params.privateKey);
      const sdkClient = HieroClient.forTestnet();
      sdkClient.setOperator(HieroAccountId.fromString(mirror.accountId), sdkPk);

      try {
        const approveTx = await new AccountAllowanceApproveTransaction()
          .approveTokenAllowance(
            HieroTokenId.fromString(inAsset.tokenId!),
            HieroAccountId.fromString(mirror.accountId),
            HieroAccountId.fromString(SAUCERSWAP_TESTNET.v1RouterId),
            approvalAmount,
          )
          .freezeWith(sdkClient)
          .sign(sdkPk);

        const approveResp = await approveTx.execute(sdkClient);
        const approveReceipt = await approveResp.getReceipt(sdkClient);
        const statusStr = approveReceipt.status.toString();
        if (statusStr !== 'SUCCESS') {
          throw new Error(
            `Native HTS allowance approval for ${tokenIn} (${inAsset.tokenId}) failed (${approveResp.transactionId.toString()}): status=${statusStr}`,
          );
        }
      } finally {
        sdkClient.close();
      }

      // Allow the EVM relay & HTS precompile to observe the native allowance before submitting the swap.
      let verifiedAllowance = 0n;
      const pollDeadline = Date.now() + 12_000;
      while (Date.now() < pollDeadline) {
        await new Promise((r) => setTimeout(r, 1500));
        verifiedAllowance = await publicClient.readContract({
          address: inAsset.evm!,
          abi: HTS_ERC20_ALLOWANCE_ABI,
          functionName: 'allowance',
          args: [traderEvm, router],
        });
        if (verifiedAllowance >= amountInRaw) break;
      }

      if (verifiedAllowance < amountInRaw) {
        throw new Error(
          `HTS allowance for ${tokenIn} (${inAsset.tokenId}) on spender ${SAUCERSWAP_TESTNET.v1RouterId} is still ${verifiedAllowance} < ${amountInRaw} after approval. Aborting swap to save gas.`,
        );
      }
    }
  }

  let functionName: 'swapExactETHForTokens' | 'swapExactTokensForETH' | 'swapExactTokensForTokens';
  let txHash: Hex;

  if (tokenIn === 'HBAR') {
    functionName = 'swapExactETHForTokens';
    const args = [amountOutMin, route.path, traderEvm, deadline] as const;
    const value = tinybarsToWeibars(amountInRaw);
    const gas = await resolveSwapGasLimit(() =>
      publicClient.estimateContractGas({
        account: traderEvm,
        address: router,
        abi: SAUCERSWAP_V1_ROUTER_ABI,
        functionName: 'swapExactETHForTokens',
        args,
        value,
      }),
    );
    txHash = await walletClient.writeContract({
      address: router,
      abi: SAUCERSWAP_V1_ROUTER_ABI,
      functionName: 'swapExactETHForTokens',
      args,
      value,
      gas,
    });
  } else if (tokenOut === 'HBAR') {
    functionName = 'swapExactTokensForETH';
    const args = [amountInRaw, amountOutMin, route.path, traderEvm, deadline] as const;
    const gas = await resolveSwapGasLimit(() =>
      publicClient.estimateContractGas({
        account: traderEvm,
        address: router,
        abi: SAUCERSWAP_V1_ROUTER_ABI,
        functionName: 'swapExactTokensForETH',
        args,
      }),
    );
    txHash = await walletClient.writeContract({
      address: router,
      abi: SAUCERSWAP_V1_ROUTER_ABI,
      functionName: 'swapExactTokensForETH',
      args,
      gas,
    });
  } else {
    functionName = 'swapExactTokensForTokens';
    const args = [amountInRaw, amountOutMin, route.path, traderEvm, deadline] as const;
    const gas = await resolveSwapGasLimit(() =>
      publicClient.estimateContractGas({
        account: traderEvm,
        address: router,
        abi: SAUCERSWAP_V1_ROUTER_ABI,
        functionName: 'swapExactTokensForTokens',
        args,
      }),
    );
    txHash = await walletClient.writeContract({
      address: router,
      abi: SAUCERSWAP_V1_ROUTER_ABI,
      functionName: 'swapExactTokensForTokens',
      args,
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
