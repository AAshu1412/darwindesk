import {
  decodePaymentRequiredHeader,
  decodePaymentResponseHeader,
  decodePaymentSignatureHeader,
  encodePaymentRequiredHeader,
  encodePaymentResponseHeader,
} from '@x402/core/http';
import type {
  PaymentPayload,
  PaymentRequired,
  PaymentRequirements,
  SettleResponse,
  VerifyResponse,
} from '@x402/core/types';
import { wrapFetchWithPayment, x402Client, x402HTTPClient } from '@x402/fetch';
import { createClientHederaSigner, ExactHederaScheme, PrivateKey } from '@x402/hedera';
import { parseHederaPrivateKey } from './accounts';
import { getHederaRuntimeConfig, hashscanTxUrl, HEDERA_TESTNET_CAIP2 } from './config';
import { fetchLiveMarketIntelligence, type LiveMarketIntelligence, type SupportedMarketAsset } from './market-data';

export const INTEL_PRICE_TINYBARS = '100000'; // 0.001 HBAR
export const DEFAULT_BLOCKY_TESTNET_FEE_PAYER = '0.0.7162784';

function resolveClientHederaPrivateKey(rawKey: string): PrivateKey {
  const trimmed = rawKey.trim();
  const cleanHex = trimmed.startsWith('0x') ? trimmed.slice(2) : trimmed;
  if (/^[0-9a-fA-F]{64}$/.test(cleanHex)) {
    return PrivateKey.fromStringECDSA(cleanHex);
  }
  return parseHederaPrivateKey(trimmed);
}

async function fetchWithRetry(
  url: string,
  init: RequestInit,
  timeoutMs: number,
  retries = 1,
): Promise<Response> {
  let lastError: unknown;
  for (let attempt = 0; attempt <= retries; attempt++) {
    try {
      const res = await fetch(url, {
        ...init,
        signal: AbortSignal.timeout(timeoutMs),
      });
      if (attempt < retries && (res.status === 502 || res.status === 503 || res.status === 504)) {
        await new Promise((r) => setTimeout(r, 750 * (attempt + 1)));
        continue;
      }
      return res;
    } catch (err) {
      lastError = err;
      if (attempt < retries) {
        await new Promise((r) => setTimeout(r, 750 * (attempt + 1)));
        continue;
      }
    }
  }
  throw lastError instanceof Error ? lastError : new Error(String(lastError));
}

export interface BlockySupportedInfo {
  feePayer: string;
  network: string;
  raw: unknown;
}

export interface PaidIntelResult {
  intelligence: LiveMarketIntelligence;
  settlement: {
    success: boolean;
    transaction: string;
    payer?: string;
    network: string;
    amountTinybars: string;
    explorerUrl: string;
    flow: 'http-402-fetch' | 'direct-blocky-facilitator';
  };
}

let cachedFeePayer: { feePayer: string; expiresAt: number } | null = null;

export async function getBlockySupportedHedera(): Promise<BlockySupportedInfo> {
  if (cachedFeePayer && Date.now() < cachedFeePayer.expiresAt) {
    return {
      feePayer: cachedFeePayer.feePayer,
      network: HEDERA_TESTNET_CAIP2,
      raw: { cached: true },
    };
  }

  const { blocky402Url } = getHederaRuntimeConfig();
  try {
    const res = await fetchWithRetry(
      `${blocky402Url}/supported`,
      { cache: 'no-store' },
      15_000,
      1,
    );
    if (!res.ok) {
      throw new Error(`Blocky402 /supported failed with HTTP ${res.status}`);
    }
    const data = (await res.json()) as {
      kinds?: Array<{ network?: string; extra?: { feePayer?: string } }>;
      signers?: Record<string, string[]>;
    };

    const hederaKind = data.kinds?.find((k) => k.network === HEDERA_TESTNET_CAIP2);
    const feePayer = hederaKind?.extra?.feePayer ?? data.signers?.['hedera:*']?.[0];
    if (!feePayer) {
      throw new Error('Blocky402 /supported did not advertise a hedera:testnet feePayer.');
    }

    cachedFeePayer = { feePayer, expiresAt: Date.now() + 300_000 };
    return { feePayer, network: HEDERA_TESTNET_CAIP2, raw: data };
  } catch (err) {
    if (cachedFeePayer?.feePayer) {
      return {
        feePayer: cachedFeePayer.feePayer,
        network: HEDERA_TESTNET_CAIP2,
        raw: { fallback: 'stale-cache' },
      };
    }
    if (blocky402Url.includes('testnet')) {
      cachedFeePayer = {
        feePayer: DEFAULT_BLOCKY_TESTNET_FEE_PAYER,
        expiresAt: Date.now() + 60_000,
      };
      return {
        feePayer: DEFAULT_BLOCKY_TESTNET_FEE_PAYER,
        network: HEDERA_TESTNET_CAIP2,
        raw: {
          fallback: 'default-testnet-feepayer',
          reason: err instanceof Error ? err.message : String(err),
        },
      };
    }
    throw err;
  }
}

