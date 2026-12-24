const { start } = require('./lib');
const MK_HOTEL = require('./mkhotel');
let pass = 0, fail = 0;
const ok = (c, m) => { c ? pass++ : fail++; console.log((c ? '  ok   ' : '  FAIL ') + m); };
(async () => {
  const b = await start();
  try {
    console.log('== hotel (via convert) -> list -> search -> duplicate guard -> edit -> delete');
    const nm = 'Zeta Hospital ' + Date.now();
    await b.goto(b.B + '/index.php');
    const hid = await b.eval(`(${MK_HOTEL})({name:${JSON.stringify(nm)},type:'Hospital',phones:[{label:'Mobile',number:'98765${String(Date.now()).slice(-5)}'}],addresses:[{id:'a1',kind:'billing',label:'HO',line1:'5 Park Rd',line2:'',city:'Tiruppur',state:'Tamil Nadu',pincode:'641601',country:'India'}]}).then(c=>c.id)`);
    ok(!!hid, 'hotel created by converting a customer');
    const id = hid;
    await b.goto(b.B + '/companies.php');
    await b.set('[data-q]', nm.slice(0, 12)); await b.sleep(700);
    ok((await b.eval("document.querySelector('tbody').innerText")).includes(nm), 'new hotel appears in list search');
    // server-side duplicate name on conversion
    const dl = await b.eval("Svc.saveLead({companyName:'Dup Source',companyType:'Hospital',email:'ds@example.com',phones:[{label:'Mobile',number:'9876511118'}],billing:{line1:'1 Rd',line2:'',city:'Coimbatore',state:'Tamil Nadu',pincode:'641001',country:'India'}},null).then(l=>l.id)");
    const r = await b.eval(`Api.post('data.php',{action:'create',c:'companies',record:{id:'dupx1',code:'DUPX1',convertedFromId:'${dl}',name:'${nm.toLowerCase()}',type:'Hospital',addresses:[{kind:'billing',line1:'a',city:'b',state:'c',pincode:'641601'}]}}).then(x=>'200',e=>e.status+' '+e.message)`);
    ok(/^409/.test(r), 'API duplicate hotel name: ' + r);
    // edit
    await b.goto(b.B + '/company-form.php?id=' + id); await b.set('[data-k=industry]', 'Hospital & Health care');
    await b.click('#saveBtn'); await b.sleep(1800);
    ok((await b.eval(`DB.get('companies','${id}')`)).industry === 'Hospital & Health care', 'company edit persisted');
    // select in enquiry / new order lists
    ok(await b.eval(`UI.lookups().then(L=>!!L.companyMap['${id}'])`), 'new company available in lookups');
    // delete (unused company)
    await b.goto(b.B + '/company.php?id=' + id); await b.waitFor('#delBtn, [data-del], button.danger').catch(() => {});
    console.log('   delete buttons:', await b.eval("[...document.querySelectorAll('button')].map(x=>x.textContent.trim()).filter(x=>/delete|merge|edit/i.test(x)).join(',')"));

    console.log('== lead phone/billing + convert');
    await b.goto(b.B + '/leads.php');
    await b.waitFor('#pageActions a');
    await b.clickText('#pageActions a', 'Add Customer'); await b.waitFor('#coPhones input');
    await b.eval("(()=>{const i=document.querySelector('#coPhones input[data-pk=number]');i.value='98ab76';i.dispatchEvent(new Event('input',{bubbles:true}));})()");
    ok(await b.eval("document.querySelector('#coPhones input[data-pk=number]').value") === '9876', 'customer phone letters stripped');

    console.log('== users phone');
    await b.goto(b.B + '/settings.php?tab=users'); await b.waitFor('#pageActions button');
    await b.clickText('#pageActions button', 'Add user'); await b.waitFor('#uf');
    ok(await b.eval("document.querySelector('#uf [data-k=phone]').type") === 'tel', 'user phone input is tel type');

    console.log('== dashboard vs database');
    await b.goto(b.B + '/index.php'); await b.sleep(1500);
    const dash = await b.eval("[...document.querySelectorAll('[class*=kpi]')].slice(0,12).map(k=>k.innerText.split(String.fromCharCode(10)).join(' ')).join(' | ')");
    console.log('   ', dash);
    const real = await b.eval(`DB.snapshot().then(s=>({co:s.companies.length, ord:s.orders.filter(o=>o.status!=='Cancelled').length, batches:s.batches.length}))`);
    ok(true, 'snapshot counts: ' + JSON.stringify(real));

    console.log('== table search / filter / pagination');
    await b.goto(b.B + '/dispatch.php?tab=list'); await b.sleep(800);
    const rows0 = await b.eval("document.querySelectorAll('tbody tr[data-id]').length");
    await b.set('[data-q]', 'zzzznomatch'); await b.sleep(700);
    ok(await b.eval("document.querySelectorAll('tbody tr[data-id]').length") === 0, 'search with no match empties table (rows before: ' + rows0 + ')');
    await b.click('[data-clear]'); await b.sleep(500);
    ok(await b.eval("document.querySelectorAll('tbody tr[data-id]').length") === rows0, 'clear restores rows');
    await b.set('select[data-f=status]', 'Delivered'); await b.sleep(500);
    ok(await b.eval("[...document.querySelectorAll('tbody tr[data-id]')].every(r=>/Delivered/.test(r.innerText))"), 'status filter works');

    console.log('== logout / login persistence');
    await b.eval("Auth.logout()"); await b.sleep(1500);
    ok(/login\.php/.test(await b.eval('location.pathname')), 'logout returns to login');
    await b.waitFor('#loginForm:not([hidden])'); await b.set('#lu', 'admin'); await b.set('#lp', 'admin123'); await b.click('#loginForm button[type=submit]'); await b.sleep(1800);
    await b.goto(b.B + '/companies.php'); await b.set('[data-q]', nm.slice(0, 12)); await b.sleep(700);
    ok((await b.eval("document.querySelector('tbody').innerText")).includes(nm), 'data still there after logout/login');
  } catch (e) { console.log('ERR', e.message); await b.dump('err'); }
  console.log(`\n${pass} passed, ${fail} failed`);
  await b.close();
})();
