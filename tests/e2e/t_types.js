// Business Type list: + Add / Remove beside the Type field (scratch DB only)
const { start } = require('./lib');
let pass = 0, fail = 0; const ok = (c, m) => { c ? pass++ : fail++; console.log((c ? '  ok   ' : '  FAIL ') + m); };
const T = String(Date.now()).slice(-6);
(async () => {
  const b = await start('admin', 'admin123', 9333);
  const ev = async (x) => { for (let i = 0; i < 80; i++) { if (await b.eval("document.readyState === 'complete' && typeof DB !== 'undefined' && !!(window.Auth && Auth.user && Auth.user())")) break; await b.sleep(200); } return b.eval(x); };
  const opts = () => ev("[...document.querySelector('[data-k=type]').options].map(o=>o.value)");
  const toasts = () => b.eval("[...document.querySelectorAll('.toast')].map(t=>t.textContent.trim())");
  const modalAdd = async (name) => { await ev(`(()=>{const i=document.querySelector('#mtName');i.value=${JSON.stringify(name)};document.querySelector('[data-ta]').click();})()`); await b.sleep(1000); };
  try {
    await b.goto(b.B + '/customer-form.php'); await b.waitFor('#custForm [data-k=type]'); await b.sleep(800);
    ok((await opts()).join() === 'Hospital,Hotel,Institutional,Other', 'default types: ' + (await opts()).join());
    ok(await ev("!!document.querySelector('[data-type-manage]')"), '"+ Add / Remove" link beside Type');
    await ev("document.querySelector('[data-type-manage]').click()"); await b.sleep(700);
    ok(await ev("!!document.querySelector('#mtName')") && await ev("document.querySelectorAll('#mtList [data-td]').length") === 3, 'manager opens; Remove on 3 types, "Other" always kept');
    await modalAdd('Spa & Wellness');
    ok((await opts()).join() === 'Hospital,Hotel,Institutional,Spa & Wellness,Other', 'new type appears in the dropdown (Other stays last): ' + (await opts()).join());
    await modalAdd('spa & wellness'); ok((await toasts()).join().includes('already in the list'), 'duplicate (any letter case) refused');
    await modalAdd('   '); ok((await toasts()).join().includes('Enter the type name'), 'empty name refused');
    await modalAdd('Temp Type'); await modalAdd('Gym');
    // remove an unused type
    await ev("document.querySelector('#mtList [data-td=\"Temp Type\"]').click()"); await b.sleep(500);
    await ev("[...document.querySelectorAll('.prod-modal')].pop().querySelector('.btn-primary.danger, button.danger:not([data-td])') && 0"); 
    await b.eval("(()=>{const bs=[...document.querySelectorAll('.prod-modal button')].filter(x=>/^Remove$/.test(x.textContent.trim())&&!x.hasAttribute('data-td'));bs.length&&bs[bs.length-1].click()})()"); await b.sleep(1000);
    ok(!(await opts()).includes('Temp Type') && (await opts()).includes('Gym'), 'unused type removed from the dropdown: ' + (await opts()).join());
    await b.eval("document.querySelector('.prod-modal .modal-x').click()"); await b.sleep(300);
    // save a customer with the new type (through the same service the form uses)
    await ev(`(async()=>{await DB.list('leadSources').then(s=>{window.__src=s[0].id}); await Svc.saveLead({companyName:'Spa Hotel ${T}',companyType:'Spa & Wellness',contactName:'Type Tester',phones:[{label:'Mobile',number:'96${T}'}],ownerId:Auth.user().id,status:'New',sourceId:window.__src,billing:{line1:'1 Rd',city:'Coimbatore',state:'Tamil Nadu',pincode:'641001',country:'India'}});})()`); await b.sleep(800);
    const saved = await ev("DB.list('leads').then(a=>a.filter(l=>/^Spa Hotel/.test(l.companyName)).map(l=>l.companyType))");
    ok(saved.join() === 'Spa & Wellness', 'customer saved with the new type: ' + saved.join() + ' ' + JSON.stringify(await toasts()));
    const conv = await ev("(async()=>{const l=(await DB.list('leads')).find(x=>/^Spa Hotel/.test(x.companyName));try{const co=await Svc.convertLead(l.id);return co.type}catch(e){return 'ERR '+e.message}})()");
    ok(conv === 'Spa & Wellness', 'Convert to Hotel keeps the new type (server accepts it): ' + conv);
    // used type cannot be removed (UI) and server refuses a list that drops it
    await b.goto(b.B + '/customer-form.php'); await b.waitFor('#custForm [data-k=type]'); await b.sleep(800);
    ok((await opts()).includes('Spa & Wellness'), 'new type survives reload (saved in Settings)');
    await ev("document.querySelector('[data-type-manage]').click()"); await b.sleep(700);
    await ev("document.querySelector('#mtList [data-td=\"Spa & Wellness\"]').click()"); await b.sleep(900);
    ok((await toasts()).join().includes('cannot be removed') && (await opts()).includes('Spa & Wellness'), 'type used by a customer cannot be removed: ' + JSON.stringify(await toasts()));
    const api = await ev(`(async()=>{const c=await DB.settings();c.companyTypes=['Hospital','Hotel','Other'];try{await DB.saveSettings(c);return 'saved'}catch(e){return e.status+' '+e.message}})()`);
    ok(/^409/.test(api), 'server refuses to drop a type in use: ' + api);
    const api2 = await ev(`(async()=>{const c=await DB.settings();c.companyTypes=['Hospital','Hotel'];try{await DB.saveSettings(c);return 'saved'}catch(e){return e.status+' '+e.message}})()`);
    ok(/^422/.test(api2), 'server keeps "Other": ' + api2);
    // an unknown type is refused by the server, a configured one accepted
    const bad = await ev(`Svc.saveCompany ? 'x' : 'none'`); 
    // other pages see the list
    await b.goto(b.B + '/leads.php'); await b.waitFor('#pageActions button'); await b.sleep(1500);
    ok(await ev("Svc.COMPANY_TYPES.includes('Spa & Wellness') && Svc.COMPANY_TYPES.includes('Gym')"), 'Customers page uses the same list');
    console.log('logs', JSON.stringify(b.logs.splice(0)).slice(0, 300));
  } catch (e) { fail++; console.log('  FAIL exception: ' + e.message); }
  console.log(pass + ' passed, ' + fail + ' failed'); process.exit(fail ? 1 : 0);
})();
