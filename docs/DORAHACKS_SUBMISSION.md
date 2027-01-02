# ForgeX — Stellar Hacks: Full Orbit Submission Draft

> **Status:** Unaudited, Stellar Testnet only.

---

## DoraHacks Submission Text

### Project Title
**ForgeX — Non-Ruggable Bonding Curve Token Launchpad on Stellar Soroban**

### Short Tagline
Launch tokens on Stellar with real XLM-backed constant-product bonding curves where the curve—not the creator—permanently holds token admin rights.

### Problem
Token launchpads routinely leave creators holding privileged admin keys or mutable fee/limit setters. After buyers enter, a malicious creator can mint extra tokens, pause transfers, freeze holders, set a 100% sell fee, or block sells altogether.

### Solution
ForgeX deploys a paired SEP-41 token and constant-product virtual-reserve bonding curve in a single Soroban `FactoryContract::create_token` transaction:
- **Curve is the permanent token admin:** Only the bonding curve contract can mint (on real XLM buys) and burn (on real sells). The curve exposes zero paths to `admin_transfer`, `set_paused`, `set_authorized`, `set_transfer_hook`, `set_admin`, or `upgrade`.
- **Real XLM reserve & checked integer math:** Uses checked `i128` constant-product virtual reserves (`virtual_xlm_reserve = 2,000 XLM`, `virtual_token_reserve = 1B`, `curve_supply = 800M`, raising `8,000 XLM` at 100% supply with 25x price growth). Buy cost and fees round up; sell payout rounds down; zero-cost and zero-payout trades are rejected.
- **Immutable <= 1% fee & always-open exits:** Fee is locked at creation (0–100 bps). No post-launch fee, buy/sell limit, or cap setters exist. Every holder can always sell back into the curve reserve.
- **On-chain transparency:** Every token page renders the exact constant-product price curve SVG from live on-chain parameters and a **What the creator cannot do** panel read directly from Soroban RPC (`token.metadata().admin == curve_id`, immutable fee, reserve balance, unclaimed fees, with direct StellarExpert links).
- **Optional Testnet USDC reserve:** Factory (`create_token_with_reserve`), SDK, and Launch UI support choosing Testnet USDC SAC in addition to native XLM SAC (verified with a real second SAC in Soroban unit tests).

### Target User
- **First target user:** Open-source maintainers and project builders in the **Drips Stellar community** who want to launch a community or project token on Stellar with zero upfront liquidity while giving contributors and supporters an on-chain, verifiable guarantee that the creator cannot mint extra supply, seize tokens, freeze trading, or hike fees.
- **Traction status:** Testnet prototype — no external community launches or user metrics yet (hypothesis to be validated with Drips Stellar community builders).

### What Was Built During the Hackathon (14–29 December 2026)
- **Pre-existing work (before 14 Dec 2026):** up to commit `9b6e587` (repo scaffold, SEP-41 token shell, exponential accounting prototype, UI shell with simulated trades and mock data).
- **Hackathon work (`9b6e587..HEAD` on `feat/stellar-hacks-full-orbit`, starting at `4c6a52c`):**
  1. Confirmed 6 contract defects with failing tests before fixing.
  2. Replaced broken exponential Taylor math with checked constant-product virtual-reserve math; wired real native XLM SAC transfers, real token mint/burn, real `withdraw_fees` (reserve-protected), re-init guard, and 30-day storage TTL extensions across all 3 contracts.
  3. Made the curve the permanent token admin, capped fees at 1% immutably, removed all creator rug setters, and proved solvency/no-profit/exit/anti-rug invariants in 100 passing Soroban tests (including an 80-step randomized 5-user exit test with a real Stellar Asset Contract).
  4. Updated `@forgex/sdk` and `apps/web`, deleted every simulated/mock path, wired Freighter signing + Horizon XLM balance + one-click Friendbot Testnet funding, added the live Creator Powers panel, deployed fresh contracts to Stellar Testnet, and verified real two-wallet create/buy/sell transactions on-chain.

