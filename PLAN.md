# PLAN — PerpPilot: Solana Perps + Prediction Markets Hackathon (Fase 1)

**Status:** Fase 1 — riset + konsep + rencana + scaffold dasar.
**Tanggal:** Rabu, 2 Des 2026 (~19:30 WIB). **Deadline submit: Rabu, 9 Des 2026, 04:00 WIB**
(Selasa 8 Des 16:00 ET). Penjurian s.d. 15 Des, pemenang 16 Des.
**Pendaftaran:** SELESAI 2 Des 19:17 WIB — akun `sakisan445@gmail.com` ("Sakisan"),
status Registered, 1.241 pendaftar. Username tim belum di-set.
**Repo lokal:** `~/workspace/hackathon-solana-perps/` (git lokal; BELUM deploy/publish).
**Submit:** TIDAK dilakukan di fase ini — hanya setelah OK Yoga.

---

## 1. Aturan resmi (sumber primer)

Sumber: https://hackathons.solana.com/hackathons/perps-and-prediction-markets
(dibaca 2 Des 2026; halaman di-crawl 2 Des 11:52 UTC).

### Main track — $50.000 (Solana Foundation)

| Peringkat | Hadiah |
|---|---|
| 1st | $9.900 |
| 2nd | $9.000 |
| 3rd | $8.500 |
| 4th | $8.000 |
| 5th | $7.500 |
| 6th | $7.100 |

### Sponsor bounties

- **PREDICT pm-AMM — $1.000**, berupa **INVESTASI** (bukan grant) + dukungan
  raise s.d. $25.000 di Backable. Syarat: pm-AMM harus bagian inti produk,
  bukan fitur sampingan/mock; repo publik + demo singkat. **Kriteria
  penilaian: Traction berbobot TERBESAR** — jumlah user, trade, volume, dan
  fee nyata on-chain di pm-AMM ("Show us the numbers"). Juga dinilai: alasan
  memakai pm-AMM vs alternatif, narasi, kedalaman integrasi, produk yang
  jalan end-to-end, potensi standalone. Bila tidak ada submission yang
  memenuhi bar, tidak ada pemenang.
- **Helius** — Developer plan gratis 1 bulan (10M credits/bln, 50 rps).
  Klaim: daftar di dashboard.helius.dev, lalu submit proyek dengan email
  yang sama di kolom "How can judges reach you?".
- **OrbitFlare** — Developer plan gratis 1 minggu. Klaim: daftar di
  orbitflare.com, join Discord, buka tiket support dengan email + nama
  hackathon. Tanpa kartu.

### Penilaian main track (satu pertanyaan)

> **"Could this be a real product that people will actually use?"**

Juri (World, Phoenix, Solflare) menilai: user/problem nyata, demo
end-to-end yang jalan, alasan produk ini ada di Solana, dan kualitas
eksekusi. Proyek baru maupun fitur baru di proyek lama boleh — yang dinilai
adalah yang dibangun selama hackathon.

### Cara submit

Register → **Submit Project** sebelum deadline. Wajib ≥1 link: GitHub, live
demo, atau video. Undang rekan tim dari form submit. Edit boleh sampai
tutup. Individu dan tim, satu submission per tim. Komponen open-source boleh
bila dinyatakan.

### Yang boleh dibangun

Perps (DEX/order book, margin/risk, likuidasi), prediction markets (desain
pasar baru, AMM, resolusi/oracle), trading (terminal, agregator, bot, mobile),
infrastruktur (price feed, analitik, risk dashboard), consumer (social/copy
trading). Saran resmi: **"Pick one wedge and make it excellent."**

---

## 2. Rekomendasi track: MAIN TRACK SAJA (bukan bounty PREDICT)

**Keputusan: kejar main track $50.000. Jangan kejar bounty PREDICT pm-AMM.**

Alasan jujur:

1. **Traction adalah bobot terbesar bounty PREDICT** — juri menilai jumlah
   user, trade, volume, dan fee NYATA on-chain di pm-AMM. Dalam 6 hari,
   dari nol, tanpa anggaran marketing, tanpa komunitas, dan tanpa dana
   mainnet (aturan FREE-first), mendatangkan user sungguhan yang trading
   dengan uang nyata di produk baru praktis tidak mungkin.
