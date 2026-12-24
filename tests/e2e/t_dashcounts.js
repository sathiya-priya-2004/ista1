// Dashboard: Total Customers and Total Hotels are two separate live counts that link to their lists (scratch DB only)
const { start } = require('./lib');
let pass = 0, fail = 0; const ok = (c, m) => { c ? pass++ : fail++; console.log((c ? '  ok   ' : '  FAIL ') + m); };
(async () => {
  const b = await start();
  try {
    const card = (t) => b.eval(`(()=>{const c=[...document.querySelectorAll('.kpi-card')].find(x=>x.querySelector('.kpi-label').textContent.trim()==='${t}');return c?JSON.stringify({v:c.querySelector('.kpi-value-big').textContent.trim(),h:c.getAttribute('href')}):null;})()`).then(x => x && JSON.parse(x));
    const open = async () => { await b.goto(b.B + '/index.php'); await b.waitFor('.kpi-card'); await b.sleep(800); };
    await open();
    const db = async () => b.eval("Promise.all([DB.list('leads'),DB.list('companies')]).then(r=>({c:r[0].filter(x=>x.status!=='Converted').length,h:r[1].length}))");
    let n = await db(), c = await card('Total Customers'), h = await card('Total Hotels');
    ok(c && h, 'both cards exist');
    ok(Number(c.v.replace(/,/g, '')) === n.c && Number(h.v.replace(/,/g, '')) === n.h, `counts match the database (customers ${n.c}, hotels ${n.h}): ${c.v} / ${h.v}`);
    ok(/leads\.php/.test(c.h) && /companies\.php/.test(h.h), 'cards link to the Customers and Hotels lists');
    // add one customer and one hotel, then delete them again
    const ids = await b.eval(`(async()=>{const l=await Svc.saveLead?null:null; const lid=U.uid('ld'), cid=U.uid('co');
      await DB.create('leads',{id:lid,leadNo:'LD-T'+Date.now()%100000,companyName:'Dash Cust',contactName:'x',status:'New',ownerId:Auth.user().id,createdAt:U.nowISO()});
      await DB.create('companies',{id:cid,code:'CO-T'+Date.now()%100000,name:'Dash Hotel',ownerId:Auth.user().id,createdAt:U.nowISO(),contacts:[],addresses:[]});
      return {lid,cid}; })()`).catch(e => null);
    if (ids) {
      await open(); const c2 = await card('Total Customers'), h2 = await card('Total Hotels');
      ok(Number(c2.v.replace(/,/g, '')) === n.c + 1 && Number(h2.v.replace(/,/g, '')) === n.h + 1, 'both counts go up by one when a customer and a hotel are added');
      await b.eval(`DB.remove('leads','${ids.lid}').then(()=>DB.remove('companies','${ids.cid}'))`);
      await open(); const c3 = await card('Total Customers'), h3 = await card('Total Hotels');
      ok(c3.v === c.v && h3.v === h.v, 'and go back down when they are deleted');
    }
  } catch (e) { console.log('ERR', e.message); await b.dump('err'); }
  console.log(`\n${pass} passed, ${fail} failed`); await b.close();
})();
