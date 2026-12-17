const http = require('http');
const { chromium } = require('playwright');

const PANEL_URL = 'https://forwardbot.us.cc';
const WORKER_KEY = 'ZV_MASTER_WORKER_998877';

// Dummy HTTP server taaki Render service ko 24/7 active rakhe
const PORT = process.env.PORT || 3000;
http.createServer((req, res) => {
  res.writeHead(200, { 'Content-Type': 'text/plain' });
  res.end('ZoomVault.io Cloud Worker Online');
}).listen(PORT, () => console.log(`Health server running on port ${PORT}`));

const sleep = (ms) => new Promise(r => setTimeout(r, ms));

async function runOrder(browser, job) {
  console.log(`[ORDER #${job.id}] Deploying ${job.names.length} bots to Meeting ${job.meeting_id}`);
  const contexts = [];
  let joined = 0;

  for (let i = 0; i < job.names.length; i++) {
    const name = job.names[i];
    try {
      // Har bot ke liye 100% alag browser profile (zero cookie conflict)
      const context = await browser.newContext({
        viewport: { width: 800, height: 600 },
        userAgent: `Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/131.0.${100 + i}.0 Safari/537.36`
      });
      const page = await context.newPage();
      await page.route('**/*.{png,jpg,jpeg,gif,svg,mp4,woff,woff2}', r => r.abort());

      const targetUrl = `${PANEL_URL}/bot_client.html?v=${Date.now()}&idx=${i + 1}&mn=${encodeURIComponent(job.meeting_id)}&pwd=${encodeURIComponent(job.passcode || '')}&name=${encodeURIComponent(name)}`;
      await page.goto(targetUrl, { waitUntil: 'domcontentloaded', timeout: 25000 });

      contexts.push({ context, name });
      joined++;
      console.log(`[+] (${joined}/${job.names.length}) ${name} joined`);

      const res = await fetch(`${PANEL_URL}/worker_api.php?action=update_progress&key=${WORKER_KEY}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ order_id: job.id, joined, status: 'running' })
      });
      const check = await res.json();
      if (check.stop) break;

      await sleep(1500);
    } catch (err) {
      console.log(`[-] Failed ${name}: ${err.message}`);
    }
  }

  await fetch(`${PANEL_URL}/worker_api.php?action=update_progress&key=${WORKER_KEY}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ order_id: job.id, joined, status: 'completed' })
  });

  // 45 min tak bots meeting mein hold rakhein (ya Stop dabane tak)
  for (let t = 0; t < 270; t++) {
    await sleep(10000);
    const stRes = await fetch(`${PANEL_URL}/worker_api.php?action=order_status&id=${job.id}`);
    const st = await stRes.json();
    if (st.status === 'stopped') break;
  }

  for (const c of contexts) {
    await c.context.close().catch(() => {});
  }
  console.log(`[ORDER #${job.id}] Released cleanly.`);
}

async function startWorker() {
  console.log('=== ZoomVault.io Cloud Cluster Started ===');
  const browser = await chromium.launch({
    headless: true,
    args: ['--no-sandbox', '--disable-dev-shm-usage', '--mute-audio']
  });

  while (true) {
    try {
      const res = await fetch(`${PANEL_URL}/worker_api.php?action=fetch_job&key=${WORKER_KEY}`);
      const data = await res.json();
      if (data.job) runOrder(browser, data.job);
    } catch (e) {}
    await sleep(3000);
  }
}

startWorker();