export function buildIntelPaymentRequirements(params: {
  payTo: string;
  feePayer: string;
  amountTinybars?: string;
}): PaymentRequirements {
  return {
    scheme: 'exact',
    network: HEDERA_TESTNET_CAIP2,
    asset: '0.0.0',
    amount: params.amountTinybars ?? INTEL_PRICE_TINYBARS,
    payTo: params.payTo,
    maxTimeoutSeconds: 300,
    extra: {
      feePayer: params.feePayer,
    },
  };
}

export function buildIntelPaymentRequired(params: {
  resourceUrl: string;
  payTo: string;
  feePayer: string;
  amountTinybars?: string;
}): { paymentRequired: PaymentRequired; headerBase64: string; requirements: PaymentRequirements } {
  const requirements = buildIntelPaymentRequirements({
    payTo: params.payTo,
    feePayer: params.feePayer,
    amountTinybars: params.amountTinybars,
  });

  const paymentRequired: PaymentRequired = {
    x402Version: 2,
    resource: {
      url: params.resourceUrl,
      description: 'DarwinDesk live Hedera/Crypto market & RSS intelligence signal (0.001 HBAR)',
      mimeType: 'application/json',
    },
    accepts: [requirements],
  };

  return {
    paymentRequired,
    requirements,
    headerBase64: encodePaymentRequiredHeader(paymentRequired),
  };
}

export function decodeClientPaymentPayload(rawHeader: string): PaymentPayload {
  return decodePaymentSignatureHeader(rawHeader.trim());
}

export function decodeServerPaymentRequired(rawHeader: string): PaymentRequired {
  return decodePaymentRequiredHeader(rawHeader.trim());
}

export async function verifyAndSettleBlockyPayment(params: {
  paymentPayload: PaymentPayload;
  paymentRequirements: PaymentRequirements;
}): Promise<{
  verify: VerifyResponse;
  settlement: SettleResponse;
  paymentResponseHeader: string;
  explorerUrl: string;
}> {
  const { blocky402Url } = getHederaRuntimeConfig();
  const body = JSON.stringify({
    x402Version: 2,
    paymentPayload: params.paymentPayload,
    paymentRequirements: params.paymentRequirements,
  });

  const verifyRes = await fetchWithRetry(
    `${blocky402Url}/verify`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body,
    },
    20_000,
    1,
  );
  const verifyJson = (await verifyRes.json()) as VerifyResponse;
  if (!verifyRes.ok || !verifyJson.isValid) {
    throw new Error(
      `Blocky402 /verify rejected payment: ${verifyJson.invalidMessage || verifyJson.invalidReason || `HTTP ${verifyRes.status}`}`,
    );
  }

  const settleRes = await fetchWithRetry(
    `${blocky402Url}/settle`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body,
    },
    25_000,
    1,
  );
  const settleJson = (await settleRes.json()) as SettleResponse;
  if (!settleRes.ok || !settleJson.success || !settleJson.transaction) {
    throw new Error(
      `Blocky402 /settle failed: ${settleJson.errorMessage || settleJson.errorReason || `HTTP ${settleRes.status}`}`,
    );
  }

  return {
    verify: verifyJson,
    settlement: settleJson,
    paymentResponseHeader: encodePaymentResponseHeader(settleJson),
    explorerUrl: hashscanTxUrl(settleJson.transaction),
  };
}

export function createHederaX402Client(params: {
  buyerAccountId: string;
  buyerPrivateKey: string;
  maxAmountTinybars?: string;
}): x402Client {
  const signer = createClientHederaSigner(
    params.buyerAccountId,
    resolveClientHederaPrivateKey(params.buyerPrivateKey),
    { network: HEDERA_TESTNET_CAIP2 },
  );

  return new x402Client()
    .register('hedera:*', new ExactHederaScheme(signer))
    // HBAR ("0.0.0") is not in x402's default USD stablecoin list, so spendControls must explicitly opt in.
    .setSpendControls({
      allowedAssets: [
        {
          network: HEDERA_TESTNET_CAIP2,
          asset: '0.0.0',
          maxAmountPerPayment: params.maxAmountTinybars ?? '200000',
        },
      ],
    });
}

