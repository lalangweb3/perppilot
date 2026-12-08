// E2E trade on Drift BETA program (devnet) — manual instruction construction.
// Why manual: the deployed beta program (vELoC1...) is NEWER than any published
// SDK (newest 2.163.0-beta.13 cannot decode its PerpMarket accounts), so the SDK
// subscriber cannot run. Every account address + instruction layout below is
// verified against successful on-chain txs on the beta program (Dec 8 2026):
//   - Deposit: 46BzLW9PdRxHQGeLyd8TiiRB7iXs3NZ6SUBFsTGoCwVc9Tit8RJQJ9McjtQguQfAo7Ej7DwEjv3LrvoDLVeLoWE8
//   - Faucet MintToUser + Deposit: 3jWnP24SGhBVXzpuAMMKh7Pe5DHBwSYZbaJu8v1iUmb4WQZxsTAD3GExpvtjCp8vo6E3oZZTXD4fxcYVKf5SAo7w
//   - PlaceAndTakePerpOrder: MLnPnwEC1iFJqdf1kiyW3sHRsFN3VMkJnThoRUA95x6M9BQkAMq7fGe4BZgHx4V58K6Z97VUQVvNoT1asgzUCV1
// Flow: faucet dUSDT -> init user -> deposit dUSDT -> long 0.1 SOL (market) -> close (short 0.1 SOL).
// Wallet: throwaway keypair scripts/.e2e-throwaway-keypair.json (devnet only, never mainnet).
import { Connection, Keypair, PublicKey, Transaction, TransactionInstruction, SystemProgram, sendAndConfirmTransaction } from '@solana/web3.js';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const __dirname = dirname(fileURLToPath(import.meta.url));
const RPC = 'https://api.devnet.solana.com';
const BETA = new PublicKey('vELoC1audYbSYVRXn1vPaV8Axoa9oU6BYmNGZZBDZ1P');
const STATE = new PublicKey('2etx5NvPNxeMZ7EfHE6GjJfW2imRYEUANehNS1WB4CVW');
const PERP_MARKET_0 = new PublicKey('FDejXbUrSy6zayBCL5xuk2SXLHZgr8ppfFTLcHbyJorY');
const PERP_ORACLE = new PublicKey('2k3UHX6ehRFzx5fTVvbL6FwXhMjkucjJDL9MuVKLo8TV');
const SPOT_MARKET_0 = new PublicKey('2QpHj5vzgCdWaGM2KSoGtYJWeSkx24cMyzUDHDrucvRc');
const SPOT_ORACLE = new PublicKey('Dai8hT1YRBBm5rBSJUSKcdR11psM55LVAkshbypfC4k4');
const SPOT_VAULT = new PublicKey('G9NKtiafHiCTArgVouXx6XS7Jb3DqigrT6S6BgSDLrvz');
const DUSDT_MINT = new PublicKey('GqmEqYsy8EyvofDpmtFxK8zhYrgWgNokAtYoduQdL7v6');
const FAUCET = new PublicKey('V4v1mQiAdLz4qwckEb45WqHYceYizoib39cDBHSWfaB');
const FAUCET_STATE = new PublicKey('467z7AR8tPKQcUD17hgmU3DFt8NUWrUi7ZEVs461wdEf');
const FAUCET_MINT_AUTH = new PublicKey('DNcMAPH3Fh65u8Yt3xzNequm8HM6BQasYsxJUSWXGMb2');
const TOKEN_PROGRAM = new PublicKey('TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA');
const ATA_PROGRAM = new PublicKey('ATokenGPvbdGVxr1b2hvZbsiqW5xWH25efTNsLJA8knL');
const RENT = new PublicKey('SysvarRent111111111111111111111111111111111');

const DISC = {
  mintToUser: Buffer.from('4bc22c4d0a41e855', 'hex'),
  initUserStats: Buffer.from('fef34862fb82a8d5', 'hex'),
  initUser: Buffer.from('6f11b9fa3c7a26fe', 'hex'),
  deposit: Buffer.from('f223c68952e1f2b6', 'hex'),
  placeAndTake: Buffer.from('d53301bb6cdce6e0', 'hex'),
};

const u16 = (n) => { const b = Buffer.alloc(2); b.writeUInt16LE(n); return b; };
const u64 = (n) => { const b = Buffer.alloc(8); b.writeBigUInt64LE(BigInt(n)); return b; };
const sleep = (ms) => new Promise(r => setTimeout(r, ms));

