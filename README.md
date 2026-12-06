# DarwinDesk — Evolutionary, Governed Multi-Agent DeFi Trading Desk

**DarwinDesk** is an autonomous, multi-agent DeFi trading desk built for **ETHGlobal Agentic Markets** that replaces single-key AI trading bots with four specialized agents (`regime`, `momentum`, `contrarian`, `risk`). Each agent carries verifiable cross-chain on-chain identity on Ethereum Sepolia via **ENSv2** (`PermissionedResolver` EAC + ENSIP-25/26/28/31 + ERC-8004) and publishes its own `darwindesk.signal` and `darwindesk.pnl`. A human trader wallet (`USER_WALLET`) buys live market and RSS intelligence over **Hedera testnet** using **Blocky402 x402** micropayments, the agents debate via Groq (`openai/gpt-oss-120b`), honest trades settle on **SaucerSwap V1** (HBAR / SAUCE / USDC, both directions), oversized and rogue requests hit Sepolia **Bloxchain Protocol** `BasicAccount` guardrails (EIP-712 Meta-Tx approvals, 24h Timelock holds, on-chain `TargetNotWhitelisted` / `NoPermission` rejections), and every round is anchored to **Hedera Consensus Service (HCS)**. Agents are scored from the HCS trail and the worst performer is automatically pruned and respawned as a new ENS generation.

---

## Architecture Overview

```mermaid
flowchart LR
  UI["Live Trading Desk UI<br/>(Next.js 15 App Router)"] -->|"POST /api/desk/run-round"| ORCH["Multi-Agent Orchestrator<br/>(debate.ts + Groq openai/gpt-oss-120b)"]

  subgraph HEDERA["Hedera Testnet (Chain ID 296)"]
    X402["Blocky402 x402 Paywall<br/>GET /api/intel/signal (0.001 HBAR)"]
    SWAP["SaucerSwap V1RouterV3<br/>0.0.19264 (HBAR / SAUCE / USDC)"]
    HCS["HCS Audit Topic<br/>0.0.11723825"]
  end

  subgraph SEPOLIA["Ethereum Sepolia (Chain ID 11155111)"]
    ENS["ENSv2 Identity & Signal<br/>darwindesk.eth · ENSIP-25/26/28/31"]
    BLOX["Bloxchain BasicAccount<br/>0xd83492D77EAff18D9970180C26B67c36c5218AA0"]
  end

  ORCH -->|"1. Paid Intel + Live Spot/RSS"| X402
  ORCH -->|"2a. DeFi Swap Execution"| SWAP
  ORCH -->|"2b. Scenario 2/3 only: Hold / Reject"| BLOX
  ORCH -->|"2c. Scoped signal + pnl multicall"| ENS
  ENS -->|"darwindesk.policy (kill switch, cap)"| ORCH
  ORCH -->|"3. Immutable Consensus Bundle"| HCS
```

---

## Fleet, Wallets & Scenarios (v2)

Single sources of truth: [`src/lib/config/fleet.ts`](src/lib/config/fleet.ts) (agents, actors, owner policy) and [`src/lib/config/tokens.ts`](src/lib/config/tokens.ts) (Hedera assets, Sepolia vault tokens). Scripts, API routes and UI all read from them.

| Identity | ENS / Account | Bloxchain role | Job |
| :--- | :--- | :--- | :--- |
| `USER_WALLET` | Hedera `0.0.11755632`, EVM `0xdC12…9745` | `DESK_REQUESTER` (only) | Human trader: pays x402, swaps on SaucerSwap, requests vault holds |
| `regime.darwindesk.eth` | ERC-8004 #11919 | none | Market regime read (`REGIME: risk-on \| … \| Round N`), NoPermission test subject |
| `momentum.darwindesk.eth` | | `BROADCASTER_ROLE` | Relays EIP-712 meta-txs |
| `contrarian.darwindesk.eth` | | none | Counter-views, NoPermission test subject |
| `risk.darwindesk.eth` | | `RISK_APPROVER` | Signs approvals, cancels holds |
| `DESK_OWNER` (`darwindesk.eth`) | | Owner | Receives x402 payments, signs the owner policy record |

**Scenario 1 — Live Consensus Trade.** x402 intel → 4-agent debate → honest inventory check → SaucerSwap swap from `USER_WALLET` → regime + lead agent ENS records (signal, `+1.40% | 5 rounds | 4W-1L` PnL) → HCS. No Sepolia vault call. SELL without inventory returns `HOLD_NO_INVENTORY` (`SELL consensus halted: USER_WALLET holds 0 SAUCE`) instead of flipping to BUY. Size above the owner cap returns `ESCALATED_OVER_CAP`. ETH / BTC are analysis-only (no liquid testnet pool): debate, ENS and HCS still run, zero swaps.

