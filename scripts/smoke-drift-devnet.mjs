// Smoke test: Drift SDK on devnet (read-only, no funds, no signing).
// Run: npm run smoke:drift
// Proves: SDK loads, devnet program config resolves, and the SOL-PERP
// market account + oracle price can be read from devnet.
import { Connection, Keypair, PublicKey } from '@solana/web3.js';
import { DriftClient, Wallet, initialize } from '@drift-labs/sdk';

const main = async () => {
  const sdkConfig = initialize({ env: 'devnet' });
  // DRIFT_PROGRAM_ID is a base58 string in this SDK version — normalize.
  const programIdRaw = sdkConfig.DRIFT_PROGRAM_ID;
  const programId =
    typeof programIdRaw === 'string' ? new PublicKey(programIdRaw) : programIdRaw;
  console.log('Drift program ID (devnet):', programId.toBase58());

  const connection = new Connection('https://api.devnet.solana.com', 'confirmed');
  const wallet = new Wallet(Keypair.generate()); // throwaway, read-only
  const driftClient = new DriftClient({
    connection,
    wallet,
    programID: programId,
    env: 'devnet',
  });
  await driftClient.subscribe();
  console.log('DriftClient subscribed OK');

  const market = driftClient.getPerpMarketAccount(0);
  const marketName = market?.name
    ? Buffer.from(market.name).toString('utf8').replace(/\0/g, '')
    : 'unknown';
  console.log('Market 0:', marketName, '| marketIndex:', 0);
  const oracle = driftClient.getOracleDataForPerpMarket(0);
  console.log('Oracle price (market 0):', oracle.price.toString(), '| slot:', oracle.slot.toString());
  console.log('SMOKE TEST PASSED — Drift devnet readable');
  await driftClient.unsubscribe();
  process.exit(0);
};

main().catch((e) => {
  console.error('SMOKE TEST FAILED:', e?.message ?? e);
  process.exit(1);
});
