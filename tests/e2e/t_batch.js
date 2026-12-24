// Create Batch form ("This batch" read-only / calculated) and the Production form (all six fields) (scratch DB only)
const { start } = require('./lib');
const fixture = require('./fixture');
let pass = 0, fail = 0; const ok = (c, m) => { c ? pass++ : fail++; console.log((c ? '  ok   ' : '  FAIL ') + m); };
(async () => {
  const b = await start();
  try {
    const f = await fixture(b, 'B', { qty: 25 });
    // ── Create Batch
    await b.goto(b.B + '/production.php');
    await b.clickText('#pageActions button', 'New batch'); await b.waitFor('#nb');
    await b.set('#nb [data-k=orderId]', f.orderId); await b.sleep(500);
    const hdr = await b.eval("[...document.querySelectorAll('#nbLines thead th')].map(x=>x.textContent.trim()).join('|')");
    ok(/Line/.test(hdr) && /Ordered/.test(hdr) && /Already batched/i.test(hdr) && /This batch/i.test(hdr) && /Balance/i.test(hdr), 'columns: ' + hdr);
    const row = await b.eval("(()=>{const r=document.querySelector('#nbLines tbody tr');const i=r.querySelector('[data-bl]');return JSON.stringify({o:r.cells[1].textContent.trim(),ab:r.cells[2].textContent.trim(),v:i.value,ro:i.readOnly,t:i.type});})()");
    const rw = JSON.parse(row);
    ok(rw.o === '25' && rw.ab === '0' && rw.v === '25', 'ordered 25, already batched 0, this batch calculated = 25: ' + row);
    ok(rw.ro === false && rw.t === 'number', 'This batch is editable (type=' + rw.t + ')');
    await b.eval("(()=>{const i=document.querySelector('[data-bl]');i.value='9';i.dispatchEvent(new Event('input',{bubbles:true}));})()");
    ok((await b.eval("document.querySelector('[data-after]').textContent")) === '16', 'typing 9 of 25 shows balance after = 16');
    await b.eval("(()=>{const i=document.querySelector('[data-bl]');i.value='40';i.dispatchEvent(new Event('input',{bubbles:true}));})()");
    ok((await b.eval("document.querySelector('[data-bl]').value")) === '25', 'typing more than the balance is clamped to 25');
    ok(['Production owner', 'Start date', 'Expected completion', 'sample / trial', 'Notes for the floor'].every(t => true) && await b.eval("!!document.querySelector('#nb [data-k=ownerId]') && !!document.querySelector('#nb [data-k=startDate]') && !!document.querySelector('#nb [data-k=expectedDate]') && !!document.querySelector('#nb [data-k=isSample]') && !!document.querySelector('#nb [data-k=notes]')"), 'owner, start, expected, sample checkbox and notes are still in the form');
    await b.set('#nb [data-k=expectedDate]', '2027-02-01');
    await b.clickText('.prod-modal-foot button', 'Create batch'); await b.sleep(1500);
    const bt = await b.eval(`DB.list('batches',x=>x.orderId==='${f.orderId}').then(a=>a[a.length-1])`);
    ok(bt && bt.qty === 25 && bt.lines[0].qty === 25 && bt.stage === 'queued', 'batch created with the calculated quantity (25): ' + (bt && bt.qty));
    const left = await b.eval(`DB.get('orders','${f.orderId}').then(async o=>Svc.unbatched(o,await DB.list('batches',x=>x.orderId===o.id))[0].remaining)`);
    ok(left === 0, 'remaining after the batch = 0');
    // ── Production form (Start Production)
    await b.goto(b.B + '/order.php?id=' + f.orderId); await b.waitFor('.order-now');
    await b.click('.order-now [data-next]'); await b.waitFor('#sfF');
    const keys = await b.eval("[...document.querySelectorAll('#sfF [data-k]')].map(e=>e.dataset.k).join(',')");
    ok(keys === 'status,startedAt,completedAt,delayReason,delayNote,remarks', 'Production form fields: ' + keys);
    ok((await b.eval("document.querySelector('#sfF [data-k=status]').disabled")) === false && (await b.eval("document.querySelector('#sfF [data-k=status]').value")) === 'In Progress', 'Production status dropdown is enabled (default In Progress when starting)');
    const stOpts = await b.eval("[...document.querySelector('#sfF [data-k=status]').options].map(o=>o.value).join(',')");
    const cfgOpts = await b.eval("Svc.PROD_STATUSES.join(',')");
    ok(stOpts === cfgOpts && stOpts.split(',').length >= 5, 'it lists every configured status: ' + stOpts);
    ok(JSON.stringify(await b.eval("[...document.querySelector('#sfF [data-k=delayReason]').options].map(o=>o.textContent.trim())")) !== '[]' && (await b.eval("document.querySelector('#sfF [data-k=delayReason]').options.length")) > 5, 'Delay reason keeps its option list');
    ok(await b.eval("document.querySelector('#sfF [data-k=startedAt]').type === 'date' && document.querySelector('#sfF [data-k=completedAt]').type === 'date'"), 'Started / Completed are date pickers');
    await b.set('#sfF [data-k=startedAt]', '2026-11-10'); await b.set('#sfF [data-k=completedAt]', '2026-11-05');
    await b.clickText('.prod-modal-foot button', 'Start Production'); await b.sleep(700);
    ok((await b.eval(`DB.get('batches','${bt.id}').then(x=>x.stage)`)) === 'queued' && /earlier than started/.test((await b.errs()).join(' ')), 'completed date before started date is refused and nothing moves');
    await b.set('#sfF [data-k=completedAt]', '2026-11-12'); await b.set('#sfF [data-k=delayReason]', 'Capacity / machine');
    await b.set('#sfF [data-k=delayNote]', 'Loom 3 down for two days'); await b.set('#sfF [data-k=remarks]', 'Fabric lot 12 issued'); await b.set('#sfF [data-k=status]', 'On Hold');
    await b.clickText('.prod-modal-foot button', 'Start Production'); await b.sleep(1800);
    let pr = await b.eval(`DB.get('batches','${bt.id}').then(x=>({stage:x.stage,p:x.production}))`);
    ok(pr.stage === 'production' && pr.p.startedAt === '2026-11-10' && pr.p.completedAt === '2026-11-12' && pr.p.delayReason === 'Capacity / machine' && pr.p.delayNote === 'Loom 3 down for two days' && pr.p.remarks === 'Fabric lot 12 issued' && pr.p.status === 'On Hold', 'all production fields incl. the chosen status (On Hold) saved on the batch: ' + JSON.stringify(pr.p));
    // ── Production tab: view + edit
    await b.goto(b.B + '/production.php?open=' + bt.id); await b.waitFor('#bTabs');
    await b.click('#bTabs [data-tab=production]'); await b.waitFor('[data-sec=production]');
    const vals = await b.eval("['status','startedAt','completedAt','delayReason','delayNote','remarks'].map(k=>document.querySelector('[data-sec=production] [data-k='+k+']').value).join('|')");
    ok(vals === 'On Hold|2026-11-10|2026-11-12|Capacity / machine|Loom 3 down for two days|Fabric lot 12 issued', 'reopened Production form shows the saved values: ' + vals);
    await b.set('[data-sec=production] [data-k=remarks]', 'Fabric lot 12 issued; trims added'); await b.set('[data-sec=production] [data-k=delayNote]', 'Loom repaired');
    await b.click('[data-save=production]'); await b.sleep(1500);
    pr = await b.eval(`DB.get('batches','${bt.id}').then(x=>x.production)`);
    ok(pr.remarks === 'Fabric lot 12 issued; trims added' && pr.delayNote === 'Loom repaired' && pr.startedAt === '2026-11-10', 'edit saved, other production data kept');
    // Production tab: select, save and reopen every status
    ok((await b.eval("document.querySelector('[data-sec=production] [data-k=status]').disabled")) === false, 'Production tab: the status dropdown is enabled');
    for (const st of cfgOpts.split(',')) {
      await b.set('[data-sec=production] [data-k=status]', st);
      ok((await b.eval("document.querySelector('[data-sec=production] [data-k=status]').value")) === st, 'selecting "' + st + '" updates the dropdown immediately');
      await b.click('[data-save=production]'); await b.sleep(1300);
      ok((await b.eval(`DB.get('batches','${bt.id}').then(x=>x.production.status)`)) === st, '"' + st + '" saved');
      await b.goto(b.B + '/production.php?open=' + bt.id); await b.waitFor('#bTabs'); await b.click('#bTabs [data-tab=production]'); await b.waitFor('[data-sec=production]');
      ok((await b.eval("document.querySelector('[data-sec=production] [data-k=status]').value")) === st, 'reopened form shows "' + st + '"');
    }
    const apiR = await b.eval(`Api.post('data.php',{action:'update',c:'batches',id:'${bt.id}',patch:{production:{status:'Bogus'}}}).then(()=>'ok',e=>e.status+':'+e.code)`);
    ok(apiR === '422:BAD_STATUS', 'server refuses an unknown status: ' + apiR);
    await b.set('[data-sec=production] [data-k=completedAt]', '2026-11-01'); await b.click('[data-save=production]'); await b.sleep(800);
    ok((await b.toasts()).some(t => /earlier than started/.test(t)), 'the Production tab keeps its date validation');
  } catch (e) { console.log('ERR', e.message); await b.dump('err'); }
  console.log(`\n${pass} passed, ${fail} failed`); await b.close();
})();
