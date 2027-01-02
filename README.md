<p align="left">
  <img src="./apps/web/public/forgex-logo.png" alt="ForgeX Logo" width="72" height="72" />
</p>

# ForgeX — Non-Ruggable Bonding Curve Launchpad on Stellar

> **Unaudited, testnet only.** Do not use with real funds or mainnet accounts.

ForgeX is a Soroban smart-contract token launchpad on **Stellar Testnet** where every token launches on a constant-product bonding curve backed by real native XLM (via the Stellar Asset Contract), and the **bonding curve contract itself is the permanent token admin**. Creators cannot mint extra supply, seize holder tokens, pause transfers, freeze accounts, attach malicious hooks, upgrade the token, or raise trading fees after launch.

---

## Problem

Most bonding-curve token launchpads let token creators retain admin keys or mutable curve parameters. A malicious creator can mint unlimited tokens, pause selling, freeze holders, set 100% sell fees, or drain reserves—trapping buyers in a honeypot.

## Who It Is For

- **First target user:** Open-source maintainers and project builders in the **Drips Stellar community** who want to launch a community or project token on Stellar with zero upfront liquidity while giving contributors and early supporters an on-chain, verifiable guarantee that the creator cannot rug the token or block exits.
- **Traders / community supporters** who want to inspect a single on-chain **What the creator cannot do** panel (`token.metadata().admin == curve_id`, immutable fee <= 1%, real XLM/USDC reserve) before buying.

*Traction status: Testnet prototype — no external Drips Stellar community launches or adoption metrics yet (target user hypothesis to be validated on Testnet).*

---

## What Was Broken (Confirmed Before Fixing)

Before the hackathon work on this branch, a code audit and failing-test suite (`4c6a52c`) confirmed eight critical defects:

1. **`BondingCurveContract::initialize` had no re-init guard or auth** — anyone could re-initialize a live curve and overwrite `admin`, `token_id`, and wipe `reserve` and `tokens_sold`.
2. **`buy` and `sell` moved no XLM and minted/burned no tokens** — they only updated storage counters.
3. **Token admin was the creator, not the curve** — the creator could call `admin_transfer` (seize tokens), `set_paused`, `set_authorized` (freeze holders), `set_transfer_hook`, or `upgrade`.
4. **Curve admin could set a 100% fee (`10,000 bps`) and sell limits that blocked all exits.**
5. **Exponential curve math fed raw 7-decimal units into `e^x` and truncated Taylor series at 20 terms** — causing extreme underpricing (~96.5% off at 30 whole tokens).
6. **Small buys rounded to 0 cost** — callers could buy tokens for 0 stroops.
7. **Storage TTL extensions were missing** across all three Soroban contracts.
8. **Frontend faked results** — `BuyForm` and `SellForm` reported `simulated_buy_tx`/`simulated_sell_tx`, `CreateTokenForm` invented random `C...` IDs, `TokenCard` used `Math.random()` progress, `PriceChart` synthesized demo data, and `dashboard` + `token/[id]` rendered hardcoded mock positions and trades.

---

## What Is New

### 1. Real Constant-Product Market (`contracts/stellar/bonding-curve`)
- **Virtual-reserve constant-product curve:** $(X_0 + R)(Y_0 - S) \ge X_0 Y_0$, pure checked `i128` integer math (fails closed on overflow; never truncates silently).
- **Rounding & zero-trade protection:** Buy cost and fees round **up** (`ceil_div`); sell payout rounds **down** (`floor_div`). Zero-cost buys and zero-payout sells are rejected.
- **Real asset transfers:** Stores `reserve_asset` (Testnet native XLM SAC by default). `buy` transfers `cost + fee` from buyer to curve and mints tokens to buyer. `sell` burns tokens from seller and transfers `payout - fee` from curve to seller. `withdraw_fees` transfers real XLM and verifies `contract_balance - amount >= reserve` so the reserve can never be touched.
- **Re-initialization guard & 30-day storage TTL extensions** on instance and persistent keys across `token`, `bonding-curve`, and `factory`.

**Default Curve Schedule** (`virtual_xlm_reserve = 2,000 XLM`, `virtual_token_reserve = 1,000,000,000`, `curve_supply = 800,000,000`, 7 decimals):

| Tokens Sold | % of Curve Supply | Spot Price (XLM / token) | Total XLM Raised |
|---:|---:|---:|---:|
| 0 | 0.0% | 0.00000200 | 0.00 XLM |
| 100,000,000 | 12.5% | 0.00000247 | 222.22 XLM |
| 200,000,000 | 25.0% | 0.00000313 | 500.00 XLM |
| 400,000,000 | 50.0% | 0.00000556 | 1,333.33 XLM |
| 600,000,000 | 75.0% | 0.00001250 | 3,000.00 XLM |
| 700,000,000 | 87.5% | 0.00002222 | 4,666.67 XLM |
| 800,000,000 | 100.0% | 0.00005000 | 8,000.00 XLM |

