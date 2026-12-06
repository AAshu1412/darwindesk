import { Address, formatUnits, Hex, parseAbi } from 'viem';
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

async function fetchMirrorRevertSummary(txHash: Hex): Promise<string> {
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
  direction: 'HBAR_TO_SAUCE' | 'SAUCE_TO_HBAR';
  routerId: string;
  txHash: Hex;
  explorerUrl: string;
  traderEvm: Address;
  traderAccountId?: string;
  amountIn: string;
  expectedOut: string;
  tokenInSymbol: 'HBAR' | 'SAUCE';
  tokenOutSymbol: 'SAUCE' | 'HBAR' | 'USDC';
  /** Balance of the output token after the swap (SAUCE unless `outToken` was given). */
  sauceBalanceAfter: string;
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

export interface SwapOutToken {
  symbol: 'SAUCE' | 'USDC';
  tokenId: string;
  evm: Address;
  decimals: number;
}

const SAUCE_OUT: SwapOutToken = {
  symbol: 'SAUCE',
  tokenId: SAUCERSWAP_TESTNET.sauceTokenId,
  evm: SAUCERSWAP_TESTNET.sauceTokenEvm,
  decimals: SAUCERSWAP_TESTNET.sauceDecimals,
};

/** Swaps exact HBAR into SAUCE by default, or into `outToken` along `path` (must start with WHBAR). */
export async function executeSaucerSwapHbarForSauce(params: {
  privateKey: Hex;
  amountHbar?: string;
  slippageBps?: number;
  outToken?: SwapOutToken;
  path?: Address[];
}): Promise<SaucerSwapExecutionResult> {
  const outToken = params.outToken ?? SAUCE_OUT;
  const path = params.path ?? [SAUCERSWAP_TESTNET.whbarTokenEvm, outToken.evm];
  const amountHbar = params.amountHbar ?? '0.1';
  const slippageBps = params.slippageBps ?? 300; // 3% testnet slippage buffer
  const publicClient = createHederaPublicClient();
  const walletClient = createHederaWalletClient(params.privateKey);
  const traderEvm = privateKeyToAccount(params.privateKey).address;

  const mirror = await fetchMirrorAccount(traderEvm);
  if (mirror.accountId) {
    await ensureSauceTokenAssociated({
      accountId: mirror.accountId,
      rawPrivateKey: params.privateKey,
      tokenId: outToken.tokenId,
    });
  }

  const tinybarsIn = hbarToTinybars(amountHbar);
  const weibarsValue = tinybarsToWeibars(tinybarsIn);
  const amounts = await publicClient.readContract({
    address: SAUCERSWAP_TESTNET.v1RouterEvm,
    abi: SAUCERSWAP_V1_ROUTER_ABI,
    functionName: 'getAmountsOut',
    args: [tinybarsIn, path],
  });
  const rawExpectedOut = amounts[amounts.length - 1] ?? 0n;
  const expectedOut = formatUnits(rawExpectedOut, outToken.decimals);
  const amountOutMin = (rawExpectedOut * BigInt(10_000 - slippageBps)) / 10_000n;
  const deadline = BigInt(Math.floor(Date.now() / 1000) + 600);

  const txHash = await walletClient.writeContract({
    address: SAUCERSWAP_TESTNET.v1RouterEvm,
    abi: SAUCERSWAP_V1_ROUTER_ABI,
    functionName: 'swapExactETHForTokens',
    args: [amountOutMin, path, traderEvm, deadline],
    value: weibarsValue,
    gas: 1_500_000n,
  });

  const receipt = await publicClient.waitForTransactionReceipt({ hash: txHash });
  if (receipt.status !== 'success') {
    const detail = await fetchMirrorRevertSummary(txHash);
    throw new Error(`SaucerSwap swapExactETHForTokens reverted (${txHash}): ${detail}`);
  }

  const afterToken = mirror.accountId
    ? await fetchAccountTokenBalance(mirror.accountId, outToken.tokenId, outToken.decimals)
    : { balance: expectedOut };

  return {
    direction: 'HBAR_TO_SAUCE',
    routerId: SAUCERSWAP_TESTNET.v1RouterId,
    txHash,
    explorerUrl: hashscanTxUrl(txHash),
    traderEvm,
    traderAccountId: mirror.accountId,
    amountIn: amountHbar,
    expectedOut,
    tokenInSymbol: 'HBAR',
    tokenOutSymbol: outToken.symbol,
    sauceBalanceAfter: afterToken.balance,
  };
}

export async function executeSaucerSwapSauceForHbar(params: {
  privateKey: Hex;
  amountSauceRaw?: bigint;
  slippageBps?: number;
}): Promise<SaucerSwapExecutionResult> {
  const slippageBps = params.slippageBps ?? 300;
  const publicClient = createHederaPublicClient();
  const walletClient = createHederaWalletClient(params.privateKey);
  const traderEvm = privateKeyToAccount(params.privateKey).address;
  const mirror = await fetchMirrorAccount(traderEvm);

  if (!mirror.accountId) {
    throw new Error(`Trader ${traderEvm} does not have a Hedera testnet account.`);
  }

  const sauceBal = await fetchAccountTokenBalance(mirror.accountId, SAUCERSWAP_TESTNET.sauceTokenId);
  const availableRaw = BigInt(sauceBal.rawBalance);
  const amountInRaw = params.amountSauceRaw ?? availableRaw / 4n;

  if (amountInRaw <= 0n || availableRaw < amountInRaw) {
    throw new Error(
      `Insufficient SAUCE balance (${sauceBal.balance} SAUCE) for SAUCE -> HBAR swap.`,
    );
  }

  const currentAllowance = await publicClient.readContract({
    address: SAUCERSWAP_TESTNET.sauceTokenEvm,
    abi: HTS_ERC20_ABI,
    functionName: 'allowance',
    args: [traderEvm, SAUCERSWAP_TESTNET.v1RouterEvm],
  });

  if (currentAllowance < amountInRaw) {
    const approveHash = await walletClient.writeContract({
      address: SAUCERSWAP_TESTNET.sauceTokenEvm,
      abi: HTS_ERC20_ABI,
      functionName: 'approve',
      args: [SAUCERSWAP_TESTNET.v1RouterEvm, amountInRaw * 10n],
      gas: 500_000n,
    });
    await publicClient.waitForTransactionReceipt({ hash: approveHash });
  }

  const amounts = await publicClient.readContract({
    address: SAUCERSWAP_TESTNET.v1RouterEvm,
    abi: SAUCERSWAP_V1_ROUTER_ABI,
    functionName: 'getAmountsOut',
    args: [amountInRaw, [SAUCERSWAP_TESTNET.sauceTokenEvm, SAUCERSWAP_TESTNET.whbarTokenEvm]],
  });

  const expectedOutTinybars = amounts[amounts.length - 1] ?? 0n;
  const amountOutMin = (expectedOutTinybars * BigInt(10_000 - slippageBps)) / 10_000n;
  const deadline = BigInt(Math.floor(Date.now() / 1000) + 600);

  const txHash = await walletClient.writeContract({
    address: SAUCERSWAP_TESTNET.v1RouterEvm,
    abi: SAUCERSWAP_V1_ROUTER_ABI,
    functionName: 'swapExactTokensForETH',
    args: [
      amountInRaw,
      amountOutMin,
      [SAUCERSWAP_TESTNET.sauceTokenEvm, SAUCERSWAP_TESTNET.whbarTokenEvm],
      traderEvm,
      deadline,
    ],
    gas: 1_500_000n,
  });

  const receipt = await publicClient.waitForTransactionReceipt({ hash: txHash });
  if (receipt.status !== 'success') {
    const detail = await fetchMirrorRevertSummary(txHash);
    throw new Error(`SaucerSwap swapExactTokensForETH reverted (${txHash}): ${detail}`);
  }

  const afterToken = await fetchAccountTokenBalance(mirror.accountId, SAUCERSWAP_TESTNET.sauceTokenId);

  return {
    direction: 'SAUCE_TO_HBAR',
    routerId: SAUCERSWAP_TESTNET.v1RouterId,
    txHash,
    explorerUrl: hashscanTxUrl(txHash),
    traderEvm,
    traderAccountId: mirror.accountId,
    amountIn: formatUnits(amountInRaw, SAUCERSWAP_TESTNET.sauceDecimals),
    expectedOut: formatUnits(expectedOutTinybars, 8),
    tokenInSymbol: 'SAUCE',
    tokenOutSymbol: 'HBAR',
    sauceBalanceAfter: afterToken.balance,
  };
}