async function sendTx(conn, wallet, ixs, label) {
  const tx = new Transaction().add(...ixs);
  tx.feePayer = wallet.publicKey;
  tx.recentBlockhash = (await conn.getLatestBlockhash('confirmed')).blockhash;
  const sim = await conn.simulateTransaction(tx, [wallet]);
  if (sim.value.err) {
    console.log(`  [${label}] SIMULATION FAILED:`, JSON.stringify(sim.value.err));
    console.log('  logs:', (sim.value.logs || []).join(' | '));
    throw new Error(`simulation failed: ${label}`);
  }
  console.log(`  [${label}] simulation OK`);
  // HTTP-only send + poll (the devnet wss endpoint is broken in this VM — sendAndConfirmTransaction hangs on WS)
  tx.sign(wallet);
  const raw = tx.serialize();
  const sig = await conn.sendRawTransaction(raw, { skipPreflight: false, preflightCommitment: 'confirmed' });
  console.log(`  [${label}] sent: ${sig} — polling for confirmation...`);
  const deadline = Date.now() + 90000;
  while (Date.now() < deadline) {
    const st = await conn.getSignatureStatus(sig, { searchTransactionHistory: true });
    const s = st?.value;
    if (s && (s.confirmationStatus === 'confirmed' || s.confirmationStatus === 'finalized')) {
      if (s.err) throw new Error(`tx failed on-chain: ${label} ${JSON.stringify(s.err)}`);
      console.log(`  [${label}] CONFIRMED (${s.confirmationStatus}): ${sig}`);
      return sig;
    }
    await sleep(2000);
  }
  throw new Error(`confirmation timeout: ${label} ${sig}`);
}

