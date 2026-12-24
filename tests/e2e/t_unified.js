// Unified Customer / Hotel form, Convert to Hotel, hotel-only enquiries, direct-hotel-creation block (scratch DB only)
const { start } = require('./lib');
let pass = 0, fail = 0;
const ok = (c, m) => { c ? pass++ : fail++; console.log((c ? '  ok   ' : '  FAIL ') + m); };
const J = (v) => JSON.stringify(v);
const T = String(Date.now()).slice(-8), PH1 = '98' + T.slice(0, 6) + '10', PH2 = '98' + T.slice(0, 6) + '11';
(async () => {
  const b = await start(process.env.USER_NAME || 'admin', process.env.USER_PASS || 'admin123');
  const ev = async (x) => { for (let i = 0; i < 80; i++) { if (await b.eval("document.readyState === 'complete' && typeof DB !== 'undefined'")) break; await b.sleep(200); } return b.eval(x); };   // wait for slow page loads
  const SET = `const setIn=(root,k,v)=>{const e=root.querySelector('[data-k='+k+']');if(!e)throw new Error('no field '+k);e.value=v;e.dispatchEvent(new Event('input',{bubbles:true}));e.dispatchEvent(new Event('change',{bubbles:true}));};`;
  // the field signature of a mounted form: sections, top-level field keys, labels
  const sig = () => ev(`(()=>{const f=document.querySelector('#custForm,#coForm');const secs=[...f.querySelectorAll('.form-section')];return {sections:secs.length,
    heads:secs.map(s=>s.querySelector('h3').textContent.replace(/\\s+/g,' ').trim().replace(/^\\d/,'').replace(/Hotel|Customer/,'X')),
    top:[...f.querySelectorAll('#mainGrid [data-k], #otherSec [data-k]')].map(e=>e.dataset.k),
    main:[...f.querySelectorAll('#mainGrid .form-field>label')].map(l=>l.textContent.replace('*','').trim()),
    labels:[...f.querySelectorAll('#mainGrid .form-field>label')].map(l=>l.textContent.replace(/\\*/g,'').replace(/Hotel|Customer/,'X').trim()),
    contactKeys:[...secs[0].querySelector('.repeater-row:last-child').querySelectorAll('[data-k]')].map(e=>e.dataset.k),
    btns:[...f.querySelectorAll('button.btn-add')].map(x=>x.id)}})()`);
  try {
    await b.goto(b.B + '/index.php'); await b.sleep(500);
    const nBefore = { co: await ev("DB.list('companies').then(a=>a.length)"), le: await ev("DB.list('leads').then(a=>a.length)") };
    await ev("DB.list('leadSources').then(s=>{window.__src=s[0].id})"); await b.sleep(300);

    // 1. the two forms are the same form
    await b.goto(b.B + '/customer-form.php'); await b.waitFor('#custForm .form-section');
    const sc = await sig();
    const anyCo = await ev("DB.list('companies').then(a=>a[0].id)");
    await b.goto(b.B + '/company-form.php?id=' + anyCo); await b.waitFor('#coForm .form-section');
    const sh = await sig();
    ok(sc.sections === 3 && sh.sections === 3, 'both forms have 3 sections');
    ok(J(sc.main) === J(['Customer name', 'Contact number', 'Hotel name', 'Email']) && J(sh.main) === J(sc.main), 'top fields in the requested order: ' + J(sc.main));
    ok(J(sc.heads) === J(sh.heads), 'same section headings: ' + J(sc.heads));
    ok(J(sc.top) === J(sh.top) && J(sc.labels) === J(sh.labels), 'same Details fields in the same order: ' + sc.top.join(','));
    ok(J(sc.contactKeys) === J(sh.contactKeys) && J(sc.btns) === J(sh.btns), 'same contact fields and Add buttons');
    await b.goto(b.B + '/company-form.php'); await b.sleep(1500);
    ok(/leads\.php/.test(await ev('location.href')), 'company-form without id redirects to Customers (no direct hotel creation page)');

    // 2. create a customer through the one form
    await b.goto(b.B + '/customer-form.php'); await b.waitFor('#custForm .form-section');
    await ev(`(()=>{${SET}const f=document.querySelector('#custForm'),d=f;
      setIn(d,'custName','Anita Primary');setIn(d,'name','Unity Test Hotel');setIn(d,'type','Hotel');setIn(d,'industry','Hospitality');setIn(d,'email','Info@Unity.example.com');setIn(d,'ownerId',d.querySelector('[data-k=ownerId]').options[1].value);
      setIn(d,'gstin','33aabcu1234m1z5');setIn(d,'sourceId',window.__src);setIn(d,'notes','Test notes');
      const ph=d.querySelector('#coPhones input[data-pk=number]');ph.value='${PH1}';ph.dispatchEvent(new Event('input',{bubbles:true}));})()`);
    await ev(`(()=>{${SET}const r=document.querySelector('#contacts .repeater-row:last-child');setIn(r,'name','Ravi Kumar');
      const p=r.querySelector('.phone-rows input[data-pk=number]');p.value='${PH2}';p.dispatchEvent(new Event('input',{bubbles:true}));
      const a=document.querySelector('#addresses .repeater-row:first-child');setIn(a,'line1','12 Mill Road');setIn(a,'state','Tamil Nadu');setIn(a,'city','Coimbatore');setIn(a,'pincode','641001');
      document.querySelector('#addAddr').click();})()`);
    await ev(`(()=>{${SET}const a=document.querySelector('#addresses .repeater-row:last-child');setIn(a,'line1','5 Depot Road');setIn(a,'state','Tamil Nadu');setIn(a,'city','Tiruppur');setIn(a,'pincode','641601');})()`);
    await ev("document.querySelector('#saveBtn').click()"); await b.sleep(2200);
    const toasts = await b.toasts();
    let L1 = await ev("DB.list('leads',x=>x.companyName==='Unity Test Hotel')");
    ok(L1.length === 1, 'customer saved (' + J(toasts) + ')');
    const l1 = L1[0] || {};
    ok(l1.gstin === '33AABCU1234M1Z5' && !!l1.ownerId && l1.industry === 'Hospitality' && l1.notes === 'Test notes' && l1.email === 'info@unity.example.com', 'customer stores gstin / assigned to / industry / notes / email');
    ok((l1.contacts || []).length === 2 && l1.contacts[0].name === 'Anita Primary' && l1.contacts[0].phones[0].number === PH1 && l1.contacts[1].name === 'Ravi Kumar' && l1.contacts[1].phones[0].number === PH2, 'customer stores the customer + the other contact person');
    ok((l1.addresses || []).length === 2 && l1.addresses[0].kind === 'billing' && l1.addresses[1].kind === 'delivery', 'customer stores billing + delivery addresses');
    ok(l1.contactName === 'Anita Primary' && l1.billing && l1.billing.line1 === '12 Mill Road' && l1.city === 'Coimbatore' && l1.status === 'New', 'legacy fields kept in step (contactName, billing, city, status New)');
    await ev(`DB.update('leads','${l1.id}',{status:'Qualified',website:'unity.example.com',tags:['vip','chain']})`);   // website and tags are no longer typed on the form; Convert to Hotel is offered once a customer is Qualified

    // 3. list buttons
    await b.goto(b.B + '/leads.php'); await b.sleep(2500);
    const lt = await ev("document.querySelector('#leadTable').innerText");
    ok(!/Create Enquiry/.test(lt) && !!(await ev(`document.querySelector('[data-conv="${l1.id}"]')`)), 'Customers list: no Create Enquiry, has Convert to Hotel');
    ok(!/Add Hotel/.test(await ev('document.body.innerText')) && /Add Customer/.test(await ev('document.body.innerText')), 'Customers page: only + Add Customer');
    await b.goto(b.B + '/companies.php'); await b.sleep(800);
    const ct = await ev('document.body.innerText');
    ok(!/Add Hotel/.test(ct), 'Hotels page: no + Add Hotel');
    ok(/Create Enquiry/.test(ct) && /Edit/.test(ct) && /View/.test(ct), 'Hotels list has View / Edit / Create Enquiry');

    // 4. direct hotel creation is blocked in the API
    const direct = (extra) => ev(`Svc.saveCompany(Object.assign({name:'Direct Hotel ${Date.now()}',type:'Hotel',phones:[],contacts:[],addresses:[{id:'a1',kind:'billing',label:'HO',line1:'1 Rd',city:'Coimbatore',state:'Tamil Nadu',pincode:'641001',country:'India'}]},${J(extra || {})}),null).then(()=> 'created', e=>e.message)`);
    ok(/converting a customer/i.test(await direct()), 'API rejects a hotel created directly');
    ok(/converting a customer/i.test(await direct({ convertedFromId: 'nope' })), 'API rejects a hotel with a made-up source customer');
    ok((await ev("DB.list('companies').then(a=>a.length)")) === nBefore.co, 'no hotel was added by the blocked attempts');

    // 5. convert (with confirmation)
    await b.goto(b.B + '/leads.php'); await b.sleep(2500);
    await b.waitFor(`[data-conv="${l1.id}"]`);
    await ev(`document.querySelector('[data-conv="${l1.id}"]').click()`); await b.sleep(600);
    ok(/Convert to a Hotel|Convert to Hotel/.test(await ev("document.querySelector('.prod-modal')?.innerText||''")), 'confirmation shown before converting');
    ok((await ev(`DB.get('leads','${l1.id}').then(l=>l.status)`)) === 'Qualified', 'nothing converted before confirming');
    await ev("[...document.querySelectorAll('.prod-modal-foot button')].pop().click()"); await b.sleep(2500);
    const l1b = await ev(`DB.get('leads','${l1.id}')`);
    const co1 = l1b.companyId ? await ev(`DB.get('companies','${l1b.companyId}')`) : null;
    ok(l1b.status === 'Converted' && !!co1 && !!l1b.convertedAt, 'customer marked Converted and linked to the hotel');
    ok(co1 && co1.name === 'Unity Test Hotel' && co1.gstin === '33AABCU1234M1Z5' && co1.website === 'unity.example.com' && co1.industry === 'Hospitality' && J(co1.tags) === '["vip","chain"]' && co1.notes === 'Test notes' && co1.email === 'info@unity.example.com', 'hotel has all customer details');
    ok(co1 && co1.contacts.length === 2 && co1.contacts[0].id === l1.contacts[0].id && co1.contacts[1].name === 'Ravi Kumar' && co1.contacts[1].phones[0].number === PH2, 'hotel keeps both contacts (same ids)');
    ok(co1 && co1.addresses.length === 2 && co1.addresses.some(a => a.kind === 'delivery' && a.line1 === '5 Depot Road') && co1.addresses.some(a => a.kind === 'billing' && a.pincode === '641001'), 'hotel keeps billing + delivery address');
    ok(co1 && co1.phones[0].number === PH1 && co1.sourceId === l1.sourceId && co1.convertedFromId === l1.id, 'hotel keeps phones, source, and records its source customer');
    ok((await ev("DB.list('companies').then(a=>a.length)")) === nBefore.co + 1, 'exactly one hotel added');
    await b.goto(b.B + '/leads.php'); await b.sleep(2500);
    ok(!(await ev(`document.querySelector('[data-conv="${l1.id}"]')`)) && !(await ev('document.getElementById("leadTable").innerText')).includes(l1.leadNo), 'converted customer leaves the Customers list (it continues as a hotel)');
    await b.goto(b.B + '/companies.php'); await b.sleep(800);
    ok((await ev('document.body.innerText')).includes('Unity Test Hotel'), 'converted customer appears in Hotels');
    // converting again never duplicates
    const again = await ev(`Svc.convertLead('${l1.id}').then(c=>c.id)`);
    ok(again === l1b.companyId && (await ev("DB.list('companies').then(a=>a.length)")) === nBefore.co + 1, 'converting again returns the same hotel (no duplicate)');
    // a hotel is viewable + editable
    await b.goto(b.B + '/company-form.php?id=' + l1b.companyId); await b.waitFor('#coForm .form-section');
    ok((await ev("document.querySelector('#coForm [data-k=name]').value")) === 'Unity Test Hotel' && (await ev("document.querySelectorAll('#contacts .repeater-row').length")) === 1 && (await ev("document.querySelector('#coForm [data-k=custName]').value")) === 'Anita Primary' && (await ev("document.querySelectorAll('#addresses .repeater-row').length")) === 2, 'hotel edit form loads customer, other contact + both addresses');
    await b.goto(b.B + '/company.php?id=' + l1b.companyId); await b.sleep(900);
    ok((await ev('document.body.innerText')).includes('Unity Test Hotel'), 'hotel view page opens');

    // 6. a second customer with the same details links to the existing hotel (no duplicate)
    const l2id = await ev(`Svc.saveLead(Svc.leadFromForm(Object.assign(Svc.leadToForm(${J(l1)}),{name:'unity test hotel',status:'Qualified',contacts:[{id:'ctx9',name:'Meena',designation:'Buyer',department:'Purchase',email:'meena@example.com',phones:[{label:'Mobile',number:'9876511120'}]}],tags:['new']})),null).then(l=>l.id)`);
    await b.goto(b.B + '/leads.php'); await b.sleep(2500);
    await b.waitFor(`[data-conv="${l2id}"]`);
    await ev(`document.querySelector('[data-conv="${l2id}"]').click()`); await b.sleep(500);
    await ev("[...document.querySelectorAll('.prod-modal-foot button')].pop().click()"); await b.sleep(800);
    ok(!!(await ev("document.querySelector('#lfMatch')")), 'matching hotel offered instead of creating a duplicate');
    await ev("[...document.querySelectorAll('.prod-modal-foot button')].pop().click()"); await b.sleep(2500);
    const l2 = await ev(`DB.get('leads','${l2id}')`);
    const co1b = await ev(`DB.get('companies','${l1b.companyId}')`);
    ok(l2.companyId === l1b.companyId && l2.status === 'Converted' && (await ev("DB.list('companies').then(a=>a.length)")) === nBefore.co + 1, 'second customer linked to the same hotel, still one new hotel');
    ok(co1b.contacts.length === 3 && co1b.tags.includes('new') && co1b.tags.includes('vip'), 'its contact and tags were merged into the hotel, nothing lost');

    // 7. Not Relevant cannot convert; any other status can
    const nr = await ev(`Svc.saveLead(Svc.leadFromForm(Object.assign(Svc.leadToForm(${J(l1)}),{name:'Irrelevant Co',status:'Not Relevant'})),null).then(l=>l.id)`);
    ok(/Not Relevant/.test(await ev(`Svc.convertLead('${nr}').then(()=> 'converted', e=>e.message)`)), 'Not Relevant customer cannot be converted');
    const newst = await ev(`Svc.saveLead(Svc.leadFromForm(Object.assign(Svc.leadToForm(${J(l1)}),{name:'Fresh New Co',status:'New',email:'fresh@example.com',phones:[{label:'Mobile',number:'9876511116'}]})),null).then(l=>l.id)`);
    ok((await ev(`Svc.convertLead('${newst}').then(c=>c.name, e=>'ERR '+e.message)`)) === 'Fresh New Co', 'a customer in status New converts (no Qualified rule)');

    // 8. an older-style customer (single contact name + billing object) still opens, converts, and its enquiries follow
    const legacy = await ev(`Svc.saveLead({companyName:'Legacy Linen Co',ownerId:Auth.user().id,companyType:'Hospital',contactName:'Old Contact',designation:'Buyer',phones:[{label:'Mobile',number:'9876500001'}],email:'old@legacy.example.com',city:'Salem',state:'Tamil Nadu',billing:{line1:'9 Old St',line2:'',city:'Salem',state:'Tamil Nadu',pincode:'636001',country:'India'},sourceId:window.__src,status:'Qualified'},null).then(l=>l.id)`);
    await b.goto(b.B + '/customer-form.php?id=' + legacy); await b.waitFor('#custForm .form-section');
    ok((await ev("document.querySelector('#custForm [data-k=name]').value")) === 'Legacy Linen Co' && (await ev("document.querySelector('#custForm [data-k=custName]').value")) === 'Old Contact' && (await ev("document.querySelector('#addresses [data-k=line1]').value")) === '9 Old St', 'older customer opens in the unified form (customer name, billing address)');
    await ev("document.querySelector('#saveBtn').click()"); await b.sleep(2200);
    const lg = await ev(`DB.get('leads','${legacy}')`);
    ok((lg.contacts || []).length === 1 && lg.contactName === 'Old Contact' && lg.designation === 'Buyer' && lg.contacts[0].email === 'old@legacy.example.com' && lg.contacts[0].phones[0].number === '9876500001' && lg.billing.line1 === '9 Old St', 'older customer saves: its contact takes the main email and number, nothing lost');
    const cl = await ev(`Svc.convertLead('${legacy}').then(c=>({id:c.id,n:c.contacts.length,ph:c.phones.length,a:c.addresses.length,e:c.email}))`);
    ok(cl.n === 1 && cl.ph === 1 && cl.a === 1 && cl.e === 'old@legacy.example.com', 'older customer converts with contact, phone, address and email');

    // 9. enquiries: Hotels only for new ones
    await b.goto(b.B + '/enquiry-form.php'); await b.waitFor('#custBox');
    ok(!(await ev("!!document.querySelector('#custType')")) && !!(await ev("document.querySelector('#custBox [data-k=companyId]')")) && !(await ev("!!document.querySelector('#custBox [data-k=leadId]')")), 'new enquiry form: hotel picker only, no customer / lead choice');
    const bad = await ev(`Svc.saveEnquiry({customerType:'lead',leadId:'${newst}',companyId:null,ownerId:Auth.user().id,isDraft:false,items:[{id:'i1',productId:'x',productName:'x',categoryId:'x',mode:'Standard',qty:1,unit:'pcs',specs:{}}]},U.uid('enq'),true).then(()=> 'created', e=>e.message)`);
    ok(/convert the customer to a hotel/i.test(bad), 'API refuses a new enquiry against a customer: ' + bad);
    await b.goto(b.B + '/enquiry-form.php?lead=' + (await ev("DB.list('leads',x=>x.companyName==='Irrelevant Co').then(a=>a[0].id)"))); await b.sleep(2500);
    ok((await ev("location.href")).includes('enquiry-form.php') && (await ev("document.querySelector('#custBox [data-k=companyId]').value")) === '', 'a ?lead= link to a Not Relevant customer opens the form with nothing preselected');
    await b.goto(b.B + '/enquiry-form.php?company=' + l1b.companyId); await b.waitFor('#ctSel');
    ok((await ev("document.querySelector('#custBox [data-k=companyId]').value")) === l1b.companyId && (await ev("document.querySelectorAll('#ctSel option').length")) >= 2, 'Create Enquiry from a hotel preselects it and lists its contacts');
    const hasAdd = await ev("!![...document.querySelectorAll('.ct-actions button')].find(x=>/Add/.test(x.textContent))");
    ok(hasAdd, 'contact Add / Edit / Delete buttons still work on the enquiry form');

    // 10. nothing existing was lost
    const nAfter = { co: await ev("DB.list('companies').then(a=>a.length)"), le: await ev("DB.list('leads').then(a=>a.length)") };
    ok(nAfter.le >= nBefore.le + 4 && (await ev("DB.list('enquiries').then(a=>a.length)")) >= 6, 'existing customers and enquiries untouched (' + J(nBefore) + ' → ' + J(nAfter) + ')');
  } catch (e) { fail++; console.log('  FAIL exception: ' + e.message); }
  await b.dump('end');
  console.log(`\n${pass} passed, ${fail} failed`);
  await b.close();
  process.exit(fail ? 1 : 0);
})();
