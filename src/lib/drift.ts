// Drift integration point — STUB for Phase 1 scaffold.
// Real wiring lands at the integration milestone (Dec 3):
//   - `initialize({ env: 'devnet' })` from @drift-labs/sdk for program ID
//     + market/oracle config (never hardcode program IDs).
//   - DriftClient + User (subscribe, deposit collateral, placePerpOrder,
//     closePosition, fetch positions/PnL).
//   - All calls are devnet-only; the SDK is already a pinned dependency.
// Nothing here talks to the chain yet — this file only documents the seam
// so the UI skeleton can be built against a stable interface.
export interface PerpPosition {
  market: string;
  direction: 'long' | 'short';
  baseAmount: number;
  entryPrice: number;
  unrealizedPnl: number;
  liquidationPrice: number;
}

export interface MarketQuote {
  symbol: string;
  markPrice: number;
  oraclePrice: number;
  fundingRate: number;
}

// TODO (Dec 3): implement with DriftClient — see PLAN.md §4.
export async function fetchMarketQuote(_symbol: string): Promise<MarketQuote> {
  throw new Error('Drift integration not wired yet — milestone Dec 3');
}

export async function fetchPositions(): Promise<PerpPosition[]> {
  throw new Error('Drift integration not wired yet — milestone Dec 3');
}
