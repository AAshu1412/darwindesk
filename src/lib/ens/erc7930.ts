import { Address, getAddress, Hex, isAddress } from 'viem';

export const ERC7930_VERSION_1 = 0x0001;
export const ERC7930_CHAIN_TYPE_EVM = 0x0000;

export interface DecodedErc7930 {
  version: number;
  chainType: number;
  chainReferenceLength: number;
  chainReference: Hex;
  chainId: bigint | null;
  addressLength: number;
  addressRaw: Hex;
  evmAddress: Address | null;
  isNativeChainIdentifier: boolean;
  rawHex: Hex;
  byteLength: number;
}

function minimalUintBytes(value: bigint): Uint8Array {
  if (value < 0n) {
    throw new Error(`Negative chainId not allowed: ${value}`);
  }
  if (value === 0n) {
    return new Uint8Array(0);
  }
  let hex = value.toString(16);
  if (hex.length % 2 !== 0) hex = `0${hex}`;
  const out = new Uint8Array(hex.length / 2);
  for (let i = 0; i < out.length; i++) {
    out[i] = parseInt(hex.slice(i * 2, i * 2 + 2), 16);
  }
  return out;
}

function bytesToHex(bytes: Uint8Array): Hex {
  let out = '0x';
  for (let i = 0; i < bytes.length; i++) {
    out += bytes[i].toString(16).padStart(2, '0');
  }
  return out as Hex;
}

function hexToBytes(hex: string): Uint8Array {
  const clean = hex.startsWith('0x') ? hex.slice(2) : hex;
  if (clean.length % 2 !== 0 || !/^[0-9a-fA-F]*$/.test(clean)) {
    throw new Error(`Invalid hex string: ${hex}`);
  }
  const out = new Uint8Array(clean.length / 2);
  for (let i = 0; i < out.length; i++) {
    out[i] = parseInt(clean.slice(i * 2, i * 2 + 2), 16);
  }
  return out;
}

function bytesToBigInt(bytes: Uint8Array): bigint {
  let result = 0n;
  for (let i = 0; i < bytes.length; i++) {
    result = (result << 8n) | BigInt(bytes[i]);
  }
  return result;
}

/**
 * Encodes an EVM Interoperable Address or Chain Identifier according to ERC-7930 (v1).
 * Binary layout: Version (2B) | ChainType (2B) | ChainRefLen (1B) | ChainRef | AddrLen (1B) | Addr
 * Omit `address` to encode a Chain Identifier (native asset on that chain).
 */
export function encodeErc7930Evm(chainId: bigint, address?: Address): Hex {
  const chainRef = minimalUintBytes(chainId);
  if (chainRef.length > 255) {
    throw new Error('chainReference exceeds 255 bytes');
  }

  let addrBytes: Uint8Array = new Uint8Array(0);
  if (address !== undefined) {
    if (!isAddress(address)) {
      throw new Error(`Invalid EVM address: ${address}`);
    }
    addrBytes = hexToBytes(address.toLowerCase());
    if (addrBytes.length !== 20) {
      throw new Error(`Expected 20-byte EVM address, got ${addrBytes.length}`);
    }
  }

  const out = new Uint8Array(6 + chainRef.length + addrBytes.length);
  // Version = 0x0001
  out[0] = 0x00;
  out[1] = 0x01;
  // ChainType = 0x0000 (eip155)
  out[2] = 0x00;
  out[3] = 0x00;
  // ChainReferenceLength
  out[4] = chainRef.length;
  out.set(chainRef, 5);
  // AddressLength
  const addrLenIdx = 5 + chainRef.length;
  out[addrLenIdx] = addrBytes.length;
  out.set(addrBytes, addrLenIdx + 1);

  return bytesToHex(out);
}

/**
 * Parses a single ERC-7930 entry starting at `offset` within `bytes`.
 */
export function decodeErc7930At(bytes: Uint8Array, offset = 0): DecodedErc7930 {
  if (bytes.length - offset < 6) {
    throw new Error(`ERC-7930 payload truncated at offset ${offset}`);
  }

  const version = (bytes[offset] << 8) | bytes[offset + 1];
  if (version !== ERC7930_VERSION_1) {
    throw new Error(`Unsupported ERC-7930 version: 0x${version.toString(16).padStart(4, '0')}`);
  }

  const chainType = (bytes[offset + 2] << 8) | bytes[offset + 3];
  const chainReferenceLength = bytes[offset + 4];

  const chainRefStart = offset + 5;
  const addrLenIdx = chainRefStart + chainReferenceLength;
  if (addrLenIdx >= bytes.length) {
    throw new Error(`ERC-7930 chainReference truncated at offset ${offset}`);
  }

  const chainRefBytes = bytes.slice(chainRefStart, addrLenIdx);
  // CAIP-350 EVM rule: minimal big-endian integer (no leading 0x00 byte)
  if (chainType === ERC7930_CHAIN_TYPE_EVM && chainReferenceLength > 0 && chainRefBytes[0] === 0) {
    throw new Error('ERC-7930 EVM chainReference must not have leading zero bytes');
  }

  const addressLength = bytes[addrLenIdx];
  const addrStart = addrLenIdx + 1;
  const addrEnd = addrStart + addressLength;
  if (addrEnd > bytes.length) {
    throw new Error(`ERC-7930 address truncated at offset ${offset}`);
  }

  if (chainReferenceLength === 0 && addressLength === 0) {
    throw new Error('ERC-7930 entry cannot have both empty chainReference and empty address');
  }

  const addrBytes = bytes.slice(addrStart, addrEnd);
  if (chainType === ERC7930_CHAIN_TYPE_EVM && addressLength !== 0 && addressLength !== 20) {
    throw new Error(`ERC-7930 EVM addressLength must be 0 or 20, got ${addressLength}`);
  }

  const chainId =
    chainType === ERC7930_CHAIN_TYPE_EVM
      ? chainReferenceLength === 0
        ? 0n
        : bytesToBigInt(chainRefBytes)
      : null;

  const addressRaw = bytesToHex(addrBytes);
  const evmAddress =
    chainType === ERC7930_CHAIN_TYPE_EVM && addressLength === 20
      ? getAddress(addressRaw)
      : null;

  return {
    version,
    chainType,
    chainReferenceLength,
    chainReference: bytesToHex(chainRefBytes),
    chainId,
    addressLength,
    addressRaw,
    evmAddress,
    isNativeChainIdentifier: addressLength === 0,
    rawHex: bytesToHex(bytes.slice(offset, addrEnd)),
    byteLength: addrEnd - offset,
  };
}

export function decodeErc7930(payload: Hex): DecodedErc7930 {
  const bytes = hexToBytes(payload);
  const decoded = decodeErc7930At(bytes, 0);
  if (decoded.byteLength !== bytes.length) {
    throw new Error(
      `Trailing bytes in single ERC-7930 payload: expected ${decoded.byteLength}, got ${bytes.length}`,
    );
  }
  return decoded;
}

export function decodeErc7930Sequence(payload: Hex): DecodedErc7930[] {
  const bytes = hexToBytes(payload);
  const entries: DecodedErc7930[] = [];
  let offset = 0;
  while (offset < bytes.length) {
    const entry = decodeErc7930At(bytes, offset);
    entries.push(entry);
    offset += entry.byteLength;
  }
  return entries;
}
