// Reference images in the batch screen: thumbnails, per-image Download (original bytes), Download all (ZIP), empty state (scratch DB only)
const { start } = require('./lib');
const fixture = require('./fixture');
let pass = 0, fail = 0; const ok = (c, m) => { c ? pass++ : fail++; console.log((c ? '  ok   ' : '  FAIL ') + m); };
(async () => {
  const b = await start();
  try {
    const f = await fixture(b, 'RD');
    const d = await b.eval(`(async()=>{
      const bytes = {
        'a.jpg':  [0xFF,0xD8,0xFF,0xE0,0,16,0x4A,0x46,0x49,0x46,0,1,1,0,0,1,0,1,0,0,0xFF,0xD9],
        'd.jpeg': [0xFF,0xD8,0xFF,0xDB,0,4,1,2,3,4,5,6,7,8,9,0xFF,0xD9],
        'b.png':  Array.from(atob('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg=='), c=>c.charCodeAt(0)),
        'c.webp': [0x52,0x49,0x46,0x46,22,0,0,0,0x57,0x45,0x42,0x50,0x56,0x50,0x38,0x4C,5,0,0,0,0x2F,0,0,0,0,0]
      };
      const L=await UI.lookups(); const ps=L.products.filter(x=>x.active!==false); const p0=ps[0], p1=ps[1]||ps[0];
      const mk=(p,mode,notes)=>({id:U.uid('it'),productId:p.id,productName:p.name,categoryId:p.categoryId,mode,qty:5,unit:p.unit||'pcs',specs:mode==='Customized'?{logo:'Embroidered',embroidery:'x',pattern:'y'}:{},customerNotes:notes,internalNotes:''});
      const A=mk(p0,'Customized','four images'), B=mk(p1,'Standard',''), C=mk(p0,'Customized','one image');
      const put=(item,name)=>Files.add(new File([new Uint8Array(bytes[name])],name),{ownerType:'enquiryItem',ownerId:item.id,parentType:'enquiry',parentId:'x'},'image');
      for (const n of ['a.jpg','b.png','c.webp','d.jpeg']) await put(A,n);
      await put(C,'b.png');
      const enq=await Svc.saveEnquiry({customerType:'company',companyId:'${f.companyId}',contactId:'ct1',ownerId:Auth.user().id,isDraft:false,items:[A,B,C]},U.uid('enq'),true);
      let q=await Svc.createQuotation(enq.id); const rev=Svc.latestRev(q); rev.items.forEach(i=>i.rate=100);
      await Svc.saveQuoteDraft(q.id,{items:rev.items}); await Svc.sendQuotation(q.id,{via:'email',to:'x'}); await Svc.acceptQuotation(q.id,{acceptedBy:'Boss',mode:'email'});
      const ord=await Svc.convertToOrder(q.id,{gstPct:18,advancePaid:0});
      const bt=await Svc.createBatch(ord.id,{lines:ord.items.map(i=>({lineId:i.lineId,qty:5})),startDate:U.today(),expectedDate:'2027-03-01'});
      return {batchId:bt.id, A:A.id, B:B.id, C:C.id};
    })()`);
    await b.goto(b.B + '/production.php?open=' + d.batchId); await b.waitFor('#bTabs'); await b.sleep(1800);
    const cards = await b.eval("JSON.stringify([...document.querySelectorAll('[data-enq]')].map(c=>({id:c.dataset.enq,thumbs:c.querySelectorAll('[data-egal] .g-item').length,dl:[...c.querySelectorAll('[data-egal] [data-act=dl]')].map(x=>x.title),zip:[...c.querySelectorAll('[data-ezip] button')].map(x=>x.textContent.trim()),txt:c.innerText})))").then(JSON.parse);
    const cA = cards.find(c => c.id === d.A), cB = cards.find(c => c.id === d.B), cC = cards.find(c => c.id === d.C);
    ok(cA.thumbs === 4 && cA.dl.length === 4 && cA.dl.every(t => t === 'Download image'), 'product A: 4 thumbnails, each with a "Download image" icon');
    ok(cA.zip.length === 1 && /Download all \(4\)/.test(cA.zip[0]), 'product A: Download all (4) button: ' + JSON.stringify(cA.zip));
    ok(cC.thumbs === 1 && cC.dl.length === 1 && cC.zip.length === 0, 'product C has only its own single image and no Download all button');
    ok(cB.thumbs === 0 && cB.dl.length === 0 && cB.zip.length === 0 && !/Reference images|Not uploaded/.test(cB.txt), 'product B (Standard): no reference image section at all');
    ok(await b.eval("getComputedStyle(document.querySelector('[data-enq] [data-egal] .g-acts')).opacity") === '1', 'the download icon is visible without hovering');
    await b.click('[data-enq="' + d.A + '"] [data-egal] .g-thumb'); await b.sleep(500);
    ok(await b.eval("!!document.querySelector('.lightbox')"), 'clicking a thumbnail opens the preview');
    await b.eval("document.querySelector('.lightbox').remove()");
    // real downloads: the original bytes, attachment, right type
    const files = await b.eval(`Files.list('enquiryItem','${d.A}')`);
    ok(files.length === 4 && files.map(x => x.type).sort().join() === 'image/jpeg,image/jpeg,image/png,image/webp', 'JPG, JPEG, PNG and WEBP are all stored: ' + files.map(x => x.name + ':' + x.type).join(' '));
    for (const fl of files) {
      const r = await b.eval(`(async()=>{ const res=await fetch(Api.url('files.php',{action:'download',id:'${fl.id}'}),{credentials:'same-origin'}); const buf=new Uint8Array(await res.arrayBuffer()); return {s:res.status,t:res.headers.get('content-type'),cd:res.headers.get('content-disposition'),n:buf.length,h:Array.from(buf.slice(0,4)).join(',')}; })()`);
      ok(r.s === 200 && r.t === fl.type && /^attachment/.test(r.cd) && r.cd.includes(fl.name) && r.n === fl.size, 'download ' + fl.name + ': ' + r.t + ' ' + r.n + ' bytes, ' + r.cd.slice(0, 40));
    }
    // ZIP
    const z = await b.eval(`(async()=>{ const res=await fetch(Api.url('files.php',{action:'zip',ownerType:'enquiryItem',ownerId:'${d.A}',name:'reference-images'}),{credentials:'same-origin'}); const buf=new Uint8Array(await res.arrayBuffer());
      const out={s:res.status,t:res.headers.get('content-type'),cd:res.headers.get('content-disposition'),sig:String.fromCharCode(buf[0],buf[1]),entries:[]};
      let p=0; const dv=new DataView(buf.buffer);
      while (p+30<=buf.length && dv.getUint32(p,true)===0x04034b50) { const method=dv.getUint16(p+8,true), csize=dv.getUint32(p+18,true), usize=dv.getUint32(p+22,true), nl=dv.getUint16(p+26,true), el=dv.getUint16(p+28,true);
        const name=new TextDecoder().decode(buf.slice(p+30,p+30+nl)); const data=buf.slice(p+30+nl+el,p+30+nl+el+csize); let raw=data;
        if (method===8) { const ds=new DecompressionStream('deflate-raw'); const w=ds.writable.getWriter(); w.write(data); w.close(); raw=new Uint8Array(await new Response(ds.readable).arrayBuffer()); }
        out.entries.push({name,size:raw.length,usize,head:Array.from(raw.slice(0,4)).join(',')}); p+=30+nl+el+csize; }
      return out; })()`);
    ok(z.s === 200 && z.t === 'application/zip' && /attachment; filename="reference-images.zip"/.test(z.cd) && z.sig === 'PK', 'Download all returns a ZIP attachment: ' + z.t + ' ' + z.cd);
    ok(z.entries.map(e => e.name).sort().join() === 'a.jpg,b.png,c.webp,d.jpeg', 'the ZIP holds exactly product A\'s 4 images: ' + z.entries.map(e => e.name).join(','));
    const same = files.every(fl => { const e = z.entries.find(x => x.name === fl.name); return e && e.size === fl.size; });
    ok(same, 'every file in the ZIP has the original size (original quality)');
    const first = (name) => z.entries.find(e => e.name === name).head;
    ok(first('a.jpg') === '255,216,255,224' && first('b.png') === '137,80,78,71' && first('c.webp') === '82,73,70,70', 'and the original bytes (JPEG / PNG / WEBP headers)');
    const none = await b.eval(`fetch(Api.url('files.php',{action:'zip',ownerType:'enquiryItem',ownerId:'${d.B}'}),{credentials:'same-origin'}).then(r=>r.status)`);
    ok(none === 404, 'a product without images has nothing to download (404)');
    const anon = await b.eval(`fetch(Api.url('files.php',{action:'zip',ownerType:'enquiryItem',ownerId:'${d.A}'}),{credentials:'omit'}).then(r=>r.status)`);
    ok(anon === 401 || anon === 403, 'the ZIP needs a signed-in user: ' + anon);
    // uploaded files untouched
    ok((await b.eval(`Files.list('enquiryItem','${d.A}').then(a=>a.length)`)) === 4, 'nothing was duplicated or removed');
  } catch (e) { console.log('ERR', e.message); await b.dump('err'); }
  console.log(`\n${pass} passed, ${fail} failed`); await b.close();
})();
