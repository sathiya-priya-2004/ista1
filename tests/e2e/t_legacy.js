// Records saved under the earlier workflow (design / qc / ready / dispatched batches, Delivered / In Production orders) must read correctly under the new one.
// Run against a scratch copy of the real database (never production): batches keep their data, only the presented stage / status names change.
const { start } = require('./lib');
let pass = 0, fail = 0; const ok = (c, m) => { c ? pass++ : fail++; console.log((c ? '  ok   ' : '  FAIL ') + m); };
(async () => {
  const b = await start();
  try {
    await b.goto(b.B + '/index.php');
    const d = await b.eval(`(async()=>({ b: await DB.list('batches'), o: await DB.list('orders'), d: await DB.list('dispatches') }))()`);
    const STAGES = ['queued', 'production', 'packing', 'packed'];
    ok(d.b.length > 0 && d.b.every(x => STAGES.indexOf(x.stage) >= 0), 'every batch shows one of the 4 stages: ' + d.b.map(x => x.stage + (x.legacyStage ? '(was ' + x.legacyStage + ')' : '')).join(', '));
    ok(d.b.filter(x => x.legacyStage === 'dispatched').every(x => x.stage === 'packed'), 'old "dispatched" batches present as Packing Complete');
    ok(d.b.filter(x => x.legacyStage === 'design').every(x => ['queued', 'production', 'packing', 'packed'].indexOf(x.stage) >= 0), 'old "design" batches show a valid stage (Batch created, or later if they were moved since)');
    ok(d.b.every(x => x.design === undefined || typeof x.design === 'object') && d.b.some(x => x.qc), 'old design / QC data is still on the records');
    const ST = ['Confirmed', 'Batch', 'Production', 'Packing', 'Packing Complete', 'On Hold', 'Cancelled', 'Partially Dispatched', 'Dispatched', 'Delivered'];
    ok(d.o.every(x => ST.indexOf(x.status) >= 0), 'every order shows a valid status: ' + d.o.map(x => x.status + (x.legacyStatus ? '(was ' + x.legacyStatus + ')' : '')).join(', '));
    ok(d.o.filter(x => x.status === 'Delivered').length === d.o.filter(x => x.legacyStatus === undefined && x.status === 'Delivered').length, 'Delivered orders keep their status');
    ok(d.d.length > 0 && d.d.every(x => x.dspNo), 'existing dispatch records are still readable (' + d.d.length + ')');
    // a delivered order must not be recomputed into something else when a batch is touched
    const dOrder = d.o.find(x => x.status === 'Delivered');
    if (dOrder) {
      const st = await b.eval(`(async()=>{const o=await DB.get('orders','${dOrder.id}');const bs=await DB.list('batches',x=>x.orderId===o.id);const ds=await DB.list('dispatches',x=>x.orderId===o.id);return Svc.computeOrderStatus(o,bs,ds);})()`);
      ok(st === 'Delivered', 'syncing a delivered order keeps it Delivered: ' + st);
      await b.goto(b.B + '/order.php?id=' + dOrder.id); await b.waitFor('.stepper');
      const ui = await b.eval("document.querySelector('.order-now .on-status').textContent.trim()");
      ok(ui === 'Delivered', 'order page shows Delivered: ' + ui);
      ok(await b.eval("!!document.querySelector('[data-tab=dispatch]')"), 'dispatch history tab is shown on an order that has old dispatches'); await b.click('[data-tab=dispatch]'); await b.sleep(400); ok(await b.eval("/Read-only history/.test(document.body.innerText)"), 'the dispatch tab is read-only history');
      const first = await b.eval("(document.querySelector('[data-dsp]')||{}).dataset && document.querySelector('[data-dsp]').dataset.dsp");
      if (first) {
        await b.eval(`ProdKit.dispatchDetail('${first}')`); await b.sleep(1200);
        ok(await b.eval("/Read-only/.test(document.querySelector('.prod-modal').innerText) && !document.querySelector('[data-dsave]') && !document.querySelector('[data-fbsave]')"), 'old dispatch opens read-only (no save buttons)');
      }
    }
    const inProd = d.o.find(x => x.legacyStatus === 'In Production');
    if (inProd) ok(['Batch', 'Production', 'Packing', 'Packing Complete'].indexOf(inProd.status) >= 0, 'in-flight order "In Production" presents as ' + inProd.status);
    // an old batch can still be opened and shows its old design / QC records read-only
    const legacyB = d.b.find(x => x.legacyStage);
    if (legacyB) {
      await b.goto(b.B + '/production.php?open=' + legacyB.id); await b.waitFor('#bTabs');
      const tabs = await b.eval("[...document.querySelectorAll('#bTabs [data-tab]')].map(x=>x.textContent.trim()).join('|')");
      ok(/Production/.test(tabs) && /Delivery/.test(tabs), 'old batch opens in the new workspace: ' + tabs);
    }
  } catch (e) { console.log('ERR', e.message); await b.dump('err'); }
  console.log(`\n${pass} passed, ${fail} failed`); await b.close();
})();
