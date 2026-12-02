// Polls a live Drift devnet quote for one market symbol.
// Re-fetches every `pollMs` (default 2s) from the shared polling
// DriftClient (see lib/drift.ts). No websocket involved.
import { useCallback, useEffect, useState } from 'react';
import { useWallet } from '@solana/wallet-adapter-react';
import type { IWallet } from '@drift-labs/sdk';
import { fetchMarketQuote, getDriftClient } from './drift';
import type { MarketQuote } from './drift';

export interface MarketQuoteState {
  quote: MarketQuote | null;
  loading: boolean;
  error: string | null;
  retry: () => void;
}

export function useMarketQuote(symbol: string, pollMs = 2000): MarketQuoteState {
  const { wallet } = useWallet();
  const [quote, setQuote] = useState<MarketQuote | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [retryCount, setRetryCount] = useState(0);

  const retry = useCallback(() => {
    setError(null);
    setLoading(true);
    setRetryCount((c) => c + 1);
  }, []);

  // The adapter object identity is stable across renders; re-running when
  // it changes hands the connected wallet to the DriftClient.
  const adapter = wallet?.adapter ?? null;

  useEffect(() => {
    let cancelled = false;
    let timer: ReturnType<typeof setInterval> | undefined;

    const load = async () => {
      try {
        // Hand the connected wallet to the client when available; the
        // client falls back to a throwaway keypair for read-only quotes.
        await getDriftClient((adapter as unknown as IWallet | null) ?? null);
        const q = await fetchMarketQuote(symbol);
        if (cancelled) return;
        setQuote(q);
        setError(null);
        setLoading(false);
      } catch (e) {
        if (cancelled) return;
        setError(e instanceof Error ? e.message : String(e));
        setLoading(false);
      }
    };

    setQuote(null);
    setLoading(true);
    setError(null);
    void load();
    timer = setInterval(() => void load(), pollMs);
    return () => {
      cancelled = true;
      if (timer) clearInterval(timer);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [symbol, pollMs, retryCount, adapter]);

  return { quote, loading, error, retry };
}
