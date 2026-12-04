import { describe, expect, it } from 'vitest';
import {
  decodeErc7930,
  decodeErc7930Sequence,
  encodeErc7930Evm,
} from '@/lib/ens/erc7930';

describe('ERC-7930 Interoperable Addresses (v1)', () => {
  it('matches official ENSIP-25 Ethereum mainnet registry example', () => {
    const encoded = encodeErc7930Evm(1n, '0x8004A169FB4a3325136EB29fA0ceB6D2e539a432');
    expect(encoded).toBe('0x000100000101148004a169fb4a3325136eb29fa0ceb6d2e539a432');

    const decoded = decodeErc7930(encoded);
    expect(decoded.version).toBe(1);
    expect(decoded.chainType).toBe(0);
    expect(decoded.chainId).toBe(1n);
    expect(decoded.evmAddress).toBe('0x8004A169FB4a3325136EB29fA0ceB6D2e539a432');
    expect(decoded.isNativeChainIdentifier).toBe(false);
  });

  it('matches official ENSIP-31 Base USDC and Native ETH examples', () => {
    const baseUsdc = encodeErc7930Evm(8453n, '0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913');
    expect(baseUsdc).toBe('0x0001000002210514833589fcd6edb6e08f4c7c32d4f71b54bda02913');

    const nativeEth = encodeErc7930Evm(1n);
    expect(nativeEth).toBe('0x00010000010100');
    const decodedNative = decodeErc7930(nativeEth);
    expect(decodedNative.isNativeChainIdentifier).toBe(true);
    expect(decodedNative.chainId).toBe(1n);
    expect(decodedNative.evmAddress).toBeNull();
  });

  it('encodes Sepolia (11155111) and Hedera Testnet (296) accurately', () => {
    const sepoliaRegistry = encodeErc7930Evm(
      11155111n,
      '0x8004A818BFB912233c491871b3d84c89A494BD9e',
    );
    expect(sepoliaRegistry).toBe(
      '0x0001000003aa36a7148004a818bfb912233c491871b3d84c89a494bd9e',
    );

    const hederaNative = encodeErc7930Evm(296n);
    expect(hederaNative).toBe('0x0001000002012800');
    expect(decodeErc7930(hederaNative).chainId).toBe(296n);
  });

  it('rejects leading-zero chainReference, wrong version, and truncated bytes', () => {
    // Leading zero in chainReference: 0x0001 0000 02 0001 00
    expect(() => decodeErc7930('0x0001000002000100')).toThrow();
    // Unsupported version 2
    expect(() => decodeErc7930('0x00020000010100')).toThrow();
    // Truncated header
    expect(() => decodeErc7930('0x000100')).toThrow();
    // Invalid EVM address length (19 bytes)
    expect(() =>
      decodeErc7930('0x000100000101138004a169fb4a3325136eb29fa0ceb6d2e539a4'),
    ).toThrow();
    // Sequence with trailing garbage
    expect(() => decodeErc7930Sequence('0x00010000010100ff')).toThrow();
  });
});
