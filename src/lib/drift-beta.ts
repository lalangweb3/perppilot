// PerpPilot — Drift BETA program (devnet) integration, manual instructions.
//
// Why manual: the live Drift devnet deployment is the BETA program
// vELoC1audYbSYVRXn1vPaV8Axoa9oU6BYmNGZZBDZ1P, which is NEWER than any
// published SDK (newest 2.163.0-beta.13 cannot decode its PerpMarket
// accounts, and the old stable 2.156.0 targets the legacy program
// dRiftyHA39 whose deposits fail on-chain with SpotMarketNotFound).
// Every account address + instruction layout below is verified against
// successful on-chain txs on the beta program (Dec 8 2026):
//   - Faucet MintToUser + Deposit:
//     3jWnP24SGhBVXzpuAMMKh7Pe5DHBwSYZbaJu8v1iUmb4WQZxsTAD3GExpvtjCp8vo6E3oZZTXD4fxcYVKf5SAo7w
//   - Deposit:
//     46BzLW9PdRxHQGeLyd8TiiRB7iXs3NZ6SUBFsTGoCwVc9Tit8RJQJ9McjtQguQfAo7Ej7DwEjv3LrvoDLVeLoWE8
//   - PlaceAndTakePerpOrder:
//     MLnPnwEC1iFJqdf1kiyW3sHRsFN3VMkJnThoRUA95x6M9BQkAMq7fGe4BZgHx4V58K6Z97VUQVvNoT1asgzUCV1
//   - E2E (faucet -> init -> deposit -> long -> close) with the throwaway
//     wallet Hi2DMEAS3We6DtjxUhzav5vFJM9hRDuNENWD7295qjwL, Dec 8 2026:
//     scripts/trade-e2e-beta-devnet.mjs
//
// Collateral is dUSDT (the beta program's quote asset), NOT USDC.
// The faucet program V4v1mQiA mints dUSDT (mint GqmEqYsy8E...).
//
// Known devnet limitation (Drift infrastructure, NOT a PerpPilot bug):
// the beta program's PythLazer oracle is STALE on devnet (posted slot
// ~100k slots behind chain), so the AMM refuses all fills
// ("oracle not valid for low risk fills" / "no fulfillment methods
// found"). Orders open (auction starts) and txs confirm, but positions
// do not fill until Drift refreshes the devnet oracle feed. The same
// staleness hits the active trader on the beta program (their
// PlaceAndTake tx shows the identical logs). Positions/PnL therefore
// read 0 until a fill lands.
//
// Only SOL-PERP (market 0) is wired — it is the only perp market whose
// oracle + accounts are verified on the beta program. BTC/ETH-PERP
// throw a clear error (see fetchMarketQuote).
//
// Devnet ONLY — no mainnet, no real funds.
import { Connection, Keypair, PublicKey, SystemProgram, Transaction, TransactionInstruction } from '@solana/web3.js';
import type { IWallet } from '@drift-labs/sdk';
import { MARKETS, RPC_URL } from './config';

// ---------------------------------------------------------------------------
// Verified beta-program constants (see header)
// ---------------------------------------------------------------------------

export const BETA_PROGRAM_ID = new PublicKey('vELoC1audYbSYVRXn1vPaV8Axoa9oU6BYmNGZZBDZ1P');
const STATE = new PublicKey('2etx5NvPNxeMZ7EfHE6GjJfW2imRYEUANehNS1WB4CVW');
const PERP_MARKET_0 = new PublicKey('FDejXbUrSy6zayBCL5xuk2SXLHZgr8ppfFTLcHbyJorY');
const PERP_ORACLE = new PublicKey('2k3UHX6ehRFzx5fTVvbL6FwXhMjkucjJDL9MuVKLo8TV');
const SPOT_MARKET_0 = new PublicKey('2QpHj5vzgCdWaGM2KSoGtYJWeSkx24cMyzUDHDrucvRc');
const SPOT_ORACLE = new PublicKey('Dai8hT1YRBBm5rBSJUSKcdR11psM55LVAkshbypfC4k4');
const SPOT_VAULT = new PublicKey('G9NKtiafHiCTArgVouXx6XS7Jb3DqigrT6S6BgSDLrvz');
const DUSDT_MINT = new PublicKey('GqmEqYsy8EyvofDpmtFxK8zhYrgWgNokAtYoduQdL7v6');
const FAUCET_PROGRAM = new PublicKey('V4v1mQiAdLz4qwckEb45WqHYceYizoib39cDBHSWfaB');
const FAUCET_STATE = new PublicKey('467z7AR8tPKQcUD17hgmU3DFt8NUWrUi7ZEVs461wdEf');
const FAUCET_MINT_AUTH = new PublicKey('DNcMAPH3Fh65u8Yt3xzNequm8HM6BQasYsxJUSWXGMb2');
const TOKEN_PROGRAM = new PublicKey('TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA');
const ATA_PROGRAM = new PublicKey('ATokenGPvbdGVxr1b2hvZbsiqW5xWH25efTNsLJA8knL');
const RENT = new PublicKey('SysvarRent111111111111111111111111111111111');
// Drift signer = owner of the spot market 0 vault (verified on-chain +
// in the successful withdraw tx 3NDceWXRzJBP...). NOTE: the deployed beta
// program's driftSigner PDA differs from the SDK's ['drift_signer']
// derivation (which yields 4LFc5tcKjdqARYsFNwwt3mjCHEnE83HQkoosb92kWUc9);
// the vault owner is the ground truth.
const DRIFT_SIGNER = new PublicKey('FchXiT9JgMDis6CFLjz9uG5mQYkmDtHqiWtBPEYUabaK');

