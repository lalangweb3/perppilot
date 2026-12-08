import { useCallback, useEffect, useState } from 'react';
import { ConnectionProvider, WalletProvider } from '@solana/wallet-adapter-react';
import { WalletModalProvider, WalletMultiButton } from '@solana/wallet-adapter-react-ui';
import { useWallet } from '@solana/wallet-adapter-react';
import { PhantomWalletAdapter, SolflareWalletAdapter } from '@solana/wallet-adapter-wallets';
import type { IWallet } from '@drift-labs/sdk';
import { FAUCET_URL, MARKETS, RPC_URL } from './lib/config';
import { useMarketQuote } from './lib/useMarketQuote';
import { usePositions } from './lib/usePositions';
import {
  DEFAULT_FUND_AMOUNT_USD,
  DRIFT_APP_URL,
  MAX_LEVERAGE,
  closePosition,
  depositCollateral,
  fetchAccountSummary,
  friendlyTradeError,
  fundAccountWithFaucet,
  mintDevnetUsdc,
  placeMarketOrder,
  solscanTxUrl,
  withdrawCollateral,
} from './lib/drift-beta';
import type {
  AccountSummary,
  ClosedPosition,
  PlacedOrder,
  SessionOrderRecord,
} from './lib/drift-beta';
import '@solana/wallet-adapter-react-ui/styles.css';

// Devnet-only wallets. Phantom + Solflare cover the two wallets judges
// are most likely to have (Solflare is a main-track judging partner).
const wallets = [new PhantomWalletAdapter(), new SolflareWalletAdapter()];

