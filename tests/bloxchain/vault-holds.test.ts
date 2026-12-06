import { EngineBlox } from '@bloxchain/sdk';
import { afterEach, describe, expect, it } from 'vitest';
import { type Hex, parseUnits } from 'viem';
import { decodeVaultTransferIntent } from '../../src/lib/bloxchain/operations';
import { buildErc20TransferParams } from '../../src/lib/bloxchain/policy';
import { formatCountdown, formatRelative } from '../../src/lib/format';
import { categorizeMirrorTx } from '../../src/lib/hedera/history';

const WETH = '0x5b3f3b9756139c54e6a2e9579401f8ffa8cedf75';
const WBTC = '0x6be5bbf2bd14d86db3fbecf23f5f2d26dc7ccdef';
const USDC = '0x240b0316df57887dbbe58b586508b19e633a14aa';
const USER = '0x6666666666666666666666666666666666666666';
const sel = EngineBlox.ERC20_TRANSFER_SELECTOR as Hex;

describe('multi-token pending hold decoding', () => {
  afterEach(() => {
    delete process.env.BLOXCHAIN_MOCK_WETH_ADDRESS;
    delete process.env.BLOXCHAIN_MOCK_WBTC_ADDRESS;
  });

  it('decodes amounts with each vault token own decimals', () => {
    process.env.BLOXCHAIN_MOCK_WETH_ADDRESS = WETH;
    process.env.BLOXCHAIN_MOCK_WBTC_ADDRESS = WBTC;
    expect(decodeVaultTransferIntent(USDC, sel, buildErc20TransferParams(USER, parseUnits('50', 6)))).toMatchObject({
      tokenSymbol: 'MockUSDC',
      amount: '50',
    });
    expect(decodeVaultTransferIntent(WETH, sel, buildErc20TransferParams(USER, parseUnits('1', 18)))).toMatchObject({
      tokenSymbol: 'MockWETH',
      amount: '1',
    });
    expect(decodeVaultTransferIntent(WBTC, sel, buildErc20TransferParams(USER, parseUnits('0.1', 8)))).toMatchObject({
      tokenSymbol: 'MockWBTC',
      amount: '0.1',
    });
    expect(decodeVaultTransferIntent(USDC, '0xdeadbeef', '0x')).toBeUndefined();
  });

  it('formats the hold countdown and relative time', () => {
    const now = 1_000_000_000;
    expect(formatCountdown(now + (23 * 3600 + 59 * 60 + 12) * 1000, now)).toBe('23h 59m 12s');
    expect(formatCountdown(now - 1, now)).toBe('Ready');
    expect(formatRelative(now - 90_000, now)).toBe('1m ago');
  });
});

describe('USER_WALLET history categories', () => {
  const ctx = { accountId: '0.0.11755632', routerId: '0.0.19264', x402FeePayer: '0.0.7162784' };
  const tx = (over: Record<string, unknown>) =>
    ({ consensus_timestamp: '1.0', name: 'CRYPTOTRANSFER', transaction_id: '0.0.11755632-1-0', ...over }) as never;

  it('labels x402, swaps, token transfers, associations and HCS', () => {
    expect(categorizeMirrorTx(tx({ transaction_id: '0.0.7162784-1-2' }), ctx)).toBe('x402 Intel');
    expect(categorizeMirrorTx(tx({ name: 'ETHEREUMTRANSACTION', entity_id: '0.0.19264' }), ctx)).toBe('SaucerSwap');
    expect(
      categorizeMirrorTx(tx({ token_transfers: [{ token_id: '0.0.1183558', account: ctx.accountId, amount: 5 }] }), ctx),
    ).toBe('Token Transfer');
    expect(categorizeMirrorTx(tx({ name: 'TOKENASSOCIATE' }), ctx)).toBe('Token Associate');
    expect(categorizeMirrorTx(tx({ name: 'CONSENSUSSUBMITMESSAGE' }), ctx)).toBe('HCS Audit');
  });
});
