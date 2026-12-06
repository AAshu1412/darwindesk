import { describe, expect, it } from 'vitest';
import { hashDomain, keccak256, toHex } from 'viem';
import { generatePrivateKey, privateKeyToAccount } from 'viem/accounts';
import {
  decodeOwnedAccountChains,
  decodeOwnedAccountProof,
  decodeOwnedAccountsList,
  encodeOwnedAccountChains,
  encodeOwnedAccountProof,
  encodeOwnedAccountsList,
  ENSIP28_DOMAIN_NAME,
  ENSIP28_DOMAIN_VERSION,
  signEnsip28Consent,
  verifyEnsip28Consent,
} from '@/lib/ens/ensip28';
import type { SepoliaPublicClient } from '@/lib/ens/clients';

describe('ENSIP-28: ENS Name Owned Accounts', () => {
  it('produces the exact EIP-712 domain separators and Consent typehash from ENSIP-28 spec', () => {
    const mainnetSeparator = hashDomain({
      domain: {
        name: ENSIP28_DOMAIN_NAME,
        version: ENSIP28_DOMAIN_VERSION,
        chainId: 1n,
      },
      types: {
        EIP712Domain: [
          { name: 'name', type: 'string' },
          { name: 'version', type: 'string' },
          { name: 'chainId', type: 'uint256' },
        ],
      },
    });
    expect(mainnetSeparator).toBe(
      '0xefbd5fd6831eeaf1b039217878898cb25c5afb12a1789321e1e4b870d56bdab0',
    );

    const sepoliaSeparator = hashDomain({
      domain: {
        name: ENSIP28_DOMAIN_NAME,
        version: ENSIP28_DOMAIN_VERSION,
        chainId: 11155111n,
      },
      types: {
        EIP712Domain: [
          { name: 'name', type: 'string' },
          { name: 'version', type: 'string' },
          { name: 'chainId', type: 'uint256' },
        ],
      },
    });
    expect(sepoliaSeparator).toBe(
      '0x0e8de794261382cbb6e04b05bebc36d7e32e3461ee7f992d81fb7236a1419cd6',
    );

    const consentTypehash = keccak256(
      toHex('Consent(bytes32 node,uint256 accountChainId,address account,uint256 expiresAt)'),
    );
    expect(consentTypehash).toBe(
      '0x8dff32c14409d396587044aa7663b77f60b1d374ec13710f3f0acdc3a810a94d',
    );
  });

  it('encodes and decodes accounts-chains and accounts[<chainId>] as consecutive 32-byte words', () => {
    const chains = encodeOwnedAccountChains([11155111n, 296n]);
    expect(chains.length).toBe(2 + 64 * 2);
    expect(decodeOwnedAccountChains(chains)).toEqual([11155111n, 296n]);

    const accounts = encodeOwnedAccountsList([
      '0xd8dA6BF26964aF9D7eEd9e03E53415D37aA96045',
      '0xb8c2C29ee19D8307cb7255e1Cd9CbDE883A267d5',
    ]);
    expect(accounts.length).toBe(2 + 64 * 2);
    expect(decodeOwnedAccountsList(accounts)).toEqual([
      '0xd8dA6BF26964aF9D7eEd9e03E53415D37aA96045',
      '0xb8c2C29ee19D8307cb7255e1Cd9CbDE883A267d5',
    ]);
  });

  it('signs and verifies Consent across Sepolia and Hedera Testnet, rejecting expired or mismatched proofs', async () => {
    const account = privateKeyToAccount(generatePrivateKey());
    const now = BigInt(Math.floor(Date.now() / 1000));
    const expiresAt = now + 86400n;
    const ensName = 'regime.darwindesk.eth';

    const mockClient = {
      getCode: async () => '0x',
    } as unknown as SepoliaPublicClient;

    const sigHedera = await signEnsip28Consent({
      account,
      ensName,
      ensChainId: 11155111n,
      accountChainId: 296n,
      expiresAt,
    });
    const proof = encodeOwnedAccountProof(expiresAt, sigHedera);
    expect(decodeOwnedAccountProof(proof).expiresAt).toBe(expiresAt);

    const valid = await verifyEnsip28Consent({
      publicClient: mockClient,
      ensName,
      ensChainId: 11155111n,
      accountChainId: 296n,
      expectedAddress: account.address,
      proofData: proof,
      nowSeconds: now,
    });
    expect(valid.verified).toBe(true);
    expect(valid.method).toBe('ecrecover');

    // Wrong ENS name must fail
    const wrongName = await verifyEnsip28Consent({
      publicClient: mockClient,
      ensName: 'contrarian.darwindesk.eth',
      ensChainId: 11155111n,
      accountChainId: 296n,
      expectedAddress: account.address,
      proofData: proof,
      nowSeconds: now,
    });
    expect(wrongName.verified).toBe(false);

    // Expired timestamp must fail
    const expired = await verifyEnsip28Consent({
      publicClient: mockClient,
      ensName,
      ensChainId: 11155111n,
      accountChainId: 296n,
      expectedAddress: account.address,
      proofData: proof,
      nowSeconds: expiresAt,
    });
    expect(expired.verified).toBe(false);

    // >2 years expiry window must fail
    const farFutureSig = await signEnsip28Consent({
      account,
      ensName,
      ensChainId: 11155111n,
      accountChainId: 296n,
      expiresAt: now + 3n * 365n * 86400n,
    });
    const tooFar = await verifyEnsip28Consent({
      publicClient: mockClient,
      ensName,
      ensChainId: 11155111n,
      accountChainId: 296n,
      expectedAddress: account.address,
      proofData: encodeOwnedAccountProof(now + 3n * 365n * 86400n, farFutureSig),
      nowSeconds: now,
    });
    expect(tooFar.verified).toBe(false);
  });
});
