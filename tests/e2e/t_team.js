// Admin Team Calling page + api/team.php (scratch DB only: ista_import). Seeds its own users, a customer and calls.
const { start } = require('./lib');
let pass = 0, fail = 0; const ok = (c, m) => { c ? pass++ : fail++; console.log((c ? '  ok   ' : '  FAIL ') + m); };
const PW = 'Sales#12345';
(async () => {
  const admin = await start(); let sa = null, adm2 = null;
  try {
    const sfx = String(Date.now()).slice(-5);
    const N = { a: 'Team Alpha ' + sfx, b: 'Team Beta ' + sfx, c: 'Team Zero ' + sfx, p: 'Team Prod ' + sfx };
    const d = await admin.eval(`(async()=>{
      const mkUser=async(n,u,role)=>{ await Api.post('data.php',{action:'create',c:'users',record:{id:U.uid('usr'),name:n,username:u,email:u+'@example.com',phone:'9876500123',role:role,active:true,password:'${PW}'}}); return (await DB.list('users',x=>x.username===u))[0].id; };
      const A=await mkUser('${N.a}','tma${sfx}','sales'), B=await mkUser('${N.b}','tmb${sfx}','sales'), C=await mkUser('${N.c}','tmc${sfx}','sales'), P=await mkUser('${N.p}','tmp${sfx}','production');
      const L=await UI.lookups(); const src=L.sources[0].id;
      const lead=await Svc.saveLead(Svc.leadFromForm({name:'Team Customer ${sfx}',type:'Hospital',industry:'',email:'teamcust${sfx}@example.com',website:'',gstin:'',sourceId:src,ownerId:null,tags:[],notes:'',status:'New',phones:[{label:'Mobile',number:'9876511${sfx}'}],contacts:[],addresses:[{id:U.uid('ad'),kind:'billing',label:'HO',line1:'1 Rd',line2:'',city:'Salem',state:'Tamil Nadu',pincode:'636001',country:'India'}]}),null);
      return {A,B,C,P,lead:lead.id};
    })()`);
    const base = (await admin.eval("Api.get('team.php',{action:'overview'}).then(r=>r.data)"));
    // ── access
    sa = await start('tma' + sfx, PW, 9334);
    const code = (b, q) => b.eval('fetch(' + JSON.stringify(b.B + '/api/team.php?' + q) + ',{credentials:"same-origin"}).then(r=>r.status)');
    ok((await code(sa, 'action=overview')) === 403 && (await code(sa, 'action=ping')) === 403 && (await code(sa, 'action=employee&user=' + d.B)) === 403, 'a sales employee gets 403 from overview, ping and employee');
    const pr = await start('tmp' + sfx, PW, 9335);
    ok((await code(pr, 'action=overview')) === 403 && (await code(pr, 'action=employee&user=' + d.A)) === 403, 'a production user gets 403 too'); await pr.close();
    const anon = await fetch(admin.B + '/api/team.php?action=overview'); ok(anon.status === 401, 'a signed-out request gets 401');
    ok((await sa.eval(`fetch('${sa.B}/team.php',{credentials:'same-origin'}).then(r=>r.status)`)) === 403, 'the page itself is 403 for a non-admin');
    await sa.goto(sa.B + '/leads.php'); await sa.sleep(1200);
    ok(!(await sa.eval("[...document.querySelectorAll('a')].some(x=>/team\\.php/.test(x.getAttribute('href')||''))")), 'the sidebar has no Team Calling link for a sales user');
    ok(await code(admin, 'action=overview&date=2026-02-30') === 422 && await code(admin, 'action=employee&user=' + encodeURIComponent("x' OR 1=1 --") + '&date=2026-11-18') === 422 && await code(admin, 'action=employee&user=' + d.P) === 404 && await code(admin, 'action=employee&user=usr_doesnotexist') === 404 && await code(admin, 'action=employee') === 422 && await code(admin, 'action=zzz') === 400,
      'admin: a bad date is 422, a malformed id 422, a non-employee (production user) or unknown id 404, a missing id 422, an unknown action 400');
    ok((await admin.eval(`fetch('${admin.B}/api/team.php?action=overview&now=1',{method:'POST',credentials:'same-origin',headers:{'X-CSRF-Token':APP.csrf,'Content-Type':'application/json'},body:'{}'}).then(r=>r.status)`)) === 405, 'the endpoint refuses anything but GET');
    await admin.goto(admin.B + '/leads.php'); await admin.sleep(1200);
    ok(await admin.eval("[...document.querySelectorAll('a')].some(x=>/team\\.php/.test(x.getAttribute('href')||''))"), 'the sidebar shows Team Calling to the admin');

    // ── seed calls (call times are explicit, in the browser's clock = the server timezone)
    await admin.eval(`(async()=>{
      const now=new Date(), hs=new Date(now); hs.setMinutes(0,0,0);
      const iso=(t)=>new Date(t).toISOString(), mk=(o)=>Svc.logCall(Object.assign({leadId:'${d.lead}',pipeline:'Current'},o));
      await mk({ownerId:'${d.A}',callAt:iso(now),outcome:'Connected – interested',durationSec:120,interest:'Hot',customerResponse:'Positive',responseNote:'Wants a sample',notes:'TEAMNOTE ${sfx} 40 sheets',remarks:'TEAMREM ${sfx}',nextFollowUp:U.addDays(U.today(),2),nextFollowUpTime:'15:30',followUpNote:'x'});
      await mk({ownerId:'${d.A}',callAt:iso(now),outcome:'Not interested',durationSec:30});
      await mk({ownerId:'${d.A}',callAt:iso(now),outcome:'No answer'});
      await mk({ownerId:'${d.A}',callAt:iso(now.getTime()-3*86400000),outcome:'Connected – call back later',durationSec:60,interest:'Warm'});   // back-dated
      await mk({ownerId:'${d.B}',callAt:iso(now),outcome:'Wrong number'});
      await mk({ownerId:'${d.B}',callAt:iso(now.getTime()+86400000),outcome:'Negotiation',durationSec:45,interest:'Hot'});   // future-dated
      await mk({callAt:iso(now),outcome:'Busy / switched off'});   // by the admin (no owner given = me): the "other" row
      await mk({callAt:iso(hs.getTime()-1800000),outcome:'Busy / switched off'});   // admin, half an hour before this clock hour = previous hour
    })()`);
    const D3 = await admin.eval('U.addDays(U.today(),-3)'), TM = await admin.eval('U.addDays(U.today(),1)');
    const rowOf = (b, name) => b.eval(`(()=>{const r=[...document.querySelectorAll('#teamRoot tr[data-emp]')].find(x=>x.innerText.includes(${JSON.stringify(name)}));return r?[...r.children].map(c=>c.innerText.trim()):null;})()`);
    const cards = (b) => b.eval("JSON.stringify([...document.querySelectorAll('#teamRoot .kpi-card')].map(c=>[c.querySelector('.kpi-label').innerText.trim(),c.querySelector('.kpi-value-big').innerText.trim(),c.querySelector('.delta-sub').innerText.trim()]))").then(JSON.parse);
    const open = async (q) => { await admin.goto(admin.B + '/team.php' + (q || '')); await admin.waitFor('#teamRoot .data-table'); await admin.sleep(500); };

    // ── today
    await open();
    let ra = await rowOf(admin, N.a), rb = await rowOf(admin, N.b), rc = await rowOf(admin, N.c);
    ok(ra && ra[1] === '3' && ra[2] === '2' && ra[3] === '1' && ra[4] === '2m 30s' && ra[5] !== '' && !/No calls/.test(ra[5]), 'Alpha today: 3 calls (the back-dated one is not counted), 2 connected, 1 unsuccessful, 2m 30s, last call time: ' + JSON.stringify(ra));
    ok(rb && rb[1] === '1' && rb[2] === '0' && rb[3] === '1' && rb[4] === '0m 00s', 'Beta today: only the wrong-number call (the future-dated one counts tomorrow): ' + JSON.stringify(rb));
    ok(rc && rc[1] === '0' && /No calls/.test(rc[5]), 'an employee with no calls is still listed, with "No calls"');
    ok(!(await rowOf(admin, N.p)) && !(await rowOf(admin, 'Admin')), 'a production user (no call access) and the admin are not listed');
    ok(/Other \/ unassigned/.test(await admin.eval("document.getElementById('teamRoot').innerText")), 'calls by non-listed users are shown in an "Other" row so the cards add up');
    let cd = await cards(admin);
    const lab = cd.map(c => c[0]).join('|');
    ok(/Total calls today/i.test(lab) && /Current hour/i.test(lab) && /Previous hour/i.test(lab) && /Connected calls/i.test(lab) && /Unsuccessful calls/i.test(lab) && /Manually logged duration/i.test(lab), 'the six cards, with "Manually logged duration": ' + lab);
    const hrs = await admin.eval("Api.get('team.php',{action:'overview'}).then(r=>r.data)");
    ok(hrs.hourCalls - base.hourCalls === 5 && hrs.prevHourCalls - base.prevHourCalls === 1, 'Current hour counts the 5 calls made now, Previous hour the 1 made in the hour before (deltas ' + (hrs.hourCalls - base.hourCalls) + ' / ' + (hrs.prevHourCalls - base.prevHourCalls) + ')');
    ok(cd[1][2] === hrs.ranges.hour && /^\d\d:00–\d\d:00$/.test(hrs.ranges.hour) && /^\d\d:00–\d\d:00$/.test(hrs.ranges.prevHour), 'the hour cards state their local time range: ' + hrs.ranges.hour + ' / ' + hrs.ranges.prevHour);
    ok(/not phone-system call records/.test(await admin.eval("document.getElementById('teamRoot').innerText")), 'the page says these are not phone-system records');

    // ── date filter: back-dated and future-dated calls count on their own day
    await open('?date=' + D3);
    ra = await rowOf(admin, N.a); cd = await cards(admin);
    ok(ra && ra[1] === '1' && ra[2] === '1' && ra[4] === '1m 00s', 'three days ago: Alpha has the back-dated call (saved today, called 3 days ago): ' + JSON.stringify(ra));
    ok(cd[1][1] === '—' && cd[2][1] === '—' && /Only for today/.test(cd[1][2]), 'for a past day the hour cards show "—" (only for today)');
    await open('?date=' + TM);
    rb = await rowOf(admin, N.b); ra = await rowOf(admin, N.a);
    ok(rb && rb[1] === '1' && rb[2] === '1' && ra[1] === '0', 'tomorrow: Beta has the future-dated call, Alpha none');
    // date picker + Today button
    await open(); await admin.set('#tcDate', D3); await admin.sleep(1500);
    ok((await rowOf(admin, N.a))[1] === '1', 'changing the date picker reloads that day');
    await admin.click('#tcToday'); await admin.sleep(1500);
    ok((await rowOf(admin, N.a))[1] === '3', 'the Today button returns to today');

    // ── employee detail
    await admin.eval(`document.querySelector('tr[data-emp="${d.A}"]').click()`); await admin.waitFor('#tcBack'); await admin.sleep(800);
    const dt = await admin.eval("document.getElementById('teamRoot').innerText");
    ok(/Team Alpha/.test(dt) && /Interested|Connected – interested/.test(dt) && /2m 00s/.test(dt) && /Hot/.test(dt) && /Positive — Wants a sample/.test(dt) && new RegExp('TEAMNOTE ' + sfx).test(dt) && new RegExp('TEAMREM ' + sfx).test(dt) && /15:30/.test(dt) && /Team Customer/.test(dt), 'the detail view shows time, customer, outcome, duration, interest, response, summary, remarks and follow-up date+time');
    ok(await admin.eval("[...document.querySelectorAll('#teamRoot tbody tr')].length") === 3 && /Manually logged duration/.test(dt), 'three calls today for Alpha; duration labelled "Manually logged duration"');
    ok(await admin.eval("[...document.querySelectorAll('#teamRoot tbody a')].every(a=>/customer-form\\.php\\?id=|company\\.php\\?id=/.test(a.getAttribute('href')))"), 'customer names link to the customer page');
    ok(/user=/.test(await admin.eval('location.search')), 'the URL carries the employee (so a refresh stays on the detail view)');
    await admin.click('#tcBack'); await admin.sleep(1200);
    ok(await admin.eval("!!document.querySelector('#teamRoot .tc-table')"), 'Back returns to all employees');

    // ── live refresh (second admin session logs a call as Alpha)
    adm2 = await start('admin', 'admin123', 9336);
    await admin.eval("window.__pings=0; window.__ovs=0; var g=Api.get; Api.get=function(f,p,o){ if(f==='team.php'){ if(p&&p.action==='ping') window.__pings++; if(p&&p.action==='overview') window.__ovs++; } return g.apply(this,arguments); }; 0");
    await adm2.goto(adm2.B + '/leads.php'); await adm2.sleep(1000);
    await adm2.eval(`Svc.logCall({leadId:'${d.lead}',ownerId:'${d.A}',pipeline:'Current',outcome:'Wrong number'})`);
    const t0 = Date.now(); let got = false;
    while (Date.now() - t0 < 20000) { const r = await rowOf(admin, N.a); if (r && r[1] === '4') { got = true; break; } await admin.sleep(1000); }
    ok(got, 'a new call appears on the open page within ' + Math.round((Date.now() - t0) / 1000) + ' s without a reload (poll is 8 s)');
    // hidden tab: no requests; visible again: refresh
    await admin.eval("Object.defineProperty(document,'hidden',{configurable:true,get:()=>true}); window.__pings=0; window.__ovs=0; 0");
    await admin.sleep(18000);
    ok(await admin.eval('window.__pings') === 0 && await admin.eval('window.__ovs') === 0, 'while the tab is hidden the page sends no requests');
    await admin.eval("Object.defineProperty(document,'hidden',{configurable:true,get:()=>false}); document.dispatchEvent(new Event('visibilitychange')); 0"); await admin.sleep(1500);
    ok(await admin.eval('window.__ovs') >= 1, 'when the tab is visible again it refreshes at once');
    await admin.eval("window.__pings=0; window.__ovs=0; 0"); await admin.sleep(17000);
    const p1 = await admin.eval('window.__pings');
    ok(p1 >= 1 && p1 <= 3 && await admin.eval('window.__ovs') === 0, 'with nothing changing it only sends the cheap check (' + p1 + ' checks in 17 s, no full reloads)');
    // an EDIT does not move the cheap token: the 60 s safety refresh picks it up
    const callId = await adm2.eval(`DB.list('calls',c=>c.ownerId==='${d.A}'&&c.outcome==='Wrong number').then(a=>a[0].id)`);
    await adm2.eval(`DB.update('calls','${callId}',{outcome:'Connected – interested',durationSec:600})`);
    const t1 = Date.now(); let ed = false;
    while (Date.now() - t1 < 75000) { const r = await rowOf(admin, N.a); if (r && r[2] === '3') { ed = true; break; } await admin.sleep(2000); }
    ok(ed, 'an edited call is reflected within ' + Math.round((Date.now() - t1) / 1000) + ' s (safety refresh, ≤ 60 s)');
    // past day: no polling
    await open('?date=' + D3); await admin.eval("window.__pings=0; var g2=Api.get; Api.get=function(f,p,o){ if(f==='team.php'&&p&&p.action==='ping') window.__pings++; return g2.apply(this,arguments); }; 0"); await admin.sleep(17000);
    ok(await admin.eval('window.__pings') === 0, 'a past day does not poll');
  } catch (e) { console.log('ERR', e.message); await admin.dump('err'); }
  console.log(`\n${pass} passed, ${fail} failed`);
  for (const x of [admin, sa, adm2]) if (x) await x.close();
})();
