import { afterEach, describe, expect, it } from 'vitest';
import { getAgentsWithBloxchainRole } from '../../src/lib/config/fleet';
import { getWhitelistedVaultTokens } from '../../src/lib/config/tokens';

describe('vault token + fleet registries', () => {
  afterEach(() => {
    delete process.env.BLOXCHAIN_MOCK_WETH_ADDRESS;
    delete process.env.BLOXCHAIN_MOCK_WBTC_ADDRESS;
  });

  it('never whitelists MockDAI and skips vault tokens without a configured address', () => {
    expect(getWhitelistedVaultTokens().map((t) => t.symbol)).toEqual(['MockUSDC']);

    process.env.BLOXCHAIN_MOCK_WETH_ADDRESS = '0x0000000000000000000000000000000000000abc';
    process.env.BLOXCHAIN_MOCK_WBTC_ADDRESS = 'not-an-address';
    expect(getWhitelistedVaultTokens().map((t) => t.symbol)).toEqual(['MockUSDC', 'MockWETH']);
  });

  it('gives regime and contrarian zero Bloxchain roles', () => {
    expect(getAgentsWithBloxchainRole('NONE').map((a) => a.id).sort()).toEqual(['contrarian', 'regime']);
    expect(getAgentsWithBloxchainRole('RISK_APPROVER').map((a) => a.id)).toEqual(['risk']);
  });
});
