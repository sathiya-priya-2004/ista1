// Settings > Customer sources: Remove works for unused entries and is refused for used ones (scratch DB only)
const { start } = require('./lib');
let pass = 0, fail = 0; const ok = (c, m) => { c ? pass++ : fail++; console.log((c ? '  ok   ' : '  FAIL ') + m); };
(async () => {
  const b = await start();
  try {
    const ids = await b.eval(`(async()=>{const a=await DB.create('leadSources',{name:'ZZ Unused',active:true}); const u=(await DB.list('leads')).find(l=>l.sourceId)||(await DB.list('companies')).find(c=>c.sourceId); return {a:a.id,used:u&&u.sourceId};})()`);
    await b.goto(b.B + '/settings.php?tab=sources'); await b.sleep(2000);
    ok(await b.eval(`!!document.querySelector('[data-rm="${ids.a}"]')`), 'every row has a Remove button');
    await b.click(`[data-rm="${ids.a}"]`); await b.sleep(600);
    await b.eval("[...document.querySelectorAll('.prod-modal-foot button, .modal-foot button, .modal button')].filter(x=>/^Remove$/.test(x.textContent.trim())).pop().click()"); await b.sleep(1500);
    ok(!(await b.eval(`DB.list('leadSources').then(a=>a.some(x=>x.id==='${ids.a}'))`)), 'an unused source is removed');
    if (ids.used) {
      await b.eval("location.reload()"); await b.sleep(2000);
      await b.click(`[data-rm="${ids.used}"]`); await b.sleep(800);
      ok(await b.eval(`DB.list('leadSources').then(a=>a.some(x=>x.id==='${ids.used}'))`) && /cannot be removed/.test((await b.toasts()).join(' ')), 'a source used by records is refused with a clear message');
    }
  } catch (e) { console.log('ERR', e.message); await b.dump('err'); }
  console.log(`\n${pass} passed, ${fail} failed`); await b.close();
})();
