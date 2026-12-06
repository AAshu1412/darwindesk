import { describe, expect, it } from 'vitest';
import { DEFAULT_OWNER_POLICY, ROGUE_CALLERS } from '../../src/lib/config/fleet';
import { parseDeskPolicy, serializeDeskPolicy } from '../../src/lib/desk/policy';

describe('desk owner policy record', () => {
  it('falls back to defaults and clamps the cap to 0.05-0.25', () => {
    expect(parseDeskPolicy(null)).toEqual(DEFAULT_OWNER_POLICY);
    expect(parseDeskPolicy('{bad')).toEqual(DEFAULT_OWNER_POLICY);
    expect(parseDeskPolicy('{"paused":true,"cap":9}')).toMatchObject({ paused: true, maxInstantTradeHbar: 0.25 });
    expect(parseDeskPolicy('{"cap":0.01}').maxInstantTradeHbar).toBe(0.05);
    expect(parseDeskPolicy(serializeDeskPolicy({ paused: false, maxInstantTradeHbar: 0.12 }))).toMatchObject({
      paused: false,
      maxInstantTradeHbar: 0.12,
    });
  });

  it('only zero-role agents are rogue callers', () => {
    expect([...ROGUE_CALLERS].sort()).toEqual(['contrarian', 'regime']);
  });
});
