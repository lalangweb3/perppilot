// Drift integration — live devnet reads (Phase 2, Dec 3).
// Read-only: quotes via a polling DriftClient (pure HTTP, no websocket).
// Polling is deliberate: it works identically in the browser and in this
// VM (whose egress proxy breaks wss), and 2s polling is plenty for a
// price display. Trading (signing) lands Dec 4 — nothing here signs.
//
// Proven init pattern (see scripts/smoke-drift-devnet.mjs):
//   initialize({ env: 'devnet' }) -> DRIFT_PROGRAM_ID (string) ->
//   new DriftClient({ connection, wallet, programID, env: 'devnet' })
//   -> subscribe() -> getPerpMarketAccount(i) + getOracleDataForPerpMarket(i)
// SDK is pinned to 2.156.0 — do NOT upgrade to latest/beta 2.163.x
// (wrong devnet program, Borsh decode fails).
import { Connection, Keypair, PublicKey } from '@solana/web3.js';
import {
  BulkAccountLoader,
  DriftClient,
  Wallet,
  initialize,
  calculateReservePrice,
  calculateFormattedLiveFundingRate,
  PRICE_PRECISION,
  BASE_PRECISION,
  FUNDING_RATE_PRECISION,
} from '@drift-labs/sdk';
import type { IWallet } from '@drift-labs/sdk';
import { MARKETS, RPC_URL } from './config';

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
  /** AMM reserve (mark) price, USD. */
  markPrice: number;
  /** Pyth oracle price via Drift, USD. */
  oraclePrice: number;
  /** Live funding rate, % per hour. Positive = longs pay shorts. */
  fundingRate: number;
  /** Open interest, USD notional ((long + short) / 2 * mark). Null if unavailable. */
  openInterest: number | null;
  /** 24h change, %. Null: not derivable from on-chain Drift state. */
  change24h: number | null;
}

// ---------------------------------------------------------------------------
// Singleton client
// ---------------------------------------------------------------------------

const POLL_MS = 2000;

let clientPromise: Promise<DriftClient> | null = null;

// @drift-labs/sdk bundles its own nested @solana/web3.js copy, so its
// types are nominally incompatible with the app's copy (private members
// differ) even though the runtime classes interoperate — the smoke test
// already proves a root Connection/Keypair works against the SDK client.
// Cast at this boundary only; never cast around real logic.
type SdkKeypair = ConstructorParameters<typeof Wallet>[0];
type SdkConnection = ConstructorParameters<typeof BulkAccountLoader>[0];
type SdkClientConfig = ConstructorParameters<typeof DriftClient>[0];

function createClient(adapterWallet?: IWallet | null): Promise<DriftClient> {
  const promise = (async () => {
    const sdkConfig = initialize({ env: 'devnet' });
    // DRIFT_PROGRAM_ID is a base58 string in this SDK version — normalize.
    const programIdRaw = sdkConfig.DRIFT_PROGRAM_ID;
    const programId =
      typeof programIdRaw === 'string' ? new PublicKey(programIdRaw) : programIdRaw;

    const connection = new Connection(RPC_URL, 'confirmed');
    // Connected wallet-adapter wallet when available (authority for the
    // trading milestone); otherwise a throwaway keypair — quotes need no
    // signing and never touch user funds.
    const wallet: IWallet = adapterWallet ?? new Wallet(Keypair.generate() as unknown as SdkKeypair);

    // Polling subscription: BulkAccountLoader re-fetches market + oracle
    // accounts over plain HTTPS every POLL_MS — no websocket needed.
    const accountLoader = new BulkAccountLoader(
      connection as unknown as SdkConnection,
      'confirmed',
      POLL_MS,
    );
    const client = new DriftClient({
      connection,
      wallet,
      programID: programId,
      env: 'devnet',
      accountSubscription: { type: 'polling', accountLoader },
    } as unknown as SdkClientConfig);
    await client.subscribe();
    return client;
  })();
  // A failed init must not poison the singleton — allow a later retry.
  promise.catch(() => {
    if (clientPromise === promise) clientPromise = null;
  });
  return promise;
}

/**
 * Lazily create (once) and return the shared DriftClient.
 * If the user connects a wallet after the client was created with the
 * throwaway keypair, the client authority is swapped to it (best-effort;
 * a swap failure never breaks read-only quotes).
 */
export function getDriftClient(adapterWallet?: IWallet | null): Promise<DriftClient> {
  if (!clientPromise) {
    clientPromise = createClient(adapterWallet);
    return clientPromise;
  }
  if (adapterWallet) {
    void clientPromise
      .then(async (client) => {
        if (client.wallet.publicKey.toBase58() !== adapterWallet.publicKey.toBase58()) {
          try {
            await client.updateWallet(adapterWallet);
          } catch {
            // Read-only quotes keep working under the throwaway wallet.
          }
        }
      })
      .catch(() => undefined);
  }
  return clientPromise;
}

// ---------------------------------------------------------------------------
// Quotes
// ---------------------------------------------------------------------------

function marketIndexFor(symbol: string): number {
  const entry = MARKETS.find((m) => m.symbol === symbol);
  if (!entry) throw new Error(`Unknown market: ${symbol}`);
  return entry.marketIndex;
}

/**
 * Fetch a live quote for a perp market from Drift devnet.
 * Throws when the client isn't subscribed yet or the RPC is unreachable —
 * callers surface that as a loading/error state with retry.
 */
export async function fetchMarketQuote(symbol: string): Promise<MarketQuote> {
  const marketIndex = marketIndexFor(symbol);
  const client = await getDriftClient();

  const market = client.getPerpMarketAccount(marketIndex);
  if (!market) {
    throw new Error(`Perp market ${marketIndex} (${symbol}) not loaded yet`);
  }
  const oracle = client.getOracleDataForPerpMarket(marketIndex);
  const mmOracle = client.getMMOracleDataForPerpMarket(marketIndex);

  // Mark price = AMM reserve price (PRICE_PRECISION = 1e6).
  const markPrice =
    calculateReservePrice(market, mmOracle).toNumber() / PRICE_PRECISION.toNumber();
  const oraclePrice = oracle.price.toNumber() / PRICE_PRECISION.toNumber();

  // Live funding rate, % per hour (longs pay when positive). Falls back
  // to the last settled rate if the live estimate can't be computed.
  let fundingRate: number;
  try {
    fundingRate = calculateFormattedLiveFundingRate(market, mmOracle, oracle, 'hour').longRate;
  } catch {
    fundingRate =
      (market.amm.lastFundingRate.toNumber() / FUNDING_RATE_PRECISION.toNumber()) * 100;
  }

  // Open interest: average of long/short base exposure x mark price.
  const longBase = market.amm.baseAssetAmountLong.toNumber() / BASE_PRECISION.toNumber();
  const shortBase =
    Math.abs(market.amm.baseAssetAmountShort.toNumber()) / BASE_PRECISION.toNumber();
  const openInterest = ((longBase + shortBase) / 2) * markPrice;

  return {
    symbol,
    markPrice,
    oraclePrice,
    fundingRate,
    openInterest,
    // No 24h price history exists in Drift on-chain state — the UI shows "—".
    change24h: null,
  };
}

// TODO (Dec 5): implement with DriftClient User positions — see PLAN.md §4.
export async function fetchPositions(): Promise<PerpPosition[]> {
  throw new Error('Positions not wired yet — milestone Dec 5');
}
