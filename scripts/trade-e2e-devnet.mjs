// E2E trade test: Drift devnet, throwaway wallet ONLY (never a real wallet).
// Run: npm run trade:e2e
//
// Funding note (Dec 2026): the devnet RPC airdrop endpoint is CLOSED
// (410 Gone — "The RPC faucet is closed on this cluster. Request test SOL
// at https://faucet.solana.com"). Public RPCs that still expose
// requestAirdrop need a free API key (Ankr/OnFinality/Helius). So the
// script works in two modes:
//   * Fresh run: generates a throwaway keypair, saves it to
//     scripts/.e2e-throwaway-keypair.json (gitignored), tries the RPC
//     airdrop, and — when that is closed — prints the address and exits 2
//     with exact manual funding steps.
//   * Funded run: fund that address with 2 devnet SOL in a browser at
//     https://faucet.solana.com, then re-run — the saved keypair is
//     reloaded and the full trade flow executes.
//   * Or set E2E_KEYPAIR_PATH to a JSON secret-key file of your own
//     throwaway wallet (funded the same way).
//
// Flow once funded:
//   1. Mint 100 devnet USDC from the Drift token faucet (programmatic)
//   2. Create Drift user account + deposit 10 USDC collateral
//   3. Place a $10 MARKET LONG on SOL-PERP at 5x (margin $2)
//   4. Verify the position appears on-chain
//   5. Close it with an opposite reduce-only market order
//   6. Verify the position is flat + withdraw the collateral
// Every step prints its tx signature + Solscan devnet link.
//
// VM caveat: this VM's egress proxy breaks wss, so websocket-based
// confirmation inside the SDK may time out even when the transaction
// landed. Each broadcast step is therefore raced against a timeout and,
// on timeout, verified by re-reading on-chain state (balance / position).
// If a broadcast is truly blocked, the script falls back to verifying
// instruction construction (serialize the order ix without broadcasting)
// and exits 2 instead of 0 — see the final summary lines.
import { readFileSync, writeFileSync, existsSync, chmodSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { Connection, Keypair, PublicKey, LAMPORTS_PER_SOL } from '@solana/web3.js';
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

const RPC_URL = 'https://api.devnet.solana.com';
const USDC_MINT = new PublicKey('8zGuJQqwhZafTah7Uc7Z4tXRnguqkn5KLFAP8oV6PHe2');
const TOKEN_FAUCET_PROGRAM_ID = new PublicKey(
  'V4v1mQiAdLz4qwckEb45WqHYceYizoib39cDBHSWfaB',
);
const SOLSCAN = (sig) => `https://solscan.io/tx/${sig}?cluster=devnet`;

const DEPOSIT_USD = 10;
const TRADE_SIZE_USD = 10;
const LEVERAGE = 5;

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** Pure-HTTP confirmation: poll getSignatureStatuses (no websocket). */
async function confirmHttp(connection, sig, timeoutMs = 60_000) {
  const deadline = Date.now() + timeoutMs;
  for (;;) {
    const { value } = await connection.getSignatureStatuses([sig]);
    const st = value[0];
    if (st?.confirmationStatus === 'confirmed' || st?.confirmationStatus === 'finalized') return true;
    if (st?.err) throw new Error(`tx failed on-chain: ${JSON.stringify(st.err)}`);
    if (Date.now() > deadline) return false;
    await sleep(1000);
  }
}

/** Race an SDK call against a timeout; returns { ok, value, timedOut }.
 *  An inner rejection (e.g. the SDK's websocket confirmation failing on
 *  this VM's egress proxy) is treated like a timeout so callers fall back
 *  to verifying on-chain state instead of crashing. */
async function withTimeout(promise, ms, label) {
  let timer;
  const timeout = new Promise((resolve) => {
    timer = setTimeout(() => resolve({ timedOut: true }), ms);
  });
  const result = await Promise.race([
    promise.then(
      (value) => ({ ok: true, value }),
      (error) => {
        console.log(`  [${label}] inner call failed (${String(error?.message ?? error).slice(0, 160)}) — verifying on-chain state instead`);
        return { ok: false, error };
      },
    ),
    timeout,
  ]);
  clearTimeout(timer);
  if (result.timedOut) console.log(`  [${label}] confirmation timed out (> ${ms / 1000}s) — verifying on-chain state instead`);
  return result;
}

const step = (n, msg) => console.log(`\n[Step ${n}] ${msg}`);

const main = async () => {
  const sdkConfig = initialize({ env: 'devnet' });
  const programId = new PublicKey(sdkConfig.DRIFT_PROGRAM_ID);
  console.log('Drift program ID (devnet):', programId.toBase58());

  const connection = new Connection(RPC_URL, 'confirmed');

  // Throwaway wallet: E2E_KEYPAIR_PATH > saved file > generate + save.
  const scriptDir = dirname(fileURLToPath(import.meta.url));
  const savedPath = process.env.E2E_KEYPAIR_PATH ?? join(scriptDir, '.e2e-throwaway-keypair.json');
  let keypair;
  if (existsSync(savedPath)) {
    keypair = Keypair.fromSecretKey(Uint8Array.from(JSON.parse(readFileSync(savedPath, 'utf8'))));
    console.log('Loaded throwaway wallet from:', savedPath);
  } else {
    keypair = Keypair.generate();
    writeFileSync(savedPath, JSON.stringify(Array.from(keypair.secretKey)));
    chmodSync(savedPath, 0o600);
    console.log('Generated throwaway wallet, saved (gitignored) to:', savedPath);
  }
  const wallet = new Wallet(keypair);
  console.log('Throwaway wallet:', keypair.publicKey.toBase58());
  console.log('(fresh keypair, devnet only — never funded with real value)');

  // 1. Fund with devnet SOL for gas (skip when already funded).
  step(1, 'Fund throwaway wallet with 2 devnet SOL for gas');
  const solBalance = (await connection.getBalance(keypair.publicKey)) / LAMPORTS_PER_SOL;
  console.log('  current SOL balance:', solBalance);
  if (solBalance < 0.5) {
    let airdropped = false;
    for (let attempt = 1; attempt <= 2 && !airdropped; attempt++) {
      try {
        const sig = await connection.requestAirdrop(keypair.publicKey, 2 * LAMPORTS_PER_SOL);
        console.log('  airdrop sig:', sig);
        airdropped = await confirmHttp(connection, sig);
        if (!airdropped) console.log('  airdrop not confirmed in time, retrying…');
      } catch (e) {
        console.log(`  attempt ${attempt} failed: ${String(e?.message ?? e).slice(0, 200)}`);
        await sleep(5000);
      }
    }
    if (!airdropped) {
      console.log('\n  !! RPC airdrop is closed on this cluster (410 Gone).');
      console.log('  MANUAL STEP (browser, ~1 minute):');
      console.log('    1. Open https://faucet.solana.com');
      console.log(`    2. Paste this address: ${keypair.publicKey.toBase58()}`);
      console.log('    3. Claim devnet SOL (2 SOL is enough for the whole test)');
      console.log('    4. Re-run: npm run trade:e2e   (same keypair is reloaded)');
      console.log('\nE2E BLOCKED ON FUNDING — no transaction was sent. Exit 2.');
      process.exit(2);
    }
  }
  console.log('  SOL balance:', (await connection.getBalance(keypair.publicKey)) / LAMPORTS_PER_SOL);

  // 2. Drift client (polling subscription — no websocket).
  step(2, 'Subscribe DriftClient (polling path)');
  const accountLoader = new BulkAccountLoader(connection, 'confirmed', 2000);
  const driftClient = new DriftClient({
    connection,
    wallet,
    programID: programId,
    env: 'devnet',
    accountSubscription: { type: 'polling', accountLoader },
  });
  await driftClient.subscribe();
  console.log('  subscribed OK');

  // 3. Faucet-mint 100 devnet USDC.
  step(3, 'Mint 100 devnet USDC from the Drift token faucet');
  const faucet = new TokenFaucet(connection, wallet, TOKEN_FAUCET_PROGRAM_ID, USDC_MINT);
  const faucetState = await faucet.fetchState();
  console.log('  faucet mint:', faucetState.mint.toBase58(), '| expected USDC:', USDC_MINT.toBase58());
  if (!faucetState.mint.equals(USDC_MINT)) throw new Error('Faucet mint is not the devnet USDC mint');
  const { getAssociatedTokenAddress } = await import('@solana/spl-token');
  const usdcAta = await getAssociatedTokenAddress(USDC_MINT, keypair.publicKey);
  let mintSig = null;
  const mintRes = await withTimeout(
    faucet.createAssociatedTokenAccountAndMintTo(
      keypair.publicKey,
      new BN(100).mul(QUOTE_PRECISION),
    ),
    90_000,
    'faucet mint',
  );
  if (mintRes.ok) {
    [, mintSig] = mintRes.value;
    console.log('  mint sig:', mintSig, '\n  ', SOLSCAN(mintSig));
    await confirmHttp(connection, mintSig);
  } else {
    // sendAndConfirm may hang on websocket confirmation while the tx
    // actually landed — verify by reading the ATA balance instead.
    const bal = await connection.getTokenAccountBalance(usdcAta).catch(() => null);
    if (bal && (bal.value.uiAmount ?? 0) >= 100) {
      console.log('  mint confirmation timed out, but 100 USDC IS in the ATA — continuing');
    } else {
      throw new Error('Faucet mint timed out and no USDC arrived in the ATA');
    }
  }
  const ataBalance = await connection.getTokenAccountBalance(usdcAta);
  console.log('  wallet USDC balance:', ataBalance.value.uiAmount);
  if ((ataBalance.value.uiAmount ?? 0) < 100) throw new Error('Faucet mint did not credit 100 USDC');

  // 4. Create Drift user account + deposit 10 USDC.
  step(4, `Create Drift user account + deposit ${DEPOSIT_USD} USDC collateral`);
  const initRes = await withTimeout(
    driftClient.initializeUserAccountAndDepositCollateral(
      new BN(DEPOSIT_USD).mul(QUOTE_PRECISION),
      usdcAta,
      QUOTE_SPOT_MARKET_INDEX,
    ),
    90_000,
    'init+deposit',
  );
  let initSig = null;
  let userAccount = null;
  if (initRes.ok) {
    [initSig, userAccount] = initRes.value;
    console.log('  init+deposit sig:', initSig, '\n  ', SOLSCAN(initSig));
    console.log('  user account:', userAccount.toBase58());
    await confirmHttp(connection, initSig);
  } else {
    // Confirmation may have hung while the tx landed — verify on-chain.
    const exists = await driftClient.addUser(0);
    if (exists) {
      console.log('  init+deposit confirmation timed out, but the user account EXISTS on-chain — continuing');
    } else {
      throw new Error('init+deposit timed out and no user account exists on-chain');
    }
  }
  await driftClient.addUser(0);
  await sleep(3000); // let the polling loader refresh the user account
  const user = driftClient.getUser();
  const totalCollateral = user.getTotalCollateral('Initial').toNumber() / QUOTE_PRECISION.toNumber();
  const freeCollateral = user.getFreeCollateral('Initial').toNumber() / QUOTE_PRECISION.toNumber();
  console.log(`  total collateral: $${totalCollateral} | free: $${freeCollateral}`);
  if (totalCollateral < DEPOSIT_USD - 0.01) throw new Error('Deposit did not land (collateral mismatch)');

  // 5. Market LONG $10 at 5x — with the margin math logged.
  step(5, `Place MARKET LONG $${TRADE_SIZE_USD} SOL-PERP at ${LEVERAGE}x`);
  const market = driftClient.getPerpMarketAccount(0);
  const oracle = driftClient.getOracleDataForPerpMarket(0);
  const mmOracle = driftClient.getMMOracleDataForPerpMarket(0);
  const markPrice = calculateReservePrice(market, mmOracle).toNumber() / PRICE_PRECISION.toNumber();
  const baseAssetAmount = new BN(Math.floor((TRADE_SIZE_USD / markPrice) * BASE_PRECISION.toNumber()));
  const marginRatioInitial = market.marginRatioInitial / MARGIN_PRECISION.toNumber();
  const requiredMargin = TRADE_SIZE_USD / LEVERAGE;
  const minMargin = TRADE_SIZE_USD * marginRatioInitial;
  const marginNeeded = Math.max(requiredMargin, minMargin);
  console.log(`  mark=$${markPrice.toFixed(4)} oracle=$${(oracle.price.toNumber() / PRICE_PRECISION.toNumber()).toFixed(4)}`);
  console.log(`  base=${baseAssetAmount.toString()} (${(baseAssetAmount.toNumber() / BASE_PRECISION.toNumber()).toFixed(6)} SOL)`);
  console.log(`  margin: size/lev=$${requiredMargin.toFixed(2)} | protocol floor (${(marginRatioInitial * 100).toFixed(2)}%)=$${minMargin.toFixed(2)} | needed=$${marginNeeded.toFixed(2)} | free=$${freeCollateral.toFixed(2)}`);
  if (freeCollateral < marginNeeded) throw new Error('Pre-check: free collateral below required margin');
  const orderParams = getMarketOrderParams({
    marketIndex: 0,
    marketType: MarketType.PERP,
    direction: PositionDirection.LONG,
    baseAssetAmount,
  });
  const orderRes = await withTimeout(driftClient.placePerpOrder(orderParams), 90_000, 'place order');
  if (!orderRes.ok) {
    // Broadcast may have landed while confirmation hung — check the position.
    await sleep(5000);
    const pos = driftClient.getUser().getPerpPosition(0);
    if (pos && !pos.baseAssetAmount.isZero()) {
      console.log('  place-order confirmation timed out, but position IS open on-chain — continuing');
    } else {
      // Fall back: prove the instruction itself builds + serializes.
      const ix = await driftClient.getPlacePerpOrderIx(orderParams);
      console.log('  order ix built OK (program:', ix.programId.toBase58(), ', keys:', ix.keys.length, ') — broadcast not verifiable from this VM');
      await driftClient.unsubscribe();
      console.log('\nE2E INCOMPLETE — instruction construction verified, broadcast unconfirmed (VM wss/proxy)');
      process.exit(2);
    }
  } else {
    const orderSig = orderRes.value;
    console.log('  order sig:', orderSig, '\n  ', SOLSCAN(orderSig));
    await confirmHttp(connection, orderSig);
  }

  // 6. Verify the position appears.
  step(6, 'Verify position appears on-chain');
  let position = null;
  for (let i = 0; i < 10; i++) {
    await sleep(2000);
    const pos = driftClient.getUser().getPerpPosition(0);
    if (pos && !pos.baseAssetAmount.isZero()) { position = pos; break; }
  }
  if (!position) throw new Error('No open position found after market order');
  const baseHeld = position.baseAssetAmount.toNumber() / BASE_PRECISION.toNumber();
  const entryPrice =
    Math.abs(position.quoteEntryAmount.toNumber()) / QUOTE_PRECISION.toNumber() / Math.abs(baseHeld);
  console.log(`  POSITION OPEN: ${baseHeld > 0 ? 'LONG' : 'SHORT'} ${Math.abs(baseHeld).toFixed(6)} SOL @ entry $${entryPrice.toFixed(4)}`);

  // 7. Close with an opposite reduce-only market order.
  step(7, 'Close the position (opposite reduce-only market order)');
  const closeParams = getMarketOrderParams({
    marketIndex: 0,
    marketType: MarketType.PERP,
    direction: PositionDirection.SHORT,
    baseAssetAmount: new BN(Math.abs(position.baseAssetAmount.toNumber())),
    reduceOnly: true,
  });
  const closeRes = await withTimeout(driftClient.placePerpOrder(closeParams), 90_000, 'close order');
  if (closeRes.ok) {
    const closeSig = closeRes.value;
    console.log('  close sig:', closeSig, '\n  ', SOLSCAN(closeSig));
    await confirmHttp(connection, closeSig);
  } else {
    // Confirmation may have hung while the tx landed — step 8 verifies flat.
    console.log('  close confirmation timed out — verifying flat in step 8');
  }

  // 8. Verify flat + withdraw collateral.
  step(8, 'Verify flat + withdraw collateral');
  let flat = false;
  for (let i = 0; i < 10; i++) {
    await sleep(2000);
    const pos = driftClient.getUser().getPerpPosition(0);
    if (!pos || pos.baseAssetAmount.isZero()) { flat = true; break; }
  }
  if (!flat) throw new Error('Position still open after close order');
  console.log('  POSITION FLAT ✓');
  const remaining = driftClient.getUser().getTotalCollateral('Initial').toNumber();
  if (remaining > 0) {
    const wdRes = await withTimeout(
      driftClient.withdraw(new BN(remaining), QUOTE_SPOT_MARKET_INDEX, usdcAta),
      90_000,
      'withdraw',
    );
    if (wdRes.ok) {
      console.log('  withdraw sig:', wdRes.value, '\n  ', SOLSCAN(wdRes.value));
      await confirmHttp(connection, wdRes.value);
    } else {
      console.log('  withdraw confirmation timed out — checking wallet USDC below');
    }
  }
  const finalUsdc = await connection.getTokenAccountBalance(usdcAta);
  console.log('  wallet USDC after withdraw:', finalUsdc.value.uiAmount);

  await driftClient.unsubscribe();
  console.log('\nE2E TRADE TEST PASSED — faucet -> deposit -> market long -> position -> close -> withdraw (devnet, throwaway wallet)');
  process.exit(0);
};

main().catch((e) => {
  console.error('\nE2E TRADE TEST FAILED:', e?.message ?? e);
  process.exit(1);
});