2. **Hadiahnya investasi, bukan grant** — $1.000 masuk sebagai investasi ke
   proyek + kewajiban raise lanjutan. Nilainya kecil dibanding beban
   (bangun integrasi pm-AMM dari nol + cari traction), dan mengikat secara
   bisnis.
3. **Risiko teknis ganda** — pm-AMM adalah protokol baru (predict-pm-amm.dev)
   dengan dokumentasi/SDK yang belum teruji seluas Drift; membangun
   integrasi inti yang benar dalam 6 hari sambil mengejar traction adalah
   dua taruhan sekaligus.
4. **Main track justru cocok dengan kekuatan kita** — satu produk yang
   benar-benar bisa dipakai + demo end-to-end jalan + eksekusi rapi adalah
   persis kriteria main track, dan bisa dicapai dalam 6 hari dengan integrasi
   yang sudah matang (Drift).

**Yang tidak mungkin (disampaikan jujur):** menang bounty PREDICT, meraih
traction mainnet nyata dalam 6 hari, atau bersaing dengan tim yang sudah
punya produk + komunitas. **Yang mungkin:** masuk 6 besar main track dengan
terminal yang rapi, jujur, dan demo-nya benar-benar jalan.

---

## 3. Konsep produk: PerpPilot

**Nama:** PerpPilot — terminal trading perpetuals yang bersih dan cepat di
Solana devnet, ditenagai Drift Protocol.

**Masalah (user nyata):** Perp DEX itu kuat tapi menakutkan — terminal penuh
sesak, jargon, dan jalan panjang dari "punya wallet" ke "trade pertama".
Trader baru kabur sebelum posisi pertama.

**Produk:** Satu layar, tiga langkah — **connect → fund (faucet gratis) →
trade.** Harga live, long/short sekali klik dengan slider leverage, dan tabel
posisi dengan PnL + harga likuidasi — semuanya transaksi on-chain sungguhan
lewat Drift di devnet.

### Fitur inti (maksimal 3 + 1 stretch)

1. **Wallet connect + onboarding devnet** — Phantom / Solflare, faucet SOL
   + devnet USDC, deposit collateral ke Drift (semua gratis, semua devnet).
2. **Trade SOL-PERP** — market long/short, slider leverage, harga mark
   live, tiap order menampilkan tx signature + link Solscan devnet.
   (BTC/ETH-PERP sebagai stretch bila waktu cukup.)
3. **Positions & PnL** — posisi terbuka, unrealized PnL, harga likuidasi,
   close sekali klik.
4. *(Stretch)* Riwayat order, limit order, multi-market.

### Stack

- Vite + React 18 + TypeScript + Tailwind v4 (deploy statis ke Vercel gratis)
- `@solana/web3.js` + `@solana/wallet-adapter-*` (Phantom, Solflare)
- `@drift-labs/sdk` (pin `2.156.0` stable — see §5)
- Pyth oracle (via Drift) untuk harga mark + funding rate
- Devnet RPC publik (bisa diganti endpoint Helius gratis bila diklaim)

### Alur demo (60 detik)

1. Buka live demo → **Connect** Phantom/Solflare (wallet di mode devnet).
2. **Get devnet SOL + USDC** (tombol faucet) → **Deposit** ke Drift.
3. Pilih SOL-PERP, atur size + leverage → **Long** → sign → posisi muncul
   dengan entry price, PnL live, dan link Solscan devnet.
4. Harga bergerak → PnL berubah → **Close** → realized PnL + link tx.

### Kenapa Drift, bukan Jupiter Perps (bukti riset 2 Des)

| | Drift Protocol | Jupiter Perps |
|---|---|---|
| SDK TypeScript resmi | ✅ `@drift-labs/sdk` di npm, `initialize({ env: 'devnet' })` | ❌ Tidak ada SDK TS first-party; API resmi masih WIP ("work in progress") |
| Devnet | ✅ Deployment devnet + **faucet USDC** | ❌ **Tidak ada devnet pool** (terkonfirmasi di rencana implementasi publik: "Jupiter Perps does not have a devnet pool") |
| Model eksekusi | Fill langsung via program | Request-execute 2-tx + keeper off-chain |
| Cocok demo gratis 6 hari | ✅ Ya | ❌ Tidak — butuh mainnet (= dana nyata, dilarang) |

