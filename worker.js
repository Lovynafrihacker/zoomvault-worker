const http = require('http');
const { chromium } = require('playwright');

const PANEL_URL = 'https://forwardbot.us.cc';
const WORKER_KEY = 'ZV_MASTER_WORKER_998877';

const PORT = process.env.PORT || 3000;
http.createServer((req, res) => {
  res.writeHead(200, { 'Content-Type': 'text/plain' });
  res.end('ZoomVault.io Cloud Worker Online');
}).listen(PORT, () => console.log(`Health server running on port ${PORT}`));

const sleep = (ms) => new Promise(r => setTimeout(r, ms));

async function runOrder(browser, job) {
  console.log(`\n[ORDER #${job.id}] Starting ${job.names.length} bots for Meeting ${job.meeting_id}`);
  const contexts = [];
  let joined = 0;

  for (let i = 0; i < job.names.length; i++) {
    const name = job.names[i];
    try {
      const context = await browser.newContext({
        viewport: { width: 1024, height: 768 },
        userAgent: `Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/131.0.${100 + i}.0 Safari/537.36`
      });
      const page = await context.newPage();

      // Exact browser console aur page errors Render logs mein dikhayein
      page.on('console', msg => {
        if (msg.type() === 'error') console.log(`  [${name} CONSOLE ERR] ${msg.text()}`);
      });

      // Listen for bot_client.html postMessage status
      let joinResult = 'pending';
      await page.exposeFunction('reportBotStatus', (status, msg) => {
        joinResult = status;
        console.log(`  [${name}] Status: ${status} ${msg ? '-> ' + msg : ''}`);
      });

      await page.addInitScript(() => {
        const origPost = window.parent.postMessage.bind(window.parent);
        window.addEventListener('message', (e) => {
          if (e.data && e.data.status && window.reportBotStatus) {
            window.reportBotStatus(e.data.status, e.data.msg || '');
          }
        });
      });

      const targetUrl = `${PANEL_URL}/bot_client.html?v=${Date.now()}&idx=${i + 1}&mn=${encodeURIComponent(job.meeting_id)}&pwd=${encodeURIComponent(job.passcode || '')}&name=${encodeURIComponent(name)}`;
      await page.goto(targetUrl, { waitUntil: 'networkidle', timeout: 35000 }).catch(() => {});

      // Wait up to 12 seconds for Zoom SDK join confirmation
      for (let w = 0; w < 24; w++) {
        if (joinResult === 'joined' || joinResult === 'error') break;
        await sleep(500);
      }

      if (joinResult === 'joined') {
        contexts.push({ context, name });
        joined++;
        console.log(`  [+] CONFIRMED JOINED (${joined}/${job.names.length}): ${name}`);
      } else {
        console.log(`  [-] NOT JOINED: ${name} (Result: ${joinResult})`);
        await context.close().catch(() => {});
      }

      const res = await fetch(`${PANEL_URL}/worker_api.php?action=update_progress&key=${WORKER_KEY}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ order_id: job.id, joined, status: 'running' })
      });
      const check = await res.json();
      if (check.stop) break;

      await sleep(1500);
    } catch (err) {
      console.log(`  [-] CRASH ${name}: ${err.message}`);
    }
  }

  await fetch(`${PANEL_URL}/worker_api.php?action=update_progress&key=${WORKER_KEY}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ order_id: job.id, joined, status: 'completed' })
  });

  console.log(`[ORDER #${job.id}] Done. Confirmed Joined: ${joined}/${job.names.length}. Holding seats for 45 mins.`);

  for (let t = 0; t < 270; t++) {
    await sleep(10000);
    const stRes = await fetch(`${PANEL_URL}/worker_api.php?action=order_status&id=${job.id}`);
    const st = await stRes.json();
    if (st.status === 'stopped') break;
  }

  for (const c of contexts) {
    await c.context.close().catch(() => {});
  }
}

async function startWorker() {
  console.log('=== ZoomVault.io Cloud Cluster Started ===');
  const browser = await chromium.launch({
    headless: true,
    args: ['--no-sandbox', '--disable-setuid-sandbox', '--disable-dev-shm-usage', '--disable-gpu', '--mute-audio']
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
