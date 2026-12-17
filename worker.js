const http = require('http');
const { chromium } = require('playwright');

const PANEL_URL = 'https://forwardbot.us.cc';
const WORKER_KEY = 'ZV_MASTER_WORKER_998877';

// Keep Render Web Service alive
const PORT = process.env.PORT || 3000;
http.createServer((req, res) => {
  res.writeHead(200, { 'Content-Type': 'text/plain' });
  res.end('ZoomVault.io Direct Web Client Worker Online');
}).listen(PORT, () => console.log(`Health server running on port ${PORT}`));

const sleep = (ms) => new Promise(r => setTimeout(r, ms));

async function runOrder(browser, job) {
  const mn = String(job.meeting_id).replace(/[^0-9]/g, '');
  const pwd = String(job.passcode || '').trim();
  console.log(`\n[ORDER #${job.id}] Direct Web Join: ${job.names.length} bots -> Meeting ${mn}`);

  const contexts = [];
  let joined = 0;

  for (let i = 0; i < job.names.length; i++) {
    const name = job.names[i];
    let context = null;
    try {
      // 100% isolated browser profile per bot (no shared cookies)
      context = await browser.newContext({
        viewport: { width: 1024, height: 720 },
        userAgent: `Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.${100 + (i % 50)}.0 Safari/537.36`
      });
      const page = await context.newPage();

      // Block heavy media/fonts to save RAM
      await page.route('**/*.{png,jpg,jpeg,gif,svg,mp4,webm,woff,woff2}', r => r.abort());

      // Direct Zoom Web Client URL (bypasses SDK & Signature completely)
      const joinUrl = pwd
        ? `https://app.zoom.us/wc/join/${mn}?pwd=${encodeURIComponent(pwd)}`
        : `https://app.zoom.us/wc/join/${mn}`;

      await page.goto(joinUrl, { waitUntil: 'domcontentloaded', timeout: 30000 });
      await sleep(2500);

      // Handle cookie/terms banners if shown
      const agreeBtn = page.locator('#onetrust-accept-btn-handler, button:has-text("Accept"), button:has-text("I Agree")').first();
      if (await agreeBtn.isVisible({ timeout: 2000 }).catch(() => false)) {
        await agreeBtn.click().catch(() => {});
        await sleep(800);
      }

      // Fill participant name
      const nameInput = page.locator('#input-for-name, input[name="inputname"], input[placeholder*="name" i]').first();
      await nameInput.waitFor({ state: 'visible', timeout: 15000 });
      await nameInput.fill(name);

      // If passcode input is still visible on page, fill it
      if (pwd) {
        const pwdInput = page.locator('#input-for-pwd, input[type="password"]').first();
        if (await pwdInput.isVisible({ timeout: 1500 }).catch(() => false)) {
          await pwdInput.fill(pwd);
        }
      }

      // Click Join button
      const joinBtn = page.locator('button.preview-join-button, button:has-text("Join")').first();
      await joinBtn.click();
      await sleep(3000);

      contexts.push({ context, name });
      joined++;
      console.log(`  [+] (${joined}/${job.names.length}) ${name} joined via Direct Web Client`);

      const res = await fetch(`${PANEL_URL}/worker_api.php?action=update_progress&key=${WORKER_KEY}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ order_id: job.id, joined, status: 'running' })
      });
      const check = await res.json();
      if (check.stop) {
        console.log(`[ORDER #${job.id}] Stopped by user.`);
        break;
      }

      await sleep(1500);
    } catch (err) {
      console.log(`  [-] Failed for ${name}: ${err.message}`);
      if (context) await context.close().catch(() => {});
    }
  }

  await fetch(`${PANEL_URL}/worker_api.php?action=update_progress&key=${WORKER_KEY}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ order_id: job.id, joined, status: 'completed' })
  });

  console.log(`[ORDER #${job.id}] Finished joining: ${joined}/${job.names.length}. Holding seats for 45 mins.`);

  for (let t = 0; t < 270; t++) {
    await sleep(10000);
    try {
      const stRes = await fetch(`${PANEL_URL}/worker_api.php?action=order_status&id=${job.id}`);
      const st = await stRes.json();
      if (st.status === 'stopped') break;
    } catch (e) {}
  }

  for (const c of contexts) {
    await c.context.close().catch(() => {});
  }
  console.log(`[ORDER #${job.id}] All sessions closed.`);
}

async function startWorker() {
  console.log('=== ZoomVault.io Direct Web Client Worker Started ===');
  const browser = await chromium.launch({
    headless: true,
    args: ['--no-sandbox', '--disable-setuid-sandbox', '--disable-dev-shm-usage', '--disable-gpu', '--mute-audio']
  });

  while (true) {
    try {
      const res = await fetch(`${PANEL_URL}/worker_api.php?action=fetch_job&key=${WORKER_KEY}`);
      const data = await res.json();
      if (data.job) {
        await runOrder(browser, data.job);
      }
    } catch (e) {}
    await sleep(3000);
  }
}

startWorker();
