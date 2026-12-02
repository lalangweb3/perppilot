// Smoke test: Drift SDK on devnet (read-only, no funds, no signing).
// Run: npm run smoke:drift
// Proves:
//   1. SDK loads, devnet program config resolves, SOL-PERP market account
//      + oracle price readable (websocket subscribe path, as in Phase 1).
//   2. Market indices in src/lib/config.ts match devnet (0 SOL, 1 BTC,
//      2 ETH) — names read from the on-chain market accounts.
//   3. The polling-subscription path the browser UI uses (BulkAccountLoader,
//      pure HTTPS, no websocket) loads the same data, and the quote math
//      in src/lib/drift.ts (reserve mark price, live funding rate, OI)
//      produces sane values for all three markets.
import { Connection, Keypair, PublicKey } from '@solana/web3.js';
import {
  DriftClient,
  Wallet,
  initialize,
  BulkAccountLoader,
  calculateReservePrice,
  calculateFormattedLiveFundingRate,
  PRICE_PRECISION,
  BASE_PRECISION,
} from '@drift-labs/sdk';

const EXPECTED_NAMES = { 0: 'SOL-PERP', 1: 'BTC-PERP', 2: 'ETH-PERP' };

const marketName = (market) =>
  Buffer.from(market.name).toString('utf8').replace(/\0/g, '').trim();

const quoteFor = (driftClient, marketIndex) => {
  const market = driftClient.getPerpMarketAccount(marketIndex);
  const oracle = driftClient.getOracleDataForPerpMarket(marketIndex);
  const mmOracle = driftClient.getMMOracleDataForPerpMarket(marketIndex);
  const markPrice =
    calculateReservePrice(market, mmOracle).toNumber() / PRICE_PRECISION.toNumber();
  const oraclePrice = oracle.price.toNumber() / PRICE_PRECISION.toNumber();
  const funding =
    calculateFormattedLiveFundingRate(market, mmOracle, oracle, 'hour').longRate;
  const longBase =
    market.amm.baseAssetAmountLong.toNumber() / BASE_PRECISION.toNumber();
  const shortBase =
    Math.abs(market.amm.baseAssetAmountShort.toNumber()) / BASE_PRECISION.toNumber();
  const openInterest = ((longBase + shortBase) / 2) * markPrice;
  return { markPrice, oraclePrice, funding, openInterest };
};

const main = async () => {
  const sdkConfig = initialize({ env: 'devnet' });
  // DRIFT_PROGRAM_ID is a base58 string in this SDK version — normalize.
  const programIdRaw = sdkConfig.DRIFT_PROGRAM_ID;
  const programId =
    typeof programIdRaw === 'string' ? new PublicKey(programIdRaw) : programIdRaw;
  console.log('Drift program ID (devnet):', programId.toBase58());

  const connection = new Connection('https://api.devnet.solana.com', 'confirmed');
  const wallet = new Wallet(Keypair.generate()); // throwaway, read-only

  // Phase 1 path: websocket subscribe.
  const driftClient = new DriftClient({
    connection,
    wallet,
    programID: programId,
    env: 'devnet',
  });
  await driftClient.subscribe();
  console.log('DriftClient subscribed OK (websocket path)');

  const market = driftClient.getPerpMarketAccount(0);
  console.log('Market 0:', marketName(market), '| marketIndex:', 0);
  const oracle = driftClient.getOracleDataForPerpMarket(0);
  console.log('Oracle price (market 0):', oracle.price.toString(), '| slot:', oracle.slot.toString());

  // Verify configured indices against on-chain market names.
  for (const [index, expected] of Object.entries(EXPECTED_NAMES)) {
    const m = driftClient.getPerpMarketAccount(Number(index));
    const name = m ? marketName(m) : '<absent>';
    if (name !== expected) {
      throw new Error(`Market index mismatch: ${index} is ${name}, expected ${expected}`);
    }
    console.log(`Market ${index} index OK: ${name}`);
  }
  await driftClient.unsubscribe();

  // Browser path: polling subscription (BulkAccountLoader, HTTPS only).
  const accountLoader = new BulkAccountLoader(connection, 'confirmed', 2000);
  const pollingClient = new DriftClient({
    connection,
    wallet,
    programID: programId,
    env: 'devnet',
    accountSubscription: { type: 'polling', accountLoader },
  });
  await pollingClient.subscribe();
  console.log('DriftClient subscribed OK (polling path)');
  for (const index of [0, 1, 2]) {
    const q = quoteFor(pollingClient, index);
    if (!Number.isFinite(q.markPrice) || q.markPrice <= 0) {
      throw new Error(`Bad mark price for market ${index}: ${q.markPrice}`);
    }
    if (!Number.isFinite(q.funding) || !Number.isFinite(q.openInterest)) {
      throw new Error(`Bad funding/OI for market ${index}`);
    }
    console.log(
      `${EXPECTED_NAMES[index]}: mark=$${q.markPrice.toFixed(4)} ` +
        `oracle=$${q.oraclePrice.toFixed(4)} funding=${q.funding.toFixed(6)}%/h ` +
        `OI=$${q.openInterest.toFixed(0)}`,
    );
  }
  await pollingClient.unsubscribe();

  console.log('SMOKE TEST PASSED — Drift devnet readable (both subscribe paths)');
  process.exit(0);
};

main().catch((e) => {
  console.error('SMOKE TEST FAILED:', e?.message ?? e);
  process.exit(1);
});
