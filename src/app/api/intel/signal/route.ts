import { NextRequest, NextResponse } from 'next/server';
import { privateKeyToAccount } from 'viem/accounts';
import { getDeskOwnerPrivateKey } from '@/lib/config/env';
import { fetchMirrorAccount } from '@/lib/hedera/accounts';
import { getHederaRuntimeConfig } from '@/lib/hedera/config';
import {
  fetchLiveMarketIntelligence,
  type SupportedMarketAsset,
} from '@/lib/hedera/market-data';
import {
  buildIntelPaymentRequired,
  decodeClientPaymentPayload,
  getBlockySupportedHedera,
  INTEL_PRICE_TINYBARS,
  verifyAndSettleBlockyPayment,
} from '@/lib/hedera/x402';

import { isHederaAssetSymbol } from '@/lib/config/tokens';

export const dynamic = 'force-dynamic';
export const maxDuration = 60;

function parseAsset(raw: string | null): SupportedMarketAsset {
  const upper = (raw ?? 'HBAR').toUpperCase();
  return isHederaAssetSymbol(upper) ? upper : 'HBAR';
}

async function resolvePayToAccountId(): Promise<string> {
  const cfg = getHederaRuntimeConfig();
  try {
    const ownerEvm = privateKeyToAccount(getDeskOwnerPrivateKey()).address;
    const ownerMirror = await fetchMirrorAccount(ownerEvm);
    if (ownerMirror.exists && ownerMirror.accountId) {
      return ownerMirror.accountId;
    }
  } catch {
    // Fallback to configured Hedera operator ID if DESK_OWNER is not funded on Hedera testnet yet
  }

  if (cfg.operatorId) {
    return cfg.operatorId;
  }

  throw new Error(
    'No funded Hedera payTo account exists on Hedera testnet yet. Fund DESK_OWNER or HEDERA_OPERATOR_ID and run pnpm hedera:bootstrap.',
  );
}

export async function GET(req: NextRequest) {
  try {
    const asset = parseAsset(req.nextUrl.searchParams.get('asset'));
    const [supported, payTo] = await Promise.all([
      getBlockySupportedHedera(),
      resolvePayToAccountId(),
    ]);

    const { paymentRequired, requirements, headerBase64 } = buildIntelPaymentRequired({
      resourceUrl: req.url,
      payTo,
      feePayer: supported.feePayer,
      amountTinybars: INTEL_PRICE_TINYBARS,
    });

    const paymentHeader =
      req.headers.get('payment-signature') || req.headers.get('x-payment');

    if (!paymentHeader) {
      return NextResponse.json(
        {
          error: 'Payment Required',
          message:
            'x402 payment required via Blocky402 on hedera:testnet (0.001 HBAR) to unlock live market & RSS intelligence.',
          paymentRequired,
        },
        {
          status: 402,
          headers: {
            'PAYMENT-REQUIRED': headerBase64,
            'Access-Control-Expose-Headers': 'PAYMENT-REQUIRED, PAYMENT-RESPONSE',
            'Cache-Control': 'no-store',
          },
        },
      );
    }

    const paymentPayload = decodeClientPaymentPayload(paymentHeader);
    const settled = await verifyAndSettleBlockyPayment({
      paymentPayload,
      paymentRequirements: requirements,
    });

    const intelligence = await fetchLiveMarketIntelligence(asset);

    return NextResponse.json(
      {
        intelligence,
        payment: {
          success: settled.settlement.success,
          transaction: settled.settlement.transaction,
          payer: settled.settlement.payer,
          network: settled.settlement.network,
          amountTinybars: INTEL_PRICE_TINYBARS,
          payTo,
          explorerUrl: settled.explorerUrl,
        },
      },
      {
        status: 200,
        headers: {
          'PAYMENT-RESPONSE': settled.paymentResponseHeader,
          'Access-Control-Expose-Headers': 'PAYMENT-REQUIRED, PAYMENT-RESPONSE',
          'Cache-Control': 'no-store',
        },
      },
    );
  } catch (err) {
    const message =
      err instanceof Error ? err.message : 'Failed to process x402 intelligence signal';
    const isClientPaymentError =
      message.includes('rejected payment') || message.includes('decode');
    return NextResponse.json(
      { error: message },
      { status: isClientPaymentError ? 402 : 500 },
    );
  }
}
