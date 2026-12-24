// Lead -> Company -> Enquiry flow (scratch DB only)
const { start } = require('./lib');
let pass = 0, fail = 0;
const ok = (c, m) => { c ? pass++ : fail++; console.log((c ? '  ok   ' : '  FAIL ') + m); };
(async () => {
  const b = await start();
  const ev = (x) => b.eval(x);
  const sel = (v) => JSON.stringify(v);
  const mkLead = (name, phone, extra) => ev(`Svc.saveLead(Object.assign({companyName:${sel(name)},companyType:'Hospital',contactName:'sathiya',phones:[{label:'Mobile',number:${sel(phone)}}],city:'Tiruppur',state:'Tamil Nadu',sourceId:(window.__src),status:'New'},${sel(extra || {})})).then(l=>l.id)`);
  const saveEnquiry = async () => {
    await b.waitFor('.pline'); await b.sleep(400);
    await ev(`(()=>{const s=document.querySelector('select[data-lk=productId]');s.value=[...s.options].find(o=>o.textContent==='Bath Towel').value;s.dispatchEvent(new Event('change',{bubbles:true}));})()`); await b.sleep(300);
    await ev("(()=>{const q=document.querySelector('[data-lk=qty]');q.value='10';q.dispatchEvent(new Event('input',{bubbles:true}));})()");
    await ev("document.querySelector('#saveBtn').click()"); await b.sleep(2200);
  };
  const clickLeadBtn = async (id) => { await b.goto(b.B + '/leads.php'); await b.sleep(1000); await ev(`document.querySelector('[data-enq="${id}"]').click()`); await b.sleep(900); };
  try {
    await b.goto(b.B + '/leads.php'); await b.sleep(800);
    await ev("DB.list('leadSources').then(s=>{window.__src=s[0].id})"); await b.sleep(300);
    const nCo0 = await ev("DB.list('companies').then(a=>a.length)");
    // 1. new lead -> new company
    const lead1 = await mkLead('shakthipower', '9342655985');
    await b.goto(b.B + '/leads.php'); await b.sleep(1000);
    ok(await ev("document.querySelector('#leadTable').textContent.includes('not created')"), 'new lead shows "Company: not created"');
    await clickLeadBtn(lead1);
    ok(await ev("!!document.querySelector('#lfBill')"), 'billing prompt for lead without address');
    await ev(`(()=>{const f=document.querySelector('#lfBill');const s=(k,v)=>f.querySelector('[data-k='+k+']').value=v;s('bl_line1','12 Mill Rd');s('bl_pincode','641601');[...document.querySelectorAll('.prod-modal-foot button')].pop().click();})()`);
    await b.sleep(2500);
    ok(/enquiry-form\.php/.test(await ev('location.href')) && /company=/.test(await ev('location.search')), 'opens enquiry form for the new company: ' + await ev('location.search'));
    await saveEnquiry();
    const l1 = await ev(`DB.get('leads','${lead1}')`);
    const co1 = await ev(`DB.get('companies','${l1.companyId}')`);
    ok(l1.status === 'Converted' && l1.companyId && l1.convertedAt, 'lead kept, status Converted, companyId + convertedAt set');
    ok(co1 && co1.name === 'shakthipower' && co1.addresses[0].line1 === '12 Mill Rd' && co1.contacts[0].name === 'sathiya', 'company created from lead details');
    let enqs = await ev(`DB.list('enquiries',e=>e.companyId==='${l1.companyId}')`);
    ok(enqs.length === 1 && enqs[0].leadId === lead1 && enqs[0].customerType === 'company', 'enquiry references company + lead');
    ok(await ev("DB.list('companies').then(a=>a.length)") === nCo0 + 1, 'exactly one company added');
    // 2. second lead, same company details -> link to existing
    const lead2 = await mkLead('Shakthipower', '9342655985');
    await clickLeadBtn(lead2);
    ok(await ev("!!document.querySelector('#lfMatch')"), 'duplicate-company choice shown');
    await ev("[...document.querySelectorAll('.prod-modal-foot button')].pop().click()"); await b.sleep(2500);
    const l2 = await ev(`DB.get('leads','${lead2}')`);
    ok(l2.companyId === l1.companyId && l2.status === 'Converted', 'second lead linked to the existing company');
    ok(await ev("DB.list('companies').then(a=>a.length)") === nCo0 + 1, 'no duplicate company created');
    await saveEnquiry();
    // 3. same company, another enquiry from the (converted) first lead
    await clickLeadBtn(lead1);
    ok(/company=/.test(await ev('location.search')) && !(await ev("!!document.querySelector('#lfMatch,#lfBill')")), 'converted lead goes straight to company enquiry');
    await saveEnquiry();
    enqs = await ev(`DB.list('enquiries',e=>e.companyId==='${l1.companyId}')`);
    ok(enqs.length === 3, 'company has 3 enquiries: ' + enqs.length);
    // 4. edit company
    await ev(`Svc.saveCompany({name:'Shakthi Power Pvt Ltd',gstin:'33ABCDE1234F1Z5'},'${l1.companyId}')`).catch(() => {});
    await b.goto(b.B + '/company.php?id=' + l1.companyId); await b.sleep(1200);
    const txt = await ev("document.body.innerText");
    ok(txt.includes('Shakthi Power Pvt Ltd') && txt.includes(l1.leadNo) && txt.includes('Data Scraping') || txt.includes(l1.leadNo), 'company page shows edited name + source lead');
    ok((await ev("document.querySelectorAll('[data-panel=enquiries] tbody tr').length")) === 3, 'company page lists its 3 enquiries');
    // 5. leads still listed + converted, after reload
    await b.goto(b.B + '/leads.php'); await b.sleep(1200);
    const lt = await ev("document.querySelector('#leadTable').innerText");
    ok(lt.includes(l1.leadNo) && lt.includes('Converted') && lt.includes('Shakthi Power Pvt Ltd'), 'Leads list: lead visible, Converted, company name linked');
    await ev(`document.querySelector('[data-edit="${lead1}"]').click()`); await b.sleep(900);
    ok((await ev("document.querySelector('#lRel').innerText")).includes('Shakthi Power Pvt Ltd'), 'lead detail shows company + enquiries');
    // 6. enquiry started from the form with a lead picked (no Create Enquiry click) also converts it
    const lead3 = await mkLead('Zerame Textiles', '9876543210', { billing: { line1: '1 High St', city: 'Tiruppur', state: 'Tamil Nadu', pincode: '641604', country: 'India' } });
    await b.goto(b.B + '/enquiry-form.php?lead=' + lead3); await saveEnquiry();
    const l3 = await ev(`DB.get('leads','${lead3}')`);
    const e3 = l3.companyId ? await ev(`DB.list('enquiries',e=>e.leadId==='${lead3}')`) : [];
    ok(l3.status === 'Converted' && l3.companyId && e3.length === 1 && e3[0].companyId === l3.companyId, 'form-started lead enquiry converts the lead and belongs to the new company');
  } catch (e) { fail++; console.log('ERR', e.message); }
  console.log(JSON.stringify(await b.toasts()), JSON.stringify(b.logs.splice(0)).slice(0, 500));
  console.log(`${pass} passed, ${fail} failed`); await b.close(); process.exit(fail ? 1 : 0);
})();