Sumber: docs/SDK Drift (`drift-labs.github.io`, npm `@drift-labs/sdk`),
`developers.jup.ag/docs/perps`, rencana implementasi Hedgents/fleet
(2026-05-06) yang mendokumentasikan ketiadaan devnet pool Jupiter Perps.

### Kenapa di Solana (untuk juri)

Finalitas sub-detik + fee nyaris nol membuat terminal trading real-time
mungkin; UX yang sama tidak bisa jalan di chain yang lambat/mahal. Semua
settlement (deposit, order, posisi, PnL) terjadi on-chain lewat program
Drift, oracle Pyth, dan wallet Solana — bukan simulasi di server.

---

## 4. Rencana build harian (2–8 Des)

| Hari | Milestone | Keluar |
|---|---|---|
| **2 Des (malam)** | Fase 1: riset + konsep + PLAN.md + scaffold (struktur, README, kerangka UI) + smoke test Drift devnet | PLAN.md, scaffold jalan (`npm run build` hijau) |
| **3 Des** | Integrasi baca: DriftClient devnet, harga mark SOL-PERP live, verifikasi indeks market devnet, klaim Helius gratis (opsional) | Harga live di UI |
| **4 Des** | Eksekusi trade: deposit collateral + market long/short + leverage, tx link Solscan devnet | Trade pertama end-to-end di devnet |
| **5 Des** | Positions & PnL + close; riwayat order | Siklus trade lengkap jalan |

### Milestone 4 — SELESAI 3 Des 2026 (commit `feat: trade execution`)

- `src/lib/drift.ts`: `ensureUserAccount` / `hasDriftUserAccount`
  (`addUser()` — `hasUser()` saja tidak cukup, hanya cek map lokal),
  `mintDevnetUsdc`, `fundAccountWithFaucet` (faucet + init + deposit
  1 tx via `initializeUserAccountForDevnet`), `depositCollateral`,
  `withdrawCollateral`, `fetchAccountSummary`, `placeMarketOrder`
  (market long/short, `base = floor(size/mark × 1e9)`), `fetchPositions`
  (fondasi read-only untuk M5; harga likuidasi masih TODO M5).
- Leverage: Drift cross-margin, tanpa parameter leverage per order —
  slider = margin yang dikomit (`size/leverage`), order butuh free
  collateral ≥ `max(size/leverage, size × marginRatioInitial/10000)`
  (SOL-PERP initial margin 5,00% — diverifikasi dari market account).
