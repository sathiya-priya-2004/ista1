// Minimal Chrome DevTools Protocol driver (Node 22, no deps)
const { spawn } = require('child_process');
const http = require('http');
const fs = require('fs');
const os = require('os');
const path = require('path');

const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
function getJSON(url, method = 'GET') {
  return new Promise((res, rej) => {
    const req = http.request(url, { method }, (r) => { let d = ''; r.on('data', (c) => (d += c)); r.on('end', () => { try { res(JSON.parse(d)); } catch (e) { rej(e); } }); });
    req.on('error', rej); req.end();
  });
}

async function launch(port = 9333) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cdp-'));
  const proc = spawn(CHROME, ['--headless=new', '--remote-debugging-port=' + port, '--user-data-dir=' + dir, '--no-first-run', '--no-default-browser-check', '--window-size=1400,1000', 'about:blank'], { stdio: 'ignore' });
  for (let i = 0; i < 50; i++) { try { await getJSON(`http://127.0.0.1:${port}/json/version`); break; } catch (e) { await sleep(200); } }
  const tab = await getJSON(`http://127.0.0.1:${port}/json/new?about:blank`, 'PUT');
  const ws = new WebSocket(tab.webSocketDebuggerUrl);
  await new Promise((r) => (ws.onopen = r));
  let id = 0; const pending = new Map(); const logs = [];
  ws.onmessage = (m) => {
    const j = JSON.parse(m.data);
    if (j.id && pending.has(j.id)) { const { res, rej } = pending.get(j.id); pending.delete(j.id); j.error ? rej(new Error(j.error.message)) : res(j.result); }
    else if (j.method === 'Runtime.consoleAPICalled' && ['error', 'warning'].includes(j.params.type)) logs.push(j.params.type + ': ' + j.params.args.map((a) => a.value || a.description || '').join(' '));
    else if (j.method === 'Runtime.exceptionThrown') logs.push('EXC: ' + (j.params.exceptionDetails.exception ? j.params.exceptionDetails.exception.description : j.params.exceptionDetails.text));
    else if (j.method === 'Page.javascriptDialogOpening') { logs.push('DIALOG: ' + j.params.message); send('Page.handleJavaScriptDialog', { accept: true }).catch(() => {}); }
  };
  const send = (method, params = {}) => new Promise((res, rej) => { const i = ++id; pending.set(i, { res, rej }); ws.send(JSON.stringify({ id: i, method, params })); });
  await send('Runtime.enable'); await send('Page.enable'); await send('Network.enable');
  const api = {
    logs, send,
    async goto(url) { await send('Page.navigate', { url }); await sleep(300); await api.waitReady(); },
    async waitReady() { for (let i = 0; i < 100; i++) { const r = await api.eval('document.readyState'); if (r === 'complete') break; await sleep(100); } await sleep(1300); },
    async eval(expr) {
      const r = await send('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true });
      if (r.exceptionDetails) throw new Error('eval: ' + (r.exceptionDetails.exception ? r.exceptionDetails.exception.description : r.exceptionDetails.text));
      return r.result.value;
    },
    async waitFor(sel, ms = 8000) { const t = Date.now(); while (Date.now() - t < ms) { if (await api.eval(`!!document.querySelector(${JSON.stringify(sel)})`)) return true; await sleep(150); } throw new Error('timeout waiting for ' + sel); },
    async click(sel) { await api.waitFor(sel); await api.eval(`document.querySelector(${JSON.stringify(sel)}).click()`); await sleep(250); },
    async clickText(sel, text) { await api.eval(`(()=>{const e=[...document.querySelectorAll(${JSON.stringify(sel)})].find(x=>x.textContent.trim().includes(${JSON.stringify(text)}));if(!e)throw new Error('no ${text}');e.click();})()`); await sleep(250); },
    // set value of [data-k=..] (or any selector) and fire events
    async set(sel, val) { await api.waitFor(sel); await api.eval(`(()=>{const e=document.querySelector(${JSON.stringify(sel)});e.focus();e.value=${JSON.stringify(String(val))};e.dispatchEvent(new Event('input',{bubbles:true}));e.dispatchEvent(new Event('change',{bubbles:true}));})()`); },
    async toasts() { return api.eval(`[...document.querySelectorAll('.toast')].map(t=>t.textContent.trim())`); },
    async shot(file) { const r = await send('Page.captureScreenshot', { format: 'png' }); fs.writeFileSync(file, Buffer.from(r.data, 'base64')); },
    sleep,
    async close() { try { await send('Browser.close'); } catch (e) {} ws.close(); proc.kill(); },
  };
  return api;
}
module.exports = { launch, sleep };
