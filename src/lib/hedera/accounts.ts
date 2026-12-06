import {
  AccountId,
  Client,
  Hbar,
  PrivateKey,
  TokenAssociateTransaction,
  TokenId,
  TransferTransaction,
} from '@x402/hedera';
import {
  Account,
  Chain,
  createPublicClient,
  createWalletClient,
  defineChain,
  formatUnits,
  Hex,
  http,
  PublicClient,
  Transport,
  WalletClient,
} from 'viem';
import { privateKeyToAccount } from 'viem/accounts';
import {
  getAgentPrivateKey,
  getDeskOwnerPrivateKey,
  getPublicEnsConfig,
  getUserWalletPrivateKey,
} from '../config/env';
import {
  getHederaRuntimeConfig,
  hashscanAccountUrl,
  HEDERA_TESTNET_CHAIN_ID,
  SAUCERSWAP_TESTNET,
} from './config';

export const hederaTestnetChain: Chain = defineChain({
  id: HEDERA_TESTNET_CHAIN_ID,
  name: 'Hedera Testnet',
  nativeCurrency: { name: 'HBAR', symbol: 'HBAR', decimals: 18 },
  rpcUrls: {
    default: { http: [getHederaRuntimeConfig().rpcUrl] },
  },
  blockExplorers: {
    default: { name: 'HashScan', url: 'https://hashscan.io/testnet' },
  },
});

export type HederaPublicClient = PublicClient<Transport, typeof hederaTestnetChain>;
export type HederaWalletClient = WalletClient<Transport, typeof hederaTestnetChain, Account>;

export interface MirrorAccountInfo {
  exists: boolean;
  accountId?: string;
  evmAddress: string;
  tinybars: bigint;
  hbarBalance: string;
  maxAutoAssociations: number;
  hasKey: boolean;
  keyType?: string;
  explorerUrl: string;
}

export interface DeskHederaAccountView {
  roleKey: 'owner' | 'macro' | 'momentum' | 'contrarian' | 'risk';
  ensName: string;
  evmAddress: string;
  accountId?: string;
  exists: boolean;
  hbarBalance: string;
  sauceBalance: string;
  sauceAssociated: boolean;
  explorerUrl: string;
}

export function createHederaPublicClient(rpcUrl?: string): HederaPublicClient {
  const url = rpcUrl ?? getHederaRuntimeConfig().rpcUrl;
  return createPublicClient({
    chain: hederaTestnetChain,
    transport: http(url, { retryCount: 2, retryDelay: 400, timeout: 15_000 }),
  });
}

export function createHederaWalletClient(
  privateKey: Hex,
  rpcUrl?: string,
): HederaWalletClient {
  const url = rpcUrl ?? getHederaRuntimeConfig().rpcUrl;
  const account = privateKeyToAccount(privateKey);
  return createWalletClient({
    account,
    chain: hederaTestnetChain,
    transport: http(url, { retryCount: 2, retryDelay: 400, timeout: 20_000 }),
  });
}

export function parseHederaPrivateKey(rawKey: string): PrivateKey {
  const trimmed = rawKey.trim();
  const cleanHex = trimmed.startsWith('0x') ? trimmed.slice(2) : trimmed;
  if (/^[0-9a-fA-F]{64}$/.test(cleanHex)) {
    return PrivateKey.fromStringECDSA(cleanHex);
  }
  return PrivateKey.fromString(trimmed);
}

export function createHederaSdkClient(accountId: string, privateKey: PrivateKey): Client {
  const client = Client.forTestnet();
  client.setOperator(AccountId.fromString(accountId), privateKey);
  return client;
}

