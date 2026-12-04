import { describe, expect, it } from 'vitest';
import {
  encodePaymentPreferences,
  getDefaultAgentPaymentAssets,
  parsePaymentPreferences,
} from '@/lib/ens/ensip31';

describe('ENSIP-31: Payment Preferences', () => {
  it('matches official 62-byte concatenated example from ENSIP-31 spec', () => {
    const encoded = encodePaymentPreferences([
      { chainId: 1n, tokenAddress: '0xA0b86991c6218b36c1d19D4a2e9Eb0cE3606eB48' },
      { chainId: 8453n, tokenAddress: '0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913' },
      { chainId: 1n },
    ]);

    expect(encoded).toBe(
      '0x00010000010114a0b86991c6218b36c1d19d4a2e9eb0ce3606eb480001000002210514833589fcd6edb6e08f4c7c32d4f71b54bda0291300010000010100',
    );
    expect((encoded.length - 2) / 2).toBe(62);

    const parsed = parsePaymentPreferences(encoded);
    expect(parsed.valid).toBe(true);
    expect(parsed.preferences).toHaveLength(3);
    expect(parsed.preferences[0]).toMatchObject({
      chainId: '1',
      assetSymbol: 'USDC',
      isNative: false,
    });
    expect(parsed.preferences[1]).toMatchObject({
      chainId: '8453',
      assetSymbol: 'USDC',
      isNative: false,
    });
    expect(parsed.preferences[2]).toMatchObject({
      chainId: '1',
      assetSymbol: 'ETH',
      isNative: true,
    });
  });

  it('encodes and decodes DarwinDesk defaults (Hedera HBAR + Sepolia MockUSDC + Sepolia ETH)', () => {
    const encoded = encodePaymentPreferences(getDefaultAgentPaymentAssets(296n));
    const parsed = parsePaymentPreferences(encoded);
    expect(parsed.valid).toBe(true);
    expect(parsed.preferences.map((p) => `${p.chainName}:${p.assetSymbol}`)).toEqual([
      'Hedera Testnet:HBAR',
      'Sepolia:MockUSDC',
      'Sepolia:SepoliaETH',
    ]);
  });

  it('rejects the entire record if any concatenated entry is malformed', () => {
    const valid = encodePaymentPreferences(getDefaultAgentPaymentAssets(296n));
    const corrupted = `${valid}deadbeef` as `0x${string}`;
    const parsed = parsePaymentPreferences(corrupted);
    expect(parsed.valid).toBe(false);
    expect(parsed.preferences).toEqual([]);
  });
});
