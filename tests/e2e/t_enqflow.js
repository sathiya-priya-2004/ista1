// Enquiry page: 8-stage stepper without Calls, no call history, Create quotation available directly (scratch DB only)
const { start } = require('./lib');
const fixture = require('./fixture');
let pass = 0, fail = 0; const ok = (c, m) => { c ? pass++ : fail++; console.log((c ? '  ok   ' : '  FAIL ') + m); };
(async () => {
  const b = await start();
  try {
    const f = await fixture(b, 'EF');
    const id = await b.eval(`(async()=>{const L=await UI.lookups();const p=L.products.filter(x=>x.active!==false)[0];
      const e=await Svc.saveEnquiry({customerType:'company',companyId:'${f.companyId}',contactId:'ct1',ownerId:Auth.user().id,isDraft:false,items:[{id:U.uid('it'),productId:p.id,productName:p.name,categoryId:p.categoryId,mode:'Standard',qty:5,unit:p.unit||'pcs',specs:{},customerNotes:'',internalNotes:''}]},U.uid('enq'),true); return e.id; })()`);
    await b.goto(b.B + '/enquiry.php?id=' + id); await b.waitFor('.stepper'); await b.sleep(800);
    const steps = await b.eval("[...document.querySelectorAll('.stepper .step-i')].map(x=>x.textContent.replace(/[✓0-9]/g,'').trim()).join(' > ')");
    ok(steps === 'Enquiry > Quotation > Approval > Order > Batch > Production > Delivery > Delivery Completed', 'stepper: ' + steps);
    ok((await b.eval("document.querySelector('.stepper .step-i.cur .sd').textContent")) === '2', 'current step is Quotation (2)');
    const t = await b.eval("document.getElementById('enq').innerText");
    ok(!/Call history|Log call/.test(t), 'no Call history / Log call on the page');
    ok(await b.eval("!!document.getElementById('mkQuote')"), 'Create quotation is available straight away');
    await b.click('#mkQuote'); await b.sleep(2000);
    ok(/quotation-form/.test(await b.eval('location.href')), 'quotation created without any call');
  } catch (e) { console.log('ERR', e.message); await b.dump('err'); }
  console.log(`\n${pass} passed, ${fail} failed`); await b.close();
})();
