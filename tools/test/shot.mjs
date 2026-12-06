// Headless Chrome rig: load the game, run a script in the page, screenshot.
// usage: node tools/test/shot.mjs <url> <out.png> [waitSeconds] [jsToEvalBeforeShot]
import { spawn } from 'node:child_process';
import { writeFileSync } from 'node:fs';
import { homedir } from 'node:os';

const [url, out, waitS = '6', js = ''] = process.argv.slice(2);
const chrome = `${homedir()}/.cache/ms-playwright/chromium-1243/chrome-linux64/chrome`;
const port = 9300 + Math.floor(Math.random() * 500);
const proc = spawn(chrome, ['--headless=new', `--remote-debugging-port=${port}`, `--window-size=${process.env.WIN || '1600,900'}`,
  '--enable-gpu', '--ignore-gpu-blocklist', '--use-angle=vulkan', '--enable-features=Vulkan',
  '--autoplay-policy=no-user-gesture-required', `--user-data-dir=/tmp/claude-1000/cvcshot-${port}`, 'about:blank'],
  { stdio: 'ignore' });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let ws;
for (let i = 0; i < 50; i++) {
  try {
    const list = await (await fetch(`http://127.0.0.1:${port}/json`)).json();
    const page = list.find((t) => t.type === 'page');
    ws = new WebSocket(page.webSocketDebuggerUrl);
    await new Promise((r, j) => { ws.onopen = r; ws.onerror = j; });
    break;
  } catch { await sleep(200); }
}
let id = 0; const pending = new Map();
ws.onmessage = (m) => {
  const d = JSON.parse(m.data);
  if (d.id && pending.has(d.id)) { pending.get(d.id)(d); pending.delete(d.id); }
  if (d.method === 'Runtime.consoleAPICalled') console.log('[console.' + d.params.type + ']', d.params.args.map((a) => a.value ?? a.description).join(' ').slice(0, 400));
  if (d.method === 'Runtime.exceptionThrown') console.log('[EXCEPTION]', d.params.exceptionDetails.exception?.description?.slice(0, 600));
  if (d.method === 'Log.entryAdded' && d.params.entry.level !== 'verbose') console.log('[log.' + d.params.entry.level + ']', d.params.entry.text.slice(0, 300));
};
const send = (method, params = {}) => new Promise((r) => { const i = ++id; pending.set(i, r); ws.send(JSON.stringify({ id: i, method, params })); });
await send('Runtime.enable'); await send('Log.enable'); await send('Page.enable');
await send('Page.navigate', { url });
await sleep(Number(waitS) * 1000);
if (js) {
  const r = await send('Runtime.evaluate', { expression: js, awaitPromise: true, returnByValue: true });
  console.log('[eval]', JSON.stringify(r.result?.result?.value ?? r.result?.exceptionDetails?.exception?.description)?.slice(0, 2000));
}
const shot = await send('Page.captureScreenshot', { format: 'png' });
if (shot.result) writeFileSync(out, Buffer.from(shot.result.data, 'base64'));
proc.kill();
process.exit(0);