function formatPrice(price: number): string {
  return price >= 1000
    ? `$${price.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
    : `$${price.toFixed(4)}`;
}

function formatUsd(value: number): string {
  if (value >= 1_000_000) return `$${(value / 1_000_000).toFixed(2)}M`;
  if (value >= 1_000) return `$${(value / 1_000).toFixed(1)}K`;
  return `$${value.toFixed(0)}`;
}

function shortSig(sig: string): string {
  return `${sig.slice(0, 8)}…${sig.slice(-8)}`;
}

// Phase 2 UI — live prices (Dec 3) + trade execution (Dec 4) +
// positions & PnL + close + session order history (Dec 5, see PLAN.md).
// Milestone 6 Dec: visual polish only — same flows, same behaviour.
function Terminal() {
  const { connected, publicKey, wallet } = useWallet();
  const [market, setMarket] = useState<string>('SOL-PERP');
  const [side, setSide] = useState<'long' | 'short'>('long');
  const { quote, loading, error, retry } = useMarketQuote(market);

  // Trade state
  const [sizeUsd, setSizeUsd] = useState('100');
  const [leverage, setLeverage] = useState(5);
  const [busy, setBusy] = useState<string | null>(null);
  const [tradeError, setTradeError] = useState<string | null>(null);
  const [lastOrder, setLastOrder] = useState<PlacedOrder | null>(null);

  // Fund state
  const [depositAmount, setDepositAmount] = useState(String(DEFAULT_FUND_AMOUNT_USD));
  const [withdrawAmount, setWithdrawAmount] = useState('10');
  const [fundMsg, setFundMsg] = useState<string | null>(null);
  const [fundError, setFundError] = useState<string | null>(null);
  const [fundSigs, setFundSigs] = useState<string[]>([]);
  const [summary, setSummary] = useState<AccountSummary | null>(null);

  // Positions (live, 2s poll — Dec 5) + session order history.
  const {
    positions,
    loading: positionsLoading,
    error: positionsError,
    refresh: refreshPositions,
  } = usePositions();
  const [closingSymbol, setClosingSymbol] = useState<string | null>(null);
  const [closeError, setCloseError] = useState<string | null>(null);
  const [lastClose, setLastClose] = useState<ClosedPosition | null>(null);
  const [orderHistory, setOrderHistory] = useState<SessionOrderRecord[]>([]);

  const pushHistory = useCallback((rec: Omit<SessionOrderRecord, 'id'>) => {
    setOrderHistory((prev) => [
      { ...rec, id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}` },
      ...prev,
    ]);
  }, []);

  // The adapter object identity is stable across renders; cast at this
  // boundary only (same pattern as useMarketQuote).
  const adapter = wallet?.adapter ?? null;
  const driftWallet = (adapter as unknown as IWallet | null) ?? null;

  const refreshSummary = useCallback(async () => {
    if (!driftWallet) {
      setSummary(null);
      return;
    }
    try {
      setSummary(await fetchAccountSummary(driftWallet));
    } catch {
      // Read-only summary must never break trading — trade errors surface
      // on the action that needs them.
    }
  }, [driftWallet]);

  useEffect(() => {
    void refreshSummary();
  }, [refreshSummary]);

  const sizeNum = parseFloat(sizeUsd) || 0;
  const estBase = quote && sizeNum > 0 ? sizeNum / quote.markPrice : null;
  // Margin the slider commits: size / leverage (see margin-model comment
  // in lib/drift.ts — Drift is cross-margin, there is no per-order
  // leverage parameter; this is the margin the trade must be backed by).
  const requiredMargin = sizeNum > 0 ? sizeNum / leverage : 0;

  const runAction = async (
    label: string,
    fn: () => Promise<void>,
    setErr: (msg: string | null) => void,
  ) => {
    setErr(null);
    setBusy(label);
    try {
      await fn();
    } catch (e) {
      setErr(friendlyTradeError(e));
    } finally {
      setBusy(null);
    }
  };

  const handleTrade = (direction: 'long' | 'short') => {
    if (!connected || !driftWallet) return;
    setLastOrder(null);
    void runAction(`Placing ${direction} order…`, async () => {
      const res = await placeMarketOrder({
        symbol: market,
        direction,
        sizeUsd: sizeNum,
        leverage,
        adapterWallet: driftWallet,
      });
      setLastOrder(res);
      setSide(direction);
      pushHistory({
        time: new Date(),
        symbol: market,
        direction,
        action: 'open',
        baseAmount: res.baseAmount,
        price: res.markPrice,
        signature: res.signature,
        realizedPnlUsd: null,
      });
      void refreshSummary();
      refreshPositions();
    }, setTradeError);
  };

  const handleClose = (symbol: string) => {
    if (!connected || !driftWallet) return;
    setCloseError(null);
    setLastClose(null);
    setClosingSymbol(symbol);
    void runAction(`Closing ${symbol}…`, async () => {
      const res = await closePosition({ symbol, adapterWallet: driftWallet });
      setLastClose(res);
      pushHistory({
        time: new Date(),
        symbol: res.symbol,
        direction: res.direction,
        action: 'close',
        baseAmount: res.baseAmount,
        price: res.markPrice,
        signature: res.signature,
        realizedPnlUsd: res.realizedPnlUsd,
      });
      void refreshSummary();
      refreshPositions();
    }, setCloseError).finally(() => setClosingSymbol(null));
  };

  const handleFund = () => {
    if (!connected || !driftWallet) return;
    setFundMsg(null);
    setFundSigs([]);
    void runAction('Funding account…', async () => {
      const { signatures } = await fundAccountWithFaucet(
        parseFloat(depositAmount) || DEFAULT_FUND_AMOUNT_USD,
        driftWallet,
      );
      setFundSigs(signatures);
      setFundMsg(
        `Funded $${parseFloat(depositAmount) || DEFAULT_FUND_AMOUNT_USD} devnet USDC into Drift.`,
      );
      void refreshSummary();
    }, setFundError);
  };

  const handleFaucet = () => {
    if (!connected || !driftWallet) return;
    setFundMsg(null);
    setFundSigs([]);
    void runAction('Claiming devnet USDC…', async () => {
      const { signature } = await mintDevnetUsdc(
        DEFAULT_FUND_AMOUNT_USD,
        driftWallet,
      );
      setFundSigs([signature]);
      setFundMsg(
        `Claimed $${DEFAULT_FUND_AMOUNT_USD} devnet USDC to your wallet. Deposit it below to trade.`,
      );
    }, setFundError);
  };

  const handleDeposit = () => {
    if (!connected || !driftWallet) return;
    setFundMsg(null);
    setFundSigs([]);
    void runAction('Depositing…', async () => {
      const sig = await depositCollateral(
        parseFloat(depositAmount) || 0,
        driftWallet,
      );
      setFundSigs([sig]);
      setFundMsg(`Deposited $${parseFloat(depositAmount) || 0} USDC into Drift.`);
      void refreshSummary();
    }, setFundError);
  };

  const handleWithdraw = () => {
    if (!connected || !driftWallet) return;
    setFundMsg(null);
    setFundSigs([]);
    void runAction('Withdrawing…', async () => {
      const sig = await withdrawCollateral(
        parseFloat(withdrawAmount) || 0,
        driftWallet,
      );
      setFundSigs([sig]);
      setFundMsg(`Withdrew $${parseFloat(withdrawAmount) || 0} USDC back to your wallet.`);
      void refreshSummary();
    }, setFundError);
  };

  const tradeDisabled = !connected || busy !== null || !quote;

  return (
    <div className="min-h-screen bg-[#0a0e14] text-gray-200">
      {/* Header — sticky so the DEVNET banner is always visible. */}
      <header className="sticky top-0 z-40 border-b border-gray-800 bg-[#0a0e14]/90 backdrop-blur">
        <div className="mx-auto flex max-w-6xl items-center justify-between gap-2 px-4 py-3">
          <div className="flex min-w-0 items-center gap-3">
            <span className="shrink-0 text-xl font-bold tracking-tight text-white">
              Perp<span className="text-[#14f195]">Pilot</span>
            </span>
            <span className="shrink-0 rounded-full border border-amber-500/40 bg-amber-500/10 px-2 py-0.5 text-xs font-medium whitespace-nowrap text-amber-300">
              DEVNET — no real funds
            </span>
          </div>
          <div className="flex shrink-0 items-center gap-3">
            {connected && publicKey && (
              <span className="hidden font-mono text-xs text-gray-400 sm:block">
                {publicKey.toBase58().slice(0, 4)}…{publicKey.toBase58().slice(-4)}
              </span>
            )}
            <WalletMultiButton />
          </div>
        </div>
      </header>

      {/* Market tabs */}
      <nav className="border-b border-gray-800">
        <div className="mx-auto flex max-w-6xl items-center gap-2 px-4 py-2">
          {MARKETS.map((m) => (
            <button
              key={m.symbol}
              onClick={() => setMarket(m.symbol)}
              className={`rounded-md px-3 py-1.5 text-sm font-medium transition-colors ${
                market === m.symbol
                  ? 'bg-gray-800 text-white'
                  : 'text-gray-400 hover:text-gray-200'
              }`}
            >
              {m.symbol}
            </button>
          ))}
          <span className="ml-auto hidden self-center text-xs text-gray-500 sm:block">
            Powered by Drift Protocol (devnet)
          </span>
        </div>
      </nav>

      {/* Main grid — on mobile the trade panel comes first (order), so the
          primary action is above the fold; on desktop it sits right. */}
      <main className="mx-auto flex max-w-6xl flex-col gap-4 p-4 lg:grid lg:grid-cols-[1fr_340px]">
        {/* Chart / market panel */}
        <section className="panel order-2 lg:order-none">
          <div className="mb-3 flex flex-wrap items-baseline gap-x-3 gap-y-1">
            <h2 className="text-lg font-semibold text-white">{market}</h2>
            {loading && !quote ? (
              <span className="skeleton inline-block h-4 w-48 rounded" />
            ) : quote ? (
              <span className="text-sm text-gray-400 tabular-nums">
                Mark price:{' '}
                <span className="font-semibold text-white">{formatPrice(quote.markPrice)}</span>
                <span className="ml-2 text-xs text-gray-500 tabular-nums">
                  oracle {formatPrice(quote.oraclePrice)}
                </span>
              </span>
            ) : (
              <span className="text-sm text-red-400">Mark price unavailable</span>
            )}
          </div>
          {error && !quote && (
            <div className="alert-error mb-3">
              <span className="flex-1">
                Couldn&apos;t reach Drift devnet: {error}
              </span>
              <button
                onClick={retry}
                className="shrink-0 rounded-md bg-red-500/20 px-2 py-1 font-semibold text-red-200 hover:bg-red-500/30"
              >
                Retry
              </button>
            </div>
          )}
          <div className="flex h-72 flex-col items-center justify-center gap-1 rounded-lg bg-[#0a0e14] text-sm text-gray-500">
            <span className="skeleton h-3 w-40 rounded" />
            <span className="mt-2">Live price chart — coming in a later milestone</span>
            <span className="text-xs text-gray-600">Mark price, funding &amp; open interest update live below</span>
          </div>
          <div className="mt-3 grid grid-cols-3 gap-2 text-center text-xs">
            <div className="rounded-lg bg-[#0a0e14] p-2">
              <div className="text-gray-500">24h Change</div>
              <div className="font-medium text-gray-300 tabular-nums">
                {quote?.change24h == null ? '—' : `${quote.change24h.toFixed(2)}%`}
              </div>
            </div>
            <div className="rounded-lg bg-[#0a0e14] p-2">
              <div className="text-gray-500">Funding Rate (1h)</div>
              <div className={`font-medium tabular-nums ${quote && quote.fundingRate < 0 ? 'text-[#ff6b81]' : 'text-[#14f195]'}`}>
                {quote ? `${quote.fundingRate.toFixed(4)}%` : loading ? '…' : '—'}
              </div>
            </div>
            <div className="rounded-lg bg-[#0a0e14] p-2">
              <div className="text-gray-500">Open Interest</div>
              <div className="font-medium text-gray-300 tabular-nums">
                {quote?.openInterest != null ? formatUsd(quote.openInterest) : loading ? '…' : '—'}
              </div>
            </div>
          </div>
        </section>

        {/* Right column: trade first on mobile, fund below it. */}
        <div className="order-1 flex flex-col gap-4 lg:order-none">
          {/* Trade panel */}
          <section className="panel order-1 lg:order-none">
            <h2 className="mb-3 text-lg font-semibold text-white">Trade</h2>
            <div className="mb-3 grid grid-cols-2 gap-2">
              <button
                onClick={() => setSide('long')}
                className={`rounded-lg py-2.5 text-sm font-semibold transition-colors ${
                  side === 'long' ? 'bg-[#14f195] text-black' : 'bg-gray-800 text-gray-300 hover:bg-gray-700'
                }`}
              >
                Long
              </button>
              <button
                onClick={() => setSide('short')}
                className={`rounded-lg py-2.5 text-sm font-semibold transition-colors ${
                  side === 'short' ? 'bg-[#ff6b81] text-black' : 'bg-gray-800 text-gray-300 hover:bg-gray-700'
                }`}
              >
                Short
              </button>
            </div>
            <label className="mb-1 block text-xs text-gray-400">Size (USD)</label>
            <input
              type="number"
              min={0}
              value={sizeUsd}
              onChange={(e) => setSizeUsd(e.target.value)}
              disabled={!connected || busy !== null}
              className="input mb-3 w-full"
              inputMode="decimal"
            />
            <label className="mb-1 block text-xs text-gray-400">
              Leverage — <span className="font-semibold text-white tabular-nums">{leverage}x</span>
            </label>
            <input
              type="range"
              min={1}
              max={MAX_LEVERAGE}
              value={leverage}
              onChange={(e) => setLeverage(parseInt(e.target.value, 10))}
              disabled={!connected || busy !== null}
              className="mb-1 w-full accent-[#14f195] disabled:opacity-50"
            />
            <div className="mb-3 min-h-4 text-xs leading-relaxed text-gray-400 tabular-nums">
              {estBase !== null ? (
                <>
                  ≈ {estBase.toFixed(4)} {market.replace('-PERP', '')} · margin{' '}
                  ${requiredMargin.toFixed(2)}
                  {summary?.hasAccount && (
                    <> · free ${summary.freeCollateralUsd.toFixed(2)}</>
                  )}
                </>
              ) : (
                'Set a size to see the estimated fill and margin.'
              )}
            </div>
            <button
              onClick={() => handleTrade(side)}
              disabled={tradeDisabled || sizeNum <= 0}
              className={`w-full rounded-lg py-2.5 text-sm font-semibold transition active:scale-[0.98] disabled:opacity-60 ${
                side === 'long' ? 'bg-[#14f195] text-black' : 'bg-[#ff6b81] text-black'
              }`}
            >
              {!connected
                ? 'Connect wallet to trade'
                : busy !== null
                  ? busy
                  : `Place Market ${side === 'long' ? 'Long' : 'Short'} — $${sizeNum || 0} at ${leverage}x`}
            </button>
            {tradeError && (
              <div className="alert-error mt-3">{tradeError}</div>
            )}
            {lastOrder && (
              <div className="alert-success mt-3">
                {lastOrder.direction === 'long' ? 'Long' : 'Short'} {lastOrder.baseAmount.toFixed(4)}{' '}
                {lastOrder.symbol.replace('-PERP', '')} @ ${lastOrder.markPrice.toFixed(2)} —{' '}
                margin ${lastOrder.requiredMarginUsd.toFixed(2)} ({lastOrder.effectiveLeverage.toFixed(1)}x
                effective).
                <span className="mt-1 block">
                  Tx:{' '}
                  <a
                    href={solscanTxUrl(lastOrder.signature)}
                    target="_blank"
                    rel="noreferrer"
                    className="underline"
                  >
                    {shortSig(lastOrder.signature)} ↗ Solscan devnet
                  </a>
                </span>
              </div>
            )}
            <p className="mt-3 text-xs leading-relaxed text-gray-500">
              Market order at the live mark price. Drift is cross-margin: the
              slider sets the margin this trade commits (size ÷ leverage);
              your account&apos;s effective leverage may differ if it holds
              other collateral or positions.
            </p>
          </section>

          {/* Fund panel */}
          <section className="panel order-2 lg:order-none">
            <h2 className="mb-1 text-lg font-semibold text-white">Fund account</h2>
            <p className="mb-3 text-xs leading-relaxed text-gray-500">
              Drift trades against devnet USDC collateral. Everything here is
              free testnet value — no real funds.
            </p>
            {connected && summary && (
              <div className="mb-3 grid grid-cols-2 gap-2 text-center text-xs">
                <div className="rounded-lg bg-[#0a0e14] p-2">
                  <div className="text-gray-500">Collateral</div>
                  <div className="font-semibold text-white tabular-nums">
                    {summary.hasAccount ? `$${summary.totalCollateralUsd.toFixed(2)}` : 'no account yet'}
                  </div>
                </div>
                <div className="rounded-lg bg-[#0a0e14] p-2">
                  <div className="text-gray-500">Free margin</div>
                  <div className="font-semibold text-white tabular-nums">
                    {summary.hasAccount ? `$${summary.freeCollateralUsd.toFixed(2)}` : '—'}
                  </div>
                </div>
              </div>
            )}
            <div className="mb-2 flex gap-2">
              <button
                onClick={handleFund}
                disabled={!connected || busy !== null}
                className="flex-1 rounded-lg bg-[#14f195] py-2.5 text-sm font-semibold text-black transition active:scale-[0.98] disabled:opacity-50"
              >
                {busy === 'Funding account…' ? 'Funding…' : `Fund $${depositAmount || DEFAULT_FUND_AMOUNT_USD} (faucet + deposit)`}
              </button>
            </div>
            <div className="mb-2 flex gap-2">
              <button
                onClick={handleFaucet}
                disabled={!connected || busy !== null}
                className="flex-1 rounded-lg bg-gray-800 py-2.5 text-xs font-semibold text-gray-200 transition hover:bg-gray-700 active:scale-[0.98] disabled:opacity-50"
              >
                {busy === 'Claiming devnet USDC…' ? 'Claiming…' : `Get $${DEFAULT_FUND_AMOUNT_USD} devnet USDC (faucet)`}
              </button>
            </div>
            <div className="mb-2 flex gap-2">
              <input
                type="number"
                min={0}
                value={depositAmount}
                onChange={(e) => setDepositAmount(e.target.value)}
                disabled={!connected || busy !== null}
                className="input w-full"
                aria-label="Deposit amount (USDC)"
                inputMode="decimal"
              />
              <button
                onClick={handleDeposit}
                disabled={!connected || busy !== null}
                className="shrink-0 rounded-lg bg-gray-800 px-3 py-2 text-xs font-semibold text-gray-200 transition hover:bg-gray-700 active:scale-[0.98] disabled:opacity-50"
              >
                {busy === 'Depositing…' ? 'Depositing…' : 'Deposit'}
              </button>
            </div>
            <div className="flex gap-2">
              <input
                type="number"
                min={0}
                value={withdrawAmount}
                onChange={(e) => setWithdrawAmount(e.target.value)}
                disabled={!connected || busy !== null}
                className="input w-full"
                aria-label="Withdraw amount (USDC)"
                inputMode="decimal"
              />
              <button
                onClick={handleWithdraw}
                disabled={!connected || busy !== null}
                className="shrink-0 rounded-lg bg-gray-800 px-3 py-2 text-xs font-semibold text-gray-200 transition hover:bg-gray-700 active:scale-[0.98] disabled:opacity-50"
              >
                {busy === 'Withdrawing…' ? 'Withdrawing…' : 'Withdraw'}
              </button>
            </div>
            {fundError && (
              <div className="alert-error mt-3">{fundError}</div>
            )}
            {fundMsg && (
              <div className="alert-success mt-3">
                {fundMsg}
                {fundSigs.map((sig) => (
                  <span key={sig} className="mt-1 block">
                    Tx:{' '}
                    <a
                      href={solscanTxUrl(sig)}
                      target="_blank"
                      rel="noreferrer"
                      className="underline"
                    >
                      {shortSig(sig)} ↗ Solscan devnet
                    </a>
                  </span>
                ))}
              </div>
            )}
            <p className="mt-3 text-xs leading-relaxed text-gray-500">
              Need gas?{' '}
              <a href={FAUCET_URL} target="_blank" rel="noreferrer" className="text-[#14f195] underline">
                Faucet SOL (devnet)
              </a>
              {' '}· USDC faucet also in the{' '}
              <a href={DRIFT_APP_URL} target="_blank" rel="noreferrer" className="text-[#14f195] underline">
                Drift app (devnet)
              </a>
              .
            </p>
          </section>
        </div>

        {/* Positions — live (Dec 5): 2s poll, PnL + liq. price + close */}
        <section className="panel order-3 lg:order-none lg:col-span-2">
          <div className="mb-3 flex flex-wrap items-baseline gap-x-3 gap-y-1">
            <h2 className="text-lg font-semibold text-white">Positions</h2>
            <span className="text-xs text-gray-500">
              {positionsLoading
                ? 'Loading…'
                : positions.length > 0
                  ? `${positions.length} open · live (2s refresh)`
                  : 'Live (2s refresh)'}
            </span>
          </div>
          {positionsError && (
            <div className="alert-error mb-3">
              Couldn&apos;t load positions: {positionsError}
            </div>
          )}
          <div className="overflow-x-auto">
            <table className="w-full min-w-[760px] text-left text-sm">
              <thead>
                <tr className="text-xs text-gray-500">
                  <th className="py-2 pr-4 font-medium">Market</th>
                  <th className="py-2 pr-4 font-medium">Side</th>
                  <th className="py-2 pr-4 font-medium">Size</th>
                  <th className="py-2 pr-4 font-medium">Entry</th>
                  <th className="py-2 pr-4 font-medium">Mark</th>
                  <th className="py-2 pr-4 font-medium">Unrealized PnL</th>
                  <th className="py-2 pr-4 font-medium">Liq. Price</th>
                  <th className="py-2 font-medium" />
                </tr>
              </thead>
              <tbody>
                {positions.length === 0 && positionsLoading && connected ? (
                  <>
                    <tr className="border-t border-gray-800">
                      <td colSpan={8} className="py-3"><span className="skeleton block h-4 w-full rounded" /></td>
                    </tr>
                    <tr className="border-t border-gray-800">
                      <td colSpan={8} className="py-3"><span className="skeleton block h-4 w-3/4 rounded" /></td>
                    </tr>
                  </>
                ) : positions.length === 0 ? (
                  <tr>
                    <td colSpan={8} className="py-6 text-center text-gray-500">
                      {!connected
                        ? 'Connect a wallet to see your positions.'
                        : 'No open positions — place a market order above to open one.'}
                    </td>
                  </tr>
                ) : (
                  positions.map((pos) => {
                    const notional = pos.baseAmount * pos.markPrice;
                    const closing = closingSymbol === pos.market;
                    return (
                      <tr key={pos.market} className="border-t border-gray-800">
                        <td className="py-2 pr-4 font-medium whitespace-nowrap text-white">{pos.market}</td>
                        <td
                          className={`py-2 pr-4 font-semibold whitespace-nowrap ${
                            pos.direction === 'long' ? 'text-[#14f195]' : 'text-[#ff6b81]'
                          }`}
                        >
                          {pos.direction === 'long' ? 'Long' : 'Short'}
                        </td>
                        <td className="py-2 pr-4 whitespace-nowrap tabular-nums">
                          {pos.baseAmount.toFixed(4)} {pos.market.replace('-PERP', '')}
                          <span className="block text-xs text-gray-500">
                            ${notional.toFixed(2)}
                          </span>
                        </td>
                        <td className="py-2 pr-4 whitespace-nowrap tabular-nums">{formatPrice(pos.entryPrice)}</td>
                        <td className="py-2 pr-4 whitespace-nowrap tabular-nums">{formatPrice(pos.markPrice)}</td>
                        <td
                          className={`py-2 pr-4 font-semibold whitespace-nowrap tabular-nums ${
                            pos.unrealizedPnl >= 0 ? 'text-[#14f195]' : 'text-[#ff6b81]'
                          }`}
                        >
                          {pos.unrealizedPnl >= 0 ? '+' : ''}
                          ${pos.unrealizedPnl.toFixed(2)}
                        </td>
                        <td className="py-2 pr-4 whitespace-nowrap tabular-nums">
                          {pos.liquidationPrice != null
                            ? formatPrice(pos.liquidationPrice)
                            : '—'}
                        </td>
                        <td className="py-2">
                          <button
                            onClick={() => handleClose(pos.market)}
                            disabled={!connected || busy !== null || closing}
                            className="rounded-lg bg-gray-800 px-3 py-1.5 text-xs font-semibold whitespace-nowrap text-gray-200 transition hover:bg-[#ff6b81] hover:text-black active:scale-[0.98] disabled:opacity-50"
                          >
                            {closing ? 'Closing…' : 'Close'}
                          </button>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
          {closeError && (
            <div className="alert-error mt-3">{closeError}</div>
          )}
          {lastClose && (
            <div className="alert-success mt-3">
              Closed {lastClose.direction === 'long' ? 'Long' : 'Short'}{' '}
              {lastClose.baseAmount.toFixed(4)} {lastClose.symbol.replace('-PERP', '')} @{' '}
              ${lastClose.markPrice.toFixed(2)} — realized PnL{' '}
              <span className={lastClose.realizedPnlUsd >= 0 ? 'text-[#14f195]' : 'text-[#ff6b81]'}>
                {lastClose.realizedPnlUsd >= 0 ? '+' : ''}
                ${lastClose.realizedPnlUsd.toFixed(2)}
              </span>{' '}
              (estimate, excl. fees).
              <span className="mt-1 block">
                Tx:{' '}
                <a
                  href={solscanTxUrl(lastClose.signature)}
                  target="_blank"
                  rel="noreferrer"
                  className="underline"
                >
                  {shortSig(lastClose.signature)} ↗ Solscan devnet
                </a>
              </span>
            </div>
          )}
          <p className="mt-3 text-xs leading-relaxed text-gray-500">
            Liquidation price is computed by the Drift SDK from your whole
            account (cross-margin, maintenance margin) — &ldquo;—&rdquo; means
            the SDK cannot compute one for this position. Unrealized PnL
            updates every 2 seconds with the live mark price.
          </p>
        </section>

        {/* Order history — this session only (Dec 5) */}
        <section className="panel order-4 lg:order-none lg:col-span-2">
          <h2 className="mb-1 text-lg font-semibold text-white">Order history</h2>
          <p className="mb-3 text-xs leading-relaxed text-gray-500">
            Orders placed or closed in this session. Drift has no lightweight
            on-chain history API — full history (fills from before this
            session) needs an event indexer, so earlier fills are not shown
            here.
          </p>
          <div className="overflow-x-auto">
            <table className="w-full min-w-[680px] text-left text-sm">
              <thead>
                <tr className="text-xs text-gray-500">
                  <th className="py-2 pr-4 font-medium">Time</th>
                  <th className="py-2 pr-4 font-medium">Market</th>
                  <th className="py-2 pr-4 font-medium">Action</th>
                  <th className="py-2 pr-4 font-medium">Size</th>
                  <th className="py-2 pr-4 font-medium">Price</th>
                  <th className="py-2 pr-4 font-medium">Realized PnL</th>
                  <th className="py-2 font-medium">Tx</th>
                </tr>
              </thead>
              <tbody>
                {orderHistory.length === 0 ? (
                  <tr>
                    <td colSpan={7} className="py-6 text-center text-gray-500">
                      No orders yet this session.
                    </td>
                  </tr>
                ) : (
                  orderHistory.map((rec) => (
                    <tr key={rec.id} className="border-t border-gray-800">
                      <td className="py-2 pr-4 whitespace-nowrap text-gray-400 tabular-nums">
                        {rec.time.toLocaleTimeString('en-GB')}
                      </td>
                      <td className="py-2 pr-4 font-medium whitespace-nowrap text-white">{rec.symbol}</td>
                      <td
                        className={`py-2 pr-4 font-semibold whitespace-nowrap ${
                          rec.action === 'close'
                            ? 'text-gray-300'
                            : rec.direction === 'long'
                              ? 'text-[#14f195]'
                              : 'text-[#ff6b81]'
                        }`}
                      >
                        {rec.action === 'close' ? 'Close ' : 'Open '}
                        {rec.direction === 'long' ? 'Long' : 'Short'}
                      </td>
                      <td className="py-2 pr-4 whitespace-nowrap tabular-nums">
                        {rec.baseAmount.toFixed(4)} {rec.symbol.replace('-PERP', '')}
                      </td>
                      <td className="py-2 pr-4 whitespace-nowrap tabular-nums">{formatPrice(rec.price)}</td>
                      <td
                        className={`py-2 pr-4 font-semibold whitespace-nowrap tabular-nums ${
                          rec.realizedPnlUsd == null
                            ? 'text-gray-500'
                            : rec.realizedPnlUsd >= 0
                              ? 'text-[#14f195]'
                              : 'text-[#ff6b81]'
                        }`}
                      >
                        {rec.realizedPnlUsd == null
                          ? '—'
                          : `${rec.realizedPnlUsd >= 0 ? '+' : ''}$${rec.realizedPnlUsd.toFixed(2)}`}
                      </td>
                      <td className="py-2 whitespace-nowrap">
                        <a
                          href={solscanTxUrl(rec.signature)}
                          target="_blank"
                          rel="noreferrer"
                          className="text-[#14f195] underline"
                        >
                          {shortSig(rec.signature)} ↗
                        </a>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </section>
      </main>

      <footer className="border-t border-gray-800 px-4 py-3 text-center text-xs text-gray-500">
        PerpPilot — Solana Perps &amp; Prediction Markets Hackathon · Devnet demo ·
        no real funds · Built during the hackathon, Dec 2026
      </footer>
    </div>
  );
}

// Providers live here (not main.tsx) so the lazy split in main.tsx keeps
// React + the loading shell as the only initial chunk — everything Solana
// (web3.js, wallet adapters, Drift SDK) arrives in the lazy chunk.
export default function App() {
  return (
    <ConnectionProvider endpoint={RPC_URL}>
      <WalletProvider wallets={wallets} autoConnect>
        <WalletModalProvider>
          <Terminal />
        </WalletModalProvider>
      </WalletProvider>
    </ConnectionProvider>
  );
}