### 2. Creator Cannot Rug (`contracts/stellar/factory`, `token`, `bonding-curve`)
- **Curve is the permanent token admin:** `FactoryContract::create_token` deploys both contracts first, then initializes the token with `admin = curve_id`.
- **Token `mint` authorization:** Requires only `admin.require_auth()` (matching SEP-41). Because the immutable curve is the sole admin and only calls `mint(buyer, amount_out)` inside `buy()` after enforcing `buyer.require_auth()` and collecting payment, no unsolicited minting is possible.
- **No rug paths:** The curve exposes no path to `admin_transfer`, `set_paused`, `set_authorized`, `set_transfer_hook`, `set_admin`, or `upgrade`.
- **Immutable <= 1% fee:** `fee_rate` is passed once at creation (`0..=100` bps). `set_fee_rate`, `set_buy_limits`, `set_sell_limits`, and `set_cap` have been removed. Selling is always possible while a holder has tokens.

### 3. Real Frontend & SDK (`packages/sdk`, `apps/web`)
- Deleted every simulated/mock path listed above.
- Wired `@stellar/freighter-api` signing, real Horizon XLM balance reads, and one-click Testnet Friendbot funding.
- Editorial mobile-first UI (`Home`, `Live Markets`, `Token Market`, `Launch`) showing real on-chain markets, a live constant-product bonding-curve SVG computed from on-chain curve parameters, and a **What the creator cannot do** verification panel (`token.metadata().admin == curve_id`, immutable fee, reserve balance, unclaimed fees, direct StellarExpert links).
- **Optional Testnet USDC reserve (Stretch):** `FactoryContract::create_token_with_reserve`, `@forgex/sdk` `createTokenWithReserve`, and the Launch form support selecting either Native XLM SAC or Testnet USDC SAC (`CBIELTK6YBZJU5UP2WWQEUCYKLPU6AUNZ2BQ4WWFEIE3USCIHMXQDAMA`) as the curve's reserve asset (tested with a real second SAC in Soroban unit tests; note: the currently live Testnet factory `CAKC...` was deployed before `create_token_with_reserve` was added, so USDC launches require deploying the updated factory WASM and approving the USDC SAC with `set_reserve_allowed`).

---

## Live Stellar Testnet Deployment

