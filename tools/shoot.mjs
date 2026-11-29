#!/usr/bin/env node
// Full-resolution screenshot of the 3D view at a given race time, via headless Chrome + the DevTools protocol.
// No npm deps (Node 22+ has fetch/WebSocket built in).
//   node tools/shoot.mjs <out.png> [raceTimeSeconds=68.1] [url=http://localhost:8001/] [cam=chase|pov] [extraJs]
import { spawn } from 'node:child_process';
import { writeFileSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const [out = 'shot.png', t = '68.1', url = 'http://localhost:8001/', cam = 'chase', extra = ''] = process.argv.slice(2);
const CHROME = process.env.CHROME || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const port = 9300 + Math.floor(Math.random() * 500);
const chrome = spawn(CHROME, ['--headless=new', `--remote-debugging-port=${port}`, '--window-size=1920,1080', `--force-device-scale-factor=${process.env.DSF || 1}`, '--hide-scrollbars',
  '--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist', '--no-first-run', '--no-default-browser-check',
  `--user-data-dir=${mkdtempSync(join(tmpdir(), 'shoot-'))}`, 'about:blank'], { stdio: 'ignore' });
const sleep = ms => new Promise(r => setTimeout(r, ms));
try {
  let target;
  for (let k = 0; k < 50 && !target; k++) { await sleep(200);
    try { target = (await (await fetch(`http://127.0.0.1:${port}/json`)).json()).find(x => x.type === 'page'); } catch {} }
  const ws = new WebSocket(target.webSocketDebuggerUrl); await new Promise(r => ws.onopen = r);
  let id = 0; const pending = new Map();
  const errors = [];
  ws.onmessage = e => { const m = JSON.parse(e.data); if (m.id && pending.has(m.id)) { pending.get(m.id)(m); pending.delete(m.id); }
    if (m.method === 'Runtime.consoleAPICalled' && m.params.type === 'error') errors.push(m.params.args.map(a => a.value ?? a.description).join(' ').slice(0, 600));
    if (m.method === 'Runtime.exceptionThrown') errors.push((m.params.exceptionDetails.exception?.description || m.params.exceptionDetails.text).slice(0, 600)); };
  const send = (method, params = {}) => new Promise(r => { const i = ++id; pending.set(i, r); ws.send(JSON.stringify({ id: i, method, params })); });
  const evaluate = async expr => { const r = await send('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true });
    if (r.result?.exceptionDetails) throw new Error(JSON.stringify(r.result.exceptionDetails)); return r.result?.result?.value; };
  await send('Emulation.setDeviceMetricsOverride', { width: 1920, height: 1080, deviceScaleFactor: +(process.env.DSF || 1), mobile: false });
  await send('Runtime.enable'); await send('Page.enable'); await send('Page.navigate', { url }); await sleep(6000);
  await evaluate(`(async () => { await import('/style/devtools.js'); await new Promise(r => setTimeout(r, 1500));
    V3D.setCam(${JSON.stringify(cam)}); await __dev.seek(${+t}); ${extra}; await new Promise(r => setTimeout(r, 2500)); })()`);
  const rect = process.env.FULL ? { x: 0, y: 0, width: 1920, height: 1080 } : await evaluate(`(() => { const r = document.getElementById('view3d').getBoundingClientRect();
    return { x: r.x + scrollX, y: r.y + scrollY, width: r.width, height: r.height }; })()`);
  const shot = await send('Page.captureScreenshot', { format: 'png', clip: { ...rect, scale: 1 }, captureBeyondViewport: true });
  writeFileSync(out, Buffer.from(shot.result.data, 'base64')); console.log('wrote', out, rect);
  if (process.env.PERF) for (const q of (process.env.PERF === '1' ? ['current'] : process.env.PERF.split(','))) {
    if (q !== 'current') await evaluate(`__dev.quality('${q}')`);
    console.log('perf', q, JSON.stringify(await evaluate('__dev.measure(3000)')), JSON.stringify(await evaluate('__dev.bench(120)')), 'noPost', JSON.stringify(await evaluate('__dev.bench(120, { post: false })'))); }
  console.log(errors.length ? 'console errors:\n' + [...new Set(errors)].join('\n---\n') : 'no console errors');
  ws.close();
} finally { chrome.kill(); }
