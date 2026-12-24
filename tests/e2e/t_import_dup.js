// Import duplicates are found by Mobile number across ALL customers and hotels, for Admin and normal users, CSV and Excel.
// Scratch DB only (DB_NAME=ista_import with Instagram added). Run: BASE=http://127.0.0.1:8099 node tests/e2e/t_import_dup.js
const { start } = require('./lib');
const XLSX = require('../../assets/vendor/xlsx.full.min.js');
let pass = 0, fail = 0; const ok = (c, m) => { c ? pass++ : fail++; console.log((c ? '  ok   ' : '  FAIL ') + m); };
const HEAD = ['Customer Source', 'Customer Date & Time', 'Customer Name', 'Mobile Number', 'Hotel Name'];
const row = (person, mobile, hotel) => ['Instagram', '10-11-2026 09:30', person, mobile, hotel];
const csvOf = (rows) => [HEAD].concat(rows).map((r) => r.join(',')).join(String.fromCharCode(10));
const xlsxOf = (rows) => { const wb = XLSX.utils.book_new(); XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet([HEAD].concat(rows)), 'Customers'); return XLSX.write(wb, { type: 'base64', bookType: 'xlsx' }); };
const MSG = 'Mobile number already exists.';

function wizard(b) {
  const ev = (s) => b.eval(s);
  const w = {
    ev,
    ready: async () => { for (let i = 0; i < 80; i++) { if (await ev("document.readyState === 'complete' && typeof DB !== 'undefined' && !!document.querySelector('#pageActions button')")) break; await b.sleep(200); } await b.sleep(1500); },
    open: async () => { await b.goto(b.B + '/leads.php'); await w.ready(); await b.clickText('#pageActions button', 'Import CSV'); await b.sleep(700); },
    feed: async (name, isXlsx, content) => { await ev(`(()=>{ const inp = document.querySelector('#impFile'); let f; if (${isXlsx}) { const bin = atob(${JSON.stringify(content)}); const u = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i); f = new File([u], ${JSON.stringify(name)}); } else f = new File([${JSON.stringify(content)}], ${JSON.stringify(name)}); const dt = new DataTransfer(); dt.items.add(f); inp.files = dt.files; inp.dispatchEvent(new Event('change', { bubbles: true })); })()`); await b.sleep(1200); },
    next: async () => { await ev("[...document.querySelectorAll('.prod-modal-foot button')].filter(x => !x.hidden).find(x => /^(Next|Import)/.test(x.textContent.trim())).click()"); await b.sleep(1800); },
    rows: () => ev("[...document.querySelectorAll('.prod-modal tbody tr')].map(r => ({ issues: r.children[r.children.length - 1].innerText.trim(), dis: r.querySelector('input[data-imp]').disabled, on: r.querySelector('input[data-imp]').checked }))"),
    review: async (name, isXlsx, rows) => { await w.open(); await w.feed(name, isXlsx, isXlsx ? xlsxOf(rows) : csvOf(rows)); await w.next(); await w.next(); return w.rows(); },
    text: () => ev("document.querySelector('.prod-modal').innerText"),
    count: (num) => ev(`DB.list('leads').then(a => a.filter(l => (l.phones || []).some(p => p.number === '${num}')).length)`)
  };
  return w;
}
const state = (r) => r.map((x) => (x.on ? 'in' : x.dis ? 'blocked' : 'off')).join(',');

