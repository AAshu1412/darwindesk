# DarwinDesk — Evolutionary, Governed Multi-Agent DeFi Trading Desk

**DarwinDesk** is an autonomous, multi-agent DeFi trading desk built for **ETHGlobal Agentic Markets** that replaces single-key AI trading bots with four specialized agents (`macro`, `momentum`, `contrarian`, `risk`). Each agent carries verifiable cross-chain on-chain identity on Ethereum Sepolia via **ENSv2** (`PermissionedResolver` EAC + ENSIP-25/26/28/31 + ERC-8004), purchases live market and RSS intelligence over **Hedera testnet** using **Blocky402 x402** micropayments, debates trades via Groq (`openai/gpt-oss-120b`), executes live **SaucerSwap V1** `HBAR ↔ SAUCE` swaps alongside Sepolia **Bloxchain Protocol** `BasicAccount` guardrails (EIP-712 Meta-Tx approvals, 24h Timelock holds, and on-chain `TargetNotWhitelisted` / `NoPermission` rejections), and anchors compact audit bundles to **Hedera Consensus Service (HCS)**.

---

## Architecture Overview

```mermaid
flowchart LR
  UI["Live Trading Desk UI<br/>(Next.js 15 App Router)"] -->|"POST /api/desk/run-round"| ORCH["Multi-Agent Orchestrator<br/>(debate.ts + Groq openai/gpt-oss-120b)"]

  subgraph HEDERA["Hedera Testnet (Chain ID 296)"]
    X402["Blocky402 x402 Paywall<br/>GET /api/intel/signal (0.001 HBAR)"]
    SWAP["SaucerSwap V1RouterV3<br/>0.0.19264 (HBAR <-> SAUCE)"]
    HCS["HCS Audit Topic<br/>0.0.11723825"]
  end

  subgraph SEPOLIA["Ethereum Sepolia (Chain ID 11155111)"]
    ENS["ENSv2 Identity & Signal<br/>darwindesk.eth · ENSIP-25/26/28/31"]
    BLOX["Bloxchain BasicAccount<br/>0xd83492D77EAff18D9970180C26B67c36c5218AA0"]
  end

  ORCH -->|"1. Paid Intel + Live Spot/RSS"| X402
  ORCH -->|"2a. DeFi Swap Execution"| SWAP
  ORCH -->|"2b. Guardrail Meta-Tx / Hold / Reject"| BLOX
  ORCH -->|"2c. Scoped darwindesk.signal Write"| ENS
  ORCH -->|"3. Immutable Consensus Bundle"| HCS
```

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
| Parent Domain & Fleet | `darwindesk.eth` (`macro`, `momentum`, `contrarian`, `risk`) | [ENS Sepolia App](https://sepolia.app.ens.domains/darwindesk.eth) |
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

### 3. Hedera Testnet DeFi, x402 & HCS Audit Trail
| Component / Proof | Account / Transaction | Explorer Link |
| :--- | :--- | :--- |
| HCS Decision Audit Topic | `0.0.11723825` | [HashScan Topic](https://hashscan.io/testnet/topic/0.0.11723825) |
| Trader Agent (`macro.darwindesk.eth`) | `0.0.11723421` | [HashScan Account](https://hashscan.io/testnet/account/0.0.11723421) |
| Blocky402 x402 Payment Settlement | `0.0.7162784@1796408197.322257674` | [HashScan Tx](https://hashscan.io/testnet/transaction/0.0.7162784%401796408197.322257674) |
| SaucerSwap V1 `HBAR → SAUCE` Swap | `0x0a4cc58a07244b48a1b9b5be323ba9edc41cdd02c282be28f6c79b637485e60d` | [HashScan Tx](https://hashscan.io/testnet/transaction/0x0a4cc58a07244b48a1b9b5be323ba9edc41cdd02c282be28f6c79b637485e60d) |