- Faucet USDC devnet TERVERIFIKASI: program token-faucet
  `V4v1mQiAdLz4qwckEb45WqHYceYizoib39cDBHSWfaB`, mint USDC
  `8zGuJQqwhZafTah7Uc7Z4tXRnguqkn5KLFAP8oV6PHe2` — PDA mint-authority
  turunannya cocok dengan mint authority on-chain; `mint_to_user`
  tanpa cap per panggilan. Fallback: aplikasi Drift devnet
  (https://app.drift.trade → Deposit → Faucet).
- Verifikasi: `npm run build` HIJAU; `npm run smoke:drift` PASS (M3
  utuh, mark $89,52); `npm run verify:instructions` PASS — instruksi
  faucet-mint (350 B), init-user (395 B), placePerpOrder LONG (408 B)
  berhasil dibangun + diserialisasi tanpa broadcast.
- **E2E on-chain BELUM tuntas (blocker): RPC `requestAirdrop` devnet
  TUTUP (410 Gone) — SOL faucet hanya lewat web
  https://faucet.solana.com. Skrip `npm run trade:e2e` sudah siap dan
  sudah menguji jalur blokirnya: keypair throwaway tersimpan di
  `scripts/.e2e-throwaway-keypair.json` (gitignored),
  alamat `Hi2DMEAS3We6DtjxUhzav5vFJM9hRDuNENWD7295qjwL` — danai 2 SOL
  devnet via browser lalu re-run untuk eksekusi penuh (faucet → deposit
  → long → posisi → close → withdraw). Alternatif: klaim Helius gratis
  (bagian dari hackathon) untuk RPC + faucet.
| **6 Des** | Polish UI (tema terminal gelap, mobile), error handling, deploy preview Vercel | Demo live di Vercel |
| **7 Des** | Uji end-to-end penuh dengan wallet fresh; perbaiki bug; rekam video demo (maks 3 mnt) | Video demo + demo stabil |
| **8 Des** | README final (setup, "How Solana is used", screenshot), paket submit; **submit hanya setelah OK Yoga** | Submission terkirim sebelum 9 Des 04:00 WIB |

### Milestone 5 — SELESAI 3 Des 2026 (commit `feat: positions and pnl`)

- `src/lib/drift.ts`: `fetchPositions` lengkap — mark price live per
  posisi + harga likuidasi dari SDK (`User.liquidationPrice`,
  Maintenance; rumus `oracle − freeCollateral×QUOTE_PRECISION /
  freeCollateralDelta`, -1 → "—"); `closePosition` (SDK
  `closePosition` = market order berlawanan reduce-only penuh) +
  realized PnL (estimasi = unrealized PnL pra-close, eks. fee);
  `SessionOrderRecord` — riwayat order SESI ini saja (on-chain history
  butuh EventSubscriber/indexer, tidak praktis dari klien ini).
- `src/lib/usePositions.ts` (baru): polling posisi 2 detik, cadence
  sama dengan harga live. `src/App.tsx`: tabel Positions live (side,
  size + notional, entry, mark, unrealized PnL hijau/merah, liq price,
  tombol Close per posisi + tx Solscan + realized PnL), seksi Order
  history sesi ini.
- Verifikasi: `npm run build` HIJAU; `npm run smoke:drift` PASS (mark
  $89,52); `npm run verify:instructions` PASS — instruksi close
  (reduce-only, 408 B) + probe matematika liq ($79,2618 untuk long 1
  SOL + $10 free collateral; -1 saat harga akan negatif).
- **E2E on-chain MASIH terblokir pendanaan** (RPC airdrop 410;
  alamat throwaway Hi2DMEAS3We6DtjxUhzav5vFJM9hRDuNENWD7295qjwL, saldo
  0 SOL) — close + liq price posisi nyata belum teruji end-to-end;
  butuh klaim manual 2 SOL di faucet.solana.com lalu `npm run trade:e2e`.

Pengingat deadline sudah dipasang (cron 8 Des 19:00 WIB).

---

## 5. Risiko terbesar

### ✅ TERVERIFIKASI 2 Des malam — smoke test Drift devnet: PASSED

`npm run smoke:drift` (read-only, tanpa dana) berhasil setelah pin SDK yang
benar: program devnet `dRiftyHA39MWEi3m9aunc5MzRF1JYuBsbn6VPcn33UH`,
`DriftClient.subscribe()` OK, Market 0 = **SOL-PERP**, harga oracle
89.518202 (slot 520114939). **Temuan penting: SDK beta (`latest`
2.163.0-beta.13) SALAH untuk devnet** — ia mengarah ke program
`vELoC1audYbSYVRXn1vPaV8Axoa9oU6BYmNGZZBDZ1P` dan `subscribe()` gagal
decode Borsh (`Union.decode` null). Solusi: pin **stable `2.156.0`**
(dist-tag `stable`). Satu catatan: smoke test memunculkan `ws error ...
wrong version number` — itu artefak proxy egress VM (wss tidak lolos
proxy), bukan masalah produk; demo jalan di browser pengguna, bukan di VM.
Risiko ini SUDAH tertutup di fase 1; risiko sisa di bawah ini masih berlaku.

1. **Drift devnet tidak stabil / market devnet kosong** — devnet bisa
   reset, market bisa illiquid, faucet bisa kering. Mitigasi: smoke test
   dini (2 Des malam); fallback ke harga Pyth + mode "simulasi on-chain
   tercatat" bila AMM devnet macet; jangan pernah pindah ke mainnet.
2. **SDK Drift di browser (polyfill Buffer/process)** — SDK Node-centric;
   build browser butuh `vite-plugin-node-polyfills`. Sudah dipasang di
   scaffold; risiko sisa: error runtime saat subscribe. Mitigasi: uji
   subscribe di smoke test + build milestone Dec 3.
3. **RPC devnet publik rate-limit** — `api.devnet.solana.com` lambat /
   429 saat ramai. Mitigasi: klaim Helius Developer gratis (1 bulan,
   tanpa kartu, bagian dari hackathon) untuk endpoint sendiri.
4. **Waktu: 6 hari untuk produk + video + submit** — scope creep adalah
   musuh utama. Mitigasi: fitur dibekukan di 3 inti; stretch hanya bila
   1–3 selesai lebih awal; video direkam 7 Des apa pun keadaannya.
5. **Wallet judge di devnet** — juri harus ganti wallet ke devnet + ambil
   faucet untuk mencoba. Mitigasi: video demo menunjukkan alur lengkap
   tanpa perlu juri klik apa pun; README menjelaskan langkah 1-2-3 dengan
   link faucet.

## 6. Batasan yang dipegang

- FREE-first: tanpa layanan berbayar, tanpa kartu, tanpa dana mainnet.
  Demo HANYA devnet. Wallet utama Yoga tidak disentuh; tidak ada token
  mainnet, tidak ada deploy kontrak mainnet.
- Tidak ada submit ke platform hackathon sebelum OK Yoga.
- Tidak ada password/key/seed di chat; kredensial hanya via Secure Vault
  bila dibutuhkan (dan tanyakan dulu).
- Kode yang ditulis selama hackathon (2–8 Des) adalah yang di-submit;
  komponen open-source (Drift SDK, wallet adapter, Pyth) dinyatakan di
  README.

## 7. Status build (2 Des malam — koordinator)
- M3 harga live (64409da), M4 eksekusi trade (e9041ae), M5 posisi & PnL + close (47a26c2), M6 polish UI + code-split (62460d1) + config Vercel (8e10d80) — SEMUA selesai 2 Des malam, build hijau.
- Repo publik: https://github.com/lalangweb3/perppilot (dibuat + push 2 Des 20:2x WIB). Deploy Vercel BELUM live — butuh import repo di dashboard Vercel (akun sakisan445) karena CLI tidak terautentikasi di VM.
- E2E on-chain MASIH terblokir pendanaan: throwaway `Hi2DMEAS3We6DtjxUhzav5vFJM9hRDuNENWD7295qjwL` = 0 SOL; klaim 2 SOL devnet di faucet.solana.com lalu re-run `npm run trade:e2e`. Harus selesai sebelum demo 7 Des.

## 8. Status 8 Des malam — port ke program beta Drift (koordinator)
- **Program legacy `dRiftyHA39…` MATI untuk trading**: deposit gagal
  `SpotMarketNotFound` (6087); nol deposit/trade sukses sejak 3 Des.
  Program live di devnet adalah **beta** `vELoC1audYbSYVRXn1vPaV8Axoa9oU6BYmNGZZBDZ1P`
  (deposit/withdraw/order sukses 8 Des, diverifikasi dari tx on-chain).
- **SDK terbaru pun tidak bisa decode beta**: `2.163.0-beta.13` gagal
  decode `PerpMarket` (struct berubah: `name` di offset 424 vs ~1000 di
  IDL; PDA `state`/`driftSigner` beda seed dari SDK). Jadi instruksi
  dibangun manual dari IDL beta + template tx sukses
  (`src/lib/drift-beta.ts`, `scripts/trade-e2e-beta-devnet.mjs`).
- **E2E beta TERVERIFIKASI 8 Des malam** (throwaway `Hi2DMEAS…`, semua
  `finalized`): faucet 50 dUSDT (`3bvH6cMn…`), deposit 10 dUSDT
  (`4wJvguF3…`), LONG 0.1 SOL (`2Jaojqiq…`), CLOSE short 0.1 SOL
  (`4kiNGeUD…`). UI dialihkan ke `drift-beta.ts`; build hijau.
- **Blokir fill**: oracle PythLazer beta STALE (~100k slot) → AMM tolak
  semua fill (`oracle not valid for low risk fills`). Order terbuka
  (auction jalan) tapi posisi tidak terisi — masalah infra devnet Drift,
  bukan bug PerpPilot. Withdraw ikut terdampak saat oracle stale.
- **Live demo publik**: https://perppilot.vercel.app (domain produksi,
  tanpa login wall; URL deployment `perppilot-<hash>.vercel.app`
  terproteksi Vercel Authentication — jangan pakai untuk submit).
- Kolateral beta = **dUSDT** (bukan USDC); hanya **SOL-PERP** (market 0)
  yang terverifikasi. BTC/ETH-PERP belum di-wire.