### Verified Stellar Testnet Proof
- **Factory:** [`CAKCHXHZTBWS4R7FWT23MXZV2XPUAWSJLTDLIH4YA7BKAZFMLQVDQ3U3`](https://stellar.expert/explorer/testnet/contract/CAKCHXHZTBWS4R7FWT23MXZV2XPUAWSJLTDLIH4YA7BKAZFMLQVDQ3U3)
- **Token (`ORBIT`):** [`CDN4QCOCJW5WLRGRQEWZEFT6TDQBN3QL52B5C5LIXXNMMEM2GA5SIS7U`](https://stellar.expert/explorer/testnet/contract/CDN4QCOCJW5WLRGRQEWZEFT6TDQBN3QL52B5C5LIXXNMMEM2GA5SIS7U)
- **Curve (`ORBIT`):** [`CD2BJZ7U3XINI6FAS3TNYFPURAFADHI3TOHTGDK2FJXWQ4DZYBHXDVBO`](https://stellar.expert/explorer/testnet/contract/CD2BJZ7U3XINI6FAS3TNYFPURAFADHI3TOHTGDK2FJXWQ4DZYBHXDVBO)
- **Create Tx (Wallet 1):** [`bbf50843...`](https://stellar.expert/explorer/testnet/tx/bbf50843a4d2f6ab8b44f67c88547b06ec8b6a98af4fe258d8c9aa3a0fa96434)
- **Buy 10M `ORBIT` Tx (Wallet 2, 20.4040406 XLM):** [`d3afae32...`](https://stellar.expert/explorer/testnet/tx/d3afae328d66a51f7f06df3d78d054650fadaa2524607451f6f748e20256d27c)
- **Sell 5M `ORBIT` Tx (Wallet 2, 10.0502512 XLM net):** [`4053ecf2...`](https://stellar.expert/explorer/testnet/tx/4053ecf2d69455f0471e3734e62e569e53265d996a97d524321f539163591e3b)

### Known Limits
- Unaudited, Stellar Testnet only.
- Factory admin can update WASM hashes and the approved reserve assets for *future* deployments and remove entries from the registry index (cannot affect already-deployed tokens or curves).
- No automatic DEX graduation and no historical trade indexer yet.

---

## 2-Minute Demo Script

**Goal:** Show real Testnet create -> buy -> sell -> creator rug attack failing in 120 seconds.

1. **[0:00–0:20] Problem & On-Chain Setup**
   - Open ForgeX `/explore` (on Testnet) with Freighter connected.
   - Say: *"Most bonding-curve launchpads let creators pause selling, freeze holders, or hike fees to 100%. On ForgeX, the factory makes the bonding curve contract the permanent token admin and locks the fee at <= 1% at creation."*
2. **[0:20–0:50] Create a Token (Wallet 1)**
   - Click **Create Token**, enter Name/Symbol, keep immutable fee at `100` bps (1%), sign with Freighter.
   - Show the real deployed Token ID, Curve ID, and StellarExpert tx link.
   - Click **View & Trade** -> point out the **Creator Powers** panel read live from chain: `Token Admin == Curve ID`, `Verified Non-Ruggable`, `Fee: 1.00%`, `Reserve: 0 XLM`.
3. **[0:50–1:25] Buy & Sell (Wallet 2)**
   - Switch to a second funded Testnet wallet (or show `ORBIT` where Wallet 2 trades).
   - Buy tokens -> sign with Freighter -> show real XLM transferred to the curve and tokens minted to Wallet 2 -> open the tx on StellarExpert showing real native XLM SAC `transfer` + token `mint`.
   - Immediately sell half back -> show tokens burned and net XLM returned to Wallet 2 -> confirm `xlm_sac.balance(curve) == reserve + admin_fees`.
4. **[1:25–2:00] Creator Rug Attack Fails On-Chain**
   - In terminal, run the creator attack against the live Testnet token using Wallet 1 (`forgex-deployer`):
     ```bash
     stellar contract invoke --id CDN4QCOCJW5WLRGRQEWZEFT6TDQBN3QL52B5C5LIXXNMMEM2GA5SIS7U \
       --source forgex-deployer --network testnet -- set_paused --paused true
     ```
   - Point to the live on-chain rejection: `Contract addresses are not supported to sign auth entries CD2B...` — because the curve contract is the sole admin and exposes no pause, freeze, seize, or upgrade function.
   - Close: *"Unaudited, testnet only — real XLM reserves, immutable <= 1% fees, and verifiable anti-rug guarantees on Stellar Soroban."*