export async function fetchMirrorAccount(
  idOrEvmAddress: string,
  mirrorUrl = getHederaRuntimeConfig().mirrorUrl,
): Promise<MirrorAccountInfo> {
  try {
    const res = await fetch(`${mirrorUrl}/accounts/${idOrEvmAddress}`, {
      signal: AbortSignal.timeout(8_000),
      cache: 'no-store',
    });
    if (!res.ok) {
      return {
        exists: false,
        evmAddress: idOrEvmAddress,
        tinybars: 0n,
        hbarBalance: '0',
        maxAutoAssociations: 0,
        hasKey: false,
        explorerUrl: hashscanAccountUrl(idOrEvmAddress),
      };
    }
    const json = (await res.json()) as {
      account?: string;
      evm_address?: string;
      balance?: { balance?: number };
      max_automatic_token_associations?: number;
      key?: { _type?: string; key?: string } | null;
    };
    const tinybars = BigInt(json.balance?.balance ?? 0);
    const hasKey = Boolean(json.key && json.key._type && json.key.key);
    return {
      exists: Boolean(json.account),
      accountId: json.account,
      evmAddress: json.evm_address || idOrEvmAddress,
      tinybars,
      hbarBalance: formatUnits(tinybars, 8),
      maxAutoAssociations: json.max_automatic_token_associations ?? 0,
      hasKey,
      keyType: json.key?._type,
      explorerUrl: hashscanAccountUrl(json.account || idOrEvmAddress),
    };
  } catch {
    return {
      exists: false,
      evmAddress: idOrEvmAddress,
      tinybars: 0n,
      hbarBalance: '0',
      maxAutoAssociations: 0,
      hasKey: false,
      explorerUrl: hashscanAccountUrl(idOrEvmAddress),
    };
  }
}

export async function fetchAccountTokenBalance(
  accountId: string,
  tokenId: string = SAUCERSWAP_TESTNET.sauceTokenId,
  decimals: number = SAUCERSWAP_TESTNET.sauceDecimals,
  mirrorUrl = getHederaRuntimeConfig().mirrorUrl,
): Promise<{ associated: boolean; rawBalance: string; balance: string }> {
  try {
    const res = await fetch(`${mirrorUrl}/accounts/${accountId}/tokens?token.id=${tokenId}`, {
      signal: AbortSignal.timeout(8_000),
      cache: 'no-store',
    });
    if (!res.ok) {
      return { associated: false, rawBalance: '0', balance: '0' };
    }
    const json = (await res.json()) as {
      tokens?: Array<{ token_id?: string; balance?: number }>;
    };
    const match = json.tokens?.find((t) => t.token_id === tokenId);
    if (!match) {
      return { associated: false, rawBalance: '0', balance: '0' };
    }
    const raw = BigInt(match.balance ?? 0);
    return {
      associated: true,
      rawBalance: raw.toString(),
      balance: formatUnits(raw, decimals),
    };
  } catch {
    return { associated: false, rawBalance: '0', balance: '0' };
  }
}

export async function resolveDeskHederaAccounts(): Promise<DeskHederaAccountView[]> {
  const { parentDomain } = getPublicEnsConfig();
  const entries: Array<{
    roleKey: 'owner' | 'macro' | 'momentum' | 'contrarian' | 'risk';
    ensName: string;
    evmAddress: string;
  }> = [
    {
      roleKey: 'owner',
      ensName: parentDomain,
      evmAddress: privateKeyToAccount(getDeskOwnerPrivateKey()).address,
    },
    {
      roleKey: 'macro',
      ensName: `macro.${parentDomain}`,
      evmAddress: privateKeyToAccount(getAgentPrivateKey('macro')).address,
    },
    {
      roleKey: 'momentum',
      ensName: `momentum.${parentDomain}`,
      evmAddress: privateKeyToAccount(getAgentPrivateKey('momentum')).address,
    },
    {
      roleKey: 'contrarian',
      ensName: `contrarian.${parentDomain}`,
      evmAddress: privateKeyToAccount(getAgentPrivateKey('contrarian')).address,
    },
    {
      roleKey: 'risk',
      ensName: `risk.${parentDomain}`,
      evmAddress: privateKeyToAccount(getAgentPrivateKey('risk')).address,
    },
  ];

  return Promise.all(
    entries.map(async (entry) => {
      const mirror = await fetchMirrorAccount(entry.evmAddress);
      const sauce = mirror.accountId
        ? await fetchAccountTokenBalance(mirror.accountId)
        : { associated: false, rawBalance: '0', balance: '0' };

      return {
        roleKey: entry.roleKey,
        ensName: entry.ensName,
        evmAddress: entry.evmAddress,
        accountId: mirror.accountId,
        exists: mirror.exists,
        hbarBalance: mirror.hbarBalance,
        sauceBalance: sauce.balance,
        sauceAssociated: sauce.associated || mirror.maxAutoAssociations === -1,
        explorerUrl: mirror.explorerUrl,
      };
    }),
  );
}

