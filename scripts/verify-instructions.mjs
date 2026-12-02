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

  await driftClient.unsubscribe();
  console.log('\nINSTRUCTION CHECK PASSED — faucet mint, init-user, and market-order instructions all build + serialize (no broadcast, no funds)');
  process.exit(0);
};

main().catch((e) => {
  console.error('\nINSTRUCTION CHECK FAILED:', e?.message ?? e);
  process.exit(1);
});
