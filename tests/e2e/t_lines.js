// Quotation line items: one compact row per product, details expand below it; GST slabs are 0 / 5 / 18 only (scratch DB only)
const { start } = require('./lib');
const fixture = require('./fixture');
let pass = 0, fail = 0; const ok = (c, m) => { c ? pass++ : fail++; console.log((c ? '  ok   ' : '  FAIL ') + m); };
const api = (b, body) => b.eval(`Api.post('data.php', ${JSON.stringify(body)}).then(r=>({s:200,r}),e=>({s:e.status,m:e.message,c:e.code}))`);
(async () => {
  const b = await start();
  try {
    const f = await fixture(b, 'L');
    // a fresh DRAFT quotation for the fixture company, with a second Customized line
    const qid = await b.eval(`(async()=>{ const L=await UI.lookups(); const ps=L.products.filter(x=>x.active!==false); const p0=ps[0], p1=ps[1]||ps[0];
      const enq=await Svc.saveEnquiry({customerType:'company',companyId:'${f.companyId}',contactId:'ct1',ownerId:Auth.user().id,isDraft:false,items:[{id:'it1',productId:p0.id,productName:p0.name,categoryId:p0.categoryId,mode:'Standard',qty:10,unit:p0.unit||'pcs',specs:{},customerNotes:''}]},U.uid('enq'),true);
      const q=await Svc.createQuotation(enq.id); const rev=U.clone(Svc.latestRev(q));
      rev.items.push({lineId:U.uid('ln'),productId:p1.id,productName:p1.name,categoryId:p1.categoryId,mode:'Standard',qty:3,unit:p1.unit,specs:{},description:'second',rate:50,discountPct:0,taxPct:18});
      await Svc.saveQuoteDraft(q.id,{items:rev.items}); return q.id; })()`);
    await b.goto(b.B + '/quotation-form.php?id=' + qid); await b.waitFor('#qLines');
    ok((await b.eval("document.querySelectorAll('#qLines tbody tr[data-i]').length")) === 2, 'one compact row per product (2 products → 2 rows)');
    const cols = await b.eval("[...document.querySelectorAll('#qLines thead th')].map(x=>x.textContent.trim()).join('|')");
    ok(/Product/.test(cols) && /Qty/i.test(cols) && /Unit/.test(cols) && /Rate/.test(cols) && /Disc/i.test(cols) && /GST/.test(cols) && /Amount/i.test(cols), 'row columns: ' + cols);
    ok((await b.eval("[...document.querySelectorAll('#qLines tr.q-spec-row')].every(r=>r.hidden)")) && (await b.eval("document.querySelectorAll('#qLines tr.q-spec-row').length")) >= 1, 'details are collapsed by default (no vertical stack of fields)');
    ok(!(await b.eval("!!document.querySelector('#qLines .q-prod .spec-grid')")), 'no spec fields inside the product cell any more');
    const gst = await b.eval("[...document.querySelectorAll('#qLines tbody tr[data-i]')[0].querySelector('[data-f=taxPct]').options].map(o=>o.value).join(',')");
    ok(gst === '0,5,18', 'GST options on a line: ' + gst);
    // each line has an independent section
    const tgs = await b.eval("document.querySelectorAll('#qLines [data-tg]').length");
    ok(tgs === 2, 'every product has its own Details toggle (' + tgs + ')');
    const open = (i) => b.eval("document.querySelector('#qLines tr.q-spec-row[data-spec-of=\"" + i + "\"]').hidden === false");
    await b.click('#qLines tbody tr[data-i="1"] [data-mode=Customized]'); await b.sleep(500);
    ok((await open(1)) && !(await open(0)), 'switching line 2 to Customized opens its own details; line 1 stays collapsed');
    await b.click('#qSave'); await b.sleep(900);
    const msg = (await b.errs()).concat(await b.toasts()).join(' | ');
    ok(/Logo Customisation|required|Please/i.test(msg) || (await b.eval("!!document.querySelector('#qLines tr.q-spec-row:not([hidden]) .has-err')")), 'saving with empty required customisation fields is refused: ' + msg.slice(0, 120));
    await b.click('#qLines [data-tg="1"]'); await b.sleep(300);
    ok(!(await open(1)), 'the Details toggle collapses a line');
    await b.click('#qLines [data-tg="1"]'); await b.sleep(300);
    ok((await open(1)) && !(await open(0)), 'and expands it again, independently of line 1');
    // an old line that still holds 12% shows "Select GST %" (no 12% option) and must be re-chosen before saving
    await b.eval(`(async()=>{ const q=await DB.get('quotations','${qid}'); const rev=Svc.latestRev(q); rev.items[0].taxPct=12; await Api.post('data.php',{action:'put',c:'quotations',record:q}); })()`);
    await b.goto(b.B + '/quotation-form.php?id=' + qid); await b.waitFor('#qLines');
    const g0 = await b.eval("(()=>{const s=document.querySelector('#qLines tbody tr[data-i=\"0\"] [data-f=taxPct]');return [...s.options].map(o=>o.textContent.trim()).join(',')+'|'+s.value+'|'+s.classList.contains('has-err');})()");
    ok(g0 === 'Select GST %,0%,5%,18%||true', 'a line holding the removed 12% shows "Select GST %", never 12%: ' + g0);
    await b.click('#qSave'); await b.sleep(700);
    ok((await b.toasts()).some(t => /select a GST/.test(t)), 'saving is blocked until a GST % is chosen');
    await b.set('#qLines tbody tr[data-i="0"] [data-f=taxPct]', '18'); await b.sleep(300);
    ok(!(await b.eval("document.querySelector('#qLines tbody tr[data-i=\"0\"] [data-f=taxPct]').classList.contains('has-err')")), 'choosing 18% clears the flag');
    // server: removed rates cannot be saved
    let r = await api(b, { action: 'create', c: 'quotations', record: { id: 'qt_gst1', quoteNo: 'QX', revisions: [{ rev: 1, items: [{ lineId: 'l1', qty: 1, rate: 1, taxPct: 12 }] }] } });
    ok(r.s === 422 && r.c === 'BAD_GST', 'server refuses 12% on a new quotation: ' + r.m);
    r = await api(b, { action: 'create', c: 'quotations', record: { id: 'qt_gst2', quoteNo: 'QY', revisions: [{ rev: 1, items: [{ lineId: 'l1', qty: 1, rate: 1, taxPct: 28 }] }] } });
    ok(r.s === 422 && r.c === 'BAD_GST', 'server refuses 28% on a new quotation');
    const dg = await b.eval("DB.settings().then(c=>Svc.defaultGst(c))");
    ok(dg === 18 || dg === 5 || dg === 0, 'default GST is an offered slab: ' + dg);
  } catch (e) { console.log('ERR', e.message); await b.dump('err'); }
  console.log(`\n${pass} passed, ${fail} failed`); await b.close();
})();
