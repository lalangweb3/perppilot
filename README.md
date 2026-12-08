# PerpPilot — Solana Perps Terminal (Devnet)

A clean, fast perpetuals trading terminal on Solana, powered by Drift Protocol.
Built for the **Solana Perps + Prediction Markets Hackathon** (Dec 2026).

- **Live demo:** https://perppilot-one.vercel.app
- **Repository:** https://github.com/lalangweb3/perppilot
- **Track:** Main Track (Perps)

> **Devnet only.** No real funds, no mainnet, no real money — ever.
> Every trade in the demo is a real transaction on Solana devnet.

![PerpPilot — SOL-PERP, live mark price $59.7761 on Drift devnet](docs/demo/screenshot.jpg)

## The problem

Perp DEXs are powerful but intimidating: cluttered terminals, jargon-heavy
flows, and a long path from "I have a wallet" to "I placed my first trade".
New traders bounce before their first position.

## What PerpPilot does

One screen, three steps: **connect → fund (free devnet faucet) → trade.**
Live prices, one-click long/short with a leverage slider, and a positions
table with unrealized PnL — all as real on-chain transactions through Drift
on devnet.

## Features

1. **Wallet connect + devnet onboarding** — Phantom / Solflare, faucet SOL +
   devnet dUSDT, deposit collateral into Drift (all free, all devnet).
2. **Trade SOL-PERP** — market long/short, leverage slider, live mark price,
   tx signature + Solscan devnet link per order.
3. **Positions & PnL** — open positions, unrealized PnL, one-click close.
4. *(Stretch)* Order history, limit orders, multi-market.

## How Solana is used

- **Drift Protocol (devnet, beta program)** is the trading venue: deposits,
  perp orders, positions and PnL all settle on-chain via the Drift program.
  The app builds Drift instructions by hand (`src/lib/drift-beta.ts`) —
  see "Why manual instructions" below.
- **PythLazer oracles** (via Drift) price the market; the terminal reads the
  SOL-PERP oracle price on-chain for the mark price and order sizing.
- **Solana wallets** (Phantom, Solflare) sign every transaction — the app
  never touches private keys.
- **Why Solana:** sub-second finality and negligible fees make a real-time
  trading terminal possible; the same UX would be unusable on a slow,
  expensive chain.

### Why manual instructions (not the Drift SDK)

The live Drift devnet deployment is the **beta program**
`vELoC1audYbSYVRXn1vPaV8Axoa9oU6BYmNGZZBDZ1P`, which is **newer than any
published SDK**: the newest SDK (`2.163.0-beta.13`) cannot decode its
`PerpMarket` accounts, and the stable SDK (`2.156.0`) targets the legacy
program `dRiftyHA39…` whose deposits fail on-chain with
`SpotMarketNotFound` (error 6087 — verified: the legacy program has had
zero successful deposits since 3 Dec 2026). So PerpPilot constructs Drift
instructions manually from the beta program's IDL, with every account
address and instruction layout verified against successful on-chain
transactions (see `scripts/trade-e2e-beta-devnet.mjs`). The collateral is
**dUSDT** (the beta program's quote asset), minted free from Drift's
token-faucet program.

## Stack

- Vite + React 19 + TypeScript + Tailwind v4
- `@solana/web3.js`, `@solana/wallet-adapter-*` (Phantom, Solflare)
- Drift beta program `vELoC1audYbSYVRXn1vPaV8Axoa9oU6BYmNGZZBDZ1P`
  (manual instructions in `src/lib/drift-beta.ts`; the old SDK-based
  client is kept in `src/lib/drift.ts` for reference)
- Devnet RPC: `https://api.devnet.solana.com` (override with `VITE_RPC_URL`)

## Setup

```bash
npm install
npm run dev        # http://localhost:5173
npm run build      # production build
```

Copy `.env.example` to `.env` to override the RPC endpoint. No secrets are
needed — devnet only.

## Demo flow (60 seconds)

1. Open the live demo → **Connect** Phantom/Solflare (switch wallet to devnet).
2. **Get devnet SOL** (faucet.solana.com) → **Fund $100** (faucet dUSDT +
   create Drift account + deposit) — all free, all on-chain.
3. Pick SOL-PERP, set size + leverage → **Long** → sign → the order is
   placed on-chain (tx signature + Solscan devnet link).
4. Watch the positions table → **Close** → tx link.

## Verified on-chain (devnet, 8 Dec 2026)

Full end-to-end run with a throwaway wallet
(`Hi2DMEAS3We6DtjxUhzav5vFJM9hRDuNENWD7295qjwL`) — every step confirmed
(`finalized`) on the beta program. Reproduce it with
`node scripts/trade-e2e-beta-devnet.mjs`:

| Step | Transaction (devnet) | Result |
| --- | --- | --- |
| Faucet mint 50 dUSDT | `3bvH6cMnuEofibeS4sAZZtZYuqAq83hDNoDgAoM2jjxVYqVrjZrLLR2yep7B8AzfjWVtg9edznQPSwcvmtBw7Ms` | confirmed |
| Deposit 10 dUSDT | `4wJvguF3kuWzoXHMsiqrPcm3m1oGBybjpU24jeurZ2cUMbhGtNvXRb4ffV7jBqXDno6nggad8chHiaUXHT3WwJtM` | confirmed |
| Market LONG 0.1 SOL | `2JaojqiqZYQYsaqQ3obBAaTQR6brtiBa6krPuv3bPPMgjutchAAwrEW8QY9YjPBrP9CKT1ocxe84khwY2vfbc38G` | confirmed (order placed) |
| Market SHORT 0.1 SOL (close) | `4kiNGeUDNXN35Gj9Gq3KWbQA4o9hcFYRFHFP2o2CAgUyhYA6YynajZZq5Ey8K8sKW2RVY9rUxVvz5Au9BfzUVSUq` | confirmed (order placed) |

> **Known devnet limitation (Drift infrastructure, not a PerpPilot bug):**
> the beta program's PythLazer oracle is stale on devnet (posted slot
> ~100k slots behind chain), so the AMM refuses all fills
> (`oracle not valid for low risk fills` / `no fulfillment methods found`).
> Orders open (auction starts) and transactions confirm, but positions do
> not fill until Drift refreshes the devnet oracle feed. The same staleness
> hits the other active trader on the beta program — their `PlaceAndTake`
> transaction shows the identical logs. Withdraws are affected the same way
> while the oracle is stale.

