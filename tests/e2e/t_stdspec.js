// Standard products get the same specification fields as Customized, all optional; values are saved and carried to the batch screen (scratch DB only)
const { start } = require('./lib');
const fixture = require('./fixture');
let pass = 0, fail = 0; const ok = (c, m) => { c ? pass++ : fail++; console.log((c ? '  ok   ' : '  FAIL ') + m); };
(async () => {
  const b = await start();
  try {
    const f = await fixture(b, 'SS');
    await b.goto(b.B + '/enquiry-form.php?company=' + f.companyId); await b.waitFor('.pline');
    // a product whose category has spec fields
    const pid = await b.eval("(async()=>{const L=await UI.lookups();const fs=await DB.list('specFields');const ok=L.products.filter(p=>p.active!==false&&fs.some(x=>x.active!==false&&(x.categoryIds||[]).indexOf(p.categoryId)>=0)&&['logo','embroidery','pattern'].every(k=>fs.some(x=>x.key===k&&(x.categoryIds||[]).indexOf(p.categoryId)>=0)));return ok[0].id;})()");
    await b.set('.pline [data-lk=productId]', pid); await b.sleep(600);
    await b.set('.pline [data-lk=qty]', '20');
    const std = await b.eval("(()=>{const row=document.querySelector('.pline');const ctl=[...row.querySelectorAll('[data-spec]')];return JSON.stringify({mode:row.querySelector('[data-mode].on').dataset.mode,keys:ctl.map(c=>c.dataset.spec),disabled:ctl.filter(c=>c.disabled).length,stars:row.querySelectorAll('.spec-grid .req').length,help:/catalogue specs apply/.test(row.innerText)});})()").then(JSON.parse);
    ok(std.mode === 'Standard' && std.keys.length >= 8, 'Standard shows the specification fields: ' + std.keys.join(','));
    ok(['color', 'size', 'gsm', 'tc', 'fabric', 'logo', 'embroidery', 'pattern'].every(k => std.keys.includes(k)), 'including Colour, Size, GSM, TC, Fabric, Logo, Embroidery and Print / Pattern');
    ok(std.disabled === 0 && !std.help, 'they are editable (not locked) and the "catalogue specs apply" note is gone');
    ok(std.stars === 0, 'no red * on the optional Standard fields');
    // same controls as Customized
    const sameBefore = JSON.stringify(std.keys);
    await b.click('.pline [data-mode=Customized]'); await b.sleep(500);
    const cu = await b.eval("(()=>{const row=document.querySelector('.pline');const ctl=[...row.querySelectorAll('[data-spec]')];return JSON.stringify({keys:ctl.map(c=>c.dataset.spec),stars:row.querySelectorAll('.spec-grid .req').length});})()").then(JSON.parse);
    ok(JSON.stringify(cu.keys) === sameBefore, 'Customized shows exactly the same fields');
    ok(cu.stars >= 3, 'Customized keeps its red * on the mandatory fields (' + cu.stars + ')');
    // Standard again: clear everything, no errors, saves
    await b.click('.pline [data-mode=Standard]'); await b.sleep(500);
    await b.eval("document.querySelectorAll('.pline [data-spec]').forEach(el=>{ if(el.type==='checkbox') el.checked=false; else el.value=''; el.dispatchEvent(new Event('input',{bubbles:true})); el.dispatchEvent(new Event('change',{bubbles:true})); })");
    const lineId = await b.eval("document.querySelector('.pline [data-gal]').dataset.gal");
    await b.click('#saveBtn'); await b.sleep(2500);
    let enq = await b.eval(`DB.list('enquiries',e=>e.items.some(i=>i.id==='${lineId}')).then(a=>a[0]||null)`);
    ok(!!enq && enq.items[0].mode === 'Standard' && !(await b.errs()).some(e => /Please select or enter/.test(e)), 'an enquiry with every Standard field empty submits without validation errors: ' + (enq ? enq.enqNo : 'NOT SAVED ' + JSON.stringify(await b.errs())));
    const empties = enq && Object.values(enq.items[0].specs || {}).every(v => v === '' || v == null);
    ok(empties, 'empty fields are saved empty: ' + JSON.stringify(enq && enq.items[0].specs));
    // fill some Standard fields, save, reopen to edit
    await b.goto(b.B + '/enquiry-form.php?id=' + enq.id); await b.waitFor('.pline'); await b.sleep(800);
    await b.eval(`(()=>{const set=(k,v)=>{const el=document.querySelector('.pline [data-spec="'+k+'"]'); if(!el) return; if(el.tagName==='SELECT'){ const o=[...el.options].find(x=>x.value===v)||[...el.options].find(x=>x.value); if(o) el.value=o.value; } else el.value=v; el.dispatchEvent(new Event('input',{bubbles:true})); el.dispatchEvent(new Event('change',{bubbles:true}));};
      set('color','Ivory'); set('gsm','300'); set('embroidery','Hotel crest, navy'); set('pattern','Stripe'); set('logo','Embroidered'); })()`);
    await b.click('#saveBtn'); await b.sleep(2500);
    enq = await b.eval(`DB.get('enquiries','${enq.id}')`);
    const sp = enq.items[0].specs;
    ok(enq.items[0].mode === 'Standard' && sp.color === 'Ivory' && String(sp.gsm) === '300' && sp.embroidery === 'Hotel crest, navy' && sp.pattern === 'Stripe' && sp.logo === 'Embroidered', 'Standard specifications saved: ' + JSON.stringify(sp));
    await b.goto(b.B + '/enquiry-form.php?id=' + enq.id); await b.waitFor('.pline'); await b.sleep(800);
    const shown = await b.eval("['color','gsm','embroidery','pattern','logo'].map(k=>{const el=document.querySelector('.pline [data-spec=\"'+k+'\"]');return el?el.value:'(missing)';}).join('|')");
    ok(shown === 'Ivory|300|Hotel crest, navy|Stripe|Embroidered', 'the edit form shows the saved values: ' + shown);
    await b.goto(b.B + '/enquiry.php?id=' + enq.id); await b.sleep(1200);
    ok(await b.eval("/Ivory/.test(document.body.innerText) && /Hotel crest, navy/.test(document.body.innerText)"), 'the enquiry view shows them');
    // toggling keeps what was typed
    await b.goto(b.B + '/enquiry-form.php?id=' + enq.id); await b.waitFor('.pline'); await b.sleep(600);
    await b.click('.pline [data-mode=Customized]'); await b.sleep(400); await b.click('.pline [data-mode=Standard]'); await b.sleep(400);
    ok((await b.eval("document.querySelector('.pline [data-spec=color]').value")) === 'Ivory', 'switching Customized ↔ Standard keeps what was typed');
    // server: no spec validation for Standard
    const r = await b.eval(`(async()=>{const L=await UI.lookups();const p=L.products.filter(x=>x.active!==false)[0];try{await Svc.saveEnquiry({customerType:'company',companyId:'${f.companyId}',contactId:'ct1',ownerId:Auth.user().id,isDraft:false,items:[{id:U.uid('it'),productId:p.id,productName:p.name,categoryId:p.categoryId,mode:'Standard',qty:3,unit:p.unit||'pcs',specs:{},customerNotes:'',internalNotes:''}]},U.uid('enq'),true);return 'ok';}catch(e){return e.message;}})()`);
    ok(r === 'ok', 'the server accepts a Standard line with no specifications: ' + r);
    const rc = await b.eval(`(async()=>{const L=await UI.lookups();const p=L.products.filter(x=>x.active!==false)[0];try{await Svc.saveEnquiry({customerType:'company',companyId:'${f.companyId}',contactId:'ct1',ownerId:Auth.user().id,isDraft:false,items:[{id:U.uid('it'),productId:p.id,productName:p.name,categoryId:p.categoryId,mode:'Customized',qty:3,unit:p.unit||'pcs',specs:{},customerNotes:'x',internalNotes:''}]},U.uid('enq'),true);return 'ok';}catch(e){return e.status+':'+e.code;}})()`);
    ok(/^422:/.test(rc), 'Customized keeps its mandatory rules on the server: ' + rc);
    // carried to the batch screen
    const d = await b.eval(`(async()=>{
      let q=await Svc.createQuotation('${enq.id}'); const rev=Svc.latestRev(q); rev.items.forEach(i=>i.rate=100);
      await Svc.saveQuoteDraft(q.id,{items:rev.items}); await Svc.sendQuotation(q.id,{via:'email',to:'x'}); await Svc.acceptQuotation(q.id,{acceptedBy:'Boss',mode:'email'});
      const ord=await Svc.convertToOrder(q.id,{gstPct:18,advancePaid:0});
      const bt=await Svc.createBatch(ord.id,{lines:ord.items.map(i=>({lineId:i.lineId,qty:i.qty})),startDate:U.today(),expectedDate:'2027-03-01'});
      return {b:bt.id,o:ord.id,spec:JSON.stringify(ord.items[0].specs)}; })()`);
    ok(/Ivory/.test(d.spec) && /Hotel crest, navy/.test(d.spec), 'the quotation and order carry the Standard specifications: ' + d.spec);
    await b.goto(b.B + '/production.php?open=' + d.b); await b.waitFor('#bTabs'); await b.sleep(1200);
    ok(await b.eval("/Ivory/.test(document.querySelector('.prod-modal').innerText) && /Hotel crest, navy/.test(document.querySelector('.prod-modal').innerText)"), 'the Batch screen shows them');
  } catch (e) { console.log('ERR', e.message); await b.dump('err'); }
  console.log(`\n${pass} passed, ${fail} failed`); await b.close();
})();