// Instruction discriminators (sha256("global:<name>")[0..8], verified vs txs)
const DISC = {
  mintToUser: Buffer.from('4bc22c4d0a41e855', 'hex'),
  initUserStats: Buffer.from('fef34862fb82a8d5', 'hex'),
  initUser: Buffer.from('6f11b9fa3c7a26fe', 'hex'),
  deposit: Buffer.from('f223c68952e1f2b6', 'hex'),
  withdraw: Buffer.from('b712469c946da122', 'hex'),
  placeAndTake: Buffer.from('d53301bb6cdce6e0', 'hex'),
};

// Precisions
const BASE_PRECISION = 1_000_000_000; // 1 SOL = 1e9 base units
const QUOTE_PRECISION = 1_000_000; // 1 dUSDT = 1e6 quote units (6 decimals)
// Spot scaled-balance conversion (verified vs on-chain deposit):
// tokenAmount(base units) = scaledBalance * cumulativeDepositInterest / 1e13
const SPOT_SCALE_DIVISOR = 10n ** 13n;

export const MAX_LEVERAGE = 20;
export const DEFAULT_FUND_AMOUNT_USD = 100;
export const DRIFT_APP_URL = 'https://app.drift.trade';
export const DUSDT_MINT_ADDRESS = DUSDT_MINT;
/** Back-compat alias — the UI calls the collateral "USDC"; on the beta program it is dUSDT. */
export const USDC_MINT = DUSDT_MINT;
export const TOKEN_FAUCET_PROGRAM_ID = FAUCET_PROGRAM;

export function solscanTxUrl(signature: string): string {
  return `https://solscan.io/tx/${signature}?cluster=devnet`;
}

export interface PerpPosition {
  market: string;
  marketIndex: number;
  direction: 'long' | 'short';
  baseAmount: number;
  entryPrice: number;
  markPrice: number;
  unrealizedPnl: number;
  liquidationPrice: number | null;
}

export interface MarketQuote {
  symbol: string;
  markPrice: number;
  oraclePrice: number;
  fundingRate: number;
  openInterest: number | null;
  change24h: number | null;
}

export interface AccountSummary {
  hasAccount: boolean;
  totalCollateralUsd: number;
  freeCollateralUsd: number;
}

export interface PlacedOrder {
  signature: string;
  symbol: string;
  direction: 'long' | 'short';
  baseAmount: number;
  markPrice: number;
  requiredMarginUsd: number;
  minMarginUsd: number;
  effectiveLeverage: number;
}

export interface ClosedPosition {
  signature: string;
  symbol: string;
  direction: 'long' | 'short';
  baseAmount: number;
  markPrice: number;
  realizedPnlUsd: number;
}

