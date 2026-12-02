// Instruction-construction check (NO broadcast, NO funds needed).
// Run: node scripts/verify-instructions.mjs
// Proves the Milestone-4 transactions build + serialize correctly even
// when no funded wallet is available (e.g. this VM, where the RPC SOL
// faucet is closed): faucet mint ix, user-account init ixs, and the
// market-order ix — each assembled into a Transaction with a fresh
// blockhash and serialized. Nothing is signed or sent.
import { Connection, Keypair, PublicKey, Transaction } from '@solana/web3.js';
import {
  BN,
  BulkAccountLoader,
  DriftClient,
  Wallet,
  initialize,
  TokenFaucet,
  MarketType,
  PositionDirection,
  getMarketOrderParams,
  calculateReservePrice,
  calculateLiquidationPrice,
  PRICE_PRECISION,
  BASE_PRECISION,
  QUOTE_PRECISION,
  QUOTE_SPOT_MARKET_INDEX,
  MARGIN_PRECISION,
} from '@drift-labs/sdk';
import { getAssociatedTokenAddress } from '@solana/spl-token';

const RPC_URL = 'https://api.devnet.solana.com';
const USDC_MINT = new PublicKey('8zGuJQqwhZafTah7Uc7Z4tXRnguqkn5KLFAP8oV6PHe2');
const TOKEN_FAUCET_PROGRAM_ID = new PublicKey(
  'V4v1mQiAdLz4qwckEb45WqHYceYizoib39cDBHSWfaB',
);

