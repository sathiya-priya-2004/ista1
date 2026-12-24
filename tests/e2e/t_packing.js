// Packing form: Dispatch on date + QC check (Yes/No) inside the packing record; no QC tab / dispatch workflow (scratch DB only)
const { start } = require('./lib');
const fixture = require('./fixture');
let pass = 0, fail = 0; const ok = (c, m) => { c ? pass++ : fail++; console.log((c ? '  ok   ' : '  FAIL ') + m); };
const api = (b, body) => b.eval(`Api.post('data.php', ${JSON.stringify(body)}).then(r=>({s:200,r}),e=>({s:e.status,m:e.message,c:e.code}))`);
(async () => {
  const b = await start();
  try {
    const f = await fixture(b, 'P');
    const bid = await b.eval(`(async()=>{ const o=await DB.get('orders','${f.orderId}'); const bt=await Svc.createBatch(o.id,{lines:[{lineId:o.items[0].lineId,qty:10}],startDate:U.today(),expectedDate:'2027-03-01'});
      await Svc.moveBatch(bt.id,'production'); await Svc.updateBatchSection(bt.id,'packing',{packageCount:8,qcCheck:'Yes'}); await Svc.moveBatch(bt.id,'packing'); return bt.id; })()`);
    await b.goto(b.B + '/production.php?tab=packing&open=' + bid); await b.waitFor('[data-sec=packing]');
    const order = await b.eval("[...document.querySelectorAll('[data-sec=packing] [data-k]')].map(e=>e.dataset.k).join(',')");
    ok(order === 'status,packageCount,packedOn,dispatchOn,qcCheck,instructions,logisticsName,remarks', 'field order: ' + order);
    const tabs = await b.eval("[...document.querySelectorAll('#bTabs [data-tab]')].map(x=>x.textContent.trim()).join('|')");
    ok(!/QC|Design/.test(tabs), 'no QC / Design tab: ' + tabs);
    ok(JSON.stringify(await b.eval("[...document.querySelector('[data-sec=packing] [data-k=qcCheck]').options].map(o=>o.value)")) === '["","Yes","No"]', 'QC check offers Yes / No');
    ok((await b.eval("document.querySelector('[data-sec=packing] [data-k=dispatchOn]').type")) === 'date', 'Dispatch on date is a date picker');
    ok(/Add photos|10\s*MB/i.test(await b.eval("document.getElementById('pGal').innerText")), 'packing photos upload area is there');
    // Add / Save
    await b.set('[data-sec=packing] [data-k=packageCount]', '8'); await b.set('[data-sec=packing] [data-k=packedOn]', '2026-11-16');
    await b.set('[data-sec=packing] [data-k=dispatchOn]', '2026-11-20'); await b.set('[data-sec=packing] [data-k=qcCheck]', 'Yes');
    await b.set('[data-sec=packing] [data-k=instructions]', 'Bundles of 10, carton of 50'); await b.set('[data-sec=packing] [data-k=remarks]', 'Handle with care');
    await b.click('[data-save=packing]'); await b.sleep(1500);
    let pk = await b.eval(`DB.get('batches','${bid}').then(x=>x.packing)`);
    ok(pk.dispatchOn === '2026-11-20' && pk.qcCheck === 'Yes' && pk.packageCount === 8 && pk.packedOn === '2026-11-16' && pk.instructions === 'Bundles of 10, carton of 50' && pk.remarks === 'Handle with care', 'all packing fields saved on the batch: ' + JSON.stringify(pk));
    // View / reopen
    await b.goto(b.B + '/production.php?tab=packing&open=' + bid); await b.waitFor('[data-sec=packing]');
    const vals = await b.eval("['packageCount','packedOn','dispatchOn','qcCheck','instructions','remarks'].map(k=>document.querySelector('[data-sec=packing] [data-k='+k+']').value).join('|')");
    ok(vals === '8|2026-11-16|2026-11-20|Yes|Bundles of 10, carton of 50|Handle with care', 'reopened form shows the saved values: ' + vals);
    // Edit
    await b.set('[data-sec=packing] [data-k=qcCheck]', 'No'); await b.set('[data-sec=packing] [data-k=dispatchOn]', '2026-11-25');
    await b.click('[data-save=packing]'); await b.sleep(1500);
    pk = await b.eval(`DB.get('batches','${bid}').then(x=>x.packing)`);
    ok(pk.qcCheck === 'No' && pk.dispatchOn === '2026-11-25' && pk.packageCount === 8, 'edit saved; other packing data preserved');
    const hist = await b.eval(`DB.get('batches','${bid}').then(x=>x.history.map(h=>h.field).join(','))`);
    ok(/packing\.qcCheck/.test(hist) && /packing\.dispatchOn/.test(hist), 'changes are in the batch history');
    // server validation
    let r = await api(b, { action: 'update', c: 'batches', id: bid, patch: { packing: Object.assign({}, pk, { qcCheck: 'Maybe' }) } });
    ok(r.s === 422 && r.c === 'BAD_QC_CHECK', 'server refuses anything but Yes / No: ' + r.m);
    r = await api(b, { action: 'update', c: 'batches', id: bid, patch: { packing: Object.assign({}, pk, { dispatchOn: 'not-a-date' }) } });
    ok(r.s === 422, 'server refuses an invalid dispatch date: ' + r.m);
    // Packing Complete still works, keeps the values, and there is still no dispatch workflow
    await b.click('[data-next]'); await b.waitFor('#sfF');
    ok(await b.eval("!!document.querySelector('#sfF [data-k=dispatchOn]') && !!document.querySelector('#sfF [data-k=qcCheck]')"), 'the Packing completion form carries the two fields too');
    await b.eval("(()=>{const c=document.querySelector('#sfF [data-k=confirm]');c.checked=true;c.dispatchEvent(new Event('change',{bubbles:true}));})()");
    await b.clickText('.prod-modal-foot button', 'Delivery Completed'); await b.sleep(1800);
    const bt = await b.eval(`DB.get('batches','${bid}')`);
    ok(bt.stage === 'packed' && !!bt.packedAt && bt.packing.status === 'Packed' && bt.packing.dispatchOn === '2026-11-25' && bt.packing.qcCheck === 'No', 'Packing Complete works (packedAt saved) and keeps dispatch date + QC check');
    r = await api(b, { action: 'create', c: 'dispatches', record: { id: 'dsp_t1', dspNo: 'T', qty: 1 } });
    ok(r.s === 409 && r.c === 'DISPATCH_DISABLED', 'still no dispatch workflow');
  } catch (e) { console.log('ERR', e.message); await b.dump('err'); }
  console.log(`\n${pass} passed, ${fail} failed`); await b.close();
})();