**Scenario 2 — Oversized → Hold.** Pick MockUSDC / MockWETH / MockWBTC and an amount ≥ 0.3. `USER_WALLET` calls `executeWithTimeLock`; the hold appears in the Pending Timelock Holds panel (Tab 1 and Tab 3) with a live countdown and a `Cancel Hold (risk.darwindesk.eth)` button.

**Scenario 3 — Rogue → Reject.** `USER_WALLET → MockDAI` proves `TargetNotWhitelisted`; `regime` or `contrarian → MockUSDC` proves `NoPermission`. Both broadcast live on Sepolia and log to HCS.

**Owner policy.** `darwindesk.policy` text record on `darwindesk.eth` (`{"paused":false,"cap":0.15}`), written by `DESK_OWNER` from the Desk Owner Risk Controls strip. When paused, `/api/desk/run-round` returns **423 Locked** before any on-chain call. Note: the demo has no login, so any visitor can toggle it.

**Evolution.** PnL rule: a BUY/SELL call wins if the next HCS-recorded price of the same asset moved its way; PnL% is the sum of signed returns; HOLD scores 0. An agent with ≥ 3 consecutive misses or a rolling score ≤ −2 (last 10 calls, confidence-weighted) is flagged in the round's HCS bundle (`pr`) and the UI runs `POST /api/ens/evolve {step:'prune'}` then `{step:'spawn'}` (each within Vercel's 60s limit).

**Migration.** `pnpm migrate:v2` (idempotent) retired `macro`, registered `regime`, created `USER_WALLET`, swept funds, deployed and whitelisted MockWETH / MockWBTC, and moved `DESK_REQUESTER` to `USER_WALLET`.

---

## Tech Stack & Directory Layout

- **Frontend & API:** Next.js 15 (App Router), React 19, Tailwind CSS v4 ([`src/components/TradingDesk.tsx`](src/components/TradingDesk.tsx), [`src/components/FleetDashboard.tsx`](src/components/FleetDashboard.tsx), [`src/components/BloxchainDashboard.tsx`](src/components/BloxchainDashboard.tsx))
- **ENSv2 Identity & EAC Fleet (`src/lib/ens/`):** `UserRegistry`, per-agent `PermissionedResolver` proxies via `VerifiableFactory`, argument-scoped `ROLE_SET_TEXT`, ERC-8004 `IdentityRegistry`, and ENSIP-25 / 26 / 28 / 31 encoders/verifiers
- **Bloxchain Governed Treasury (`src/lib/bloxchain/`):** `@bloxchain/sdk@2.0.2` + `@bloxchain/contracts@2.0.0`, `RuntimeRBAC`, `GuardController`, EIP-712 `MetaTransactionSigner`, 86,400s `executeWithTimeLock`, and [`FEEDBACK.md`](FEEDBACK.md)
- **Hedera DeFi, x402 & HCS (`src/lib/hedera/` & `src/lib/agents/`):** `@hiero-ledger/sdk@2.90.1`, `@x402/core`, `@x402/fetch`, `@x402/hedera@2.33.0`, Blocky402 testnet facilitator, SaucerSwap `V1RouterV3`, CoinGecko/Binance + CoinDesk/CoinTelegraph RSS feeds, Groq `openai/gpt-oss-120b` debate engine, and HCS consensus logger

---

## Setup & Verification Commands

