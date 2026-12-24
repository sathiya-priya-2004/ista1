// Delivery details modal (Start Delivery): packing photos, logistics name, logistics photos - upload, preview, remove, download, Download all (scratch DB only)
const { start } = require('./lib');
const fixture = require('./fixture');
let pass = 0, fail = 0; const ok = (c, m) => { c ? pass++ : fail++; console.log((c ? '  ok   ' : '  FAIL ') + m); };
const PNG = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';
(async () => {
  const b = await start();
  try {
    const f = await fixture(b, 'DM');
    const mk = (qty) => b.eval(`(async()=>{ const o=await DB.get('orders','${f.orderId}'); const bt=await Svc.createBatch(o.id,{lines:[{lineId:o.items[0].lineId,qty:${qty}}],startDate:U.today(),expectedDate:'2027-03-01'}); await Svc.moveBatch(bt.id,'production'); return bt.id; })()`);
    const bid = await mk(60), bid2 = await mk(40);
    const upload = (type, names) => b.eval(`(async()=>{ const png=Uint8Array.from(atob('${PNG}'),c=>c.charCodeAt(0)); const jpg=Uint8Array.from([0xFF,0xD8,0xFF,0xE0,0,16,0x4A,0x46,0x49,0x46,0,1,1,0,0,1,0,1,0,0,0xFF,0xD9]);
      const dt=new DataTransfer(); ${JSON.stringify(names)}.forEach(n=>dt.items.add(new File([n.endsWith('.png')?png:jpg],n)));
      const inp=document.querySelector('#sfF [data-pg=${type}] input[type=file]'); inp.files=dt.files; inp.dispatchEvent(new Event('change',{bubbles:true})); })()`);
    await b.goto(b.B + '/order.php?id=' + f.orderId); await b.waitFor('.order-now');
    await b.eval(`document.querySelector('.order-now [data-batch="${bid}"] [data-next]').click()`); await b.waitFor('#sfF'); await b.sleep(800);
    // layout
    const order = await b.eval("[...document.querySelectorAll('#sfF > *')].map(e=>{const k=e.querySelector('[data-k]'); if(k) return k.dataset.k; const g=e.querySelector('[data-pg]'); return g?'photos:'+g.dataset.pg:'?';}).join(',')");
    ok(order === 'completedAt,packageCount,dispatchOn,qcCheck,instructions,photos:packing,logisticsName,photos:logistics', 'modal layout: ' + order);
    ok(/Enter logistics company name/.test(await b.eval("document.querySelector('#sfF [data-k=logisticsName]').placeholder")), 'Logistics name has the "Enter logistics company name" placeholder');
    const acc = await b.eval("[...document.querySelectorAll('#sfF [data-pg] input[type=file]')].map(i=>i.accept+'|'+i.multiple).join(' ; ')");
    ok(acc === 'image/jpeg,image/png,image/webp|true ; image/jpeg,image/png,image/webp|true', 'both sections take several JPG / PNG / WEBP files: ' + acc);
    ok(await b.eval("[...document.querySelectorAll('#sfF [data-pg] .g-drop')].length === 2 && /Add photos/.test(document.querySelector('#sfF [data-pg] .g-drop').innerText)"), 'both sections have a dashed "+ Add photos" box');
    // upload
    await upload('packing', ['p1.png', 'p2.png', 'p3.jpg']); await b.sleep(2500);
    await upload('logistics', ['l1.png', 'l2.jpg']); await b.sleep(2500);
    const th = await b.eval("[document.querySelectorAll('#sfF [data-pg=packing] .g-item').length, document.querySelectorAll('#sfF [data-pg=logistics] .g-item').length].join(',')");
    ok(th === '3,2', 'several photos uploaded per section, shown as thumbnails (packing,logistics = ' + th + ')');
    const own = await b.eval(`Promise.all([Files.list('packing','${bid}'),Files.list('logistics','${bid}')]).then(r=>r.map(a=>a.map(x=>x.parentType+':'+x.parentId).join('|')))`);
    ok(own[0].split('|').length === 3 && own[0].split('|').every(x => x === 'order:' + f.orderId) && own[1].split('|').length === 2, 'stored against the batch id with the order id as parent');
    await b.click('#sfF [data-pg=packing] .g-thumb'); await b.sleep(500);
    ok(await b.eval("!!document.querySelector('.lightbox')"), 'a thumbnail opens the preview');
    await b.eval("document.querySelector('.lightbox').remove()");
    // remove before saving
    await b.eval("document.querySelector('#sfF [data-pg=packing] [data-act=del]').click()"); await b.sleep(600);
    await b.eval("[...document.querySelectorAll('.prod-modal-foot button')].filter(x=>x.textContent.trim()==='Delete').pop().click()"); await b.sleep(1500);
    ok((await b.eval("document.querySelectorAll('#sfF [data-pg=packing] .g-item').length")) === 2, 'a photo can be removed before saving');
    // downloads
    const dl = await b.eval("(()=>{const q=s=>document.querySelectorAll(s).length;return JSON.stringify({one:q('#sfF [data-pg=packing] [data-act=dl]'),t:document.querySelector('#sfF [data-pg=packing] [data-act=dl]').title,zipP:(document.querySelector('#sfF [data-pgzip=packing] button')||{}).textContent,zipL:(document.querySelector('#sfF [data-pgzip=logistics] button')||{}).textContent});})()").then(JSON.parse);
    ok(dl.one === 2 && dl.t === 'Download image' && /Download all \(2\)/.test(dl.zipP) && /Download all \(2\)/.test(dl.zipL), 'each image has a download icon and each section a Download all button: ' + JSON.stringify(dl));
    const zip = await b.eval(`(async()=>{ const res=await fetch(Api.url('files.php',{action:'zip',ownerType:'logistics',ownerId:'${bid}',name:'x-logistics-photos'}),{credentials:'same-origin'}); const buf=new Uint8Array(await res.arrayBuffer()); let n=0; for(let i=0;i<buf.length-3;i++) if(buf[i]===0x50&&buf[i+1]===0x4b&&buf[i+2]===3&&buf[i+3]===4) n++; return {s:res.status,cd:res.headers.get('content-disposition'),n}; })()`);
    ok(zip.s === 200 && /filename="x-logistics-photos.zip"/.test(zip.cd) && zip.n === 2, 'Download all gives a ZIP with the section\'s 2 photos: ' + zip.cd);
    // cancel and reopen: the photos are still there
    await b.clickText('.prod-modal-foot button', 'Cancel'); await b.sleep(600);
    await b.eval(`document.querySelector('.order-now [data-batch="${bid}"] [data-next]').click()`); await b.waitFor('#sfF'); await b.sleep(1500);
    ok((await b.eval("[document.querySelectorAll('#sfF [data-pg=packing] .g-item').length, document.querySelectorAll('#sfF [data-pg=logistics] .g-item').length].join(',')")) === '2,2', 'reopening the modal shows the uploaded photos again');
    // logistics name validation + save
    await b.set('#sfF [data-k=logisticsName]', 'VRL Logistics'); await b.set('#sfF [data-k=packageCount]', '6'); await b.set('#sfF [data-k=qcCheck]', 'Yes'); await b.set('#sfF [data-k=dispatchOn]', '2026-12-02'); await b.set('#sfF [data-k=instructions]', 'Cartons of 50');
    await b.clickText('.prod-modal-foot button', 'Start Delivery'); await b.sleep(2000);
    const bt = await b.eval(`DB.get('batches','${bid}')`);
    ok(bt.stage === 'packing' && bt.packing.logisticsName === 'VRL Logistics' && bt.packing.packageCount === 6 && bt.packing.qcCheck === 'Yes' && bt.packing.dispatchOn === '2026-12-02' && bt.packing.instructions === 'Cartons of 50', 'saved with the existing fields; batch moved to Delivery: ' + JSON.stringify(bt.packing));
    const hist = bt.history.filter(h => /photo/.test(h.field)).map(h => h.field + ':' + h.to).join(',');
    ok(/packing photo:added/.test(hist) && /logistics photo:added/.test(hist) && /packing photo:removed/.test(hist), 'photo changes are in the batch history: ' + hist);
    // view in the batch (Delivery tab)
    await b.goto(b.B + '/production.php?tab=packing&open=' + bid); await b.waitFor('[data-sec=packing]'); await b.sleep(1500);
    const tab = await b.eval("JSON.stringify({p:document.querySelectorAll('#pGal .g-item').length,l:document.querySelectorAll('#lGal .g-item').length,n:document.querySelector('[data-sec=packing] [data-k=logisticsName]').value,zp:!!document.querySelector('[data-pgzip=packing] button'),zl:!!document.querySelector('[data-pgzip=logistics] button')})").then(JSON.parse);
    ok(tab.p === 2 && tab.l === 2 && tab.n === 'VRL Logistics' && tab.zp && tab.zl, 'the batch\'s Delivery tab shows the saved photos, name and Download all: ' + JSON.stringify(tab));
    // optional: a batch with no photos and no logistics name moves on
    await b.goto(b.B + '/order.php?id=' + f.orderId); await b.waitFor('.order-now');
    await b.eval(`document.querySelector('.order-now [data-batch="${bid2}"] [data-next]').click()`); await b.waitFor('#sfF'); await b.sleep(600);
    await b.set('#sfF [data-k=packageCount]', '3'); await b.set('#sfF [data-k=qcCheck]', 'No');
    await b.clickText('.prod-modal-foot button', 'Start Delivery'); await b.sleep(1800);
    ok((await b.eval(`DB.get('batches','${bid2}').then(x=>x.stage)`)) === 'packing', 'logistics name and photos are optional: Start Delivery works without them');
  } catch (e) { console.log('ERR', e.message); await b.dump('err'); }
  console.log(`\n${pass} passed, ${fail} failed`); await b.close();
})();
