import React, { Suspense, lazy } from 'react';
import ReactDOM from 'react-dom/client';
import './index.css';

// Milestone 6 Dec — code-splitting: the whole terminal (Solana wallet
// adapters + web3.js + the ~6 MB Drift SDK) loads as ONE lazy chunk, so
// the first paint is a tiny shell + loading state instead of a 5.9 MB
// blocking bundle. The chunk starts loading immediately on mount, so
// there is no extra user action — just a faster first paint.
// The DEVNET banner lives in the fallback too, so it is visible from
// the very first paint, before the chunk arrives.
const App = lazy(() => import('./App'));

function LoadingShell() {
  return (
    <div className="min-h-screen bg-[#0a0e14] text-gray-200">
      <header className="flex items-center justify-between border-b border-gray-800 px-4 py-3">
        <div className="flex items-center gap-3">
          <span className="text-xl font-bold tracking-tight text-white">
            Perp<span className="text-[#14f195]">Pilot</span>
          </span>
          <span className="rounded-full border border-amber-500/40 bg-amber-500/10 px-2 py-0.5 text-xs font-medium text-amber-300">
            DEVNET — no real funds
          </span>
        </div>
      </header>
      <main className="mx-auto max-w-6xl p-4">
        <div className="skeleton mb-4 h-8 w-56 rounded-lg" />
        <div className="grid gap-4 lg:grid-cols-[1fr_340px]">
          <div className="skeleton h-72 rounded-xl" />
          <div className="grid gap-4">
            <div className="skeleton h-44 rounded-xl" />
            <div className="skeleton h-64 rounded-xl" />
          </div>
        </div>
        <p className="mt-6 text-center text-sm text-gray-500">
          Loading PerpPilot terminal…
        </p>
      </main>
    </div>
  );
}

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <Suspense fallback={<LoadingShell />}>
      <App />
    </Suspense>
  </React.StrictMode>,
);
