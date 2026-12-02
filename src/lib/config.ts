// PerpPilot — central config. Devnet ONLY. No mainnet, no real funds.
// Everything here is public config; no secrets, no private keys.
export const CLUSTER = 'devnet' as const;

// Public devnet RPC. Swappable via .env (VITE_RPC_URL) — e.g. a free
// Helius devnet endpoint once the Helius hackathon plan is claimed.
export const RPC_URL =
  import.meta.env.VITE_RPC_URL ?? 'https://api.devnet.solana.com';

// SOL faucet for devnet gas: https://faucet.solana.com
// Devnet USDC for Drift collateral: Drift app faucet (devnet).
export const FAUCET_URL = 'https://faucet.solana.com';

// Perp markets to support at launch. Indices are verified against the
// Drift devnet deployment at the integration milestone (Dec 3) — do not
// assume mainnet indices match devnet.
export const MARKETS = [
  { symbol: 'SOL-PERP', marketIndex: 0 },
  { symbol: 'BTC-PERP', marketIndex: 1 },
  { symbol: 'ETH-PERP', marketIndex: 2 },
] as const;

export const HACKATHON_SUBMIT_URL =
  'https://hackathons.solana.com/hackathons/perps-and-prediction-markets';