(async () => {
  const a = await start('admin', 'admin123', 9333);
  const A = wizard(a);
  let p;
  try {
    await a.goto(a.B + '/leads.php'); await A.ready();
    // records that belong to Admin only: a customer (with a contact person) and a hotel
    const seed = await A.ev(`(async () => { try {
      const me = Auth.user().id, ph = (n) => [{ label: 'Mobile', number: n }];
      await Svc.saveLead({ companyName: 'Secret Admin Hotel', contactName: 'Hidden Person', phones: ph('9444000001'), contacts: [{ id: 'c1', name: 'Hidden Person', phones: ph('9444000001') }, { id: 'c2', name: 'Second Hidden', phones: ph('9444000002') }], ownerId: me }, null);
      const l = await Svc.saveLead({ companyName: 'Secret Converted Hotel', contactName: 'Hidden Boss', phones: ph('9444000003'), ownerId: me }, null);
      await Svc.convertLead(l.id);
      const priya = (await DB.list('users')).find((u) => u.username === 'priya');
      await DB.update('users', priya.id, { password: 'Review#123' });
      return ''; } catch (e) { return e.message; } })()`);
    ok(!seed, 'seeded Admin-owned customer and hotel ' + seed);

    const base = [
      row('Hidden Person', '9444000001', 'Secret Admin Hotel'),   // existing number
      row('Totally Different', '9444000002', 'Other Hotel'),      // contact person's number, different name
      row('Another Name', '9444000003', 'Third Hotel'),           // hotel number
      row('Hidden Person', '9444000011', 'Secret Admin Hotel'),   // same names, new number
      row('Fresh', '9444000012', 'Fresh Hotel')                   // new number
    ];
    for (const [kind, isXlsx] of [['CSV', false], ['Excel', true]]) {
      const r = await A.review('admin.' + (isXlsx ? 'xlsx' : 'csv'), isXlsx, base);
      ok(state(r) === 'blocked,blocked,blocked,in,in', 'Admin ' + kind + ': existing numbers blocked, same name + new number and new number allowed: ' + state(r));
      ok(r.slice(0, 3).every((x) => x.issues.includes(MSG) && !/LD-|CUST-|Secret|Hidden/.test(x.issues)), 'Admin ' + kind + ': only "' + MSG + '"');
    }

    p = await start('priya', 'Review#123', 9334);
    const P = wizard(p);
    await p.goto(p.B + '/leads.php'); await P.ready();
    ok((await P.count('9444000001')) === 0, 'the normal user cannot see the Admin customer');
    for (const [kind, isXlsx] of [['CSV', false], ['Excel', true]]) {
      const r = await P.review('user.' + (isXlsx ? 'xlsx' : 'csv'), isXlsx, base);
      ok(state(r) === 'blocked,blocked,blocked,in,in', 'Normal user ' + kind + ': other employee\'s numbers blocked: ' + state(r));
      ok(r.slice(0, 3).every((x) => x.issues === '✕ ' + MSG || x.issues === '⚠ ' + MSG), 'Normal user ' + kind + ': no name, number or owner revealed: ' + JSON.stringify(r[0].issues));
    }
    // same number twice in one file
    let r = await P.review('twice.csv', false, [row('A', '9444000021', 'H1'), row('B', '9444000021', 'H2')]);
    ok(state(r) === 'in,blocked', 'a number repeated inside the file is imported once only: ' + state(r));

    // ticking a duplicate by force
    r = await P.review('forced.csv', false, [row('Hidden Person', '9444000001', 'X'), row('Ok Person', '9444000022', 'Y')]);
    await P.ev("(() => { const c = document.querySelector('[data-imp=\"0\"]'); c.disabled = false; c.checked = true; c.dispatchEvent(new Event('change', { bubbles: true })); })()");
    await P.next(); await p.sleep(1500);
    ok(/1 customers imported/.test(await P.text()) && (await P.count('9444000001')) === 0 && (await P.count('9444000022')) === 1, 'a force-ticked duplicate is not imported');

    // added by another employee after the review step
    r = await P.review('race.csv', false, [row('Late', '9444000031', 'Late Hotel'), row('Safe', '9444000032', 'Safe Hotel')]);
    ok(state(r) === 'in,in', 'both numbers are free at review');
    const added = await A.ev("Svc.saveLead({ companyName: 'Added Meanwhile', contactName: 'Z', phones: [{ label: 'Mobile', number: '9444000031' }], ownerId: Auth.user().id }, null).then(() => '', (e) => e.message)");
    ok(!added, 'Admin adds one of them after the review ' + added);
    await P.next(); await p.sleep(2000);
    const done = await P.text();
    ok(/1 customers imported/.test(done) && /added after the review/.test(done) && (await P.count('9444000031')) === 0 && (await P.count('9444000032')) === 1, 'the server refuses it at save time and imports the rest');
    ok((await A.count('9444000031')) === 1, 'the number exists only once in the CRM');

    // the server itself
    const direct = await P.ev("(async () => { const b = (await DB.list('importBatches'))[0]; return Svc.saveLead({ companyName: 'Bypass', phones: [{ label: 'Mobile', number: '+91 94440 00001' }], importBatchId: b.id }, null).then(() => 'saved', (e) => e.code + ' ' + e.message); })()");
    ok(direct === 'PHONE_TAKEN ' + MSG, 'a direct import save of a taken number (written +91 ...) is refused: ' + direct);
    const api = await P.ev("Api.post('phone-check.php', { numbers: ['9444000001', '9444000099'] })");
    ok(JSON.stringify(api) === '{"taken":["9444000001"]}', 'the check answers only which numbers are taken: ' + JSON.stringify(api));
    ok(!(a.logs.concat(p.logs)).some((x) => /EXC/.test(x)), 'no script errors');
  } catch (e) { console.log('  FAIL stopped:', e.message); fail++; }
  console.log(`\n${pass} passed, ${fail} failed`);
  await a.close(); if (p) await p.close();
})();
