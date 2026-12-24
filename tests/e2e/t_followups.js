// Customers tab = calls + follow-ups + history + won hotels; who sees what; call status; bulk upload with Account owner (scratch DB only)
const { start } = require('./lib');
let pass = 0, fail = 0; const ok = (c, m) => { c ? pass++ : fail++; console.log((c ? '  ok   ' : '  FAIL ') + m); };
const PW = 'Sales#12345';
const buckets = (b) => b.eval("JSON.stringify([...document.querySelectorAll('#fuWrap .bucket')].reduce((o,k)=>{o[k.querySelector('h2').textContent.trim()]=[...k.querySelectorAll('tbody tr')].map(r=>r.querySelector('td:nth-child(2) strong').textContent.trim());return o;},{}))").then(JSON.parse);
const custNames = (b) => b.eval("JSON.stringify([...document.querySelectorAll('#leadTable tbody tr')].map(r=>(r.querySelector('td strong')||{}).textContent))").then(JSON.parse);
(async () => {
  const admin = await start();
  let a = null, bb = null;
  try {
    const sfx = String(Date.now()).slice(-5);
    const names = { c1: 'Follow Alpha ' + sfx, c2: 'Follow Beta ' + sfx, c3: 'Follow Gamma ' + sfx, c4: 'Follow Won ' + sfx };
    const d = await admin.eval(`(async()=>{
      const mkUser=async(n,u)=>{ await Api.post('data.php',{action:'create',c:'users',record:{id:U.uid('usr'),name:n,username:u,email:u+'@example.com',phone:'9876500123',role:'sales',active:true,password:'${PW}'}}); return (await DB.list('users',x=>x.username===u))[0].id; };
      const A=await mkUser('Test Sales A ${sfx}','tsa${sfx}'), B=await mkUser('Test Sales B ${sfx}','tsb${sfx}');
      const L=await UI.lookups(); const src=L.sources[0].id;
      const mk=async(name,owner,type)=>Svc.saveLead(Svc.leadFromForm({name,type:type||'Hospital',industry:'',email:name.replace(/\\W/g,'').toLowerCase()+'@example.com',website:'',gstin:'',sourceId:src,ownerId:owner,tags:[],notes:'',status:'New',phones:[{label:'Mobile',number:'98'+String(Math.floor(Math.random()*1e8)).padStart(8,'0')}],contacts:[],addresses:[{id:U.uid('ad'),kind:'billing',label:'HO',line1:'1 Rd',line2:'',city:'Salem',state:'Tamil Nadu',pincode:'636001',country:'India'}]}),null);
      const c1=await mk('${names.c1}',A), c2=await mk('${names.c2}',B), c3=await mk('${names.c3}',null), c4=await mk('${names.c4}',A,'Hotel');
      const today=U.today(), tm=U.addDays(today,1);
      await Svc.logCall({leadId:c1.id,ownerId:A,outcome:'Connected – interested',pipeline:'Current',notes:'First call: asked for catalogue',nextFollowUp:tm,followUpNote:'Send catalogue'});
      await Svc.logCall({leadId:c1.id,ownerId:A,outcome:'Quotation discussed',pipeline:'Current',notes:'Second call: price discussed\\nNeeds 50 sheets',nextFollowUp:today,followUpNote:'Share the final price'});
      await Svc.logCall({leadId:c2.id,ownerId:B,outcome:'Connected – call back later',pipeline:'Future',notes:'Busy until tomorrow',nextFollowUp:tm,followUpNote:'Call back tomorrow'});
      await Svc.logCall({leadId:c3.id,outcome:'Sent details / catalogue',pipeline:'Current',notes:'Unassigned customer note',nextFollowUp:today,followUpNote:'Check interest'});
      await Svc.logCall({leadId:c4.id,ownerId:A,outcome:'Order confirmed',pipeline:'Quotation Status',quoteSubStatus:'Accepted',notes:'Won: PO received',nextFollowUp:null});
      const hotel=await Svc.convertLead(c4.id,null);
      return {A,B,c1:c1.id,c2:c2.id,c3:c3.id,c4:c4.id,hotel:hotel.id};
    })()`);
    // ── old links and the menu
    await admin.goto(admin.B + '/calls.php?tab=followups'); await admin.sleep(1500);
    ok(/leads\.php\?tab=followups/.test(await admin.eval('location.href')), 'the old Calls page link forwards to the Customers page (Follow-ups tab)');
    ok(!(await admin.eval("[...document.querySelectorAll('a')].some(x=>/calls\\.php/.test(x.getAttribute('href')||'') && /Calls/.test(x.textContent))")), 'there is no Calls & Follow-ups menu item any more');
    ok((await admin.eval("[...document.querySelectorAll('#leadTabs [data-tab]')].map(x=>x.dataset.tab).join(',')")) === 'list,followups,calendar,history,imports', 'Customers tabs: all / follow-ups / calendar / call history / won / imports');
    // ── admin: follow-ups split by day, with notes
    await admin.waitFor('#fuWrap .bucket'); await admin.sleep(800);
    let bk = await buckets(admin);
    ok(bk["Today's follow-ups"].includes(names.c1) && bk["Today's follow-ups"].includes(names.c3) && bk['Tomorrow'].includes(names.c2), "admin: Today's follow-ups and Tomorrow: " + JSON.stringify(bk));
    ok(!bk['Tomorrow'].includes(names.c1), 'the first customer\'s older "tomorrow" follow-up was closed by the later call');
    // ── cards + list
    await admin.goto(admin.B + '/leads.php'); await admin.waitFor('#leadTable tbody tr'); await admin.sleep(800);
    const list = await custNames(admin);
    ok([names.c1, names.c2, names.c3].every(n => list.includes(n)) && !list.includes(names.c4), 'admin sees all customers; the won one is not in All customers');
    const cards = await admin.eval("JSON.stringify([...document.querySelectorAll('#leadStats .stat-card')].map(c=>c.querySelector('.sc-l').textContent+'='+c.querySelector('.sc-v').textContent))").then(JSON.parse);
    ok(cards.length === 10 && cards.some(c => /^Today's follow-up=[1-9]/.test(c)) && cards.some(c => /^Tomorrow=[1-9]/.test(c)), 'the cards are there: ' + cards.join(' | '));
    await admin.eval("document.querySelector('#leadStats [data-stat=today]').click()"); await admin.sleep(500);
    let f1 = await custNames(admin);
    ok(f1.includes(names.c1) && f1.includes(names.c3) && !f1.includes(names.c2), "clicking the Today's follow-up card filters the list: " + JSON.stringify(f1.filter(n => /Follow/.test(n || ''))));
    await admin.eval("document.querySelector('#leadStats [data-stat=tomorrow]').click()"); await admin.sleep(500);
    f1 = await custNames(admin);
    ok(f1.includes(names.c2) && !f1.includes(names.c1), 'the Tomorrow card shows tomorrow\'s customers');
    await admin.eval("document.querySelector('#leadStats [data-stat=tomorrow]').click()"); await admin.sleep(400);
    // ── call status on the customer
    const row1 = await admin.eval(`(()=>{const r=[...document.querySelectorAll('#leadTable tbody tr')].find(x=>x.innerText.includes('${names.c1}'));return r?r.innerText:'';})()`);
    ok(/Current/.test(row1) && /Quotation discussed/.test(row1) && /Today's follow-up/.test(row1) && /Contacted/.test(row1), 'the row shows call status, last call, next follow-up and status Contacted (first call moved New → Contacted): ' + row1.replace(/\s+/g, ' ').slice(0, 160));
    ok(await admin.eval(`!!([...document.querySelectorAll('#leadTable tbody tr')].find(x=>x.innerText.includes('${names.c1}')).querySelector('[data-log]'))`) && await admin.eval(`!![...document.querySelectorAll('#leadTable tbody tr')].find(x=>x.innerText.includes('${names.c1}')).querySelector('[data-hist]')`), 'Log call and History buttons at the right end of each row');
    // ── History with notes
    await admin.eval(`[...document.querySelectorAll('#leadTable tbody tr')].find(x=>x.innerText.includes('${names.c1}')).querySelector('[data-hist]').click()`); await admin.sleep(1500);
    const hist = await admin.eval("document.querySelector('.prod-modal').innerText");
    ok(/Today's follow-up/i.test(hist) && /First call: asked for catalogue/.test(hist) && /Second call: price discussed\nNeeds 50 sheets/.test(hist) && /Share the final price/.test(hist) && /Done/.test(hist), 'History: next follow-up, both calls with notes and status, follow-ups with their status');
    await admin.eval("document.querySelector('.prod-modal-foot button').click()"); await admin.sleep(400);
    // ── Log call from the row
    await admin.eval(`[...document.querySelectorAll('#leadTable tbody tr')].find(x=>x.innerText.includes('${names.c3}')).querySelector('[data-log]').click()`); await admin.sleep(1500);
    ok(/Log a call/.test(await admin.eval("document.querySelector('.prod-modal').innerText")) && (await admin.eval("document.querySelector('.prod-modal [data-k=companyId]').value")) === d.c3, 'Log call opens with that customer preselected');
    await admin.eval("document.querySelector('.prod-modal-foot button').click()"); await admin.sleep(400);
    // ── bulk upload with an Account owner column
    await admin.eval("document.querySelector('#leadTabs [data-tab=list]').click()"); await admin.sleep(500);
    const csv = `Company name,Type,Contact person,Phone 1,Email,Customer source,Account owner\\nImport One ${sfx},Hospital,Ravi,9876522221,one${sfx}@example.com,Manual Entry,Test Sales A ${sfx}\\nImport Two ${sfx},Hospital,Meena,9876522222,two${sfx}@example.com,Manual Entry,Nobody Here`;
    await admin.click('#pageActions button:nth-child(1)'); await admin.waitFor('#impFile', 6000).catch(() => {});
    await admin.eval(`(()=>{ const dt=new DataTransfer(); dt.items.add(new File([${JSON.stringify(csv.replace(/\\n/g, '\n'))}],'import.csv',{type:'text/csv'})); const i=document.querySelector('#impFile'); i.files=dt.files; i.dispatchEvent(new Event('change',{bubbles:true})); })()`); await admin.sleep(1200);
    await admin.clickText('.prod-modal-foot button', 'Next →'); await admin.sleep(600);
    ok(/Account owner/.test(await admin.eval("[...document.querySelectorAll('[data-map=owner]')].map(s=>s.options[s.selectedIndex].textContent).join('')")), 'the Account owner column is picked up automatically');
    await admin.set('[data-k=defSource]', await admin.eval("(document.querySelector('[data-k=defSource]').options[1]||{}).value"));
    await admin.clickText('.prod-modal-foot button', 'Next →'); await admin.sleep(1500);
    const prev = await admin.eval("document.getElementById('wiz').innerText");
    ok(/Assigned To: Test Sales A/.test(prev) && /Assigned To "Nobody Here" is not a user/.test(prev), 'review step shows the matched owner and warns about an unknown one');
    await admin.clickText('.prod-modal-foot button', 'Import'); await admin.sleep(3500);
    const imp = await admin.eval(`DB.list('leads',l=>/^Import (One|Two) ${sfx}/.test(l.companyName)).then(a=>a.map(l=>l.companyName+'|'+(l.ownerId||'none')))`);
    ok(imp.includes('Import One ' + sfx + '|' + d.A) && imp.includes('Import Two ' + sfx + '|none'), 'imported customers got their Account owner (unknown → default / unassigned): ' + JSON.stringify(imp));
    // ── salesperson A
    a = await start('tsa' + sfx, PW, 9334);
    await a.goto(a.B + '/leads.php'); await a.waitFor('#leadTable tbody tr'); await a.sleep(1000);
    const aList = await custNames(a);
    ok(aList.includes(names.c1) && !aList.includes(names.c2) && !aList.includes(names.c3) && aList.includes('Import One ' + sfx), 'salesperson A sees only the customers they own: ' + JSON.stringify(aList));
    await a.eval("document.querySelector('#leadTabs [data-tab=followups]').click()"); await a.waitFor('#fuWrap .bucket'); await a.sleep(800);
    bk = await buckets(a);
    ok(JSON.stringify(bk["Today's follow-ups"]) === JSON.stringify([names.c1]) && bk['Tomorrow'].length === 0, "A's follow-ups: only their own customer: " + JSON.stringify(bk));
    const row = await a.eval("document.querySelector('#fuWrap .bucket.fresh tbody tr').innerText");
    ok(/Share the final price/.test(row) && /Second call: price discussed/.test(row), 'the follow-up row shows its note and the last call\'s notes');
    await a.eval("document.querySelector('#fuWrap [data-fhist]').click()"); await a.sleep(1500);
    ok(/First call: asked for catalogue/.test(await a.eval("document.querySelector('.prod-modal').innerText")), 'History opens from the follow-up row too');
    await a.eval("document.querySelector('.prod-modal-foot button').click()"); await a.sleep(300);
    // ── salesperson B: tomorrow → today
    bb = await start('tsb' + sfx, PW, 9335);
    await bb.goto(bb.B + '/leads.php?tab=followups'); await bb.waitFor('#fuWrap .bucket'); await bb.sleep(1000);
    bk = await buckets(bb);
    ok(JSON.stringify(bk['Tomorrow']) === JSON.stringify([names.c2]) && bk["Today's follow-ups"].length === 0, "B: the follow-up dated tomorrow is under Tomorrow, nothing under Today's yet: " + JSON.stringify(bk));
    await bb.goto(bb.B + '/leads.php'); await bb.waitFor('#leadTable tbody tr'); await bb.sleep(800);
    const bList = await custNames(bb);
    ok(bList.includes(names.c2) && !bList.includes(names.c1) && !bList.includes(names.c3), 'B sees only their own customer');
    await admin.eval(`DB.list('followUps',f=>f.status==='Open'&&f.leadId==='${d.c2}').then(a=>DB.update('followUps',a[0].id,{dueDate:U.today()}))`);
    await bb.goto(bb.B + '/leads.php?tab=followups'); await bb.waitFor('#fuWrap .bucket'); await bb.sleep(1000);
    bk = await buckets(bb);
    ok(JSON.stringify(bk["Today's follow-ups"]) === JSON.stringify([names.c2]), "on the day it moves into Today's follow-ups");
    await bb.eval("document.querySelector('#fuWrap [data-fhist]').click()"); await bb.sleep(1500);
    ok(/Busy until tomorrow/.test(await bb.eval("document.querySelector('.prod-modal').innerText")), 'with the call notes in its history');
  } catch (e) { console.log('ERR', e.message); await admin.dump('err'); }
  console.log(`\n${pass} passed, ${fail} failed`);
  for (const x of [admin, a, bb]) if (x) await x.close();
})();