/**
 * Resolves a funded Hedera Testnet payer client for SDK transactions (`HEDERA_OPERATOR_ID/KEY`
 * if configured, otherwise `DESK_OWNER` or `USER_WALLET` if already funded on Hedera testnet).
 */
export async function resolveFundedOperatorClient(): Promise<{
  client: Client;
  accountId: string;
  privateKey: PrivateKey;
  rawPrivateKey: string;
  hbarBalance: string;
}> {
  const cfg = getHederaRuntimeConfig();
  if (cfg.operatorId && cfg.operatorKey) {
    const pk = parseHederaPrivateKey(cfg.operatorKey);
    const info = await fetchMirrorAccount(cfg.operatorId);
    return {
      client: createHederaSdkClient(cfg.operatorId, pk),
      accountId: cfg.operatorId,
      privateKey: pk,
      rawPrivateKey: cfg.operatorKey,
      hbarBalance: info.hbarBalance,
    };
  }

  const ownerRawKey = getDeskOwnerPrivateKey();
  const ownerEvm = privateKeyToAccount(ownerRawKey).address;
  const ownerMirror = await fetchMirrorAccount(ownerEvm);
  if (ownerMirror.exists && ownerMirror.accountId && ownerMirror.tinybars > 0n) {
    const pk = parseHederaPrivateKey(ownerRawKey);
    return {
      client: createHederaSdkClient(ownerMirror.accountId, pk),
      accountId: ownerMirror.accountId,
      privateKey: pk,
      rawPrivateKey: ownerRawKey,
      hbarBalance: ownerMirror.hbarBalance,
    };
  }

  const userRawKey = process.env.USER_WALLET_PRIVATE_KEY?.trim() ? getUserWalletPrivateKey() : undefined;
  const userMirror = userRawKey ? await fetchMirrorAccount(privateKeyToAccount(userRawKey).address) : undefined;
  if (userRawKey && userMirror?.exists && userMirror.accountId && userMirror.tinybars > 0n) {
    const pk = parseHederaPrivateKey(userRawKey);
    return {
      client: createHederaSdkClient(userMirror.accountId, pk),
      accountId: userMirror.accountId,
      privateKey: pk,
      rawPrivateKey: userRawKey,
      hbarBalance: userMirror.hbarBalance,
    };
  }

  throw new Error(
    `No funded Hedera Testnet account found. Claim 10 free testnet HBAR at https://portal.hedera.com/faucet for DESK_OWNER (${ownerEvm}) or set HEDERA_OPERATOR_ID/HEDERA_OPERATOR_KEY in .env.local.`,
  );
}

export async function transferHbarToAccountOrAlias(params: {
  client: Client;
  fromAccountId: string;
  toAccountOrEvmAddress: string;
  hbarAmount: number;
}): Promise<string> {
  const recipient = AccountId.fromString(
    params.toAccountOrEvmAddress.startsWith('0x')
      ? `0.0.${params.toAccountOrEvmAddress.slice(2)}`
      : params.toAccountOrEvmAddress,
  );
  const tx = await new TransferTransaction()
    .addHbarTransfer(AccountId.fromString(params.fromAccountId), new Hbar(-params.hbarAmount))
    .addHbarTransfer(recipient, new Hbar(params.hbarAmount))
    .execute(params.client);
  await tx.getReceipt(params.client);
  return tx.transactionId.toString();
}

