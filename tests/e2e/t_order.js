const { start } = require('./lib');
const MK_HOTEL = require('./mkhotel');
let pass = 0, fail = 0; const ok = (c, m) => { c ? pass++ : fail++; console.log((c ? '  ok   ' : '  FAIL ') + m); };
(async () => {
  const b = await start();
  try {
    await b.goto(b.B + '/index.php');
    const q = await b.eval(`(async()=>{
      const L=await UI.lookups(); const prod=L.products[0];
      const co=await (${MK_HOTEL})({name:'OrdCo '+Date.now(),type:'Hotel',industry:'',email:'',website:'',gstin:'',sourceId:null,ownerId:Auth.user().id,tags:[],notes:'',phones:[],contacts:[{id:'c1',name:'X',designation:'Buyer',department:'Ops',email:'x@example.com',phones:[{label:'Mobile',number:'9876511122'}]}],addresses:[{id:'a1',kind:'billing',label:'HO',line1:'1',line2:'',city:'Cbe',state:'Tamil Nadu',pincode:'641001',country:'India'},{id:'a2',kind:'delivery',label:'Store',line1:'2',line2:'',city:'Cbe',state:'Tamil Nadu',pincode:'641002',country:'India'}]});
      const enq=await Svc.saveEnquiry({customerType:'company',companyId:co.id,contactId:'c1',ownerId:Auth.user().id,isDraft:false,items:[{id:'i1',productId:prod.id,productName:prod.name,categoryId:prod.categoryId,mode:'Standard',qty:50,unit:'pcs',specs:{},customerNotes:''}]},U.uid('enq'),true);
      let q=await Svc.createQuotation(enq.id); const rev=Svc.latestRev(q); rev.items.forEach(i=>i.rate=80); await Svc.saveQuoteDraft(q.id,{items:rev.items}); await Svc.sendQuotation(q.id,{via:'email',to:'x'}); await Svc.acceptQuotation(q.id,{acceptedBy:'Boss',mode:'Purchase order'}); return q.quoteNo; })()`);
    await b.goto(b.B + '/orders.php?new=1'); await b.waitFor('#noF');
    ok(await b.eval("document.querySelector('#noF [data-k=quotationId]').closest('.form-field').querySelector('.req') !== null"), 'quotation select has red *');
    const opts = await b.eval("[...document.querySelectorAll('#noF [data-k=quotationId] option')].map(o=>o.textContent)");
    ok(opts.some(o => o.includes(q)), 'accepted quotation listed: ' + opts.join(' / '));
    await b.eval(`(()=>{const s=document.querySelector('#noF [data-k=quotationId]');s.selectedIndex=[...s.options].findIndex(o=>o.textContent.includes('${q}'));s.dispatchEvent(new Event('change',{bubbles:true}));})()`);
    await b.sleep(300);
    await b.clickText('.prod-modal-foot button', 'Confirm order'); await b.sleep(500);
    ok((await b.errs()).some(e => /Expected delivery/.test(e)), 'expected delivery required');
    await b.set('#noF [data-k=expectedDelivery]', '2027-02-01');
    const order = await b.eval("[...document.querySelectorAll('#noF [data-k]')].map(e=>e.dataset.k).join(',')");
    ok(order === 'quotationId,poRef,poDate,expectedDelivery,gstPct,billingAddrId,advancePaid,notes', 'field order: ' + order);
    ok(await b.eval("!!document.querySelector('#noF [data-k=gstPct]').closest('.form-field').querySelector('.req')"), 'GST has red *');
    ok(JSON.stringify(await b.eval("[...document.querySelectorAll('#noF [data-k=gstPct] option')].map(o=>o.value)")) === '["","0","5","18"]', 'GST options are 0 / 5 / 18 only (no 12, 28)');
    ok((await b.eval("document.querySelector('#noF [data-k=advancePaid]').value")) === '0', 'advance defaults to 0');
    await b.clickText('.prod-modal-foot button', 'Confirm order'); await b.sleep(600);
    ok((await b.errs()).some(e => /GST/.test(e)), 'order cannot be confirmed without GST: ' + JSON.stringify(await b.errs()));
    await b.set('#noF [data-k=gstPct]', '18');
    await b.set('#noF [data-k=advancePaid]', '99999999');
    await b.clickText('.prod-modal-foot button', 'Confirm order'); await b.sleep(600);
    ok((await b.errs()).some(e => /more than the order value/.test(e)), 'advance above order value refused');
    await b.set('#noF [data-k=advancePaid]', '-5');
    await b.clickText('.prod-modal-foot button', 'Confirm order'); await b.sleep(600);
    ok((await b.errs()).some(e => /negative|Must be/.test(e)), 'negative advance refused');
    await b.set('#noF [data-k=advancePaid]', '100.5');
    await b.clickText('.prod-modal-foot button', 'Confirm order'); await b.sleep(2500);
    const od = await b.eval("DB.list('orders').then(a=>a.sort((x,y)=>String(y.confirmedAt).localeCompare(String(x.confirmedAt)))[0])");
    ok(od && od.gstPct === 18 && od.advancePaid === 100.5 && od.totals.total > 100.5, 'GST % and advance saved on the order separately from its value: ' + (od && od.gstPct) + ' / ' + (od && od.advancePaid) + ' / ' + (od && od.totals.total));
    ok(/order\.php\?id=/.test(await b.eval('location.href')), 'order created -> opens order page');
    // now it must show in New batch order list
    await b.goto(b.B + '/production.php'); await b.clickText('#pageActions button', 'New batch'); await b.waitFor('#nb');
    const orders = await b.eval("[...document.querySelectorAll('#nb [data-k=orderId] option')].map(o=>o.textContent)");
    ok(orders.some(o => o.includes('OrdCo')), 'new order selectable in Production -> New batch');
  } catch (e) { console.log('ERR', e.message); await b.dump('err'); }
  console.log(`\n${pass} passed, ${fail} failed`); await b.close();
})();
