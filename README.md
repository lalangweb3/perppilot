# PerpPilot — Solana Perps Terminal (Devnet)

A clean, fast perpetuals trading terminal on Solana, powered by Drift Protocol.
Built for the **Solana Perps + Prediction Markets Hackathon** (Dec 2026).

Repository: https://github.com/lalangweb3/perppilot

> **Devnet only.** No real funds, no mainnet, no real money — ever.
> Every trade in the demo is a real transaction on Solana devnet.

## The problem

Perp DEXs are powerful but intimidating: cluttered terminals, jargon-heavy
flows, and a long path from "I have a wallet" to "I placed my first trade".
New traders bounce before their first position.

## What PerpPilot does

One screen, three steps: **connect → fund (free devnet faucet) → trade.**
Live prices, one-click long/short with a leverage slider, and a positions
table with unrealized PnL and liquidation price — all as real on-chain
transactions through Drift on devnet.

## Features

1. **Wallet connect + devnet onboarding** — Phantom / Solflare, faucet SOL +
   devnet USDC, deposit collateral into Drift (all free, all devnet).
2. **Trade SOL-PERP (BTC/ETH-PERP stretch)** — market long/short, leverage
   slider, live mark price, tx signature + Solscan devnet link per order.
3. **Positions & PnL** — open positions, unrealized PnL, liquidation price,
   one-click close.
4. *(Stretch)* Order history, limit orders, multi-market.

## How Solana is used

- **Drift Protocol v2 (devnet)** is the trading venue: deposits, perp
  orders, positions and PnL all settle on-chain via the Drift program and
  the official `@drift-labs/sdk`.
- **Pyth oracles** (via Drift) price every market; the terminal reads mark
  prices and funding rates on-chain.
- **Solana wallets** (Phantom, Solflare) sign every transaction — the app
  never touches private keys.
- **Why Solana:** sub-second finality and negligible fees make a real-time
  trading terminal possible; the same UX would be unusable on a slow,
  expensive chain.

## Stack

- Vite + React 19 + TypeScript + Tailwind v4
- `@solana/web3.js`, `@solana/wallet-adapter-*` (Phantom, Solflare)
- `@drift-labs/sdk` (pin `2.156.0` — **stable**; the `latest` beta line
  `2.163.x` points at a different devnet program ID and fails to decode
  devnet markets — verified by smoke test, see PLAN.md §5)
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
2. **Get devnet SOL + USDC** (faucet buttons) → **Deposit** into Drift.
3. Pick SOL-PERP, set size + leverage → **Long** → sign → position appears
   with entry price, live PnL and a Solscan devnet link.
4. Watch PnL move → **Close** → realized PnL + tx link.

## Devnet USDC faucet (collateral)

Drift trades against devnet USDC (mint
`8zGuJQqwhZafTah7Uc7Z4tXRnguqkn5KLFAP8oV6PHe2`, spot market 0). The app
mints it programmatically — no external site needed:

- **In-app:** "Fund $100 (faucet + deposit)" mints devnet USDC via the
  Drift token-faucet program (`V4v1mQiAdLz4qwckEb45WqHYceYizoib39cDBHSWfaB`,
  verified on-chain: its derived mint-authority PDA matches the USDC
  mint's actual mint authority), creates your Drift user account, and
  deposits — in a single transaction for a fresh wallet.
- **Fallback:** the Drift app on devnet — https://app.drift.trade
  (switch network to Devnet → Deposit → Faucet).
- **Gas:** free devnet SOL at https://faucet.solana.com (the RPC
  `requestAirdrop` endpoint is closed on this cluster since Dec 2026).

Leverage note: Drift is cross-margin — there is no per-order leverage
parameter. The slider sets the margin the trade commits
(`margin = size ÷ leverage`); the order is only placed when free
collateral covers `max(size/leverage, size × initial-margin-ratio)`.
See the margin-model comment in `src/lib/drift.ts`.

## Testing

```bash
npm run build                # tsc + vite — must be green
npm run smoke:drift          # read-only Drift devnet check (M3)
npm run verify:instructions  # builds + serializes the M4 transactions
                             # (faucet mint, init user, market order)
                             # without broadcasting — no funds needed
npm run trade:e2e            # full on-chain E2E with a throwaway wallet:
                             # faucet -> deposit -> market long -> position
                             # -> close -> withdraw. Needs 2 devnet SOL on
                             # the throwaway wallet first (see
                             # scripts/trade-e2e-devnet.mjs header — the
                             # script prints the address + steps when the
                             # RPC airdrop is unavailable).
```

## Deploy (Vercel preview)

Ready to deploy — `vercel.json` pins the Vite settings
(`npm run build` → `dist`). No account was created from this VM and no
card is involved (Hobby free tier).

```bash
npx vercel --yes          # first run: logs in via browser OAuth, links project
npx vercel --prod         # production deploy (only when ready)
```

Environment (optional, dashboard → Project → Settings → Environment
Variables): `VITE_RPC_URL` — devnet RPC endpoint, e.g. a free Helius
devnet URL. Without it the app falls back to the public
`https://api.devnet.solana.com`. No secrets are needed: the app is
devnet-only and never holds keys.

> Status 6 Dec: deploy NOT yet run from this VM — no Vercel auth is
> stored here (`vercel status` → `not_connected`, no `~/.vercel`, no
> `VERCEL_TOKEN`), and `npx vercel` needs a browser OAuth login. From
> the browser (or any logged-in machine) it is one command above.

## Status

Phase 1 scaffold (Dec 2): structure + UI skeleton + README. Milestone Dec 3:
live prices. **Milestone Dec 4 (Dec 3, this commit): trade execution —
faucet mint, fund/deposit/withdraw, market long/short with leverage slider,
tx signatures + Solscan devnet links.** Trading logic lands Dec 3–5 per
`PLAN.md`. Full build plan, track decision and risks:
see **[PLAN.md](PLAN.md)**. **Milestone 6 Dec: UI polish + code-splitting
(initial JS 5.96 MB → 229 kB; lazy Drift chunk loads on mount) +
Vercel preview config ready (deploy pending browser OAuth login).**

## License

MIT. Open-source components are used as-is and credited here: Drift Protocol
SDK (`@drift-labs/sdk`), Solana wallet adapter, Pyth price feeds.