| Item | ID / Hash | Explorer |
|---|---|---|
| **Factory Contract** | `CAKCHXHZTBWS4R7FWT23MXZV2XPUAWSJLTDLIH4YA7BKAZFMLQVDQ3U3` | [StellarExpert](https://stellar.expert/explorer/testnet/contract/CAKCHXHZTBWS4R7FWT23MXZV2XPUAWSJLTDLIH4YA7BKAZFMLQVDQ3U3) |
| **Native XLM SAC (Testnet)** | `CDLZFC3SYJYDZT7K67VZ75HPJVIEUVNIXF47ZG2FB2RMQQVU2HHGCYSC` | [StellarExpert](https://stellar.expert/explorer/testnet/contract/CDLZFC3SYJYDZT7K67VZ75HPJVIEUVNIXF47ZG2FB2RMQQVU2HHGCYSC) |
| **Token WASM Hash** | `3ddb21824e8940bd89cb0a6d6b1de2fa439851764578b65dc785591762aa88d6` | [Tx `7edc333a`](https://stellar.expert/explorer/testnet/tx/7edc333a12edb1543a0c1871e9ac96a82b19d7b77edcb795ee3e9694ce11d7c3) |
| **Curve WASM Hash** | `1cfbd9e399636829d6af4995893c0e28dfa49a320d6058d4d97ee3d22426a82f` | [Tx `83c52f61`](https://stellar.expert/explorer/testnet/tx/83c52f61eb06466a9d4e11289f3d57257ab58f39217a0bb815040cbffcc4f717) |
| **Factory Deploy** | `cbe42612140424d8afc8e889e6fc4fd705e523351c0da09482e3ad05097aeafc` | [StellarExpert](https://stellar.expert/explorer/testnet/tx/cbe42612140424d8afc8e889e6fc4fd705e523351c0da09482e3ad05097aeafc) |
| **Factory Initialize** | `752d23c56648211e405f06c152f912aa2215c0d5dc90a59a2b0e7e741210742e` | [StellarExpert](https://stellar.expert/explorer/testnet/tx/752d23c56648211e405f06c152f912aa2215c0d5dc90a59a2b0e7e741210742e) |
| **Live Test Token (`ORBIT`)** | `CDN4QCOCJW5WLRGRQEWZEFT6TDQBN3QL52B5C5LIXXNMMEM2GA5SIS7U` | [StellarExpert](https://stellar.expert/explorer/testnet/contract/CDN4QCOCJW5WLRGRQEWZEFT6TDQBN3QL52B5C5LIXXNMMEM2GA5SIS7U) |
| **Live Test Curve (`ORBIT`)** | `CD2BJZ7U3XINI6FAS3TNYFPURAFADHI3TOHTGDK2FJXWQ4DZYBHXDVBO` | [StellarExpert](https://stellar.expert/explorer/testnet/contract/CD2BJZ7U3XINI6FAS3TNYFPURAFADHI3TOHTGDK2FJXWQ4DZYBHXDVBO) |
| **`create_token` (`ORBIT`, Wallet 1)** | `bbf50843a4d2f6ab8b44f67c88547b06ec8b6a98af4fe258d8c9aa3a0fa96434` | [StellarExpert](https://stellar.expert/explorer/testnet/tx/bbf50843a4d2f6ab8b44f67c88547b06ec8b6a98af4fe258d8c9aa3a0fa96434) |
| **`buy` 10M `ORBIT` (Wallet 2)** | `d3afae328d66a51f7f06df3d78d054650fadaa2524607451f6f748e20256d27c` | [StellarExpert](https://stellar.expert/explorer/testnet/tx/d3afae328d66a51f7f06df3d78d054650fadaa2524607451f6f748e20256d27c) |
| **`sell` 5M `ORBIT` (Wallet 2)** | `4053ecf2d69455f0471e3734e62e569e53265d996a97d524321f539163591e3b` | [StellarExpert](https://stellar.expert/explorer/testnet/tx/4053ecf2d69455f0471e3734e62e569e53265d996a97d524321f539163591e3b) |

---

## Pre-Existing Work vs. Hackathon Work (Stellar Hacks: Full Orbit)

- **Pre-existing work (before 14 December 2026):** commits up to and including `9b6e587` (`2026-10-10`). This included the initial monorepo scaffold, SEP-41 token contract, initial factory registry, exponential bonding-curve accounting layer, SDK skeleton, and Next.js UI shell (with simulated trading and mock data).
- **Hackathon work (14–29 December 2026):** commit range `9b6e587..HEAD` on branch `feat/stellar-hacks-full-orbit` (starting at `4c6a52c`). This work:
  - Confirmed all 6 contract defects with failing tests (`4c6a52c`).
  - Replaced exponential math with checked constant-product virtual-reserve math and wired real XLM SAC + token mint/burn + re-init guard + TTL extensions (`dda8158`, `7de9484`, `47afc13`, `aff4f0c`).
  - Made the curve the permanent token admin, locked fees at `<= 1%`, removed creator rug setters, and added SAC invariant / 80-step randomized multi-user exit / `MockAuth` anti-rug tests (`5097c59`, `8a6d9a8`, `5b22442`, `72d1dac`).
  - Updated `@forgex/sdk` and `apps/web`, wired Freighter + Horizon + Friendbot, deleted all simulated/mock UI paths, added the live Creator Powers panel, deployed fresh contracts to Stellar Testnet, and executed verified two-wallet Testnet trades (`c77ab8d`, `6a28eef`, `6ea2e4a`, `96a22cf`, `e06fc76`, `0c770f1`, and docs).

---

## Run Locally

### Prerequisites
- Rust + `wasm32v1-none` target
- Node.js 20+ and npm
- Stellar CLI (`stellar`) for contract deployment
- [Freighter](https://www.freighter.app/) browser extension set to **Testnet**

### Build & Test Contracts
```bash
./scripts/build-contracts.sh
cargo test
cargo clippy --all-targets -- -D warnings
```

### Run SDK & Frontend
```bash
npm ci
npm run build -w @forgex/sdk
npm run test -w @forgex/web
cd apps/web && npm run build
npm run dev:web   # http://localhost:3000
```

---

## Limits & Trust Boundaries

- **Unaudited, testnet only.** Contracts have not undergone an external security audit.
- **What the factory admin can still do:**
  1. `set_token_wasm` / `set_curve_wasm` — changes the WASM hashes used for *future* `create_token` deployments only (existing tokens and curves are unaffected).
  2. `remove_token` — removes a token from the factory's on-chain registry index only (deployed token and curve contracts keep working and holders can always sell).
  3. `set_admin` — transfers the factory admin role to another existing address.
  4. `set_reserve_allowed` — approves or withdraws non-default reserve assets for *future* launches only. `create_token_with_reserve` rejects every other reserve, because a malicious reserve contract could drain buyers.
- **No DEX graduation:** When `tokens_sold == curve_supply`, further buys stop and holders can still sell back into the reserve. Automatic graduation to an external Stellar DEX is intentionally out of scope.
- **No historical chart indexer:** The token detail page reads live spot price directly from Soroban RPC and shows an honest empty state when no historical series is indexed.

## License

MIT OR Apache-2.0. See [LICENSE](./LICENSE).
