import { useState } from 'react';
import { useWallet } from '@solana/wallet-adapter-react';
import { WalletMultiButton } from '@solana/wallet-adapter-react-ui';
import { MARKETS } from './lib/config';
import { useMarketQuote } from './lib/useMarketQuote';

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

// Phase 1 UI SKELETON — layout only, no trading logic yet.
// Real data + actions land Dec 3–5 (see PLAN.md). Everything interactive
// below is intentionally disabled/placeholder so the demo never pretends
// to trade before the Drift integration is wired.
export default function App() {
  const { connected, publicKey } = useWallet();
  const [market, setMarket] = useState<string>('SOL-PERP');
  const [side, setSide] = useState<'long' | 'short'>('long');
  const { quote, loading, error, retry } = useMarketQuote(market);

  return (
    <div className="min-h-screen bg-[#0a0e14] text-gray-200">
      {/* Header */}
      <header className="flex items-center justify-between border-b border-gray-800 px-4 py-3">
        <div className="flex items-center gap-3">
          <span className="text-xl font-bold tracking-tight text-white">
            Perp<span className="text-[#14f195]">Pilot</span>
          </span>
          <span className="rounded-full border border-amber-500/40 bg-amber-500/10 px-2 py-0.5 text-xs font-medium text-amber-300">
            DEVNET — no real funds
          </span>
        </div>
        <div className="flex items-center gap-3">
          {connected && publicKey && (
            <span className="hidden text-xs text-gray-400 sm:block">
              {publicKey.toBase58().slice(0, 4)}…{publicKey.toBase58().slice(-4)}
            </span>
          )}
          <WalletMultiButton />
        </div>
      </header>

      {/* Market tabs */}
      <nav className="flex gap-2 border-b border-gray-800 px-4 py-2">
        {MARKETS.map((m) => (
          <button
            key={m.symbol}
            onClick={() => setMarket(m.symbol)}
            className={`rounded-md px-3 py-1.5 text-sm font-medium ${
              market === m.symbol
                ? 'bg-gray-800 text-white'
                : 'text-gray-400 hover:text-gray-200'
            }`}
          >
            {m.symbol}
          </button>
        ))}
        <span className="ml-auto self-center text-xs text-gray-500">
          Powered by Drift Protocol (devnet)
        </span>
      </nav>

      {/* Main grid */}
      <main className="grid gap-4 p-4 lg:grid-cols-[1fr_340px]">
        {/* Chart / market panel */}
        <section className="rounded-xl border border-gray-800 bg-[#111827] p-4">
          <div className="mb-3 flex items-baseline gap-3">
            <h2 className="text-lg font-semibold text-white">{market}</h2>
            {loading && !quote ? (
              <span className="text-sm text-gray-400">
                Mark price: Connecting to Drift devnet…
              </span>
            ) : quote ? (
              <span className="text-sm text-gray-400">
                Mark price:{' '}
                <span className="font-semibold text-white">{formatPrice(quote.markPrice)}</span>
                <span className="ml-2 text-xs text-gray-500">
                  oracle {formatPrice(quote.oraclePrice)}
                </span>
              </span>
            ) : (
              <span className="text-sm text-red-400">Mark price unavailable</span>
            )}
          </div>
          {error && !quote && (
            <div className="mb-3 flex items-center gap-3 rounded-lg border border-red-500/40 bg-red-500/10 px-3 py-2 text-xs text-red-300">
              <span className="flex-1">
                Couldn&apos;t reach Drift devnet: {error}
              </span>
              <button
                onClick={retry}
                className="rounded-md bg-red-500/20 px-2 py-1 font-semibold text-red-200 hover:bg-red-500/30"
              >
                Retry
              </button>
            </div>
          )}
          <div className="flex h-72 items-center justify-center rounded-lg bg-[#0a0e14] text-sm text-gray-500">
            Price chart — Pyth feed, milestone Dec 3
          </div>
          <div className="mt-3 grid grid-cols-3 gap-2 text-center text-xs">
            <div className="rounded-lg bg-[#0a0e14] p-2">
              <div className="text-gray-500">24h Change</div>
              <div className="text-gray-300">
                {quote?.change24h == null ? '—' : `${quote.change24h.toFixed(2)}%`}
              </div>
            </div>
            <div className="rounded-lg bg-[#0a0e14] p-2">
              <div className="text-gray-500">Funding Rate (1h)</div>
              <div className={quote && quote.fundingRate < 0 ? 'text-[#ff6b81]' : 'text-[#14f195]'}>
                {quote ? `${quote.fundingRate.toFixed(4)}%` : loading ? '…' : '—'}
              </div>
            </div>
            <div className="rounded-lg bg-[#0a0e14] p-2">
              <div className="text-gray-500">Open Interest</div>
              <div className="text-gray-300">
                {quote?.openInterest != null ? formatUsd(quote.openInterest) : loading ? '…' : '—'}
              </div>
            </div>
          </div>
        </section>

        {/* Trade panel */}
        <section className="rounded-xl border border-gray-800 bg-[#111827] p-4">
          <h2 className="mb-3 text-lg font-semibold text-white">Trade</h2>
          <div className="mb-3 grid grid-cols-2 gap-2">
            <button
              onClick={() => setSide('long')}
              className={`rounded-lg py-2 text-sm font-semibold ${
                side === 'long' ? 'bg-[#14f195] text-black' : 'bg-gray-800 text-gray-300'
              }`}
            >
              Long
            </button>
            <button
              onClick={() => setSide('short')}
              className={`rounded-lg py-2 text-sm font-semibold ${
                side === 'short' ? 'bg-[#ff6b81] text-black' : 'bg-gray-800 text-gray-300'
              }`}
            >
              Short
            </button>
          </div>
          <label className="mb-1 block text-xs text-gray-400">Size (USD)</label>
          <input
            type="number"
            placeholder="100"
            disabled
            className="mb-3 w-full rounded-lg border border-gray-700 bg-[#0a0e14] px-3 py-2 text-sm text-gray-300 disabled:opacity-50"
          />
          <label className="mb-1 block text-xs text-gray-400">Leverage</label>
          <input type="range" min={1} max={20} defaultValue={5} disabled className="mb-1 w-full" />
          <div className="mb-4 text-xs text-gray-400">5x — slider unlocks Dec 4</div>
          <button
            disabled
            className="w-full rounded-lg bg-gray-700 py-2.5 text-sm font-semibold text-gray-400 disabled:opacity-60"
          >
            {connected ? 'Place Market Order — wiring Dec 4' : 'Connect wallet to trade'}
          </button>
          <p className="mt-3 text-xs leading-relaxed text-gray-500">
            Devnet only. Faucet SOL + devnet USDC, deposit collateral, then trade.
            Every order is a real devnet transaction — view it on Solscan devnet.
          </p>
        </section>

        {/* Positions */}
        <section className="rounded-xl border border-gray-800 bg-[#111827] p-4 lg:col-span-2">
          <h2 className="mb-3 text-lg font-semibold text-white">Positions</h2>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead>
                <tr className="text-xs text-gray-500">
                  <th className="py-2 pr-4 font-medium">Market</th>
                  <th className="py-2 pr-4 font-medium">Side</th>
                  <th className="py-2 pr-4 font-medium">Size</th>
                  <th className="py-2 pr-4 font-medium">Entry</th>
                  <th className="py-2 pr-4 font-medium">Mark</th>
                  <th className="py-2 pr-4 font-medium">Unrealized PnL</th>
                  <th className="py-2 font-medium">Liq. Price</th>
                </tr>
              </thead>
              <tbody>
                <tr>
                  <td colSpan={7} className="py-6 text-center text-gray-500">
                    No open positions — positions + close action land Dec 5
                  </td>
                </tr>
              </tbody>
            </table>
          </div>
        </section>
      </main>

      <footer className="border-t border-gray-800 px-4 py-3 text-center text-xs text-gray-500">
        PerpPilot — Solana Perps &amp; Prediction Markets Hackathon · Devnet demo · Built
        during the hackathon, Dec 2026
      </footer>
    </div>
  );
}