export async function ensureSauceTokenAssociated(params: {
  accountId: string;
  rawPrivateKey: string;
  tokenId?: string;
}): Promise<{ alreadyAssociated: boolean; txId?: string }> {
  const tokenId = params.tokenId ?? SAUCERSWAP_TESTNET.sauceTokenId;
  const tokenBal = await fetchAccountTokenBalance(params.accountId, tokenId);

  // Require an explicit token relationship row on Mirror Node (do not rely solely on auto-associations
  // because lazy EVM-side auto-association consumes ~720k gas inside SaucerSwap Pair.swap).
  if (tokenBal.associated) {
    return { alreadyAssociated: true };
  }

  const pk = parseHederaPrivateKey(params.rawPrivateKey);
  const client = createHederaSdkClient(params.accountId, pk);
  try {
    const tx = await new TokenAssociateTransaction()
      .setAccountId(AccountId.fromString(params.accountId))
      .setTokenIds([TokenId.fromString(tokenId)])
      .freezeWith(client)
      .sign(pk);
    const resp = await tx.execute(client);
    await resp.getReceipt(client);
    const txId = resp.transactionId.toString();

    const deadline = Date.now() + 15_000;
    while (Date.now() < deadline) {
      const check = await fetchAccountTokenBalance(params.accountId, tokenId);
      if (check.associated) break;
      await new Promise((r) => setTimeout(r, 1200));
    }
    return { alreadyAssociated: false, txId };
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    if (msg.includes('TOKEN_ALREADY_ASSOCIATED_TO_ACCOUNT')) {
      return { alreadyAssociated: true };
    }
    throw err;
  } finally {
    client.close();
  }
}

/**
 * Hedera EVM-alias accounts funded only via transfer start as "hollow" accounts (`key: null` on
 * Mirror Node) until they sign and submit a native Hedera transaction with their ECDSA key.
 * Submits a 1-tinybar self-transfer when `hasKey` is false and polls Mirror Node until populated.
 */
export async function ensureHederaAccountKeyPopulated(params: {
  accountId?: string;
  rawPrivateKey: string;
  timeoutMs?: number;
}): Promise<{
  alreadyPopulated: boolean;
  accountId: string;
  keyType?: string;
  txId?: string;
}> {
  const trimmed = params.rawPrivateKey.trim();
  const cleanHex = trimmed.startsWith('0x') ? trimmed.slice(2) : trimmed;
  const lookupId =
    params.accountId ??
    (/^[0-9a-fA-F]{64}$/.test(cleanHex)
      ? privateKeyToAccount(`0x${cleanHex}` as Hex).address
      : undefined);

  if (!lookupId) {
    throw new Error('Cannot resolve Hedera account ID without accountId or ECDSA hex key.');
  }

  const initial = await fetchMirrorAccount(lookupId);
  if (!initial.exists || !initial.accountId) {
    throw new Error(`Hedera account ${lookupId} does not exist on Mirror Node yet.`);
  }

  if (initial.hasKey) {
    return {
      alreadyPopulated: true,
      accountId: initial.accountId,
      keyType: initial.keyType,
    };
  }

  if (initial.tinybars <= 0n) {
    throw new Error(
      `Hedera account ${initial.accountId} is hollow and has 0 HBAR; fund it before key finalization.`,
    );
  }

  const pk = parseHederaPrivateKey(params.rawPrivateKey);
  const client = createHederaSdkClient(initial.accountId, pk);
  let txId: string;
  try {
    const acct = AccountId.fromString(initial.accountId);
    const tx = await new TransferTransaction()
      .addHbarTransfer(acct, Hbar.fromTinybars(-1))
      .addHbarTransfer(acct, Hbar.fromTinybars(1))
      .freezeWith(client)
      .sign(pk);
    const resp = await tx.execute(client);
    await resp.getReceipt(client);
    txId = resp.transactionId.toString();
  } finally {
    client.close();
  }

  const deadline = Date.now() + (params.timeoutMs ?? 20_000);
  while (Date.now() < deadline) {
    const polled = await fetchMirrorAccount(initial.accountId);
    if (polled.hasKey) {
      return {
        alreadyPopulated: false,
        accountId: initial.accountId,
        keyType: polled.keyType,
        txId,
      };
    }
    await new Promise((r) => setTimeout(r, 1500));
  }

  const finalCheck = await fetchMirrorAccount(initial.accountId);
  return {
    alreadyPopulated: false,
    accountId: initial.accountId,
    keyType: finalCheck.keyType,
    txId,
  };
}