export interface SessionOrderRecord {
  id: string;
  time: Date;
  symbol: string;
  direction: 'long' | 'short';
  action: 'open' | 'close';
  baseAmount: number;
  price: number;
  signature: string;
  realizedPnlUsd: number | null;
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

const u16 = (n: number): Buffer => { const b = Buffer.alloc(2); b.writeUInt16LE(n); return b; };
const u64 = (n: number | bigint): Buffer => { const b = Buffer.alloc(8); b.writeBigUInt64LE(BigInt(n)); return b; };
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

function getConnection(): Connection {
  return new Connection(RPC_URL, 'confirmed');
}

function marketIndexFor(symbol: string): number {
  const entry = MARKETS.find((m) => m.symbol === symbol);
  if (!entry) throw new Error(`Unknown market: ${symbol}`);
  return entry.marketIndex;
}

function deriveUserPDAs(owner: PublicKey): { userStats: PublicKey; user: PublicKey; ata: PublicKey } {
  const [userStats] = PublicKey.findProgramAddressSync(
    [Buffer.from('user_stats'), owner.toBuffer()],
    BETA_PROGRAM_ID,
  );
  const [user] = PublicKey.findProgramAddressSync(
    [Buffer.from('user'), owner.toBuffer(), u16(0)],
    BETA_PROGRAM_ID,
  );
  const [ata] = PublicKey.findProgramAddressSync(
    [owner.toBuffer(), TOKEN_PROGRAM.toBuffer(), DUSDT_MINT.toBuffer()],
    ATA_PROGRAM,
  );
  return { userStats, user, ata };
}

/**
 * Sign (via the connected wallet adapter, or a Keypair in scripts/tests)
 * and send a transaction, then poll over plain HTTP until confirmed.
 * HTTP polling is deliberate: the devnet wss endpoint is broken from
 * this VM (and flaky for some users), and sendAndConfirmTransaction
 * hangs on the websocket.
 */
async function sendTx(
  connection: Connection,
  wallet: IWallet | Keypair,
  ixs: TransactionInstruction[],
  label: string,
): Promise<string> {
  const owner = wallet.publicKey;
  const tx = new Transaction().add(...ixs);
  tx.feePayer = owner;
  tx.recentBlockhash = (await connection.getLatestBlockhash('confirmed')).blockhash;
  // Preflight simulation catches bad instruction data before spending SOL.
  // No signers passed: simulation does not verify signatures, and the
  // adapter wallet cannot sign at this stage (it signs via signTransaction
  // below). The program's isSigner checks read the ix account metas.
  const sim = await connection.simulateTransaction(tx);
  if (sim.value.err) {
    throw new Error(`${label} simulation failed: ${JSON.stringify(sim.value.err)}`);
  }
  // The adapter wallet's signTransaction expects the SDK's nested
  // web3.js Transaction type; the runtime classes interoperate (same
  // web3.js Transaction shape), so cast at this boundary only.
  let signed: Transaction;
  if (typeof (wallet as IWallet).signTransaction === 'function') {
    signed = (await (wallet as IWallet).signTransaction(tx as never)) as unknown as Transaction;
  } else {
    tx.sign(wallet as Keypair);
    signed = tx;
  }
  const sig = await connection.sendRawTransaction(signed.serialize(), {
    skipPreflight: false,
    preflightCommitment: 'confirmed',
  });
  const deadline = Date.now() + 90_000;
  for (;;) {
    const st = await connection.getSignatureStatus(sig, { searchTransactionHistory: true });
    const s = st?.value;
    if (s && (s.confirmationStatus === 'confirmed' || s.confirmationStatus === 'finalized')) {
      if (s.err) throw new Error(`${label} failed on-chain: ${JSON.stringify(s.err)}`);
      return sig;
    }
    if (Date.now() > deadline) throw new Error(`${label} confirmation timeout: ${sig}`);
    await sleep(2000);
  }
}

function requireWallet(adapterWallet?: IWallet | null): IWallet {
  if (!adapterWallet) throw new Error('Connect a wallet first.');
  return adapterWallet;
}

/** Map a raw error to a message a user can act on. */
export function friendlyTradeError(error: unknown): string {
  const msg = error instanceof Error ? error.message : String(error);
  const lower = msg.toLowerCase();
  if (lower.includes('no position in market') || lower.includes('no position')) {
    return 'That position is already closed (or was never opened). Refresh the positions table to see the current state.';
  }
  if (lower.includes('insufficient funds for rent') || lower.includes('insufficient lamports') || lower.includes('insufficient funds')) {
    return 'Not enough SOL for gas/fees. Get free devnet SOL at faucet.solana.com, then retry.';
  }
  if (lower.includes('no user for user id') || lower.includes('account does not exist')) {
    return 'No Drift user account yet. Use "Fund account" (faucet + deposit) first — it creates your Drift account.';
  }
  if (lower.includes('insufficient collateral') || lower.includes('insufficient margin') || lower.includes('margin requirement') || lower.includes('not enough collateral')) {
    return 'Not enough free collateral in your Drift account. Deposit more devnet dUSDT, or reduce size / leverage.';
  }
  if (lower.includes('insufficient') && lower.includes('token')) {
    return 'Not enough devnet dUSDT in your wallet. Claim free devnet dUSDT from the faucet first, then deposit.';
  }
  if (lower.includes('blockhash not found') || lower.includes('block height exceeded')) {
    return 'Transaction expired before confirmation (slow devnet RPC). Please retry.';
  }
  if (lower.includes('user rejected') || lower.includes('user declined')) {
    return 'Transaction rejected in your wallet. Nothing was sent.';
  }
  if (lower.includes('stale') || lower.includes('oracle not valid') || lower.includes('no fulfillment')) {
    return "Drift's devnet price oracle is stale right now, so the AMM cannot fill orders. Your order was placed and is open — it will fill once Drift refreshes the devnet oracle feed. This is a Drift devnet issue, not a PerpPilot bug.";
  }
  return msg;
}

// ---------------------------------------------------------------------------
// Oracle price (PythLazerOracle, 48 bytes: disc 8 + price i64 + publish_time
// u64 + posted_slot u64 + exponent i32 + padding 4 + conf u64).
// price_usd = price * 10^exponent. Verified: price 5977607200, exp -8 -> $59.776.
// ---------------------------------------------------------------------------

export async function fetchBetaOraclePrice(): Promise<number> {
  const connection = getConnection();
  const info = await connection.getAccountInfo(PERP_ORACLE, 'confirmed');
  if (!info) throw new Error('Beta perp oracle account not found on devnet');
  const data = Buffer.from(info.data);
  const price = data.readBigInt64LE(8);
  const exponent = data.readInt32LE(32);
  return Number(price) * 10 ** exponent;
}

/** Live quote for SOL-PERP from the beta program's oracle. */
export async function fetchMarketQuote(symbol: string): Promise<MarketQuote> {
  const marketIndex = marketIndexFor(symbol);
  if (marketIndex !== 0) {
    throw new Error(
      `${symbol} is not wired on the Drift beta program yet — only SOL-PERP (market 0) has a verified oracle. Switch to SOL-PERP.`,
    );
  }
  const oraclePrice = await fetchBetaOraclePrice();
  if (!Number.isFinite(oraclePrice) || oraclePrice <= 0) {
    throw new Error(`No live oracle price for ${symbol} — Drift devnet unreachable`);
  }
  return {
    symbol,
    // No AMM reserve price is derivable without decoding the beta
    // PerpMarket (no published SDK can). The oracle price is the mark
    // proxy — the auction start price in the verified order txs sits
    // within ~1% of it.
    markPrice: oraclePrice,
    oraclePrice,
    fundingRate: 0,
    openInterest: null,
    change24h: null,
  };
}

// ---------------------------------------------------------------------------
// User account parsing (manual Borsh, IDL offsets — the beta SDK's User
// coder decodes the same layout; field offsets verified vs the on-chain
// deposit: spot[0].cumulative_deposits == 10_000_000 after a 10 dUSDT
// deposit. User account is 4496 bytes on-chain; the IDL layout covers
// the first 4376, trailing bytes are ignored.)
//   spot_positions: absolute offset 104, 8 x 40 bytes
//     scaled_balance u64 @+0, market_index u16 @+32, balance_type u8 @+34
//     (0 = Deposit, 1 = Borrow), cumulative_deposits i64 @+24
//   perp_positions: absolute offset 424, 8 x 96 bytes
//     base_asset_amount i64 @+8, quote_entry_amount i64 @+32,
//     market_index u16 @+92, open_orders u8 @+94
// Spot market cumulativeDepositInterest: absolute offset 328, u128.
// tokenAmount(base units) = scaledBalance * cumDepositInterest / 1e13.
// ---------------------------------------------------------------------------

interface RawSpotPosition { marketIndex: number; scaledBalance: bigint; balanceType: number; cumulativeDeposits: bigint; }
interface RawPerpPosition { marketIndex: number; baseAssetAmount: bigint; quoteEntryAmount: bigint; openOrders: number; }

function parseUserAccount(data: Buffer): { spot: RawSpotPosition[]; perp: RawPerpPosition[] } {
  const spot: RawSpotPosition[] = [];
  for (let i = 0; i < 8; i++) {
    const o = 104 + i * 40;
    spot.push({
      marketIndex: data.readUInt16LE(o + 32),
      scaledBalance: data.readBigUInt64LE(o),
      balanceType: data.readUInt8(o + 34),
      cumulativeDeposits: data.readBigInt64LE(o + 24),
    });
  }
  const perp: RawPerpPosition[] = [];
  for (let i = 0; i < 8; i++) {
    const o = 424 + i * 96;
    perp.push({
      marketIndex: data.readUInt16LE(o + 92),
      baseAssetAmount: data.readBigInt64LE(o + 8),
      quoteEntryAmount: data.readBigInt64LE(o + 32),
      openOrders: data.readUInt8(o + 94),
    });
  }
  return { spot, perp };
}

async function fetchSpotCumulativeDepositInterest(connection: Connection): Promise<bigint> {
  const info = await connection.getAccountInfo(SPOT_MARKET_0, 'confirmed');
  if (!info) throw new Error('Beta spot market 0 not found on devnet');
  return Buffer.from(info.data).readBigUInt64LE(328 + 8) * 2n ** 64n + Buffer.from(info.data).readBigUInt64LE(328);
}

function scaledBalanceToUsd(scaledBalance: bigint, cumDepositInterest: bigint): number {
  // tokenAmount(base units) = scaled * interest / 1e13; USD = base / 1e6
  const tokenAmount = (scaledBalance * cumDepositInterest) / SPOT_SCALE_DIVISOR;
  return Number(tokenAmount) / QUOTE_PRECISION;
}

async function readUserPositions(connection: Connection, user: PublicKey): Promise<{ spot: RawSpotPosition[]; perp: RawPerpPosition[] } | null> {
  const info = await connection.getAccountInfo(user, 'confirmed');
  if (!info) return null;
  return parseUserAccount(Buffer.from(info.data));
}

// ---------------------------------------------------------------------------
// Trading — beta program (dUSDT collateral)
// ---------------------------------------------------------------------------

export async function ensureUserAccount(adapterWallet?: IWallet | null): Promise<string | null> {
  const wallet = requireWallet(adapterWallet);
  const connection = getConnection();
  const { userStats, user } = deriveUserPDAs(wallet.publicKey);
  const [usInfo, uInfo] = await Promise.all([
    connection.getAccountInfo(userStats, 'confirmed'),
    connection.getAccountInfo(user, 'confirmed'),
  ]);
  if (usInfo && uInfo) return null;
  const ixs: TransactionInstruction[] = [];
  if (!usInfo) {
    ixs.push(new TransactionInstruction({
      programId: BETA_PROGRAM_ID,
      keys: [
        { pubkey: userStats, isSigner: false, isWritable: true },
        { pubkey: STATE, isSigner: false, isWritable: true },
        { pubkey: wallet.publicKey, isSigner: true, isWritable: false },
        { pubkey: wallet.publicKey, isSigner: true, isWritable: true },
        { pubkey: RENT, isSigner: false, isWritable: false },
        { pubkey: SystemProgram.programId, isSigner: false, isWritable: false },
      ],
      data: DISC.initUserStats,
    }));
  }
  if (!uInfo) {
    const name = Buffer.alloc(32);
    Buffer.from('PerpPilot').copy(name);
    ixs.push(new TransactionInstruction({
      programId: BETA_PROGRAM_ID,
      keys: [
        { pubkey: user, isSigner: false, isWritable: true },
        { pubkey: userStats, isSigner: false, isWritable: true },
        { pubkey: STATE, isSigner: false, isWritable: true },
        { pubkey: wallet.publicKey, isSigner: true, isWritable: false },
        { pubkey: wallet.publicKey, isSigner: true, isWritable: true },
        { pubkey: RENT, isSigner: false, isWritable: false },
        { pubkey: SystemProgram.programId, isSigner: false, isWritable: false },
      ],
      data: Buffer.concat([DISC.initUser, u16(0), name]),
    }));
  }
  return sendTx(connection, wallet, ixs, 'initialize user account');
}

export async function hasDriftUserAccount(adapterWallet?: IWallet | null): Promise<boolean> {
  if (!adapterWallet) return false;
  const connection = getConnection();
  const { user } = deriveUserPDAs(adapterWallet.publicKey);
  return !!(await connection.getAccountInfo(user, 'confirmed'));
}

/** Associated dUSDT token account for an owner. */
export async function getUsdcTokenAccount(owner: PublicKey): Promise<PublicKey> {
  return deriveUserPDAs(owner).ata;
}

/**
 * Mint devnet dUSDT from the Drift faucet straight into the wallet's
 * associated token account (created automatically on first claim).
 */
export async function mintDevnetUsdc(
  amountUsd: number,
  adapterWallet?: IWallet | null,
): Promise<{ signature: string; tokenAccount: PublicKey }> {
  if (!Number.isFinite(amountUsd) || amountUsd <= 0) {
    throw new Error('Faucet amount must be greater than 0 dUSDT');
  }
  const wallet = requireWallet(adapterWallet);
  const connection = getConnection();
  const { ata } = deriveUserPDAs(wallet.publicKey);
  const ixs: TransactionInstruction[] = [];
  if (!(await connection.getAccountInfo(ata, 'confirmed'))) {
    ixs.push(new TransactionInstruction({
      programId: ATA_PROGRAM,
      keys: [
        { pubkey: wallet.publicKey, isSigner: true, isWritable: true },
        { pubkey: ata, isSigner: false, isWritable: true },
        { pubkey: wallet.publicKey, isSigner: false, isWritable: false },
        { pubkey: DUSDT_MINT, isSigner: false, isWritable: false },
        { pubkey: SystemProgram.programId, isSigner: false, isWritable: false },
        { pubkey: TOKEN_PROGRAM, isSigner: false, isWritable: false },
      ],
      data: Buffer.from([1]),
    }));
  }
  ixs.push(new TransactionInstruction({
    programId: FAUCET_PROGRAM,
    keys: [
      { pubkey: FAUCET_STATE, isSigner: false, isWritable: true },
      { pubkey: DUSDT_MINT, isSigner: false, isWritable: true },
      { pubkey: ata, isSigner: false, isWritable: true },
      { pubkey: FAUCET_MINT_AUTH, isSigner: false, isWritable: false },
      { pubkey: TOKEN_PROGRAM, isSigner: false, isWritable: false },
    ],
    data: Buffer.concat([DISC.mintToUser, u64(Math.round(amountUsd * QUOTE_PRECISION))]),
  }));
  const signature = await sendTx(connection, wallet, ixs, `faucet mint ${amountUsd} dUSDT`);
  return { signature, tokenAccount: ata };
}

/**
 * One-click funding: mint dUSDT from the faucet AND create the Drift
 * user account AND deposit the full amount. For a wallet that already
 * has a Drift account, mints then deposits instead.
 */
export async function fundAccountWithFaucet(
  amountUsd: number,
  adapterWallet?: IWallet | null,
): Promise<{ signatures: string[]; userAccount: PublicKey | null }> {
  if (!Number.isFinite(amountUsd) || amountUsd <= 0) {
    throw new Error('Fund amount must be greater than 0 dUSDT');
  }
  const wallet = requireWallet(adapterWallet);
  const hasAccount = await hasDriftUserAccount(wallet);
  if (!hasAccount) {
    const { signature: mintSig } = await mintDevnetUsdc(amountUsd, wallet);
    const initSig = await ensureUserAccount(wallet);
    const depositSig = await depositCollateral(amountUsd, wallet);
    const signatures = [mintSig, ...(initSig ? [initSig] : []), depositSig];
    const { user } = deriveUserPDAs(wallet.publicKey);
    return { signatures, userAccount: user };
  }
  const { signature: mintSig } = await mintDevnetUsdc(amountUsd, wallet);
  const depositSig = await depositCollateral(amountUsd, wallet);
  return { signatures: [mintSig, depositSig], userAccount: null };
}

/** Deposit devnet dUSDT from the wallet into Drift (spot market 0). */
export async function depositCollateral(
  amountUsd: number,
  adapterWallet?: IWallet | null,
): Promise<string> {
  if (!Number.isFinite(amountUsd) || amountUsd <= 0) {
    throw new Error('Deposit amount must be greater than 0 dUSDT');
  }
  const wallet = requireWallet(adapterWallet);
  const connection = getConnection();
  await ensureUserAccount(wallet);
  const { user, userStats, ata } = deriveUserPDAs(wallet.publicKey);
  if (!(await connection.getAccountInfo(ata, 'confirmed'))) {
    throw new Error(
      'No devnet dUSDT in your wallet yet. Claim free devnet dUSDT from the faucet first, then deposit.',
    );
  }
  const data = Buffer.concat([DISC.deposit, u16(0), u64(Math.round(amountUsd * QUOTE_PRECISION)), Buffer.from([0])]);
  return sendTx(connection, wallet, [new TransactionInstruction({
    programId: BETA_PROGRAM_ID,
    keys: [
      { pubkey: STATE, isSigner: false, isWritable: true },
      { pubkey: user, isSigner: false, isWritable: true },
      { pubkey: userStats, isSigner: false, isWritable: true },
      { pubkey: wallet.publicKey, isSigner: true, isWritable: false },
      { pubkey: SPOT_VAULT, isSigner: false, isWritable: true },
      { pubkey: ata, isSigner: false, isWritable: true },
      { pubkey: TOKEN_PROGRAM, isSigner: false, isWritable: false },
      { pubkey: SPOT_ORACLE, isSigner: false, isWritable: false },
      { pubkey: SPOT_MARKET_0, isSigner: false, isWritable: true },
    ],
    data,
  })], `deposit ${amountUsd} dUSDT`);
}

/** Withdraw devnet dUSDT from Drift back to the wallet. */
export async function withdrawCollateral(
  amountUsd: number,
  adapterWallet?: IWallet | null,
): Promise<string> {
  if (!Number.isFinite(amountUsd) || amountUsd <= 0) {
    throw new Error('Withdraw amount must be greater than 0 dUSDT');
  }
  const wallet = requireWallet(adapterWallet);
  const connection = getConnection();
  const hasAccount = await hasDriftUserAccount(wallet);
  if (!hasAccount) throw new Error('No Drift user account yet — nothing to withdraw.');
  const { user, userStats, ata } = deriveUserPDAs(wallet.publicKey);
  const data = Buffer.concat([DISC.withdraw, u16(0), u64(Math.round(amountUsd * QUOTE_PRECISION)), Buffer.from([1])]);
  return sendTx(connection, wallet, [new TransactionInstruction({
    programId: BETA_PROGRAM_ID,
    keys: [
      { pubkey: STATE, isSigner: false, isWritable: true },
      { pubkey: user, isSigner: false, isWritable: true },
      { pubkey: userStats, isSigner: false, isWritable: true },
      { pubkey: wallet.publicKey, isSigner: true, isWritable: false },
      { pubkey: SPOT_VAULT, isSigner: false, isWritable: true },
      { pubkey: DRIFT_SIGNER, isSigner: false, isWritable: false },
      { pubkey: ata, isSigner: false, isWritable: true },
      { pubkey: TOKEN_PROGRAM, isSigner: false, isWritable: false },
      { pubkey: SPOT_ORACLE, isSigner: false, isWritable: false },
      { pubkey: SPOT_MARKET_0, isSigner: false, isWritable: true },
    ],
    data,
  })], `withdraw ${amountUsd} dUSDT`);
}

/** Read-only account summary (no signing). */
export async function fetchAccountSummary(
  adapterWallet?: IWallet | null,
): Promise<AccountSummary> {
  if (!adapterWallet) return { hasAccount: false, totalCollateralUsd: 0, freeCollateralUsd: 0 };
  const connection = getConnection();
  const { user } = deriveUserPDAs(adapterWallet.publicKey);
  const parsed = await readUserPositions(connection, user);
  if (!parsed) return { hasAccount: false, totalCollateralUsd: 0, freeCollateralUsd: 0 };
  const cumInterest = await fetchSpotCumulativeDepositInterest(connection);
  let total = 0;
  for (const s of parsed.spot) {
    if (s.marketIndex === 0 && s.balanceType === 0) {
      total += scaledBalanceToUsd(s.scaledBalance, cumInterest);
    }
  }
  // Free collateral: total minus a 5% initial-margin allowance per open
  // position notional (the beta perp market's marginRatioInitial is not
  // decodable with any published SDK, so this is an approximation — the
  // on-chain program is the final arbiter and rejects under-margined
  // orders). With no open positions, free == total.
  const oraclePrice = await fetchBetaOraclePrice().catch(() => 0);
  let marginUsed = 0;
  for (const p of parsed.perp) {
    if (p.baseAssetAmount !== 0n) {
      const notional = (Number(p.baseAssetAmount < 0n ? -p.baseAssetAmount : p.baseAssetAmount) / BASE_PRECISION) * oraclePrice;
      marginUsed += notional * 0.05;
    }
  }
  return {
    hasAccount: true,
    totalCollateralUsd: total,
    freeCollateralUsd: Math.max(0, total - marginUsed),
  };
}

function buildPlaceAndTakeIx(
  owner: PublicKey,
  user: PublicKey,
  userStats: PublicKey,
  direction: 0 | 1,
  baseAssetAmount: bigint,
  reduceOnly: boolean,
): TransactionInstruction {
  // OrderParams (33 bytes, all options None) + success_condition None (1)
  // + 2 trailing zero bytes, exactly as in the verified on-chain tx.
  const b = Buffer.alloc(33);
  let o = 0;
  b.writeUInt8(0, o++); // orderType Market
  b.writeUInt8(1, o++); // marketType Perp
  b.writeUInt8(direction, o++); // 0 Long, 1 Short
  b.writeUInt8(0, o++); // userOrderId
  b.writeBigUInt64LE(baseAssetAmount, o); o += 8;
  b.writeBigUInt64LE(0n, o); o += 8; // price 0 (market)
  b.writeUInt16LE(0, o); o += 2; // marketIndex 0
  b.writeUInt8(reduceOnly ? 1 : 0, o++); // reduceOnly
  b.writeUInt8(0, o++); // postOnly None
  b.writeUInt8(0, o++); // bitFlags
  b.writeUInt8(0, o++); // maxTs None
  b.writeUInt8(0, o++); // triggerPrice None
  b.writeUInt8(0, o++); // triggerCondition
  b.writeUInt8(0, o++); // oraclePriceOffset None
  b.writeUInt8(0, o++); // auctionDuration None
  b.writeUInt8(0, o++); // auctionStartPrice None
  b.writeUInt8(0, o++); // auctionEndPrice None
  const data = Buffer.concat([DISC.placeAndTake, b, Buffer.from([0]), Buffer.from([0, 0])]);
  return new TransactionInstruction({
    programId: BETA_PROGRAM_ID,
    keys: [
      { pubkey: STATE, isSigner: false, isWritable: true },
      { pubkey: user, isSigner: false, isWritable: true },
      { pubkey: userStats, isSigner: false, isWritable: true },
      { pubkey: owner, isSigner: true, isWritable: false },
      { pubkey: PERP_ORACLE, isSigner: false, isWritable: false },
      { pubkey: SPOT_ORACLE, isSigner: false, isWritable: false },
      { pubkey: SPOT_MARKET_0, isSigner: false, isWritable: true },
      { pubkey: PERP_MARKET_0, isSigner: false, isWritable: true },
    ],
    data,
  });
}

/**
 * Place a MARKET perp order (long/short) at the live oracle price.
 * Size: baseAssetAmount = floor(sizeUsd / markPrice * 1e9).
 * Cross-margin: the slider commits margin = size / leverage, and the
 * protocol's initial-margin floor also applies; the pre-check below
 * surfaces the same numbers up front. The on-chain program is the
 * final arbiter.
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
  if (marketIndex !== 0) {
    throw new Error(`${symbol} is not wired on the Drift beta program yet — only SOL-PERP.`);
  }
  const wallet = requireWallet(args.adapterWallet);
  const connection = getConnection();
  const hasAccount = await hasDriftUserAccount(wallet);
  if (!hasAccount) {
    throw new Error('No Drift user account yet. Use "Fund account" (faucet + deposit) first — it creates your Drift account.');
  }
  const quote = await fetchMarketQuote(symbol);
  const markPrice = quote.markPrice;
  if (!Number.isFinite(markPrice) || markPrice <= 0) {
    throw new Error(`No live mark price for ${symbol} — Drift devnet unreachable`);
  }
  const baseAssetAmount = BigInt(Math.floor((sizeUsd / markPrice) * BASE_PRECISION));
  if (baseAssetAmount <= 0n) {
    throw new Error(`Size $${sizeUsd} is too small at $${markPrice} — increase the size`);
  }
  // Margin the slider commits + a 5% protocol initial-margin floor
  // approximation (see fetchAccountSummary — the beta market's real
  // marginRatioInitial is not decodable with any published SDK).
  const requiredMarginUsd = sizeUsd / leverage;
  const minMarginUsd = sizeUsd * 0.05;
  const marginNeededUsd = Math.max(requiredMarginUsd, minMarginUsd);
  const summary = await fetchAccountSummary(wallet);
  if (summary.freeCollateralUsd < marginNeededUsd) {
    throw new Error(
      `Insufficient collateral: this trade needs $${marginNeededUsd.toFixed(2)} free margin ` +
        `($${sizeUsd} at ${leverage}x, protocol floor $${minMarginUsd.toFixed(2)}), ` +
        `but your free collateral is $${summary.freeCollateralUsd.toFixed(2)}. ` +
        `Deposit more devnet dUSDT, or reduce size / leverage.`,
    );
  }
  const { user, userStats } = deriveUserPDAs(wallet.publicKey);
  const signature = await sendTx(
    connection,
    wallet,
    [buildPlaceAndTakeIx(wallet.publicKey, user, userStats, direction === 'long' ? 0 : 1, baseAssetAmount, false)],
    `${direction} ${Number(baseAssetAmount) / BASE_PRECISION} SOL market`,
  );
  return {
    signature,
    symbol,
    direction,
    baseAmount: Number(baseAssetAmount) / BASE_PRECISION,
    markPrice,
    requiredMarginUsd,
    minMarginUsd,
    effectiveLeverage: sizeUsd / marginNeededUsd,
  };
}

/** Read-only open positions for the connected wallet (empty when none). */
export async function fetchPositions(
  adapterWallet?: IWallet | null,
): Promise<PerpPosition[]> {
  if (!adapterWallet) return [];
  const connection = getConnection();
  const { user } = deriveUserPDAs(adapterWallet.publicKey);
  const parsed = await readUserPositions(connection, user);
  if (!parsed) return [];
  const oraclePrice = await fetchBetaOraclePrice().catch(() => 0);
  const out: PerpPosition[] = [];
  for (const p of parsed.perp) {
    if (p.baseAssetAmount === 0n) continue;
    const base = Number(p.baseAssetAmount) / BASE_PRECISION;
    const entryPrice =
      Math.abs(Number(p.quoteEntryAmount)) / QUOTE_PRECISION / Math.abs(base);
    const unrealizedPnl = (oraclePrice - entryPrice) * base;
    out.push({
      market: MARKETS.find((m) => m.marketIndex === p.marketIndex)?.symbol ?? `PERP-${p.marketIndex}`,
      marketIndex: p.marketIndex,
      direction: base > 0 ? 'long' : 'short',
      baseAmount: Math.abs(base),
      entryPrice,
      markPrice: oraclePrice,
      unrealizedPnl,
      // Liquidation price is not computable without the beta perp
      // market's margin ratios (not decodable with any published SDK).
      liquidationPrice: null,
    });
  }
  return out;
}

/**
 * Close a position IN FULL with one click: an opposite-direction MARKET
 * order for the entire base amount, reduce-only. Returns the close
 * transaction signature + the pre-close unrealized PnL as the
 * realized-PnL estimate.
 */
export async function closePosition(args: {
  symbol: string;
  adapterWallet?: IWallet | null;
}): Promise<ClosedPosition> {
  const { symbol } = args;
  const marketIndex = marketIndexFor(symbol);
  if (marketIndex !== 0) {
    throw new Error(`${symbol} is not wired on the Drift beta program yet — only SOL-PERP.`);
  }
  const wallet = requireWallet(args.adapterWallet);
  const connection = getConnection();
  const hasAccount = await hasDriftUserAccount(wallet);
  if (!hasAccount) throw new Error('No Drift user account yet — nothing to close.');
  const { user, userStats } = deriveUserPDAs(wallet.publicKey);
  const parsed = await readUserPositions(connection, user);
  const pos = parsed?.perp.find((p) => p.marketIndex === marketIndex && p.baseAssetAmount !== 0n);
  if (!pos) {
    throw new Error(`No position in market ${marketIndex} (${symbol}) — it is already closed.`);
  }
  const base = Number(pos.baseAssetAmount) / BASE_PRECISION;
  const direction: 'long' | 'short' = base > 0 ? 'long' : 'short';
  const oraclePrice = await fetchBetaOraclePrice().catch(() => 0);
  const entryPrice = Math.abs(Number(pos.quoteEntryAmount)) / QUOTE_PRECISION / Math.abs(base);
  const realizedPnlUsd = (oraclePrice - entryPrice) * base;
  const closeDirection: 0 | 1 = base > 0 ? 1 : 0; // opposite direction
  const baseAmount = BigInt(Math.abs(Number(pos.baseAssetAmount)));
  const signature = await sendTx(
    connection,
    wallet,
    [buildPlaceAndTakeIx(wallet.publicKey, user, userStats, closeDirection, baseAmount, true)],
    `close ${symbol} ${Math.abs(base)} SOL`,
  );
  return {
    signature,
    symbol,
    direction,
    baseAmount: Math.abs(base),
    markPrice: oraclePrice,
    realizedPnlUsd,
  };
}

// Keep the old DriftClient-based module importable for reference; the UI
// now imports trading + quotes from this file instead.
export type { IWallet };
