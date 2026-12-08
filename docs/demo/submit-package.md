# PerpPilot — Submit Package (Solana Perps + Prediction Markets Hackathon)

**Deadline: Rabu 9 Des 2026, 04:00 WIB.** Submit HANYA setelah OK Yoga.
Jangan submit ke platform sebelum Yoga menyetujui.

## Links (siap kirim)

| Item | Link |
| --- | --- |
| Live demo (publik, tanpa login) | https://perppilot-one.vercel.app |
| GitHub repo | https://github.com/lalangweb3/perppilot |
| Video demo (≤3 menit) | `docs/demo/perppilot-demo.mp4` (di repo) — **masih perlu diunggah ke YouTube (unlisted) untuk link submit; lihat "Video" di bawah** |
| Hackathon | https://hackathons.solana.com/hackathons/perps-and-prediction-markets |
| Track | Main Track (Perps) |

## Team username (belum di-set di pendaftaran)

Pendaftaran hackathon memakai Google `sakisan445@gmail.com`, nama "Sakisan",
dan field **"Pick a username…" masih kosong**. Usulan:

- **Username tim: `perppilot`** (cocok dengan nama proyek + repo + domain demo).
  Alternatif bila sudah dipakai: `perppilot-dev`, `sakisan-perppilot`.
- **Cara set:** buka https://hackathons.solana.com → login (Google sakisan445)
  → profil / pengaturan tim → isi username → simpan. Jangan ubah apa pun
  selain username tanpa OK Yoga. (Muse tidak mengubah pendaftaran.)

## Yang sudah diverifikasi on-chain (devnet, 8 Des 2026)

Program Drift beta `vELoC1audYbSYVRXn1vPaV8Axoa9oU6BYmNGZZBDZ1P`,
throwaway wallet `Hi2DMEAS3We6DtjxUhzav5vFJM9hRDuNENWD7295qjwL`:

| Step | Tx (devnet) |
| --- | --- |
| Faucet mint 50 dUSDT | `3bvH6cMnuEofibeS4sAZZtZYuqAq83hDNoDgAoM2jjxVYqVrjZrLLR2yep7B8AzfjWVtg9edznQPSwcvmtBw7Ms` |
| Deposit 10 dUSDT | `4wJvguF3kuWzoXHMsiqrPcm3m1oGBybjpU24jeurZ2cUMbhGtNvXRb4ffV7jBqXDno6nggad8chHiaUXHT3WwJtM` |
| Market LONG 0.1 SOL | `2JaojqiqZYQYsaqQ3obBAaTQR6brtiBa6krPuv3bPPMgjutchAAwrEW8QY9YjPBrP9CKT1ocxe84khwY2vfbc38G` |
| Market SHORT 0.1 SOL (close) | `4kiNGeUDNXN35Gj9Gq3KWbQA4o9hcFYRFHFP2o2CAgUyhYA6YynajZZq5Ey8K8sKW2RVY9rUxVvz5Au9BfzUVSUq` |

Semua `finalized`. Reproduce: `node scripts/trade-e2e-beta-devnet.mjs`.

## Yang harus diketahui juri (jujur, di README)

- **Fill terblokir oracle devnet Drift (bukan bug PerpPilot):** oracle
  PythLazer beta stale ~100k slot → AMM tolak semua fill. Order terbuka
  dan tx confirm, posisi belum terisi sampai Drift refresh feed devnet.
  Trader lain di program beta mengalami hal yang sama (tx mereka
  menunjukkan log identik).
- **Hanya SOL-PERP** (market 0) yang terverifikasi di program beta.
  BTC/ETH-PERP belum di-wire.
- **Kolateral dUSDT** (bukan USDC) — quote asset program beta.
- **Withdraw** ikut terdampak saat oracle stale (error 6078).

## Video

- File: `docs/demo/perppilot-demo.mp4` (≤3 menit, 1280×720).
- Cara buat ulang: `node docs/demo/record-video.cjs` (butuh dev server +
  RPC forwarder jalan; lihat header file). Lalu konversi:
  `ffmpeg -i docs/demo/video/<file>.webm -c:v libx264 -pix_fmt yuv420p -c:a aac docs/demo/perppilot-demo.mp4`
- **Untuk submit, unggah mp4 ke YouTube (unlisted) dan pakai link itu.**
  Upload tidak bisa dilakukan dari VM ini (butuh login Google/YouTube) —
  Yoga / agen utama yang mengunggah.

## Checklist sebelum submit

- [ ] Video sudah diunggah ke YouTube (unlisted) dan link dimasukkan.
- [ ] Username tim `perppilot` sudah di-set di pendaftaran.
- [ ] Live demo https://perppilot-one.vercel.app terbuka tanpa login
  (JANGAN pakai perppilot.vercel.app — itu build lama yang berbeda).
- [ ] Repo sudah push commit terbaru (branch master) + deploy Vercel terbaru live.
- [ ] OK Yoga untuk submit.
