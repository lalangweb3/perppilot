// Drift integration — live devnet reads + trade execution (Phase 2, Dec 3–4).
// Reads: quotes via a polling DriftClient (pure HTTP, no websocket).
// Polling is deliberate: it works identically in the browser and in this
// VM (whose egress proxy breaks wss), and 2s polling is plenty for a
// price display.
// Trading (Dec 4): initialize user account, deposit/withdraw devnet USDC
// collateral, and place MARKET perp orders. Every trading function returns
// the on-chain transaction signature so the UI can link it on Solscan.
// Devnet ONLY — no mainnet, no real funds.
//
// Proven init pattern (see scripts/smoke-drift-devnet.mjs):
//   initialize({ env: 'devnet' }) -> DRIFT_PROGRAM_ID (string) ->
//   new DriftClient({ connection, wallet, programID, env: 'devnet' })
//   -> subscribe() -> getPerpMarketAccount(i) + getOracleDataForPerpMarket(i)
// SDK is pinned to 2.156.0 — do NOT upgrade to latest/beta 2.163.x
// (wrong devnet program, Borsh decode fails).
import { Connection, Keypair, PublicKey } from '@solana/web3.js';
import { getAssociatedTokenAddress } from '@solana/spl-token';
import {
  BN,
  BulkAccountLoader,
  DriftClient,
  Wallet,
  initialize,
  calculateReservePrice,
  calculateFormattedLiveFundingRate,
  getMarketOrderParams,
  MarketType,
  PositionDirection,
  TokenFaucet,
  PRICE_PRECISION,
  BASE_PRECISION,
  QUOTE_PRECISION,
  QUOTE_SPOT_MARKET_INDEX,
  MARGIN_PRECISION,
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

// ---------------------------------------------------------------------------
// Trading — Milestone Dec 4 (devnet only)
// ---------------------------------------------------------------------------
//
// Collateral & margin model (read this before touching the math):
//
// - Collateral is devnet USDC, spot market index 0 (QUOTE_SPOT_MARKET_INDEX).
//   USDC has 6 decimals and Drift's QUOTE_PRECISION is 1e6, so
//   1 USDC == 1e6 quote units == 1e6 BN units in deposit/withdraw calls.
// - Base asset precision is 1e9 (BASE_PRECISION): 1 SOL == 1e9 base units.
//   baseAssetAmount = floor(sizeUsd / markPrice * 1e9).
// - Drift is CROSS-MARGIN: there is NO per-order leverage parameter.
//   Leverage is a property of the account: effective leverage =
//   total position notional / total collateral. The slider therefore sets
//   the margin the trader COMMITS to this trade:
//       required margin = sizeUsd / leverage
//   The order is only placed when the account's FREE collateral (Initial
//   margin category) covers that margin. If the account already holds
//   other positions or extra collateral, the account's effective leverage
//   will differ from the slider — the UI shows the committed margin, not
//   a locked leverage.
// - On top of the slider margin, Drift enforces its own per-market
//   INITIAL margin requirement: sizeUsd * marginRatioInitial / 10000
//   (MARGIN_PRECISION = 1e4). At high slider leverage the protocol
//   requirement is the binding one, so the order requires
//       max(size/leverage, size * marginRatioInitial / 10000)
//   in free collateral. If that fails on-chain, the program rejects the
//   order — the pre-check below surfaces the same numbers up front so
//   the user gets a clear message instead of a raw program error.
//
// Faucet (devnet USDC): the Drift token-faucet program mints devnet USDC
// (mint 8zGuJQqwhZafTah7Uc7Z4tXRnguqkn5KLFAP8oV6PHe2) with NO per-call
// cap — see programs/token_faucet in drift-labs/protocol-v2. Program ID
// below is the non-mainnet declare_id, VERIFIED on-chain: the
// mint_authority PDA it derives for the USDC mint matches the mint's
// actual mint authority (7GWXZ5esgVjUek9zDapKN5QAXPFLT2E7MafLb1p7zF6U).
// Fallback for humans: the Drift app on devnet, https://app.drift.trade
// (switch network to Devnet → Deposit → Faucet).

/** Devnet USDC mint (from initialize({ env: 'devnet' }).USDC_MINT_ADDRESS). */
export const USDC_MINT = new PublicKey(
  '8zGuJQqwhZafTah7Uc7Z4tXRnguqkn5KLFAP8oV6PHe2',
);

/** Drift token-faucet program (devnet). Verified, see comment above. */
export const TOKEN_FAUCET_PROGRAM_ID = new PublicKey(
  'V4v1mQiAdLz4qwckEb45WqHYceYizoib39cDBHSWfaB',
);

/** Drift web app — devnet USDC faucet fallback (switch to Devnet in-app). */
export const DRIFT_APP_URL = 'https://app.drift.trade';

/** Max leverage offered by the slider. */
export const MAX_LEVERAGE = 20;

/** Default faucet claim / deposit size in the UI, USDC. */
export const DEFAULT_FUND_AMOUNT_USD = 100;

/** Solscan devnet link for a transaction signature. */
export function solscanTxUrl(signature: string): string {
  return `https://solscan.io/tx/${signature}?cluster=devnet`;
}

/** Associated USDC token account for an owner (created by the faucet). */
export async function getUsdcTokenAccount(owner: PublicKey): Promise<PublicKey> {
  return getAssociatedTokenAddress(USDC_MINT, owner);
}

function usdToQuoteBN(amountUsd: number): BN {
  return new BN(Math.round(amountUsd * QUOTE_PRECISION.toNumber()));
}

function quoteBNToUsd(amount: BN): number {
  return amount.toNumber() / QUOTE_PRECISION.toNumber();
}

/**
 * Map a raw SDK/RPC error to a message a user can act on.
 * Falls back to the raw message when nothing matches.
 */
export function friendlyTradeError(error: unknown): string {
  const msg = error instanceof Error ? error.message : String(error);
  const lower = msg.toLowerCase();
  if (lower.includes('attempt to debit an account but found no record of a prior credit') || lower.includes('insufficient funds for rent') || lower.includes('insufficient lamports') || lower.includes('insufficient funds')) {
    return 'Not enough SOL for gas/fees. Get free devnet SOL at faucet.solana.com, then retry.';
  }
  if (lower.includes('no user for user id') || lower.includes('user account') && lower.includes('does not exist') || lower.includes('account does not exist')) {
    return 'No Drift user account yet. Use “Fund account” (faucet + deposit) first — it creates your Drift account.';
  }
  if (lower.includes('insufficient collateral') || lower.includes('insufficient margin') || lower.includes('margin requirement') || lower.includes('not enough collateral')) {
    return 'Not enough free collateral in your Drift account. Deposit more devnet USDC, or reduce size / leverage.';
  }
  if (lower.includes('insufficient') && lower.includes('token')) {
    return 'Not enough devnet USDC in your wallet. Claim free devnet USDC from the faucet first, then deposit.';
  }
  if (lower.includes('blockhash not found') || lower.includes('block height exceeded')) {
    return 'Transaction expired before confirmation (slow devnet RPC). Please retry.';
  }
  if (lower.includes('user rejected') || lower.includes('user declined')) {
    return 'Transaction rejected in your wallet. Nothing was sent.';
  }
  return msg;
}

/**
 * Ensure the connected wallet's Drift user account exists on-chain and is
 * subscribed in the client. Returns the init transaction signature when a
 * new account was created, or null when it already existed.
 */
export async function ensureUserAccount(
  adapterWallet?: IWallet | null,
): Promise<string | null> {
  const client = await getDriftClient(adapterWallet);
  // addUser() returns false when the on-chain user account does not exist
  // (hasUser() alone only checks the client's local map, so it cannot be
  // trusted for a fresh client).
  const exists = await client.addUser(0);
  if (exists) return null;
  const [sig] = await client.initializeUserAccount();
  return sig;
}

/** True when the wallet already has a Drift user account on-chain. */
export async function hasDriftUserAccount(
  adapterWallet?: IWallet | null,
): Promise<boolean> {
  const client = await getDriftClient(adapterWallet);
  return client.addUser(0);
}

function getTokenFaucet(client: DriftClient): TokenFaucet {
  return new TokenFaucet(
    client.connection,
    client.wallet,
    TOKEN_FAUCET_PROGRAM_ID,
    USDC_MINT,
  );
}

/**
 * Mint devnet USDC from the Drift faucet straight into the wallet's
 * associated token account (created automatically on first claim).
 * Returns the mint transaction signature + the USDC token account.
 * No per-call cap in the faucet program — claim only what you need.
 */
export async function mintDevnetUsdc(
  amountUsd: number,
  adapterWallet?: IWallet | null,
): Promise<{ signature: string; tokenAccount: PublicKey }> {
  if (!Number.isFinite(amountUsd) || amountUsd <= 0) {
    throw new Error('Faucet amount must be greater than 0 USDC');
  }
  const client = await getDriftClient(adapterWallet);
  const faucet = getTokenFaucet(client);
  const [tokenAccount, signature] =
    await faucet.createAssociatedTokenAccountAndMintTo(
      client.wallet.publicKey,
      usdToQuoteBN(amountUsd),
    );
  return { signature, tokenAccount };
}

/**
 * One-click funding for a fresh wallet: mint devnet USDC from the faucet
 * AND create the Drift user account AND deposit the full amount — in a
 * single transaction (DriftClient.initializeUserAccountForDevnet).
 * For a wallet that already has a Drift account, mints then deposits in
 * two transactions instead. Returns every signature produced.
 */
export async function fundAccountWithFaucet(
  amountUsd: number,
  adapterWallet?: IWallet | null,
): Promise<{ signatures: string[]; userAccount: PublicKey | null }> {
  if (!Number.isFinite(amountUsd) || amountUsd <= 0) {
    throw new Error('Fund amount must be greater than 0 USDC');
  }
  const client = await getDriftClient(adapterWallet);
  const hasAccount = await client.addUser(0);
  if (!hasAccount) {
    const faucet = getTokenFaucet(client);
    const [signature, userAccount] =
      await client.initializeUserAccountForDevnet(
        0,
        'PerpPilot',
        QUOTE_SPOT_MARKET_INDEX,
        faucet,
        usdToQuoteBN(amountUsd),
      );
    return { signatures: [signature], userAccount };
  }
  const { signature: mintSig } = await mintDevnetUsdc(amountUsd, adapterWallet);
  const depositSig = await depositCollateral(amountUsd, adapterWallet);
  return { signatures: [mintSig, depositSig], userAccount: null };
}

/**
 * Deposit devnet USDC from the wallet into Drift (spot market 0).
 * Creates the Drift user account first when missing. The wallet must
 * already hold the USDC — claim it from the faucet otherwise.
 * Returns the deposit transaction signature.
 */
export async function depositCollateral(
  amountUsd: number,
  adapterWallet?: IWallet | null,
): Promise<string> {
  if (!Number.isFinite(amountUsd) || amountUsd <= 0) {
    throw new Error('Deposit amount must be greater than 0 USDC');
  }
  const client = await getDriftClient(adapterWallet);
  await ensureUserAccount(adapterWallet);
  const tokenAccount = await getUsdcTokenAccount(client.wallet.publicKey);
  const info = await client.connection.getAccountInfo(tokenAccount);
  if (!info) {
    throw new Error(
      'No devnet USDC in your wallet yet. Claim free devnet USDC from the faucet first, then deposit.',
    );
  }
  return client.deposit(
    usdToQuoteBN(amountUsd),
    QUOTE_SPOT_MARKET_INDEX,
    tokenAccount,
  );
}

/**
 * Withdraw devnet USDC from Drift back to the wallet. The SDK creates the
 * wallet's USDC token account automatically when missing.
 * Returns the withdraw transaction signature.
 */
export async function withdrawCollateral(
  amountUsd: number,
  adapterWallet?: IWallet | null,
): Promise<string> {
  if (!Number.isFinite(amountUsd) || amountUsd <= 0) {
    throw new Error('Withdraw amount must be greater than 0 USDC');
  }
  const client = await getDriftClient(adapterWallet);
  const hasAccount = await client.addUser(0);
  if (!hasAccount) {
    throw new Error('No Drift user account yet — nothing to withdraw.');
  }
  const tokenAccount = await getUsdcTokenAccount(client.wallet.publicKey);
  return client.withdraw(
    usdToQuoteBN(amountUsd),
    QUOTE_SPOT_MARKET_INDEX,
    tokenAccount,
  );
}

export interface AccountSummary {
  hasAccount: boolean;
  /** Total collateral (USDC value), Initial margin category. */
  totalCollateralUsd: number;
  /** Collateral free to back new orders (USDC value). */
  freeCollateralUsd: number;
}

/** Read-only account summary for the fund panel (no signing). */
export async function fetchAccountSummary(
  adapterWallet?: IWallet | null,
): Promise<AccountSummary> {
  const client = await getDriftClient(adapterWallet);
  const hasAccount = await client.addUser(0);
  if (!hasAccount) {
    return { hasAccount: false, totalCollateralUsd: 0, freeCollateralUsd: 0 };
  }
  const user = client.getUser();
  return {
    hasAccount: true,
    totalCollateralUsd: quoteBNToUsd(user.getTotalCollateral('Initial')),
    freeCollateralUsd: quoteBNToUsd(user.getFreeCollateral('Initial')),
  };
}

export interface PlacedOrder {
  signature: string;
  symbol: string;
  direction: 'long' | 'short';
  /** Size actually ordered, in base units (e.g. SOL). */
  baseAmount: number;
  markPrice: number;
  /** Margin the slider commits: size / leverage. */
  requiredMarginUsd: number;
  /** Protocol initial-margin floor: size * marginRatioInitial / 10000. */
  minMarginUsd: number;
  /** Effective leverage of this trade alone: size / max(margin, floor). */
  effectiveLeverage: number;
}

/**
 * Place a MARKET perp order (long/short) at the live mark price.
 *
 * Size math: baseAssetAmount = floor(sizeUsd / markPrice * 1e9).
 * Leverage math: see the margin-model comment at the top of this section —
 * the slider commits margin = size / leverage, and the protocol's own
 * initial-margin floor also applies; the order needs free collateral >=
 * max(size/leverage, size * marginRatioInitial / 10000).
 */
export async function placeMarketOrder(args: {
  symbol: string;
  direction: 'long' | 'short';
  sizeUsd: number;
  leverage: number;
  adapterWallet?: IWallet | null;
}): Promise<PlacedOrder> {
  const { symbol, direction, sizeUsd, leverage } = args;
  if (!Number.isFinite(sizeUsd) || sizeUsd <= 0) {
    throw new Error('Size must be greater than 0 USD');
  }
  if (!Number.isFinite(leverage) || leverage < 1 || leverage > MAX_LEVERAGE) {
    throw new Error(`Leverage must be between 1x and ${MAX_LEVERAGE}x`);
  }
  const marketIndex = marketIndexFor(symbol);
  const client = await getDriftClient(args.adapterWallet);

  const hasAccount = await client.addUser(0);
  if (!hasAccount) {
    throw new Error(
      'No Drift user account yet. Use “Fund account” (faucet + deposit) first — it creates your Drift account.',
    );
  }

  const quote = await fetchMarketQuote(symbol);
  const markPrice = quote.markPrice;
  if (!Number.isFinite(markPrice) || markPrice <= 0) {
    throw new Error(`No live mark price for ${symbol} — Drift devnet unreachable`);
  }

  // Base amount in 1e9 units, rounded DOWN so the notional never exceeds
  // the requested size.
  const baseAssetAmount = new BN(
    Math.floor((sizeUsd / markPrice) * BASE_PRECISION.toNumber()),
  );
  if (baseAssetAmount.lten(0)) {
    throw new Error(
      `Size $${sizeUsd} is too small at $${markPrice} — increase the size`,
    );
  }

  // Margin the slider commits + protocol initial-margin floor.
  const market = client.getPerpMarketAccount(marketIndex);
  const marginRatioInitial = market
    ? market.marginRatioInitial / MARGIN_PRECISION.toNumber()
    : 0;
  const requiredMarginUsd = sizeUsd / leverage;
  const minMarginUsd = sizeUsd * marginRatioInitial;
  const marginNeededUsd = Math.max(requiredMarginUsd, minMarginUsd);

  const user = client.getUser();
  const freeCollateralUsd = quoteBNToUsd(user.getFreeCollateral('Initial'));
  if (freeCollateralUsd < marginNeededUsd) {
    throw new Error(
      `Insufficient collateral: this trade needs $${marginNeededUsd.toFixed(2)} free margin ` +
        `($${sizeUsd} at ${leverage}x, protocol floor $${minMarginUsd.toFixed(2)}), ` +
        `but your free collateral is $${freeCollateralUsd.toFixed(2)}. ` +
        `Deposit more devnet USDC, or reduce size / leverage.`,
    );
  }

  const orderParams = getMarketOrderParams({
    marketIndex,
    marketType: MarketType.PERP,
    direction:
      direction === 'long' ? PositionDirection.LONG : PositionDirection.SHORT,
    baseAssetAmount,
  });
  const signature = await client.placePerpOrder(orderParams);
  return {
    signature,
    symbol,
    direction,
    baseAmount: baseAssetAmount.toNumber() / BASE_PRECISION.toNumber(),
    markPrice,
    requiredMarginUsd,
    minMarginUsd,
    effectiveLeverage: sizeUsd / marginNeededUsd,
  };
}

// ---------------------------------------------------------------------------
// Positions — read-only foundation for milestone Dec 5 (UI table + close
// land there). Kept minimal here so the E2E test can verify a placed
// order actually opened a position.
// ---------------------------------------------------------------------------

/** Read-only open positions for the connected wallet (empty when none). */
export async function fetchPositions(
  adapterWallet?: IWallet | null,
): Promise<PerpPosition[]> {
  const client = await getDriftClient(adapterWallet);
  const hasAccount = await client.addUser(0);
  if (!hasAccount) return [];
  const user = client.getUser();
  const out: PerpPosition[] = [];
  for (const { symbol, marketIndex } of MARKETS) {
    const pos = user.getPerpPosition(marketIndex);
    if (!pos || pos.baseAssetAmount.isZero()) continue;
    const base = pos.baseAssetAmount.toNumber() / BASE_PRECISION.toNumber();
    // Entry = quoteEntryAmount / baseAssetAmount (quote 1e6, base 1e9).
    const entryPrice =
      Math.abs(pos.quoteEntryAmount.toNumber()) /
        QUOTE_PRECISION.toNumber() /
        Math.abs(base);
    const unrealizedPnl = quoteBNToUsd(
      user.getUnrealizedPNL(false, marketIndex),
    );
    out.push({
      market: symbol,
      direction: base > 0 ? 'long' : 'short',
      baseAmount: Math.abs(base),
      entryPrice,
      unrealizedPnl,
      // TODO (Dec 5): real liquidation price from margin math.
      liquidationPrice: 0,
    });
  }
  return out;
}