1. **Install dependencies and configure environment:**
   ```bash
   pnpm install
   cp .env.example .env.local
   ```
   Generate agent wallets (`pnpm ens:wallets`), fund `DESK_OWNER` on Ethereum Sepolia and via [portal.hedera.com/faucet](https://portal.hedera.com/faucet), and configure `.env.local` (including optional `GROQ_API_KEY` for `openai/gpt-oss-120b`).

2. **Phase 1 — Bootstrap & Verify ENSv2 Fleet on Sepolia:**
   ```bash
   pnpm ens:wallets
   pnpm ens:bootstrap
   pnpm ens:verify-eac
   # Optional evolutionary pruning check:
   pnpm ens:evolve
   ```

3. **Phase 2 — Deploy, Configure & Verify Bloxchain `BasicAccount` on Sepolia:**
   ```bash
   pnpm blox:deploy
   pnpm blox:configure
   pnpm blox:verify
   ```
   See [**FEEDBACK.md**](FEEDBACK.md) for our detailed developer experience report on `@bloxchain/sdk@2.0.2` (including Node 24 ESM `"exports"` resolution with `tsx`, `eth_estimateGas` inner-OOG handling, and 3-action Sepolia RBAC batch chunking for EIP-7825).

4. **Phase 3 — Bootstrap & Verify Hedera Testnet (x402 + SaucerSwap + HCS):**
   ```bash
   pnpm hedera:bootstrap
   pnpm hedera:verify
   ```

5. **Run Quality Checks & Start the App:**
   ```bash
   pnpm typecheck
   pnpm test
   pnpm build
   pnpm dev
   ```

---

## Verified On-Chain Proofs

### 1. ENSv2 Multi-Agent Identity & EAC (Ethereum Sepolia)
| Component / Proof | Identifier / Reference | Explorer Link |
| :--- | :--- | :--- |
| Parent Domain & Fleet | `darwindesk.eth` (`regime`, `momentum`, `contrarian`, `risk`) | [ENS Sepolia App](https://sepolia.app.ens.domains/darwindesk.eth) |
| `regime` resolver deploy | `0x31d7feb3…5c2ca6` (resolver `0xaDd2E2B7C2E1ca4dab705191C2b465cD1A6D10E0`) | [Sepolia Etherscan](https://sepolia.etherscan.io/tx/0x31d7feb3378a3f8f2f4107a42cad602d5c9e3fee1ecec672ce3631e9b75c2ca6) |
| `regime` scoped EAC grant | `0xdea1594d…7e5d51` | [Sepolia Etherscan](https://sepolia.etherscan.io/tx/0xdea1594d1b19c68f31aa7ce99d3ef3796739c0957b3668ba43d8e81fdb7e5d51) |
| `regime` subname register | `0xa95ed1f6…374bae` | [Sepolia Etherscan](https://sepolia.etherscan.io/tx/0xa95ed1f6a6a206fc8facf9043fd76ff168efbd4a9bbeb8ded6ffa4483b374bae) |
| `macro` retired (unregister) | `0x0c890114…27bde6` | [Sepolia Etherscan](https://sepolia.etherscan.io/tx/0x0c890114f990f3c215fbf38ff099bd5e5a4aa6fab6b7cee44e201bef5d27bde6) |
| ENSv2 `UserRegistryImpl` | `0x9bd8a88719068d09ecee662f36c0e3856708366a` | [Sepolia Etherscan](https://sepolia.etherscan.io/address/0x9bd8a88719068d09ecee662f36c0e3856708366a) |
| ENSv2 `PermissionedResolverImpl` | `0x115eb53f0c60696633855f90b138178fb40b2b2c` | [Sepolia Etherscan](https://sepolia.etherscan.io/address/0x115eb53f0c60696633855f90b138178fb40b2b2c) |
| ERC-8004 `IdentityRegistry` | `0x8004A818BFB912233c491871b3d84c89A494BD9e` | [Sepolia Etherscan](https://sepolia.etherscan.io/address/0x8004A818BFB912233c491871b3d84c89A494BD9e) |
| Standards Implemented | ENSIP-25 (`agent-registration`), ENSIP-26 (`agent-endpoint`), ENSIP-28 (`accounts`), ENSIP-31 (`payment-preference`) | [`src/lib/ens/`](src/lib/ens) |
| Allowed EAC Signal Updates | Logged txs `0x4a1487aa...`, `0x59b127df...` (`darwindesk.signal`) | Verified via `pnpm ens:verify-eac` |
| Tamper Revert Proof (`EACUnauthorizedAccountRoles`) | Cross-agent & protected-key tampering blocked by per-agent resolver EAC | Verified via `pnpm ens:verify-eac` |

### 2. Bloxchain Protocol Governed Treasury (Ethereum Sepolia)
Full SDK & contract integration feedback for ParticleCS judges is documented in [**FEEDBACK.md**](FEEDBACK.md).

| Component / Proof | Transaction / Contract | Explorer Link |
| :--- | :--- | :--- |
| Official `BasicAccount` Clone | `0xd83492D77EAff18D9970180C26B67c36c5218AA0` | [Sepolia Etherscan](https://sepolia.etherscan.io/address/0xd83492D77EAff18D9970180C26B67c36c5218AA0) |
| Allowed EIP-712 Meta-Tx (`requestAndApprove`) | `0x0cc6bcd67caf1b0bf0672df77be8c33db4f993219ac63902c929479232a44ec4` | [Sepolia Etherscan](https://sepolia.etherscan.io/tx/0x0cc6bcd67caf1b0bf0672df77be8c33db4f993219ac63902c929479232a44ec4) |
| Allowed EIP-712 Meta-Tx (`requestAndApprove`) | `0xf33c5d0576aeba1308978598c60bc850bd939d64a212ce2d78bd1166b81c1c6c` | [Sepolia Etherscan](https://sepolia.etherscan.io/tx/0xf33c5d0576aeba1308978598c60bc850bd939d64a212ce2d78bd1166b81c1c6c) |
| Guardrail Revert (`TargetNotWhitelisted`) | `0xd4ffeaed436383deb3cc40779fef51cb032532819197d4312b3bf535b0c9cfd9` | [Sepolia Etherscan](https://sepolia.etherscan.io/tx/0xd4ffeaed436383deb3cc40779fef51cb032532819197d4312b3bf535b0c9cfd9) |
| RBAC Revert (`NoPermission`) | `0x5d66b6ea2c01b59d67dc914a7cab2c22ede371f615df27df4093ef5c3aa7ac1a` | [Sepolia Etherscan](https://sepolia.etherscan.io/tx/0x5d66b6ea2c01b59d67dc914a7cab2c22ede371f615df27df4093ef5c3aa7ac1a) |
| TimeLock Hold (`executeWithTimeLock`) | `0xea08e2b2d90c6a0673eecebbaa3fd52a4eaa6a21ddad5e5b529828b2b314ffa5` | [Sepolia Etherscan](https://sepolia.etherscan.io/tx/0xea08e2b2d90c6a0673eecebbaa3fd52a4eaa6a21ddad5e5b529828b2b314ffa5) |
| TimeLock Cancel (`cancelTimeLockExecution`) | `0xa72d0a3e6a2b3661243bf18c5b4d570c5c3ef6298999fa7cee4d649fe2a09fa8` | [Sepolia Etherscan](https://sepolia.etherscan.io/tx/0xa72d0a3e6a2b3661243bf18c5b4d570c5c3ef6298999fa7cee4d649fe2a09fa8) |
| MockWETH deploy (`0x5b3f…df75`, 18 dec) | `0xefc6435a98ef408c8176a76493ca3be2d33a2a356f2e1bffdcd2ac6a604b99db` | [Sepolia Etherscan](https://sepolia.etherscan.io/tx/0xefc6435a98ef408c8176a76493ca3be2d33a2a356f2e1bffdcd2ac6a604b99db) |
| MockWBTC deploy (`0x6be5…cdef`, 8 dec) | `0x5ec143ffad316afe9a3cdf9acc4320be012f75b36df41d7236d0e7e9671b3dd8` | [Sepolia Etherscan](https://sepolia.etherscan.io/tx/0x5ec143ffad316afe9a3cdf9acc4320be012f75b36df41d7236d0e7e9671b3dd8) |
| Whitelist MockWETH + MockWBTC | `0x21aa3d986ca8b294126d541588672104c017fd9d46ddb3bc4ad4b1fc1c02654f` | [Sepolia Etherscan](https://sepolia.etherscan.io/tx/0x21aa3d986ca8b294126d541588672104c017fd9d46ddb3bc4ad4b1fc1c02654f) |
| RBAC batch (`DESK_REQUESTER` → `USER_WALLET`, revoke stale wallets) | `0x8363d66bb638ead058b5aa6a89f5db1f163eb288196f9def82514f4f37289dcb` | [Sepolia Etherscan](https://sepolia.etherscan.io/tx/0x8363d66bb638ead058b5aa6a89f5db1f163eb288196f9def82514f4f37289dcb) |

### 3. Hedera Testnet DeFi, x402 & HCS Audit Trail
| Component / Proof | Account / Transaction | Explorer Link |
| :--- | :--- | :--- |
| HCS Decision Audit Topic | `0.0.11723825` | [HashScan Topic](https://hashscan.io/testnet/topic/0.0.11723825) |
| Trader (`USER_WALLET`, DESK_REQUESTER) | `0.0.11755632` | [HashScan Account](https://hashscan.io/testnet/account/0.0.11755632) |
| Retired v1 trader (`macro`) | `0.0.11723421` | [HashScan Account](https://hashscan.io/testnet/account/0.0.11723421) |
| Blocky402 x402 Payment Settlement | `0.0.7162784@1796408197.322257674` | [HashScan Tx](https://hashscan.io/testnet/transaction/0.0.7162784%401796408197.322257674) |
| SaucerSwap V1 `HBAR → SAUCE` Swap | `0x0a4cc58a07244b48a1b9b5be323ba9edc41cdd02c282be28f6c79b637485e60d` | [HashScan Tx](https://hashscan.io/testnet/transaction/0x0a4cc58a07244b48a1b9b5be323ba9edc41cdd02c282be28f6c79b637485e60d) |
| SaucerSwap V1 `HBAR → USDC` seed swap (USDC `0.0.429274`) | `0x1ec5299b89289180b50342fc3c957c6138b2c942d6976ec10774c705f982fd2f` | [HashScan Tx](https://hashscan.io/testnet/transaction/0x1ec5299b89289180b50342fc3c957c6138b2c942d6976ec10774c705f982fd2f) |
| `macro` HBAR sweep → `USER_WALLET` | `0.0.11723421@1796525959.178004975` | [HashScan Tx](https://hashscan.io/testnet/transaction/0.0.11723421%401796525959.178004975) |
| `macro` SAUCE → `USER_WALLET` | `0.0.11723421@1796525970.341874765` | [HashScan Tx](https://hashscan.io/testnet/transaction/0.0.11723421%401796525970.341874765) |
