# Bloxchain Protocol Developer Feedback (`@bloxchain/sdk@2.0.2` & `@bloxchain/contracts@2.0.0`)

**Project:** DarwinDesk — Evolutionary Governed Multi-Agent Trading Desk (Ethereum Sepolia)
**Integration Scope:** Official `BasicFactory` → `BasicAccount` clone deployment, `RuntimeRBAC` multi-agent role separation mapped to ENSv2 subnames, `GuardController` target allowlisting (`MockUSDC`, plus `MockWETH` / `MockWBTC` added in v2), EIP-712 `MetaTransactionSigner` immediate execution, 86,400s `executeWithTimeLock` hold + cancel workflow, and `flowReadiness` verification.

---

## 1. What Worked Exceptionally Well

1. **Canonical Address & Gas Catalog (`official-deployed-addresses.json` + `basicFactorySendGasLimit`)**:
   - Loading Sepolia (`chainId: 11155111`) dynamically via `resolveOfficialNetwork` + `assertNetworkIsOfficial` + `getOfficialBasicMint` + `basicFactorySendGasLimit(network)` eliminated brittle hardcoded contract addresses and immediately picked up Sepolia's Glamsterdam `sendWithGasLimit: 100000000` overlay instead of failing with under-sized clone gas.
2. **`waitForTransactionAndAssertInner` & `InnerTransactionFailedError`**:
   - Because `EngineBlox` catches inner call reverts inside `requestAndApprove` / batch configurations and records `TxStatus.FAILED` while the outer tx mines with `status: 'success'`, `waitForTransactionAndAssertInner(..., { abi: ALL_ERROR_ABI })` saved us from silent false-positive role/whitelist configurations.
3. **`flowReadiness` + `resolveHandlerForSelectors` + `metaTxDeadlineFor`**:
   - `resolveHandlerForSelectors` eliminates `HandlerForSelectorMismatch` guesswork across built-in flexible schemas (`enforceHandlerRelations: false`) and runtime-registered strict schemas (`enforceHandlerRelations: true`).
   - `metaTxDeadlineFor` cleanly bridges block timestamp lag vs wall clock time for `createMetaTxParams`.
   - `explainError(..., { abi: ALL_ERROR_ABI })` cleanly decodes custom errors (`NoPermission`, `TargetNotWhitelisted`, etc.) for interactive UI feedback.

---

## 2. Friction Points & Concrete Improvement Suggestions

1. **Role-Gated Read Views Defaulting to `NoPermission(0x0)`**:
   - **Observed Behavior:** Calling `getSupportedRoles()`, `getActiveRolePermissions()`, `getAuthorizedWallets()`, `getFunctionSchema()`, or `getFunctionWhitelistTargets()` from a read-only `GuardController` / `RuntimeRBAC` instance without `readAs` sends `from = address(0)` and reverts `NoPermission(0x0)`.
   - **Suggestion:** Consider an optional SDK config warning when a read-only wrapper executes a known role-gated view with `getReadSender() === undefined`, or provide a helper like `createReadOnlyAccountWrappers(client, addr, readerAddr)` in the main quickstart examples.
2. **Dual Permission Grants (Execution Selector + Handler Selector)**:
   - **Observed Behavior:** Allowing an agent role to run `MockUSDC.transfer(address,uint256)` via `requestAndApproveExecution` or `executeWithTimeLock` requires granting matching `TxAction` flags on **both** `ERC20_TRANSFER_SELECTOR` **and** the handler selector (`REQUEST_AND_APPROVE_EXECUTION_SELECTOR` / `EXECUTE_WITH_TIMELOCK_SELECTOR` / `CANCEL_TIMELOCK_EXECUTION_SELECTOR`), plus adding `EXECUTE_META_REQUEST_AND_APPROVE` on `ERC20_TRANSFER_SELECTOR` to `BROADCASTER_ROLE`.
   - **Suggestion:** A higher-level SDK builder helper such as `encodeGrantFlowPermissions({ roleHash, executionSelector, handlers, actions })` would make common ERC-20 / DeFi allowlist policies 3–4x less verbose to configure.