## Devnet dUSDT faucet (collateral)

Drift's beta program trades against devnet **dUSDT** (mint
`GqmEqYsy8EyvofDpmtFxK8zhYrgWgNokAtYoduQdL7v6`, spot market 0). The app
mints it programmatically — no external site needed:

- **In-app:** "Fund $100 (faucet + deposit)" mints devnet dUSDT via the
  Drift token-faucet program (`V4v1mQiAdLz4qwckEb45WqHYceYizoib39cDBHSWfaB`,
  verified on-chain), creates your Drift user account, and deposits.
- **Fallback:** the Drift app on devnet — https://app.drift.trade
  (switch network to Devnet → Deposit → Faucet).
- **Gas:** free devnet SOL at https://faucet.solana.com (the RPC
  `requestAirdrop` endpoint is closed on this cluster since Dec 2026).

Leverage note: Drift is cross-margin — there is no per-order leverage
parameter. The slider sets the margin the trade commits
(`margin = size ÷ leverage`); the order is only placed when free
collateral covers `max(size/leverage, size × initial-margin-ratio)`.
See the margin-model comment in `src/lib/drift-beta.ts`.

## Testing

```bash
npm run build                # tsc + vite — must be green
npm run smoke:drift          # read-only Drift devnet check (legacy program,
                             # M3 — prices only; deposits fail there, see above)
npm run verify:instructions  # builds + serializes the M4 transactions
                             # (faucet mint, init user, market order)
                             # without broadcasting — no funds needed
node scripts/trade-e2e-beta-devnet.mjs   # full on-chain E2E on the beta
                             # program with a throwaway wallet: faucet ->
                             # init user -> deposit -> market long -> close.
                             # Needs devnet SOL on the throwaway wallet
                             # (see the script header — the script prints
                             # the address when the balance is too low).
```

## Deploy (Vercel)

Production: https://perppilot-one.vercel.app (public, no login wall; serves
the latest master commit — verified: the served bundle hash matches the
local build).
`vercel.json` pins the Vite settings (`npm run build` → `dist`).

```bash
npx vercel --prod         # production deploy (from a logged-in machine)
```

Environment (optional, dashboard → Project → Settings → Environment
Variables): `VITE_RPC_URL` — devnet RPC endpoint, e.g. a free Helius
devnet URL. Without it the app falls back to the public
`https://api.devnet.solana.com`. No secrets are needed: the app is
devnet-only and never holds keys.

> Note: the domain `perppilot.vercel.app` serves an older, different build
> (title "PerpPilot - AI Trading Intelligence", CDN Tailwind) and is NOT
> the current app — do not use it for the demo link. The deployment URL
> (`perppilot-<hash>.vercel.app`) is behind Vercel Authentication (SSO
> login wall). Use the production domain `https://perppilot-one.vercel.app`
> for the public demo link.

## Status

- **8 Dec 2026 (night):** ported to the Drift **beta program** — manual
  instructions in `src/lib/drift-beta.ts`, UI wired to it
  (`src/App.tsx`, `useMarketQuote`, `usePositions`). Build green.
  End-to-end verified on-chain: faucet → init user → deposit 10 dUSDT →
  market LONG 0.1 SOL → market SHORT 0.1 SOL (close), all `finalized`.
  Fills are blocked by Drift's stale devnet oracle (see above).
- **6 Dec:** UI polish + code-splitting (initial JS 5.96 MB → 229 kB;
  lazy Drift chunk loads on mount) + Vercel preview config.
- **3–5 Dec:** live prices (M3), trade execution (M4), positions & PnL
  (M5) on the legacy program; see **[PLAN.md](PLAN.md)** for the full
  build plan, track decision and risks.

## License

MIT. Open-source components are used as-is and credited here: Drift Protocol
(`@drift-labs/sdk`, IDL), Solana wallet adapter, Pyth price feeds.