const main = async () => {
  const conn = new Connection(RPC, 'confirmed');
  const kp = Keypair.fromSecretKey(Uint8Array.from(JSON.parse(readFileSync(join(__dirname, '.e2e-throwaway-keypair.json'), 'utf8'))));
  const wallet = kp.publicKey;
  console.log('wallet:', wallet.toBase58());
  const bal = await conn.getBalance(wallet);
  console.log('SOL balance:', bal / 1e9);
  if (bal < 0.05 * 1e9) throw new Error('wallet needs SOL (faucet web)');

  // PDAs (seeds verified against on-chain accounts for other wallets)
  const [userStats] = PublicKey.findProgramAddressSync([Buffer.from('user_stats'), wallet.toBuffer()], BETA);
  const [user] = PublicKey.findProgramAddressSync([Buffer.from('user'), wallet.toBuffer(), u16(0)], BETA);
  const [ata] = PublicKey.findProgramAddressSync([wallet.toBuffer(), TOKEN_PROGRAM.toBuffer(), DUSDT_MINT.toBuffer()], ATA_PROGRAM);
  console.log('userStats:', userStats.toBase58());
  console.log('user (sub 0):', user.toBase58());
  console.log('dUSDT ATA:', ata.toBase58());

  const userStatsInfo = await conn.getAccountInfo(userStats);
  const userInfo = await conn.getAccountInfo(user);
  console.log('userStats exists:', !!userStatsInfo, '| user exists:', !!userInfo);

  // Step 1: init user (if needed)
  if (!userStatsInfo || !userInfo) {
    const ixs = [];
    if (!userStatsInfo) {
      ixs.push(new TransactionInstruction({
        programId: BETA, keys: [
          { pubkey: userStats, isSigner: false, isWritable: true },
          { pubkey: STATE, isSigner: false, isWritable: true },
          { pubkey: wallet, isSigner: true, isWritable: false },
          { pubkey: wallet, isSigner: true, isWritable: true },
          { pubkey: RENT, isSigner: false, isWritable: false },
          { pubkey: SystemProgram.programId, isSigner: false, isWritable: false },
        ], data: DISC.initUserStats,
      }));
    }
    if (!userInfo) {
      const name = Buffer.alloc(32); Buffer.from('PerpPilot').copy(name);
      ixs.push(new TransactionInstruction({
        programId: BETA, keys: [
          { pubkey: user, isSigner: false, isWritable: true },
          { pubkey: userStats, isSigner: false, isWritable: true },
          { pubkey: STATE, isSigner: false, isWritable: true },
          { pubkey: wallet, isSigner: true, isWritable: false },
          { pubkey: wallet, isSigner: true, isWritable: true },
          { pubkey: RENT, isSigner: false, isWritable: false },
          { pubkey: SystemProgram.programId, isSigner: false, isWritable: false },
        ], data: Buffer.concat([DISC.initUser, u16(0), name]),
      }));
    }
    await sendTx(conn, kp, ixs, 'init user');
    await sleep(1500);
  }

  // Step 2: dUSDT ATA + faucet mint 50 dUSDT
  const ataInfo = await conn.getAccountInfo(ata);
  const ataBal = ataInfo ? (await conn.getTokenAccountBalance(ata)).value.uiAmount : 0;
  console.log('dUSDT ATA exists:', !!ataInfo, 'balance:', ataBal);
  if (!ataInfo || ataBal < 10) {
    const ixs = [];
    if (!ataInfo) {
      ixs.push(new TransactionInstruction({
        programId: ATA_PROGRAM, keys: [
          { pubkey: wallet, isSigner: true, isWritable: true },
          { pubkey: ata, isSigner: false, isWritable: true },
          { pubkey: wallet, isSigner: false, isWritable: false },
          { pubkey: DUSDT_MINT, isSigner: false, isWritable: false },
          { pubkey: SystemProgram.programId, isSigner: false, isWritable: false },
          { pubkey: TOKEN_PROGRAM, isSigner: false, isWritable: false },
        ], data: Buffer.from([1]),
      }));
    }
    ixs.push(new TransactionInstruction({
      programId: FAUCET, keys: [
        { pubkey: FAUCET_STATE, isSigner: false, isWritable: true },
        { pubkey: DUSDT_MINT, isSigner: false, isWritable: true },
        { pubkey: ata, isSigner: false, isWritable: true },
        { pubkey: FAUCET_MINT_AUTH, isSigner: false, isWritable: false },
        { pubkey: TOKEN_PROGRAM, isSigner: false, isWritable: false },
      ], data: Buffer.concat([DISC.mintToUser, u64(50_000_000)]),
    }));
    await sendTx(conn, kp, ixs, 'faucet mint 50 dUSDT');
    await sleep(1500);
  }

  // Step 3: deposit 10 dUSDT
  const depData = Buffer.concat([DISC.deposit, u16(0), u64(10_000_000), Buffer.from([0])]);
  await sendTx(conn, kp, [new TransactionInstruction({
    programId: BETA, keys: [
      { pubkey: STATE, isSigner: false, isWritable: true },
      { pubkey: user, isSigner: false, isWritable: true },
      { pubkey: userStats, isSigner: false, isWritable: true },
      { pubkey: wallet, isSigner: true, isWritable: false },
      { pubkey: SPOT_VAULT, isSigner: false, isWritable: true },
      { pubkey: ata, isSigner: false, isWritable: true },
      { pubkey: TOKEN_PROGRAM, isSigner: false, isWritable: false },
      { pubkey: SPOT_ORACLE, isSigner: false, isWritable: false },
      { pubkey: SPOT_MARKET_0, isSigner: false, isWritable: true },
    ], data: depData,
  })], 'deposit 10 dUSDT');
  await sleep(1500);

  // Step 4: place market LONG 0.1 SOL (place_and_take_perp_order)
  const orderParams = (direction, baseAmount, reduceOnly) => {
    // OrderParams (33 bytes, all options None) + success_condition None (1 byte) + 2 trailing zero bytes (as in the proven tx)
    const b = Buffer.alloc(33);
    let o = 0;
    b.writeUInt8(0, o++); // orderType Market
    b.writeUInt8(1, o++); // marketType Perp
    b.writeUInt8(direction, o++); // 0 Long, 1 Short
    b.writeUInt8(0, o++); // userOrderId
    b.writeBigUInt64LE(BigInt(baseAmount), o); o += 8;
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
    return Buffer.concat([DISC.placeAndTake, b, Buffer.from([0]), Buffer.from([0, 0])]);
  };
  const orderIx = (direction, baseAmount, reduceOnly) => new TransactionInstruction({
    programId: BETA, keys: [
      { pubkey: STATE, isSigner: false, isWritable: true },
      { pubkey: user, isSigner: false, isWritable: true },
      { pubkey: userStats, isSigner: false, isWritable: true },
      { pubkey: wallet, isSigner: true, isWritable: false },
      { pubkey: PERP_ORACLE, isSigner: false, isWritable: false },
      { pubkey: SPOT_ORACLE, isSigner: false, isWritable: false },
      { pubkey: SPOT_MARKET_0, isSigner: false, isWritable: true },
      { pubkey: PERP_MARKET_0, isSigner: false, isWritable: true },
    ], data: orderParams(direction, baseAmount, reduceOnly),
  });
  const longSig = await sendTx(conn, kp, [orderIx(0, 100_000_000, false)], 'LONG 0.1 SOL market');
  await sleep(1500);

  // Step 5: read user account (position check)
  const uInfo = await conn.getAccountInfo(user);
  console.log('user account after LONG: exists:', !!uInfo, 'len:', uInfo?.data.length);
  console.log('  tx:', `https://explorer.solana.com/tx/${longSig}?cluster=devnet`);

  // Step 6: close — market SHORT 0.1 SOL reduceOnly
  const shortSig = await sendTx(conn, kp, [orderIx(1, 100_000_000, true)], 'CLOSE (SHORT 0.1 SOL reduceOnly)');
  await sleep(1500);
  const uInfo2 = await conn.getAccountInfo(user);
  console.log('user account after CLOSE: exists:', !!uInfo2, 'len:', uInfo2?.data.length);
  console.log('  tx:', `https://explorer.solana.com/tx/${shortSig}?cluster=devnet`);
  console.log('E2E BETA DONE');
};

main().catch(e => { console.error('E2E FAILED:', e.message); process.exit(1); });