/**
 * Pays for `/api/intel/signal` via `@x402/fetch` + `@x402/hedera`.
 * Falls back to direct Blocky402 facilitator verify+settle + live market fetch only if loopback HTTP
 * (e.g. inside Vercel preview protection or unreachable local port) prevents hitting `/api/intel/signal`.
 */
export async function fetchPaidMarketSignal(params: {
  asset: SupportedMarketAsset;
  buyerAccountId: string;
  buyerPrivateKey: string;
  payToAccountId: string;
  resourceUrl?: string;
}): Promise<PaidIntelResult> {
  const client = createHederaX402Client({
    buyerAccountId: params.buyerAccountId,
    buyerPrivateKey: params.buyerPrivateKey,
  });

  const shouldSkipLocalLoopback =
    Boolean(params.resourceUrl) &&
    process.env.VERCEL === '1' &&
    Boolean(params.resourceUrl?.includes('localhost'));

  if (params.resourceUrl && !shouldSkipLocalLoopback) {
    try {
      const fetchWithPayment = wrapFetchWithPayment(fetch, client);
      const httpClient = new x402HTTPClient(client);
      const res = await fetchWithPayment(params.resourceUrl, {
        method: 'GET',
        signal: AbortSignal.timeout(20_000),
      });
      if (res.ok) {
        const body = (await res.json()) as {
          intelligence: LiveMarketIntelligence;
          payment?: { transaction?: string; payer?: string; network?: string };
        };
        let txId = body.payment?.transaction;
        let payer = body.payment?.payer;
        let network: string = body.payment?.network ?? HEDERA_TESTNET_CAIP2;

        const headerVal = res.headers.get('PAYMENT-RESPONSE') || res.headers.get('payment-response');
        if (headerVal) {
          const decoded = decodePaymentResponseHeader(headerVal);
          txId = decoded.transaction || txId;
          payer = decoded.payer || payer;
          network = decoded.network || network;
        } else {
          try {
            const settled = httpClient.getPaymentSettleResponse((name) => res.headers.get(name));
            txId = settled.transaction || txId;
            payer = settled.payer || payer;
          } catch {
            // body fallback already populated
          }
        }

        if (!txId) {
          throw new Error('x402 HTTP response succeeded without a settled transaction ID.');
        }

        return {
          intelligence: body.intelligence,
          settlement: {
            success: true,
            transaction: txId,
            payer,
            network,
            amountTinybars: INTEL_PRICE_TINYBARS,
            explorerUrl: hashscanTxUrl(txId),
            flow: 'http-402-fetch',
          },
        };
      }
    } catch {
      // Fall through to direct Blocky402 facilitator verify+settle below so serverless deployment protection never blocks a live payment.
    }
  }

  // Direct x402 ExactHederaScheme -> Blocky402 /verify + /settle + live market intel
  const { feePayer } = await getBlockySupportedHedera();
  const requirements = buildIntelPaymentRequirements({
    payTo: params.payToAccountId,
    feePayer,
    amountTinybars: INTEL_PRICE_TINYBARS,
  });

  const signer = createClientHederaSigner(
    params.buyerAccountId,
    resolveClientHederaPrivateKey(params.buyerPrivateKey),
    { network: HEDERA_TESTNET_CAIP2 },
  );
  const scheme = new ExactHederaScheme(signer);
  const signed = await scheme.createPaymentPayload(2, requirements);
  const paymentPayload: PaymentPayload = {
    x402Version: 2,
    accepted: requirements,
    payload: signed.payload,
  };

  const [settled, intelligence] = await Promise.all([
    verifyAndSettleBlockyPayment({ paymentPayload, paymentRequirements: requirements }),
    fetchLiveMarketIntelligence(params.asset),
  ]);

  return {
    intelligence,
    settlement: {
      success: settled.settlement.success,
      transaction: settled.settlement.transaction,
      payer: settled.settlement.payer,
      network: settled.settlement.network,
      amountTinybars: INTEL_PRICE_TINYBARS,
      explorerUrl: settled.explorerUrl,
      flow: 'direct-blocky-facilitator',
    },
  };
}