3. **Clarifying Protected Role Mutability (`addFunctionToRole` vs `addWallet`)**:
   - **Observed Behavior:** In `RuntimeRBAC.sol`, `_executeAddWallet` / `_executeRevokeWallet` enforce `_requireRoleNotProtected(roleHash)` (`CannotModifyProtected`), whereas `_executeAddFunctionToRole` intentionally permits modifying `BROADCASTER_ROLE` so it can relay newly registered/external execution selectors.
   - **Suggestion:** Highlight this distinction directly in the `RuntimeRBAC` TypeScript quickstart docs (`readiness.ts` already shows `{ role: BROADCASTER_ROLE, actions: [TxAction.EXECUTE_META_REQUEST_AND_APPROVE] }`), so builders know adding execution selectors to `BROADCASTER_ROLE` is supported while wallet membership changes go through `SecureOwnable`.
4. **Bundle / TS Config Ergonomics for JSON Imports**:
   - **Observed Behavior:** `official-deployed-addresses.json` doc examples use ES import attributes (`with { type: 'json' }`), whereas Next.js App Router + `tsconfig.json` (`moduleResolution: "bundler"`, `resolveJsonModule: true`) works most seamlessly with a standard `import ... from '@bloxchain/contracts/official-deployed-addresses.json'`. Mentioning both patterns in `sdk-setup` helps Next.js full-stack teams integrate cleanly on the first compile.
5. **ESM-Only `"exports"` Map Under `tsx` / Node 24 Non-ESM `package.json`**:
   - **Observed Behavior:** `@bloxchain/sdk/package.json` defines `"type": "module"` and exposes `"."` / `"./abi"` in `"exports"` strictly under `"import"` (with no `"require"` or `"default"` fallback). Running TypeScript CLI scripts via `tsx` inside a project whose `package.json` omits `"type": "module"` (for example, default `create-next-app` scaffolds) compiles `.ts` files as CommonJS and triggers `Error [ERR_PACKAGE_PATH_NOT_EXPORTED]: No "exports" main defined in node_modules/@bloxchain/sdk/package.json` on Node v24.
   - **Resolution & Suggestion:** Setting `"type": "module"` in the host `package.json` (which remains compatible with Next.js App Router and Vitest) resolved all CLI script loading. Calling out `"type": "module"` (or `.mts` entrypoints) as a prerequisite in `sdk-setup` — or adding a `"default"` export condition — would help Node 22/24 TypeScript runners immediately.
6. **`eth_estimateGas` Outer-Gas Trap on Batch Request-and-Approve Calls**:
   - **Observed Behavior:** Because `EngineBlox.executeTransaction` catches inner call `OutOfGas` (`success == false`, `result == 0x`) and commits `TxStatus.FAILED` without reverting the outer transaction, calling `guardConfigBatchRequestAndApprove` without an explicit `{ gas }` override caused Sepolia `eth_estimateGas` to return `2,660,173` gas — where the outer transaction succeeded (`2,275,366` gas used) while the inner `executeGuardConfigBatch` ran out of gas with `0x` revert data (re-simulating at `3,500,000` outer gas succeeded cleanly at `2,506,957` gas used).
   - **Suggestion:** Document passing explicit outer `gas` (or provide a padded default / `outerGasMargin` option in `BaseStateMachine` batch wrappers) alongside `GAS_ENVELOPE.guardConfigBatch` / `roleConfigBatch` so `eth_estimateGas` cannot stop at a `TxStatus.FAILED` boundary.
7. **Sepolia EIP-7825 (`16.77M`) Per-Tx Gas Cap on Initial Multi-Role RBAC Batches**:
   - **Observed Behavior:** Combining 12 initial `RuntimeRBAC` actions (`CREATE_ROLE`, `ADD_WALLET`, `ADD_FUNCTION_TO_ROLE` across `RISK_APPROVER`, `DESK_REQUESTER`, and `BROADCASTER_ROLE`) into a single `roleConfigBatchRequestAndApprove` transaction measured ~`20.68M` gas on Ethereum Sepolia, exceeding Sepolia's EIP-7825 `16.77M` (`2^24`) transaction gas cap and reverting at the RPC/block boundary.
   - **Resolution & Suggestion:** Splitting RBAC policy setup via `MAX_RBAC_ACTIONS_PER_BATCH = 3` (`ROLE_CONFIG_BATCH_OUTER_GAS = 12_000_000n` in `src/lib/bloxchain/policy.ts`) kept all 4 batches at ~6–8M gas and achieved `FlowReadiness` OPEN (`1/1` target, `3/3` grants). Recommending a `<= 3–4` action batch size guideline in the `runtime-rbac` quickstart helps multi-agent teams avoid hitting EIP-7825 caps during initial deployment.
