// Customized enquiry lines: customer notes + at least one reference image are mandatory (UI + server); the batch screens show them (scratch DB only)
const { start } = require('./lib');
const fixture = require('./fixture');
let pass = 0, fail = 0; const ok = (c, m) => { c ? pass++ : fail++; console.log((c ? '  ok   ' : '  FAIL ') + m); };
const PNG = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';
(async () => {
  const b = await start();
  try {
    const f = await fixture(b, 'CE');
    // ── UI: the form refuses a Customized line without notes / image
    await b.goto(b.B + '/enquiry-form.php?company=' + f.companyId); await b.waitFor('.pline');
    const pid = await b.eval("(()=>{const o=[...document.querySelectorAll('.pline [data-lk=productId] option')].filter(x=>x.value);return o[0].value;})()");
    await b.set('.pline [data-lk=productId]', pid); await b.sleep(500);
    await b.set('.pline [data-lk=qty]', '12');
    await b.click('.pline [data-mode=Customized]'); await b.sleep(500);
    ok(await b.eval("[...document.querySelectorAll('.pline .form-field label')].filter(l=>/Customer requirements|Reference images/.test(l.textContent)).every(l=>!!l.querySelector('.req'))"), 'both fields get a red * on a Customized line');
    await b.click('#saveBtn'); await b.sleep(900);
    let errs = await b.eval("[...document.querySelectorAll('.pline .field-err')].map(e=>e.textContent.trim()).filter(Boolean)");
    ok(errs.includes('Customer notes are required.') && errs.includes('Please upload at least one reference image.'), 'both messages shown: ' + JSON.stringify(errs));
    // notes typed, still no image
    await b.set('.pline [data-lk=customerNotes]', 'Logo 3 inches, navy thread\nCentred on the hem');
    await b.click('#saveBtn'); await b.sleep(900);
    errs = await b.eval("[...document.querySelectorAll('.pline .field-err')].map(e=>e.textContent.trim()).filter(Boolean)");
    ok(!errs.includes('Customer notes are required.') && errs.includes('Please upload at least one reference image.'), 'with notes but no image only the image message remains: ' + JSON.stringify(errs));
    // upload an image for that line, fill the other mandatory customisation fields, save
    const lineId = await b.eval("document.querySelector('.pline [data-gal]').dataset.gal");
    await b.eval(`(async()=>{ const bin=atob('${PNG}'), a=new Uint8Array(bin.length); for(let i=0;i<bin.length;i++) a[i]=bin.charCodeAt(i);
      await Files.add(new File([a],'ref.png',{type:'image/png'}),{ownerType:'enquiryItem',ownerId:'${lineId}',parentType:'enquiry',parentId:'pending'},'image'); })()`);
    await b.eval("(()=>{document.querySelectorAll('.pline [data-spec]').forEach(el=>{ if(el.tagName==='SELECT'){ const o=[...el.options].find(x=>x.value); if(o) el.value=o.value; } else if(el.type!=='checkbox'){ el.value='x'; } el.dispatchEvent(new Event('input',{bubbles:true})); el.dispatchEvent(new Event('change',{bubbles:true})); }); })()");
    await b.click('#saveBtn'); await b.sleep(2500);
    const saved = await b.eval(`DB.list('enquiries',e=>e.items.some(i=>i.id==='${lineId}')).then(a=>a[0]||null)`);
    ok(!!saved && saved.items[0].mode === 'Customized' && saved.items[0].customerNotes === 'Logo 3 inches, navy thread\nCentred on the hem', 'enquiry saved with the customer notes exactly as typed: ' + (saved ? saved.enqNo : 'not saved') + ' ' + JSON.stringify(await b.errs()));
    // ── Standard lines are not affected
    const std = await b.eval(`(async()=>{ const L=await UI.lookups(); const p=L.products.filter(x=>x.active!==false)[0];
      try { const e=await Svc.saveEnquiry({customerType:'company',companyId:'${f.companyId}',contactId:'ct1',ownerId:Auth.user().id,isDraft:false,items:[{id:U.uid('it'),productId:p.id,productName:p.name,categoryId:p.categoryId,mode:'Standard',qty:5,unit:p.unit||'pcs',specs:{},customerNotes:'',internalNotes:''}]},U.uid('enq'),true); return 'ok'; } catch(e){ return e.message; } })()`);
    ok(std === 'ok', 'a Standard line needs neither notes nor images: ' + std);
    // ── server: same rules for any client
    const mkItem = (extra) => JSON.stringify(Object.assign({ mode: 'Customized', qty: 3, specs: { logo: 'Embroidered', embroidery: 'x', pattern: 'y' } }, extra));
    const tryEnq = (itemJson) => b.eval(`(async()=>{ const L=await UI.lookups(); const p=L.products.filter(x=>x.active!==false)[0]; const it=Object.assign({id:U.uid('it'),productId:p.id,productName:p.name,categoryId:p.categoryId,unit:p.unit||'pcs'},${itemJson});
      const eid=U.uid('enq'); window.__it=it; window.__eid=eid;
      try { await Svc.saveEnquiry({customerType:'company',companyId:'${f.companyId}',contactId:'ct1',ownerId:Auth.user().id,isDraft:false,items:[it]},eid,true); return 'ok'; } catch(e){ return e.status+':'+e.code+':'+e.message; } })()`);
    let r = await tryEnq(mkItem({ customerNotes: '', internalNotes: '' }));
    ok(/NOTES_REQUIRED:Customer notes are required\./.test(r), 'server refuses a Customized line without notes: ' + r);
    r = await tryEnq(mkItem({ customerNotes: 'Has notes', internalNotes: '' }));
    ok(/IMAGE_REQUIRED:Please upload at least one reference image\./.test(r), 'server refuses a Customized line without an image: ' + r);
    // the same with an uploaded image
    await b.eval(`(async()=>{ const L=await UI.lookups(); const p=L.products.filter(x=>x.active!==false)[0]; const itId=U.uid('it'); window.__good={id:itId,productId:p.id,productName:p.name,categoryId:p.categoryId,unit:p.unit||'pcs',mode:'Customized',qty:3,specs:{logo:'Embroidered',embroidery:'x',pattern:'y'},customerNotes:'Pack flat',internalNotes:'Confirm lot'};
      const bin=atob('${PNG}'), a=new Uint8Array(bin.length); for(let i=0;i<bin.length;i++) a[i]=bin.charCodeAt(i); await Files.add(new File([a],'ref.png'),{ownerType:'enquiryItem',ownerId:itId,parentType:'enquiry',parentId:'x'},'image'); })()`);
    r = await b.eval(`Svc.saveEnquiry({customerType:'company',companyId:'${f.companyId}',contactId:'ct1',ownerId:Auth.user().id,isDraft:false,items:[window.__good]},U.uid('enq'),true).then(()=>'ok',e=>e.status+':'+e.message)`);
    ok(r === 'ok', 'with notes and an image the server accepts it: ' + r);
    // ── batch screens
    const d = await b.eval(`(async()=>{
      const L=await UI.lookups(); const ps=L.products.filter(x=>x.active!==false); const p0=ps[0], p1=ps[1]||ps[0];
      const itA={id:U.uid('it'),productId:p0.id,productName:p0.name,categoryId:p0.categoryId,mode:'Customized',qty:10,unit:p0.unit||'pcs',specs:{logo:'Embroidered',embroidery:'x',pattern:'y'},customerNotes:'Logo on the left corner',internalNotes:''};
      const itB={id:U.uid('it'),productId:p1.id,productName:p1.name,categoryId:p1.categoryId,mode:'Standard',qty:4,unit:p1.unit||'pcs',specs:{},customerNotes:'',internalNotes:''};
      const bin=atob('${PNG}'), a=new Uint8Array(bin.length); for(let i=0;i<bin.length;i++) a[i]=bin.charCodeAt(i);
      await Files.add(new File([a],'ref-a.png'),{ownerType:'enquiryItem',ownerId:itA.id,parentType:'enquiry',parentId:'x'},'image');
      const enq=await Svc.saveEnquiry({customerType:'company',companyId:'${f.companyId}',contactId:'ct1',ownerId:Auth.user().id,isDraft:false,items:[itA,itB]},U.uid('enq'),true);
      let q=await Svc.createQuotation(enq.id); const rev=Svc.latestRev(q); rev.items.forEach(i=>i.rate=100);
      await Svc.saveQuoteDraft(q.id,{items:rev.items}); await Svc.sendQuotation(q.id,{via:'email',to:'x'}); await Svc.acceptQuotation(q.id,{acceptedBy:'Boss',mode:'email'});
      const ord=await Svc.convertToOrder(q.id,{gstPct:18,advancePaid:0});
      return {orderId:ord.id, itA:itA.id, itB:itB.id};
    })()`);
    await b.goto(b.B + '/production.php'); await b.clickText('#pageActions button', 'New batch'); await b.waitFor('#nb');
    await b.set('#nb [data-k=orderId]', d.orderId); await b.sleep(1800);
    const nb = await b.eval("(()=>{const c=[...document.querySelectorAll('#nbEnq [data-enq]')];return JSON.stringify({n:c.length,t:document.getElementById('nbEnq').innerText,imgs:document.querySelectorAll('#nbEnq [data-egal] .g-item').length,dl:document.querySelectorAll('#nbEnq [data-egal] [data-act=dl]').length});})()").then(JSON.parse);
    ok(nb.n === 2 && /Logo on the left corner/.test(nb.t), 'Create batch: only the Customized product\'s details appear once the order is picked');
    ok(nb.imgs === 1 && nb.dl === 1, 'with its reference image (thumbnail + Download)');
    ok(/No notes/.test(nb.t) && !/undefined|null/.test(nb.t), 'empty internal notes say "No notes" (no undefined / null)');
    await b.set('#nb [data-k=expectedDate]', '2027-03-01');
    await b.clickText('.prod-modal-foot button', 'Create batch'); await b.sleep(1800);
    const bts = await b.eval(`DB.list('batches',x=>x.orderId==='${d.orderId}').then(a=>a.map(x=>x.id))`);
    ok(bts.length === 1, 'the batch is created as before');
    // open the batch: a product with nothing uploaded shows the default messages
    await b.goto(b.B + '/production.php?open=' + bts[0]); await b.waitFor('#bTabs'); await b.sleep(1500);
    const bt = await b.eval("(()=>{const c=[...document.querySelectorAll('[data-enq]')];return JSON.stringify(c.map(x=>({t:x.querySelector('h3').textContent.trim(),imgs:x.querySelectorAll('.g-item').length,txt:x.innerText})));})()").then(JSON.parse);
    const A = bt.find(x => /Customized/.test(x.t)), B = bt.find(x => /Standard/.test(x.t));
    ok(A && A.imgs === 1 && /Logo on the left corner/.test(A.txt) && /No notes/.test(A.txt), 'Customized product: image + notes (internal: No notes)');
    ok(B && B.imgs === 0 && !/Reference images|Customer Requirements|Internal Notes|Not uploaded/.test(B.txt) && !/undefined|null/.test(B.txt), 'Standard product: specifications only (no reference images / notes / internal notes sections)');
    const filesA = await b.eval(`Files.list('enquiryItem','${d.itA}').then(a=>a.length)`);
    ok(filesA === 1, 'the image still exists once (nothing duplicated)');
  } catch (e) { console.log('ERR', e.message); await b.dump('err'); }
  console.log(`\n${pass} passed, ${fail} failed`); await b.close();
})();
