// Quantity Band is optional in the customer import (scratch DB only). Run via the scratch-DB runner.
const { start } = require('./lib');
let pass = 0, fail = 0; const ok = (c, m) => { c ? pass++ : fail++; console.log((c ? '  ok   ' : '  FAIL ') + m); };
const T = String(Date.now()).slice(-6);
const num = (i) => '97' + T + String(i).padStart(2, '0');
(async () => {
  const b = await start('admin', 'admin123', 9333);
  const ev = (s) => b.eval(s);
  const ready = async () => { for (let i = 0; i < 80; i++) { if (await ev("document.readyState === 'complete' && typeof DB !== 'undefined' && !!document.querySelector('#pageActions button')")) break; await b.sleep(200); } await b.sleep(1200); };
  // build a file from the REAL template builder; fill rows by heading; band column kept (with the given value) or removed
  const make = (rows, opts) => ev(`(async () => {
    await U.needXLSX(); await U.loadScript(U.url('assets/js/core/xlsxtemplate.js', { v: '16' }));
    const cfg = await DB.settings(), lk = await UI.lookups();
    const bytes = XlsxTemplate.build({ sources: lk.sources.map(s => s.name), types: Svc.COMPANY_TYPES.slice(), bands: (cfg.quantityBands || []).slice(), users: lk.users.map(u => u.name), statuses: ['New', 'Contacted', 'Qualified', 'Not Relevant'] });
    const wb = XLSX.read(bytes, { type: 'array' }), ws = wb.Sheets.Customers || wb.Sheets[wb.SheetNames[0]];
    const aoa = XLSX.utils.sheet_to_json(ws, { header: 1, raw: true, defval: '' }); const head = aoa[0].map(String);
    const bi = head.findIndex(h => /quantity band/i.test(h));
    const out = [head]; for (const r of ${JSON.stringify(rows)}) { const line = head.map(() => ''); for (const [h, v] of Object.entries(r)) { const i = head.findIndex(x => x.toLowerCase().startsWith(h.toLowerCase())); if (i >= 0) line[i] = v; } if (bi >= 0 && ${JSON.stringify(opts.band)} !== null) line[bi] = ${JSON.stringify(opts.band)}; out.push(line); }
    const drop = ${JSON.stringify(!!opts.dropBand)}; const final = drop ? out.map(r => r.filter((_, i) => i !== bi)) : out;
    const wb2 = XLSX.utils.book_new(); XLSX.utils.book_append_sheet(wb2, XLSX.utils.aoa_to_sheet(final), 'Customers');
    return { b64: XLSX.write(wb2, { type: 'base64', bookType: 'xlsx' }), head: final[0], bandIdx: bi };
  })()`);
  const mk = (i, hotel) => ({ 'Customer Source': 'Instagram', 'Customer Date': '10-11-2026 09:30', 'Customer Name': 'Band Person ' + i, 'Mobile': num(i), 'Hotel Name': hotel || ('Band Hotel ' + i), 'Business Type': 'Hotel' });
  const run = async (label, rows, opts) => {
    await b.goto(b.B + '/leads.php'); await ready();
    const f = await make(rows, opts);
    await b.clickText('#pageActions button', 'Import CSV'); await b.sleep(700);
    await ev(`(()=>{ const bin = atob(${JSON.stringify(f.b64)}); const u = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i); const file = new File([u], 'band_${label}.xlsx'); const dt = new DataTransfer(); dt.items.add(file); const inp = document.querySelector('#impFile'); inp.files = dt.files; inp.dispatchEvent(new Event('change', { bubbles: true })); })()`); await b.sleep(1300);
    const step2 = await ev("document.querySelector('.prod-modal').innerText");
    const next = async () => { await ev("[...document.querySelectorAll('.prod-modal-foot button')].filter(x => !x.hidden).find(x => /^(Next|Import)/.test(x.textContent.trim())).click()"); await b.sleep(1800); };
    await next(); const mapText = await ev("document.querySelector('.prod-modal').innerText");
    const rowsOf = () => ev("[...document.querySelectorAll('.prod-modal tbody tr')].map(r => ({ txt: r.innerText.replace(/\\s+/g,' ').trim(), on: r.querySelector('input[data-imp]') ? r.querySelector('input[data-imp]').checked : null }))");
    return { f, step2, mapText, next, rowsOf };
  };
  const inDb = (i) => ev(`DB.list('leads').then(a => a.filter(l => (l.phones || []).some(p => p.number === '${num(i)}')).map(l => ({ band: l.quantityBand || '', name: l.contactName, co: l.companyName })))`);
  try {
    // A. template column present, left blank, NO bands configured in Settings
    let r = await run('blank', [mk(1), mk(2)], { band: '' });
    ok(!/Quantity Band values are not configured/.test(r.mapText), 'A: no Quantity Band warning when the column is empty: ' + (/not configured/.test(r.mapText) ? 'WARNING SHOWN' : 'none'));
    await r.next(); let rows = await r.rowsOf();
    ok(rows.length === 2 && rows.every((x) => x.on), 'A: both rows ready to import (blank band): ' + JSON.stringify(rows.map((x) => x.txt.slice(0, 90))));
    await r.next(); await b.sleep(2500);
    ok((await inDb(1)).length === 1 && (await inDb(2)).length === 1, 'A: both customers saved in the database ' + JSON.stringify(await inDb(1)));
    // B. whitespace-only, null-like values
    r = await run('ws', [mk(3), mk(4), mk(5)], { band: '   ' });
    await r.next(); rows = await r.rowsOf(); ok(rows.length === 3 && rows.every((x) => x.on), 'B: whitespace-only band accepted');
    await r.next(); await b.sleep(2500);
    ok((await inDb(3)).length === 1, 'B: whitespace-only band row saved');
    r = await run('nul', [mk(6)], { band: 'null' });
    await r.next(); rows = await r.rowsOf(); ok(rows.length === 1 && rows[0].on, 'B2: "null" band text treated as empty: ' + rows[0].txt.slice(0, 120));
    await r.next(); await b.sleep(2200);
    ok((await inDb(6)).length === 1 && (await inDb(6))[0].band === '', 'B2: saved with no band');
    // C. file without any Quantity Band column (older template)
    r = await run('nocol', [mk(7), mk(8)], { band: null, dropBand: true });
    ok(!r.f.head.some((h) => /quantity band/i.test(h)), 'C: file has no Quantity Band column (' + r.f.head.length + ' columns)');
    ok(!/Quantity Band values are not configured/.test(r.mapText), 'C: no band warning, no band mapping needed');
    await r.next(); rows = await r.rowsOf(); ok(rows.length === 2 && rows.every((x) => x.on), 'C: rows ready without the column');
    await r.next(); await b.sleep(2500);
    ok((await inDb(7)).length === 1 && (await inDb(8)).length === 1, 'C: saved in the database');
    // D. a value given while no bands are configured is still rejected, with row + field + reason
    r = await run('val', [mk(9)], { band: '100-500 pcs' });
    await r.next(); rows = await r.rowsOf(); ok(rows.length === 1 && !rows[0].on && /Quantity Band/.test(rows[0].txt), 'D: non-empty value while none configured -> rejected: ' + rows[0].txt.slice(0, 160));
    // E. with bands configured: blank ok, valid ok, invalid rejected
    await ev("DB.settings().then(async c => { c.quantityBands = ['100-500 pcs', '500-1000 pcs']; await DB.saveSettings(c); })"); await b.sleep(500);
    r = await run('cfg', [mk(10), mk(11)], { band: '' });
    await r.next(); rows = await r.rowsOf(); ok(rows.length === 2 && rows.every((x) => x.on), 'E: blank accepted when bands are configured');
    r = await run('cfgv', [mk(12)], { band: '500-1000 PCS' });
    await r.next(); rows = await r.rowsOf(); ok(rows.length === 1 && rows[0].on, 'E: valid band (any letter case) accepted');
    await r.next(); await b.sleep(2200); ok(((await inDb(12))[0] || {}).band === '500-1000 pcs', 'E: stored as the configured value');
    r = await run('cfgx', [mk(13)], { band: 'lots' });
    await r.next(); rows = await r.rowsOf(); ok(rows.length === 1 && !rows[0].on && /Quantity Band "lots" is not in the configured list/.test(rows[0].txt), 'E: unknown value rejected: ' + rows[0].txt.slice(0, 160));
    // F. mobile = 10 digits (mobile) or 11 (landline); names may contain numbers
    const land = '085' + T + '00', landSp = land.slice(0, 3) + ' ' + land.slice(3, 7) + ' ' + land.slice(7);
    r = await run('mob', [
      Object.assign(mk(20, 'Hotel 24x7 Inn'), { 'Mobile': landSp, 'Customer Name': '2nd Floor Manager 3' }),
      Object.assign(mk(21), { 'Mobile': '123456789' }),
      Object.assign(mk(22), { 'Mobile': '919285' + T.slice(0, 6) }),
      mk(23)
    ], { band: '' });
    await r.next(); rows = await r.rowsOf();
    ok(rows.length === 4 && rows[0].on, 'F: 11-digit landline with spaces accepted: ' + rows[0].txt.slice(0, 110));
    ok(!rows[1].on && /10 digits \(mobile\) or 11 digits/.test(rows[1].txt), 'F: 9 digits rejected with row + reason: ' + rows[1].txt.slice(-90));
    ok(!rows[2].on && /10 digits \(mobile\) or 11 digits/.test(rows[2].txt), 'F: 12 digits rejected');
    ok(rows[3].on, 'F: normal 10-digit mobile accepted');
    await r.next(); await b.sleep(2500);
    const got = await ev(`DB.list('leads').then(a => a.filter(l => /Hotel 24x7 Inn/.test(l.companyName)).map(l => ({ n: l.contactName, h: l.companyName, p: (l.phones || [])[0] && l.phones[0].number })))`);
    ok(got.length === 1 && got[0].n === '2nd Floor Manager 3' && got[0].h === 'Hotel 24x7 Inn' && got[0].p === land, 'F: saved with digits in customer & hotel name, landline number kept: ' + JSON.stringify(got));
  } catch (e) { fail++; console.log('  FAIL exception: ' + e.message); }
  console.log('logs', JSON.stringify(b.logs.splice(0)).slice(0, 400));
  console.log(pass + ' passed, ' + fail + ' failed'); process.exit(fail ? 1 : 0);
})();