8. **Hardcoded `MIN_TIME_LOCK_PERIOD = 1 days` Floor on `BasicAccount` (`BasicFactory`):**
   - **Observed Behavior:** Enforcing a `1 days` (`86,400`s) minimum timelock inside `BasicAccount` (`MIN_TIME_LOCK_PERIOD`) and pinning `BasicAccount` in `BasicFactory` is an excellent mainnet safety invariant, but it prevents configuring shorter timelocks (e.g. `60`–`90` seconds) via `updateTimeLockRequestAndApprove` on Sepolia for live hackathon demos and QA of post-expiry `approveTimeLockExecution` settlement.
   - **Suggestion:** Consider offering an optional testnet/dev-only `BasicFactoryTestnet` deployment (or testnet configuration note) alongside the canonical `1 days` `BasicAccount` so integrators can verify live timelock expiration + delayed approval end-to-end without waiting 24 hours.
9. **Re-pointing a Role Needs Explicit `REVOKE_WALLET` Actions (v2 migration)**:
   - **Observed Behavior:** Moving `DESK_REQUESTER` from a retired agent to a new `USER_WALLET` is not an "update": `ADD_WALLET` alone leaves the old wallet authorized (and can hit `maxWallets`). We had to diff live `getAuthorizedWallets` against the desired spec and emit `RoleConfigActionType.REVOKE_WALLET` (`encodeRevokeWallet`) **before** `ADD_WALLET` in the same 3-action batch.
   - **Suggestion:** A `syncRoleWallets({ roleHash, desired })` helper (or a documented "replace member" recipe) would make role rotation a one-liner and remove the ordering foot-gun.
10. **Multi-Target Allowlists Are Per (Selector, Target)**:
   - **Observed Behavior:** Adding `MockWETH` and `MockWBTC` meant one whitelist entry per token for the same `transfer` selector; `flowReadiness` then checks each target. It worked well in a single guard-config batch (`0x21aa3d98…`), but it was not obvious from the quickstart that targets are independent entries rather than a list on the selector.
   - **Suggestion:** Show a 2+ target example in the `GuardController` docs and expose a `getMissingWhitelistTargets(selector, targets)` read helper.
11. **Revert Proofs Show Empty Data on Explorers**:
   - **Observed Behavior:** Broadcasting a deliberately failing `executeWithTimeLock` (rogue target / zero-role caller) needs an explicit `gas` override (viem otherwise refuses after the failed estimate), and the mined receipt only shows `status: reverted` with no decoded reason on Etherscan. We simulate first and decode with `explainError(..., { abi: ALL_ERROR_ABI })`, then broadcast the same calldata as the on-chain proof.
   - **Suggestion:** A small `proveRevert(call)` utility returning `{ decodedError, txHash }` would make guardrail demos and CI assertions trivial.
12. **Timelock Expiry Can't Be Demoed End-to-End on Testnet**:
   - **Observed Behavior:** We wanted a live auto-approve after expiry in a 3-minute video. `updateTimeLockRequestAndApprove` executes immediately via meta-tx, but `BasicAccount._validateTimeLockBounds` reverts `InvalidTimeLockPeriod(90)` for anything under 1 day, and `BasicFactory` pins `BasicAccount`, so a fresh clone has the same floor.
   - **Suggestion:** See #8: a testnet-only factory or a documented dev override. Meanwhile we demo hold + autonomous cancel (an off-chain rule engine signing as the `RISK_APPROVER`) live and ship the approve path untested against expiry.
13. **Autonomous Risk Role Worked Well**:
   - **Observed Behavior:** Giving the `RISK_APPROVER` wallet `cancelTimeLockExecution` + `approveTimeLockExecution` let a keyless, LLM-free watcher (`/api/risk/watch`, GitHub Actions cron) cancel real pending holds on Sepolia. The role split made this safe to automate: the same key cannot request or broadcast.
