// Record the PerpPilot demo video (max 3 min) with Playwright.
// All scenes are LOCAL (the VM browser cannot use the egress proxy):
//   - the app runs on the Vite dev server (localhost:5173) with the RPC
//     forwarder (localhost:8787) so prices are real devnet data.
//   - the E2E terminal log + on-chain proof are local HTML files.
// Captions are injected as a fixed overlay so the video narrates itself.
// Output: a .webm in the video dir (converted to .mp4 with ffmpeg after).
const { chromium } = require('/home/hatch/muse-web3-bot/node_modules/playwright');

const VIDEO_DIR = '/home/hatch/workspace/hackathon-solana-perps/docs/demo/video';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const CAPTION_CSS = `
#pp-caption{position:fixed;left:50%;bottom:22px;transform:translateX(-50%);z-index:999999;
max-width:1120px;background:rgba(5,8,12,.88);color:#fff;font-family:system-ui,-apple-system,'Segoe UI',sans-serif;
font-size:19px;line-height:1.45;font-weight:600;padding:12px 20px;border-radius:12px;
border:1px solid rgba(255,255,255,.18);text-align:center;box-shadow:0 6px 24px rgba(0,0,0,.45);}
#pp-caption small{display:block;font-size:13px;font-weight:500;color:#9fb3c8;margin-top:2px;}
`;

async function setCaption(page, html) {
  await page.evaluate((h) => {
    let el = document.getElementById('pp-caption');
    if (!el) {
      el = document.createElement('div');
      el.id = 'pp-caption';
      document.body.appendChild(el);
    }
    el.innerHTML = h;
  }, html);
}

async function injectCaptionCSS(page) {
  await page.addStyleTag({ content: CAPTION_CSS });
}

const main = async () => {
  const browser = await chromium.launch({
    headless: true,
    args: ['--no-sandbox', '--disable-dev-shm-usage'],
  });
  const context = await browser.newContext({
    viewport: { width: 1280, height: 720 },
    recordVideo: { dir: VIDEO_DIR, size: { width: 1280, height: 720 } },
  });
  const page = await context.newPage();

  // Scene 1 — live demo on localhost (real UI + real devnet prices via forwarder) — 50s
  await page.goto('http://localhost:5173/', { waitUntil: 'domcontentloaded', timeout: 60000 });
  await injectCaptionCSS(page);
  await setCaption(page, 'PerpPilot — a perpetuals trading terminal on Solana devnet<small>Powered by Drift Protocol · Solana Perps + Prediction Markets Hackathon</small>');
  try {
    await page.waitForSelector('text=Mark price:', { timeout: 45000 });
    await page.waitForFunction(() => {
      const el = [...document.querySelectorAll('span')].find((s) => s.textContent && s.textContent.includes('Mark price:'));
      return el && /\$\d/.test(el.textContent);
    }, { timeout: 45000 });
    console.log('price loaded');
  } catch { console.log('price did not load in time — continuing'); }
  await sleep(14000);
  await page.evaluate(() => window.scrollTo({ top: 380, behavior: 'smooth' }));
  await sleep(4000);
  await setCaption(page, 'Connect → fund → trade: one screen, three steps<small>Free devnet dUSDT faucet · deposit into Drift · market long/short with leverage</small>');
  await page.evaluate(() => window.scrollTo({ top: 700, behavior: 'smooth' }));
  await sleep(14000);
  await page.evaluate(() => window.scrollTo({ top: 0, behavior: 'smooth' }));
  await sleep(10000);

  // Scene 2 — E2E terminal log (35s)
  await page.goto('file:///home/hatch/workspace/hackathon-solana-perps/docs/demo/e2e-terminal.html', { waitUntil: 'domcontentloaded' });
  await injectCaptionCSS(page);
  await setCaption(page, 'Real on-chain flow — verified end-to-end on Drift devnet<small>Faucet 50 dUSDT → deposit 10 dUSDT → market LONG 0.1 SOL → close · every step finalized</small>');
  await sleep(20000);
  await page.evaluate(() => window.scrollTo({ top: 320, behavior: 'smooth' }));
  await sleep(15000);

  // Scene 3 — on-chain proof (30s)
  await page.goto('file:///home/hatch/workspace/hackathon-solana-perps/docs/demo/onchain-proof.html', { waitUntil: 'domcontentloaded' });
  await injectCaptionCSS(page);
  await setCaption(page, 'Every step is a confirmed devnet transaction<small>Verify any signature on Solscan (devnet) · program vELoC1audYbSYVRXn1vPaV8Axoa9oU6BYmNGZZBDZ1P</small>');
  await sleep(30000);

  // End card (12s)
  await page.setContent(`<html><body style="margin:0;background:#0a0e14;color:#fff;font-family:system-ui,sans-serif;display:flex;flex-direction:column;align-items:center;justify-content:center;height:100vh;text-align:center;">
    <div style="font-size:44px;font-weight:800;">PerpPilot</div>
    <div style="font-size:20px;color:#9fb3c8;margin-top:10px;">Solana perps terminal · Drift devnet</div>
    <div style="font-size:18px;margin-top:28px;">Live demo: <b>perppilot-one.vercel.app</b></div>
    <div style="font-size:18px;margin-top:8px;">Repo: <b>github.com/lalangweb3/perppilot</b></div>
    <div style="font-size:15px;color:#8b949e;margin-top:28px;">Devnet only — no real funds. Built for the Solana Perps + Prediction Markets Hackathon.</div>
  </body></html>`);
  await injectCaptionCSS(page);
  await setCaption(page, 'Try it: perppilot-one.vercel.app');
  await sleep(12000);

  await context.close();
  await browser.close();
  console.log('VIDEO RECORDED to', VIDEO_DIR);
};
main().catch((e) => { console.error('VIDEO FAILED:', e); process.exit(1); });
