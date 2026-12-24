// Phase 1 of call tracking: duration / interest / customer response / remarks / follow-up time in the Log call dialog (scratch DB only)
const { start } = require('./lib');
let pass = 0, fail = 0; const ok = (c, m) => { c ? pass++ : fail++; console.log((c ? '  ok   ' : '  FAIL ') + m); };
(async () => {
  const b = await start();
  try {
    const sfx = String(Date.now()).slice(-5);
    const d = await b.eval(`(async()=>{
      const L=await UI.lookups(); const src=L.sources[0].id;
      const lead=await Svc.saveLead(Svc.leadFromForm({name:'Calllog ${sfx}',type:'Hospital',industry:'',email:'calllog${sfx}@example.com',website:'',gstin:'',sourceId:src,ownerId:null,tags:[],notes:'',status:'New',phones:[{label:'Mobile',number:'9876500${sfx}'}],contacts:[],addresses:[{id:U.uid('ad'),kind:'billing',label:'HO',line1:'1 Rd',line2:'',city:'Salem',state:'Tamil Nadu',pincode:'636001',country:'India'}]}),null);
      const old=await Svc.logCall({leadId:lead.id,outcome:'Connected – interested',pipeline:'Current',notes:'OLD CALL before the new fields'});
      return {lead:lead.id,old:old.id};
    })()`);
    const calls = () => b.eval(`DB.list('calls',c=>c.leadId==='${d.lead}').then(a=>JSON.stringify(a))`).then(JSON.parse);
    const open = async (pre) => { await b.goto(b.B + '/leads.php'); await b.sleep(1500); await b.eval(`CallMgr.logCall(${JSON.stringify(pre)})`); await b.waitFor('.prod-modal #cf'); await b.sleep(500); };
    const errs = () => b.errs('.prod-modal .field-err');
    const save = async () => { await b.clickText('.prod-modal-foot button', 'Save'); await b.sleep(1500); };
    const dlgOpen = () => b.eval("!!document.querySelector('.prod-modal #cf')");
    const val = (k) => b.eval(`document.querySelector('.prod-modal [data-k=${k}]').value`);

    // 1. connected, nothing else -> duration + interest errors, nothing saved
    await open({ leadId: d.lead });
    ok(await b.eval("!!document.querySelector('.prod-modal [data-k=durMin]') && !!document.querySelector('.prod-modal [data-k=interest]') && !!document.querySelector('.prod-modal [data-k=nextFollowUpTime]')"), 'the dialog has duration (min/sec), interest, response, remarks and follow-up time');
    const txt = await b.eval("document.querySelector('.prod-modal').innerText");
    ok(/Discussion summary/i.test(txt) && /not measured from the phone/.test(txt), 'notes relabelled Discussion summary; duration marked as manually entered');
    await b.set('.prod-modal [data-k=outcome]', 'Connected – interested'); await b.set('.prod-modal [data-k=pipeline]', 'Current');
    await save();
    let e = JSON.stringify(await errs());
    ok(await dlgOpen() && /Duration is required/.test(e) && /Interest level is required/.test(e), 'connected call without duration / interest is refused: ' + e);
    ok((await calls()).length === 1, 'nothing was saved');
    // 2. zero duration still refused
    await b.set('.prod-modal [data-k=durMin]', 0); await b.set('.prod-modal [data-k=durSec]', 0); await b.set('.prod-modal [data-k=interest]', 'Hot'); await save();
    ok(await dlgOpen() && /Duration is required/.test(JSON.stringify(await errs())), '0m 0s is refused for a connected call');
    // 3. seconds over 59
    await b.set('.prod-modal [data-k=durSec]', 75); await save();
    ok(await dlgOpen() && (await calls()).length === 1, 'seconds above 59 are refused: ' + JSON.stringify(await errs()));
    // 4. full valid call with follow-up time
    const tm = await b.eval('U.addDays(U.today(),2)');
    await b.set('.prod-modal [data-k=durMin]', 2); await b.set('.prod-modal [data-k=durSec]', 5);
    await b.set('.prod-modal [data-k=customerResponse]', 'Positive'); await b.set('.prod-modal [data-k=notes]', 'Discussed 40 sheets');
    await b.set('.prod-modal [data-k=responseNote]', 'Wants a sample'); await b.set('.prod-modal [data-k=remarks]', 'Decision maker is the GM');
    await b.set('.prod-modal [data-k=nextFollowUp]', tm); await b.set('.prod-modal [data-k=nextFollowUpTime]', '15:30'); await b.set('.prod-modal [data-k=followUpNote]', 'Send sample');
    await save();
    let cs = await calls(); const nw = cs.find(c => c.id !== d.old);
    ok(!(await dlgOpen()) && cs.length === 2 && nw, 'the valid call saved as a separate new record (old call still there)');
    ok(nw && nw.durationSec === 125 && nw.interest === 'Hot' && nw.customerResponse === 'Positive' && nw.responseNote === 'Wants a sample' && nw.remarks === 'Decision maker is the GM' && nw.notes === 'Discussed 40 sheets' && nw.nextFollowUp === tm && nw.nextFollowUpTime === '15:30', 'stored: ' + JSON.stringify(nw && { s: nw.durationSec, i: nw.interest, r: nw.customerResponse, t: nw.nextFollowUpTime }));
    const fu = await b.eval(`DB.list('followUps',f=>f.createdFromCallId==='${nw && nw.id}').then(a=>JSON.stringify(a))`).then(JSON.parse);
    ok(fu.length === 1 && fu[0].dueDate === tm && fu[0].dueTime === '15:30' && fu[0].status === 'Open', 'the follow-up keeps its date (existing behaviour) and now its time');
    // 5. Not interested: duration needed, interest optional
    await open({ leadId: d.lead }); await b.set('.prod-modal [data-k=outcome]', 'Not interested'); await b.set('.prod-modal [data-k=pipeline]', 'Current'); await save();
    e = JSON.stringify(await errs());
    ok(await dlgOpen() && /Duration is required/.test(e) && !/Interest level/.test(e), '"Not interested" needs a duration but not an interest level: ' + e);
    await b.set('.prod-modal [data-k=durSec]', 20); await save();
    ok(!(await dlgOpen()) && (await calls()).length === 3, '"Not interested" saved with 0m 20s and no interest level');
    // 6. unsuccessful: no duration, no interest
    await open({ leadId: d.lead }); await b.set('.prod-modal [data-k=outcome]', 'No answer'); await b.set('.prod-modal [data-k=pipeline]', 'Current'); await save();
    cs = await calls(); const na = cs.find(c => c.outcome === 'No answer');
    ok(!(await dlgOpen()) && na && !(na.durationSec > 0), '"No answer" saves with no duration and no interest');
    ok(await b.eval("[Svc.isConnected('Not interested'),Svc.isConnected('Negotiation'),Svc.isConnected('No answer'),Svc.isConnected('Busy / switched off'),Svc.isConnected('Wrong number')].join()") === 'true,true,false,false,false', 'connected / unsuccessful grouping comes from Svc.isConnected');
    // 7. editing the new call keeps one record and updates it
    const ncall = cs.find(c => c.id === nw.id);
    await open(Object.assign({}, ncall, { editId: ncall.id }));
    ok([await val('durMin'), await val('durSec'), await val('interest'), await val('nextFollowUpTime')].join(':') === '2:5:Hot:15:30', 'edit dialog shows the saved duration, interest and follow-up time');
    await b.set('.prod-modal [data-k=durMin]', 4); await b.set('.prod-modal [data-k=interest]', 'Warm'); await b.set('.prod-modal [data-k=nextFollowUpTime]', '10:00'); await save();
    cs = await calls(); const ed = cs.find(c => c.id === nw.id);
    ok(cs.length === 4 && ed.durationSec === 245 && ed.interest === 'Warm' && ed.nextFollowUpTime === '10:00' && ed.remarks === 'Decision maker is the GM', 'edit updated the same record (no duplicate) and kept other fields');
    // the open follow-up of an edited call follows the edit (a later call to the same customer closes older follow-ups, so use a fresh one)
    const fc = await b.eval(`Svc.logCall({leadId:'${d.lead}',outcome:'No answer',pipeline:'Future',nextFollowUp:U.addDays(U.today(),3),nextFollowUpTime:'09:00',followUpNote:'x'})`);
    await open(Object.assign({}, fc, { editId: fc.id })); await b.set('.prod-modal [data-k=nextFollowUpTime]', '11:45'); await save();
    const fu2 = await b.eval(`DB.list('followUps',f=>f.createdFromCallId==='${fc.id}').then(a=>JSON.stringify(a))`).then(JSON.parse);
    ok(fu2.length === 1 && fu2[0].status === 'Open' && fu2[0].dueTime === '11:45' && fu2[0].dueDate === (await b.eval('U.addDays(U.today(),3)')), 'editing a call moves its open follow-up time (date unchanged)');
    cs = await calls();
    // 8. old call (no new fields) opens and saves without forcing duration / interest
    const oc = cs.find(c => c.id === d.old);
    ok(oc.durationSec == null && !oc.interest, 'the old connected call has none of the new fields');
    await open(Object.assign({}, oc, { editId: oc.id }));
    ok((await val('durMin')) === '' && (await val('interest')) === '', 'old call opens with the new fields empty');
    await b.set('.prod-modal [data-k=notes]', 'OLD CALL edited'); await save();
    const oc2 = (await calls()).find(c => c.id === d.old);
    ok(!(await dlgOpen()) && oc2.notes === 'OLD CALL edited' && oc2.durationSec == null, 'old call can be edited and saved without a duration or interest level');
    // 9. history shows everything, and the old call still renders
    const html = await b.eval(`(async()=>{const el=document.createElement('div');document.body.appendChild(el);const d=await CallHist.load('${d.lead}');el.innerHTML=CallHist.html(d);return el.innerText;})()`).catch(() => null);
    if (html) {
      ok(/4m 05s/.test(html) && /Warm/.test(html) && /Positive/.test(html) && /Wants a sample/.test(html) && /Decision maker is the GM/.test(html) && /10:00/.test(html), 'history shows duration (entered manually), interest, response, remarks and follow-up time');
      ok(/OLD CALL edited/.test(html) && /No answer/.test(html), 'history still shows the old call and the unsuccessful call');
    } else ok(false, 'could not render history');
  } catch (e) { console.log('ERR', e.message); await b.dump('err'); }
  console.log(`\n${pass} passed, ${fail} failed`); await b.close();
})();