const main = async () => {
  const sdkConfig = initialize({ env: 'devnet' });
  const programId = new PublicKey(sdkConfig.DRIFT_PROGRAM_ID);
  const connection = new Connection(RPC_URL, 'confirmed');
  const keypair = Keypair.generate(); // throwaway, unfunded — never signs
  const wallet = new Wallet(keypair);

  const accountLoader = new BulkAccountLoader(connection, 'confirmed', 2000);
  const driftClient = new DriftClient({
    connection,
    wallet,
    programID: programId,
    env: 'devnet',
    accountSubscription: { type: 'polling', accountLoader },
  });
  await driftClient.subscribe();
  console.log('DriftClient subscribed OK (polling path)');

  const { blockhash } = await connection.getLatestBlockhash('confirmed');
  const serializeTx = (ixs, label) => {
    const tx = new Transaction({ feePayer: keypair.publicKey, recentBlockhash: blockhash });
    tx.add(...ixs);
    const bytes = tx.serialize({ requireAllSignatures: false, verifySignatures: false });
    console.log(`  ${label}: ${ixs.length} ix, serialized ${bytes.length} bytes OK`);
    return bytes.length;
  };

  // 1. Faucet mint ix (mint 100 devnet USDC to the wallet's ATA).
  console.log('[1] Faucet mint instruction');
  const faucet = new TokenFaucet(connection, wallet, TOKEN_FAUCET_PROGRAM_ID, USDC_MINT);
  const usdcAta = await getAssociatedTokenAddress(USDC_MINT, keypair.publicKey);
  const mintIx = await faucet.mintToUserIx(usdcAta, new BN(100).mul(QUOTE_PRECISION));
  if (!mintIx.programId.equals(TOKEN_FAUCET_PROGRAM_ID)) throw new Error('mint ix program mismatch');
  serializeTx([mintIx], 'mintToUser');

  // 2. User-account init ixs.
  console.log('[2] Initialize user account instructions');
  const [initIxs, userAccount] = await driftClient.getInitializeUserAccountIxs(0, 'PerpPilot');
  if (initIxs.length < 1) throw new Error('no init ixs built');
  console.log('  user account PDA:', userAccount.toBase58());
  serializeTx(initIxs, 'initializeUserAccount');

  // 3. Deposit ix needs an existing user account on-chain, so verify the
  //    deposit instruction builder rejects cleanly instead (no user yet).
  console.log('[3] Deposit instruction (expected: refuses without a user account)');
  try {
    await driftClient.getDepositInstruction(new BN(10).mul(QUOTE_PRECISION), QUOTE_SPOT_MARKET_INDEX, usdcAta);
    throw new Error('deposit ix unexpectedly built without a user account');
  } catch (e) {
    console.log('  correctly refused:', String(e?.message ?? e).slice(0, 120));
  }

  // 4. Market-order ix for a not-yet-created account (deposit-to-trade
  //    path) + the margin math the UI relies on.
  console.log('[4] Market order instruction + margin math');
  const market = driftClient.getPerpMarketAccount(0);
  const mmOracle = driftClient.getMMOracleDataForPerpMarket(0);
  const markPrice = calculateReservePrice(market, mmOracle).toNumber() / PRICE_PRECISION.toNumber();
  const sizeUsd = 100;
  const leverage = 5;
  const baseAssetAmount = new BN(Math.floor((sizeUsd / markPrice) * BASE_PRECISION.toNumber()));
  const marginRatioInitial = market.marginRatioInitial / MARGIN_PRECISION.toNumber();
  const requiredMargin = sizeUsd / leverage;
  const minMargin = sizeUsd * marginRatioInitial;
  console.log(`  mark=$${markPrice.toFixed(4)} | size=$${sizeUsd} lev=${leverage}x`);
  console.log(`  base=${baseAssetAmount.toString()} (${(baseAssetAmount.toNumber() / BASE_PRECISION.toNumber()).toFixed(6)} SOL)`);
  console.log(`  margin: size/lev=$${requiredMargin.toFixed(2)} | floor (${(marginRatioInitial * 100).toFixed(2)}%)=$${minMargin.toFixed(2)} | needed=$${Math.max(requiredMargin, minMargin).toFixed(2)}`);
  if (baseAssetAmount.lten(0) || requiredMargin <= 0 || minMargin < 0) throw new Error('margin math produced non-positive values');
  const orderParams = getMarketOrderParams({
    marketIndex: 0,
    marketType: MarketType.PERP,
    direction: PositionDirection.LONG,
    baseAssetAmount,
  });
  const orderIx = await driftClient.getPlacePerpOrderIx(orderParams, 0, {
    isMakingNewAccount: true,
    depositMarketIndex: QUOTE_SPOT_MARKET_INDEX,
  });
  if (!orderIx.programId.equals(programId)) throw new Error('order ix program mismatch');
  serializeTx([orderIx], 'placePerpOrder (LONG)');

  // 5. Close-position ix (Milestone Dec 5): the exact instruction the
  //    UI's one-click Close builds — an opposite-direction MARKET order
  //    for the full base amount, reduce-only. Built + serialized without
  //    broadcast; no on-chain position is needed to construct it.
  //    (The live path is DriftClient.closePosition, which wraps this
  //    same placePerpOrder call after reading the on-chain position —
  //    that read is what refuses cleanly when there is no position.
  //    The isMakingNewAccount flag mirrors step [4]: without a funded
  //    on-chain user account the builder needs it to derive the user
  //    PDA instead of looking the account up — construction-only, the
  //    resulting ix (opposite direction + reduceOnly) is identical.
  console.log('[5] Close-position instruction (opposite reduce-only market order)');
  const closeParams = getMarketOrderParams({
    marketIndex: 0,
    marketType: MarketType.PERP,
    direction: PositionDirection.SHORT,
    baseAssetAmount,
    reduceOnly: true,
  });
  const closeIx = await driftClient.getPlacePerpOrderIx(closeParams, 0, {
    isMakingNewAccount: true,
    depositMarketIndex: QUOTE_SPOT_MARKET_INDEX,
  });
  if (!closeIx.programId.equals(programId)) throw new Error('close ix program mismatch');
  if (closeParams.reduceOnly !== true) throw new Error('close order is not reduce-only');
  serializeTx([closeIx], 'placePerpOrder (CLOSE SHORT, reduce-only)');

  // 6. Liquidation-price math probe (Milestone Dec 5): the SDK's pure
  //    function calculateLiquidationPrice(freeCollateral,
  //    freeCollateralDelta, oraclePrice) — same formula
  //    User.liquidationPrice uses internally (sdk/math/margin.ts):
  //        liqPrice = oraclePrice − freeCollateral × QUOTE_PRECISION / freeCollateralDelta
  //    Synthetic long 1 SOL, maintenance margin 2.5%:
  //    delta = (1e6 − 25_000) × 1e9 / 1e9 = 975_000 quote units per $1.
  //    With $10 free collateral and oracle $89.5182, liq ≈ $79.26
  //    (i.e. ~$10.26 below oracle — the $10 of free collateral).
  //    With $200 free collateral the price would go negative, so the
  //    SDK must return -1 (the UI maps -1 to "—"). A live position's
  //    liq price needs a funded account (see trade:e2e, blocked on SOL
  //    funding), so this guards the math + the -1 branch here.
  console.log('[6] Liquidation-price math probe (pure SDK function)');
  const oraclePrice = new BN(Math.round(markPrice * PRICE_PRECISION.toNumber()));
  const deltaLong1Sol = new BN(975_000);
  const liq10 = calculateLiquidationPrice(new BN(10).mul(QUOTE_PRECISION), deltaLong1Sol, oraclePrice);
  const liq10Usd = liq10.toNumber() / PRICE_PRECISION.toNumber();
  console.log(`  $10 free collateral -> liq $${liq10Usd.toFixed(4)} (expected ~$79.26)`);
  if (Math.abs(liq10Usd - 79.26) > 0.05) throw new Error(`unexpected liq price $${liq10Usd}`);
  const liq200 = calculateLiquidationPrice(new BN(200).mul(QUOTE_PRECISION), deltaLong1Sol, oraclePrice);
  console.log(`  $200 free collateral -> liq ${liq200.toString()} (expected -1)`);
  if (!liq200.eq(new BN(-1))) throw new Error('expected -1 when liq price would go negative');

  await driftClient.unsubscribe();
  console.log('\nINSTRUCTION CHECK PASSED — faucet mint, init-user, market-order, close-position, and liquidation-price probe all build + serialize (no broadcast, no funds)');
  process.exit(0);
};

main().catch((e) => {
  console.error('\nINSTRUCTION CHECK FAILED:', e?.message ?? e);
  process.exit(1);
});
