// Polls live open positions for the connected wallet.
// Re-fetches every `pollMs` (default 2s, same cadence as the price
// quote) so mark price, unrealized PnL and liquidation price move live.
// No wallet connected -> empty list, not an error.
import { useCallback, useEffect, useState } from 'react';
import { useWallet } from '@solana/wallet-adapter-react';
import type { IWallet } from '@drift-labs/sdk';
import { fetchPositions } from './drift-beta';
import type { PerpPosition } from './drift-beta';

export interface PositionsState {
  positions: PerpPosition[];
  loading: boolean;
  error: string | null;
  refresh: () => void;
}

export function usePositions(pollMs = 2000): PositionsState {
  const { connected, wallet } = useWallet();
  const [positions, setPositions] = useState<PerpPosition[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [refreshCount, setRefreshCount] = useState(0);

  const refresh = useCallback(() => setRefreshCount((c) => c + 1), []);

  const adapter = wallet?.adapter ?? null;

  useEffect(() => {
    let cancelled = false;
    let timer: ReturnType<typeof setInterval> | undefined;

    const load = async () => {
      if (!connected) {
        if (!cancelled) {
          setPositions([]);
          setError(null);
          setLoading(false);
        }
        return;
      }
      try {
        const ps = await fetchPositions(
          (adapter as unknown as IWallet | null) ?? null,
        );
        if (cancelled) return;
        setPositions(ps);
        setError(null);
        setLoading(false);
      } catch (e) {
        if (cancelled) return;
        setError(e instanceof Error ? e.message : String(e));
        setLoading(false);
      }
    };

    setLoading(true);
    void load();
    timer = setInterval(() => void load(), pollMs);
    return () => {
      cancelled = true;
      if (timer) clearInterval(timer);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [connected, pollMs, refreshCount, adapter]);

  return { positions, loading, error, refresh };
}
