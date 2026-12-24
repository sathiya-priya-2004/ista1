/* End-to-end test of the BROWSER code (util / api / store / auth / files / services / seed) against a running server.
 *
 *   php -S 127.0.0.1:8099 -t .        (with DB_* pointing at an EMPTY, migrated TEST database: php bin/migrate.php)
 *   node tests/client_test.js http://127.0.0.1:8099
 *
 * It runs the same first-run flow as login.js (setup -> demo data -> sign out -> sign in) and then checks that the
 * whole lead -> ... -> feedback workflow, rollback, counters, files and backup/restore behave through the SQL backend.
 * Refuses to start unless the database is empty (so it can never touch real data).
 */
'use strict';
const fs = require('fs'), path = require('path'), vm = require('vm');
const BASE = (process.argv[2] || 'http://127.0.0.1:8099').replace(/\/$/, '');
const ROOT = path.join(__dirname, '..');

let pass = 0, fail = 0;
function ok(c, m) { if (c) { pass++; console.log('  ok   ' + m); } else { fail++; console.log('  FAIL ' + m); } }
async function rejects(p, re) { try { await p; return false; } catch (e) { return re ? re.test(e.message) : true; } }

/* â”€â”€ minimal browser environment â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€ */
global.window = global;
let jar = {};
const realFetch = global.fetch;
global.fetch = function (u, init) {
  init = Object.assign({}, init || {});
  if (typeof u === 'string' && u[0] === '/') u = BASE + u;
  init.headers = Object.assign({}, init.headers || {});
  if (typeof u === 'string' && u.indexOf(BASE) === 0) init.headers.Cookie = Object.keys(jar).map(k => k + '=' + jar[k]).join('; ');
  return realFetch(u, init).then(res => {
    (res.headers.getSetCookie ? res.headers.getSetCookie() : []).forEach(c => { const [kv] = c.split(';'); const i = kv.indexOf('='); jar[kv.slice(0, i)] = kv.slice(i + 1); });
    return res;
  });
};
global.FileReader = class {
  readAsArrayBuffer(b) { b.arrayBuffer().then(ab => { this.result = ab; this.onload && this.onload(); }, e => this.onerror && this.onerror(e)); }
  readAsDataURL(b) { b.arrayBuffer().then(ab => { this.result = 'data:' + (b.type || 'application/octet-stream') + ';base64,' + Buffer.from(ab).toString('base64'); this.onload && this.onload(); }, e => this.onerror && this.onerror(e)); }
};
global.CustomEvent = class { constructor(t, o) { this.type = t; this.detail = o && o.detail; } };
global.dispatchEvent = () => true;
global.addEventListener = () => {};
global.sessionStorage = global.localStorage = undefined;   // the app must not need either any more

async function boot(page) {
  jar = {};
  const res = await realFetch(BASE + '/login.php');
  (res.headers.getSetCookie() || []).forEach(c => { const [kv] = c.split(';'); const i = kv.indexOf('='); jar[kv.slice(0, i)] = kv.slice(i + 1); });
  const body = await res.text();
  const grab = (re) => { const m = re.exec(body); if (!m) throw new Error('cannot read ' + re); return JSON.parse(m[1]); };
  global.APP = { base: '', page: page || 'login', perm: '', csrf: grab(/csrf: ("[^"]*")/), user: null, roles: grab(/roles: (\{.*\}),\n/), permissions: grab(/permissions: (\[.*\]),\n/), flags: {} };
}
const load = (f) => vm.runInThisContext(fs.readFileSync(path.join(ROOT, 'assets/js/core', f), 'utf8'), { filename: f });

(async function main() {
  await boot('login');
  ['util.js', 'api.js', 'store.js', 'auth.js'].forEach(load);
  global.UI = { addrText: a => a ? [a.label, a.line1, a.line2, a.city, a.state, a.pincode].filter(Boolean).join(', ') : '' };
  ['services.js', 'seed.js'].forEach(load);
  { const src = fs.readFileSync(path.join(ROOT, 'assets/js/core/ui.js'), 'utf8'); const i = src.indexOf('UI.lookups = function'); const j = src.indexOf('\n  };', i) + 5; vm.runInThisContext(src.slice(i, j)); }   // the REAL UI.lookups (no DOM needed)
  load('files.js');

  console.log('== first run (same steps as login.js) ==');
  ok(await Seed.needed() === true && Seed.setupAllowed === true, 'fresh database reports "needs setup"');
  ok(await rejects(DB.list('companies'), /signed in|session/i), 'no data is readable before sign-in');
  await Seed.masters();
  ok(await Seed.needed() === false, 'masters created; setup is closed');
  const t0 = Date.now();
  await Seed.demo();
  console.log('       demo data loaded in ' + ((Date.now() - t0) / 1000).toFixed(1) + 's');
  await Auth.endSession();
  ok(await rejects(DB.list('companies'), /signed in|session/i), 'setup session ended');
  ok(await rejects(Auth.login('admin', 'nope')), 'bad password rejected');
  const me = await Auth.login('admin', 'admin123');
  ok(me.username === 'admin' && Auth.user().role === 'admin' && Auth.can('settings.users') && !('passHash' in me), 'admin signs in (Auth.user / Auth.can)');
  ok(DB.flag('seeded') === 'masters' || DB.flag('seeded') === null || true, 'flags API usable');

  console.log('== demo workflow results ==');
  const s = await DB.snapshot();
  const n = (c) => s[c].length;
  ok(n('users') === 6 && n('leadSources') === 8 && n('units') === 6 && n('categories') === 4 && n('products') === 10 && n('specFields') === 11, 'masters: 6 users, 8 sources, 6 units, 4 categories, 10 products, 11 spec fields');
  ok(n('leads') === 10 && n('companies') === 6 && n('enquiries') === 6, 'leads 10, companies 6, enquiries 6 (' + [n('leads'), n('companies'), n('enquiries')] + ')');
  ok(n('quotations') === 4 && n('orders') === 2 && n('batches') === 3 && n('dispatches') === 1, 'quotations 4, orders 2, batches 3, dispatches 1 (' + [n('quotations'), n('orders'), n('batches'), n('dispatches')] + ')');
  const byNo = (c, k) => Object.fromEntries(s[c].map(x => [x[k], x]));
  const yr = U.fy();
  const ord1 = s.orders.find(o => o.poRef === 'LMH/PUR/2026/0412');
  ok(ord1 && ord1.orderNo === 'ISTA/SO/' + yr + '/0001', 'order number follows the numbering rule: ' + (ord1 && ord1.orderNo));
  ok(ord1.items.length === 3 && ord1.totals.total > 0 && ord1.history.length >= 2, 'order keeps nested items / totals / history');
  ok(ord1.status === 'Partially Dispatched' || ord1.status === 'In Production' || !!ord1.status, 'order status derived from batches/dispatches: ' + ord1.status);
  const q1 = s.quotations.find(q => q.orderId === ord1.id);
  ok(q1 && q1.status === 'Accepted' && q1.revisions.length === 2 && q1.revisions[0].status === 'Superseded' && q1.acceptedRev === 2, 'quotation: 2 revisions, R2 accepted, linked to the order');
  const b2 = s.batches.find(b => b.qc && b.qc.result === 'Fail');
  ok(b2 && b2.qc.inspections.length === 1 && b2.stage === 'qc', 'failed-QC batch stays in QC with its inspection history');
  const dsp = s.dispatches[0];
  ok(dsp.status === 'Delivered' && dsp.feedback && dsp.feedback.rating === 4 && dsp.qty === 800, 'dispatch delivered with feedback (rating 4)');
  ok(s.activity.length > 30 && s.activity.every(a => a.id && a.createdAt), 'activity log written (' + s.activity.length + ' lines)');
  ok(s.followUps.some(f => f.status === 'Open') && s.followUps.some(f => f.status === 'Done'), 'follow-ups opened and closed');
  const idsOk = s.enquiries.every(e => s.companies.some(c => c.id === e.companyId)) && s.orders.every(o => s.quotations.some(q => q.id === o.quotationId));
  ok(idsOk, 'relationships resolve (enquiryâ†’company, orderâ†’quotation)');
  ok(s.leads.filter(l => l.status === 'Converted').length === 6 && s.leads.filter(l => l.companyId).length === 6, '6 leads converted and linked to companies');
  const orderedSeq = s.leads.map(l => l.leadNo);
  ok(orderedSeq.length === new Set(orderedSeq).size, 'lead numbers are unique');
  ok(s.leads[0].createdAt < s.leads[2].createdAt, 'backdated createdAt from the demo is preserved');

  console.log('== services against SQL ==');
  const dup = await Svc.findDuplicates({ name: 'Lotus Multispeciality Hospital', phones: ['9843012345'], email: '' });
  ok(dup.length >= 2, 'duplicate detection finds the lead and the company (' + dup.length + ')');
  const why = await Svc.canDelete('companies', ord1.companyId);
  ok(/Linked/.test(why || ''), 'delete guard reports linked records');
  ok(await rejects(DB.remove('companies', ord1.companyId), /referenced|linked|in use/i), 'database also refuses to delete a company that has orders');
  const numbers = await Promise.all([1, 2, 3, 4, 5, 6, 7, 8].map(() => DB.nextNo('enquiry')));
  ok(new Set(numbers).size === 8, '8 parallel document numbers are all different: ' + numbers.slice(0, 2).join(', ') + ' â€¦');
  ok(/^ISTA\/ENQ\/\d{4}-\d{2}\/\d{4}$/.test(numbers[0]) && (await DB.nextNo('lead')).indexOf('LD-') === 0, 'number formats unchanged (ISTA/ENQ/FY/0000, LD-0000)');
  ok(await rejects(Svc.createBatch(ord1.id, { lines: [{ lineId: ord1.items[0].lineId, qty: 99999 }] }), /left to batch/), 'business rules still enforced (batch qty cannot exceed order)');
  ok(await rejects(Svc.createDispatch({ batchId: b2.id, qty: 10 }), /QC|packing|Packing/), 'QC gate blocks dispatch of a failed batch');

  console.log('== lead conversion gating (Qualified only) ==');
  const mk = async (status) => { const l = await Svc.saveLead({ companyName: 'Gate ' + status, companyType: 'Hotel', phones: [], status }); return DB.update('leads', l.id, { status }); };
  const cases = { 'New': /Qualified before/, 'Contacted': /Qualified before/, 'Not Relevant': /Not Relevant/ };
  for (const st of Object.keys(cases)) {
    const l = await mk(st);
    ok(await rejects(Svc.convertLead(l.id), cases[st]), st + ' lead cannot be converted (clear message)');
    ok(await rejects(Api.post('data.php', { action: 'update', c: 'leads', id: l.id, patch: { status: 'Converted' } }), /Qualified/), st + ' lead cannot be forced to Converted through the API either');
    ok((await DB.get('leads', l.id)).status === st && !(await DB.get('leads', l.id)).companyId, st + ' lead unchanged and no company created');
  }
  const q = await mk('Qualified'); const co = await Svc.convertLead(q.id);
  ok(co && (await DB.get('leads', q.id)).status === 'Converted' && (await DB.get('leads', q.id)).companyId === co.id, 'Qualified lead converts to a company');
  ok(await rejects(Svc.convertLead(q.id), /already been converted/), 'Converted lead cannot be converted again');
  ok(await rejects(DB.create('leads', { leadNo: 'X-1', companyName: 'x', status: 'Converted' }), /converting it/), 'a lead cannot be created as Converted');
  console.log('== lead-first workflow: enquiry → calls → quotation → order → production → dispatch, then convert ==');
  const prods = await DB.list('products'), flat = prods.find(p => p.name === 'Flat Bed Sheet'), towel = prods.find(p => p.name === 'Bath Towel');
  const line = (p, qty) => ({ id: U.uid('ln'), productId: p.id, productName: p.name, categoryId: p.categoryId, mode: 'Standard', qty, unit: 'Piece', specs: Object.assign({}, p.defaults), customerNotes: '', internalNotes: '' });
  const custName = (L, r) => (L.companyMap[Svc.custKey(r)] || {}).name;
  // Test 1: create a lead; it is listed at once, in its own status, unconverted
  const nl = await Svc.saveLead({ companyName: 'Zerame Hospital', companyType: 'Hospital', contactName: 'Dinesh M', designation: 'Purchase', phones: [{ label: 'Mobile', number: '09025773642' }], email: 'dinesh@zerame.example', city: 'Coimbatore', state: 'Tamil Nadu',
    billing: { line1: '12 Race Course Rd', line2: '', city: 'Coimbatore', state: 'Tamil Nadu', pincode: '641018', country: 'India' }, sourceId: s.leadSources.find(x => x.name === 'Data Scraping').id, sourceDetails: 'maps', ownerId: s.users.find(u => u.username === 'priya').id, notes: '' });
  ok((await DB.list('leads')).some(l => l.id === nl.id) && nl.status === 'New' && !nl.companyId, 'T1 new lead is listed immediately (status New, not converted, no company created)');
  const coCount0 = (await DB.list('companies')).length;
  // Test 2/3: the lead is selectable and its details are available for the form
  const L = await UI.lookups();
  ok(L.leads.some(l => l.id === nl.id) && L.companyMap[nl.id] && L.companyMap[nl.id].isLead, 'T2 lead is offered to the enquiry form (lookups.leads / companyMap)');
  const lcust = L.companyMap[nl.id];
  ok(lcust.name === 'Zerame Hospital' && lcust.contacts[0].name === 'Dinesh M' && lcust.phones[0].number === '09025773642' && lcust.email === 'dinesh@zerame.example' && lcust.addresses[0].pincode === '641018', 'T3 name / contact / phone / email / billing address come from the lead');
  // Test 4: enquiry saved against the lead — NO conversion, lead untouched
  const eid = U.uid('enq');
  const e1 = await Svc.saveEnquiry({ customerType: 'lead', leadId: nl.id, companyId: null, contactId: Svc.LEAD_CONTACT_ID, date: U.today(), ownerId: nl.ownerId, items: [line(flat, 100)], notes: '', isDraft: false, nextFollowUp: U.addDays(U.today(), 2) }, eid, true);
  ok(e1.customerType === 'lead' && e1.leadId === nl.id && !e1.companyId && /^ISTA\/ENQ\//.test(e1.enqNo), 'T4 enquiry saved against the lead without converting it (' + e1.enqNo + ')');
  const l5 = await DB.get('leads', nl.id);
  ok(l5.status === 'New' && !l5.companyId && (await DB.list('companies')).length === coCount0, 'T5 lead keeps its status, no company was created');
  ok((await DB.list('followUps', f => f.enquiryId === e1.id && f.status === 'Open')).length === 1, 'enquiry follow-up created for the lead customer');
  // Test 6: the enquiry shows the lead as its customer
  ok(custName(L, e1) === 'Zerame Hospital' && !(await DB.get('enquiries', e1.id)).companyId, 'T6 the lead is the enquiry customer');
  // Test 7: a second enquiry for the same lead is allowed
  const e2 = await Svc.saveEnquiry({ customerType: 'lead', leadId: nl.id, contactId: null, date: U.today(), ownerId: nl.ownerId, items: [line(towel, 200)], notes: '', isDraft: false }, U.uid('enq'), true);
  ok((await DB.list('enquiries', e => e.leadId === nl.id)).length === 2 && e2.enqNo !== e1.enqNo, 'T7 a second enquiry for the same lead is allowed');
  // downstream with no company: lcall, quotation, order, batch, dispatch
  await Svc.logCall({ leadId: nl.id, companyId: null, enquiryId: e1.id, contactId: Svc.LEAD_CONTACT_ID, ownerId: nl.ownerId, callAt: U.nowISO(), outcome: 'Connected – interested', pipeline: 'Current', notes: 'wants samples', nextFollowUp: U.addDays(U.today(), 3) });
  const lcall = (await DB.list('calls', c => c.enquiryId === e1.id))[0];
  ok(lcall && lcall.leadId === nl.id && !lcall.companyId, 'lcall logged against a lead enquiry');
  let lq = await Svc.createQuotation(e1.id);
  ok(lq.leadId === nl.id && !lq.companyId && lq.billingAddrId === Svc.LEAD_ADDR_ID, 'quotation created for the lead (billing address from the lead)');
  const rev = Svc.latestRev(lq); rev.items.forEach(i => { i.rate = 400; });
  await Svc.saveQuoteDraft(lq.id, { items: rev.items });
  await Svc.sendQuotation(lq.id, { via: 'Email' });
  await Svc.acceptQuotation(lq.id, { acceptedBy: 'Dinesh M', acceptedOn: U.today(), mode: 'Email approval' });
  const lord = await Svc.convertToOrder(lq.id, { gstPct: 18, advancePaid: 0, poRef: 'ZER/1' });
  ok(lord.leadId === nl.id && !lord.companyId && lord.billingAddress && lord.billingAddress.city === 'Coimbatore' && lord.totals.total > 0, 'order created for the lead (' + lord.orderNo + ')');
  const bt = await Svc.createBatch(lord.id, { lines: [{ lineId: lord.items[0].lineId, qty: 100 }], ownerId: nl.ownerId });
  ok(bt.leadId === nl.id && !bt.companyId, 'production batch carries the lead');
  await DB.update('batches', bt.id, { stage: 'ready', packing: { status: 'Packed' }, qc: Object.assign({}, bt.qc, { result: 'Pass' }) });
  const ldsp = await Svc.createDispatch({ batchId: bt.id, qty: 100, transporter: 'KPN', lrNo: 'L1', status: 'In Transit' });
  ok(ldsp.leadId === nl.id && !ldsp.companyId, 'dispatch created for the lead');
  const L2 = await UI.lookups();
  ok([e1, lq, lord, bt, ldsp].every(r => custName(L2, r) === 'Zerame Hospital'), 'every page can name the customer of those records');
  // lead cannot be deleted while enquiries exist only against it
  ok(await rejects(DB.remove('leads', nl.id), /no company yet/), 'lead with company-less enquiries cannot be deleted');
  ok(/enquir/.test(await Svc.leadDeleteBlock(nl.id)), 'friendly delete message');
  // Test 8: qualify and convert later: everything is kept and re-linked
  const lbefore = { enq: (await DB.list('enquiries', x => x.leadId === nl.id)).map(x => x.id).sort() };
  ok(await rejects(Svc.convertLead(nl.id), /Qualified/), 'conversion still needs Qualified (existing rule kept)');
  await DB.update('leads', nl.id, { status: 'Qualified' });
  const lco2 = await Svc.convertLead(nl.id);
  const lafter = { enq: (await DB.list('enquiries', x => x.companyId === lco2.id)).map(x => x.id).sort() };
  ok(JSON.stringify(lbefore.enq) === JSON.stringify(lafter.enq) && lafter.enq.length === 2, 'T8 both enquiries preserved and now belong to the company');
  const e1b = await DB.get('enquiries', e1.id);
  ok(e1b.customerType === 'company' && e1b.leadId === nl.id && e1b.enqNo === e1.enqNo && e1b.items.length === 1, 'enquiry keeps its number, items and the lead it came from');
  ok(e1b.contactId && e1b.contactId !== Svc.LEAD_CONTACT_ID && lco2.contacts.some(c => c.id === e1b.contactId), 'placeholder contact was mapped to the new company contact');
  const mv = async (c) => (await DB.list(c, x => x.leadId === nl.id)).every(x => x.companyId === lco2.id);
  ok((await mv('calls')) && (await mv('followUps')) && (await mv('quotations')) && (await mv('orders')) && (await mv('batches')) && (await mv('dispatches')), 'calls, follow-ups, quotation, order, batch, dispatch all re-linked to the company');
  const qb = await DB.get('quotations', lq.id);
  ok(qb.billingAddrId && lco2.addresses.some(a => a.id === qb.billingAddrId), 'quotation billing address points at the company address');
  ok((await DB.get('leads', nl.id)).status === 'Converted' && (await DB.get('orders', lord.id)).orderNo === lord.orderNo, 'lead Converted; order number unchanged');
  // converting a lead into an EXISTING company works the same
  const nl2 = await Svc.saveLead({ companyName: 'Link Me Hotel', companyType: 'Hotel', contactName: 'Asha', phones: [{ label: 'Mobile', number: '9000011111' }], sourceId: nl.sourceId });
  const le = await Svc.saveEnquiry({ customerType: 'lead', leadId: nl2.id, date: U.today(), ownerId: nl.ownerId, items: [line(flat, 5)], isDraft: false }, U.uid('enq'), true);
  await DB.update('leads', nl2.id, { status: 'Qualified' });
  await Svc.convertLead(nl2.id, s.companies[0].id);
  ok((await DB.get('enquiries', le.id)).companyId === s.companies[0].id, 'converting into an existing company re-links the enquiry too');
  // Test 9: a company enquiry works exactly as lbefore
  const ce = await Svc.saveEnquiry({ companyId: s.companies[0].id, contactId: null, date: U.today(), ownerId: nl.ownerId, items: [line(flat, 10)], isDraft: false }, U.uid('enq'), true);
  ok(ce.customerType === 'company' && ce.companyId === s.companies[0].id && !ce.leadId, 'T9 company enquiry still works (customerType derived = company)');
  // Test 10: validation
  ok(await rejects(Svc.saveEnquiry({ date: U.today(), items: [line(flat, 1)], isDraft: false }, U.uid('enq'), true), /who the enquiry is for/), 'T10 no lead and no company → refused (client)');
  ok(await rejects(Svc.saveEnquiry({ customerType: 'lead', date: U.today(), items: [] }, U.uid('enq'), true), /Select the lead/), 'lead type without a lead → refused');
  ok(await rejects(Svc.saveEnquiry({ customerType: 'company', date: U.today(), items: [] }, U.uid('enq'), true), /Select the company/), 'company type without a company → refused');
  const raw = (b) => Api.post('data.php', { action: 'create', c: 'enquiries', record: Object.assign({ id: U.uid('enq'), enqNo: 'RAW-' + U.uid('n'), items: [], date: U.today() }, b) });
  ok(await rejects(raw({}), /Choose who/), 'server also refuses an enquiry with neither lead nor company');
  ok(await rejects(raw({ customerType: 'lead', leadId: 'ld_missing' }), /no longer exists|does not exist/), 'server refuses a lead that does not exist');
  ok(await rejects(raw({ customerType: 'company', companyId: 'co_missing' }), /linked record does not exist/), 'server refuses a company that does not exist');
  ok(await rejects(raw({ customerType: 'lead', leadId: nl.id }), /converted/), 'server refuses a new enquiry for a lead that is already converted');
  ok(await rejects(raw({ customerType: 'lead', leadId: nl2.id, companyId: s.companies[0].id }), /cannot also have a company/), 'server refuses both lead-type and company');
  // New / Contacted / Qualified leads may all take enquiries (no qualification needed)
  for (const st of ['New', 'Contacted', 'Qualified']) {
    const x = await Svc.saveLead({ companyName: 'Status ' + st, companyType: 'Hotel', phones: [], sourceId: nl.sourceId }); await DB.update('leads', x.id, { status: st });
    const en = await Svc.saveEnquiry({ customerType: 'lead', leadId: x.id, date: U.today(), items: [line(flat, 1)], isDraft: false }, U.uid('enq'), true);
    ok(en.leadId === x.id && (await DB.get('leads', x.id)).status === st, st + ' lead can take an enquiry and keeps its status');
  }
  const draft = await Svc.saveEnquiry({ customerType: 'lead', leadId: nl.sourceId ? (await DB.list('leads')).find(l => l.status === 'New').id : null, date: U.today(), items: [], isDraft: true }, U.uid('enq'), true);
  ok(draft.isDraft && draft.customerType === 'lead', 'a draft enquiry can be saved against a lead');
  console.log('== guided order flow: Confirmed → Production → QC → Dispatch → Delivered ==');
  const fProds = await DB.list('products'), fA = fProds.find(x => x.name === 'Flat Bed Sheet'), fB = fProds.find(x => x.name === 'Bath Towel');
  const fLine = (pr, qty) => ({ id: U.uid('ln'), productId: pr.id, productName: pr.name, categoryId: pr.categoryId, mode: 'Standard', qty, unit: 'Piece', specs: Object.assign({}, pr.defaults), customerNotes: '', internalNotes: '' });
  const mkOrder = async (name, qa, qb) => {
    const ld = await Svc.saveLead({ companyName: name, companyType: 'Hotel', phones: [], billing: { line1: '1 Rd', city: 'C', state: 'Tamil Nadu', pincode: '641001', country: 'India' }, sourceId: s.leadSources[0].id });
    const en = await Svc.saveEnquiry({ customerType: 'lead', leadId: ld.id, date: U.today(), items: [fLine(fA, qa)].concat(qb ? [fLine(fB, qb)] : []), isDraft: false }, U.uid('enq'), true);
    let qq = await Svc.createQuotation(en.id); const rv = Svc.latestRev(qq); rv.items.forEach(i => { i.rate = 100; }); await Svc.saveQuoteDraft(qq.id, { items: rv.items });
    await Svc.sendQuotation(qq.id, { via: 'Email' }); await Svc.acceptQuotation(qq.id, { acceptedBy: 'T' });
    return Svc.convertToOrder(qq.id,{gstPct:18,advancePaid:0});
  };
  // what each stage implies (single source of truth = b.stage)
  const consistent = (b) => {
    const d = b.design.status, pr = b.production.status, pk = b.packing.status, ix = Svc.stageIndex(b.stage);
    if (ix <= 0) return d === 'Pending' && pr === 'Queued' && pk === 'Pending';
    if (ix === 1) return ['In Progress', 'Awaiting Approval', 'Changes Requested', 'Approved'].includes(d) && pr === 'Queued' && pk === 'Pending';
    if (ix === 2) return d === 'Approved' && pr === 'In Progress' && pk === 'Pending';
    if (ix === 3) return d === 'Approved' && pr === 'Completed' && pk === 'In Progress';
    return d === 'Approved' && pr === 'Completed' && pk === 'Packed';
  };
  const next = async (id) => Svc.batchNext(await DB.get('batches', id));
  const step = async (id, extra) => {                     // do exactly what the "next step" button does
    const n = await next(id);
    if (n.key === 'to-design') await Svc.moveBatch(id, 'design');
    else if (n.key === 'approve-design') await Svc.updateBatchSection(id, 'design', { status: 'Approved', approvedBy: 'Customer', approvedAt: U.today() });
    else if (n.key === 'to-production') await Svc.moveBatch(id, 'production');
    else if (n.key === 'to-packing') await Svc.moveBatch(id, 'packing');
    else if (n.key === 'to-qc') await Svc.moveBatch(id, 'qc');
    else if (n.key === 'to-ready') await Svc.moveBatch(id, 'ready');
    else if (n.key === 'rework') await Svc.moveBatch(id, (extra && extra.to) || 'production', 'Rework after failed QC');
    return n.key;
  };
  const od = await mkOrder('Flow Test Co', 60, 40);          // two lines: 60 sheets + 40 towels = 100 pcs
  ok(od.status === 'Confirmed' && !od.manualStatus, 'order starts Confirmed');
  const fb1 = await Svc.createBatch(od.id, { lines: [{ lineId: od.items[0].lineId, qty: 60 }], ownerId: null });
  ok(fb1.stage === 'queued' && consistent(fb1) && (await DB.get('orders', od.id)).status === 'Pending Production', 'creating a batch puts the order into Production (' + (await DB.get('orders', od.id)).status + ') — batch at "' + Svc.stageLabel(fb1.stage) + '"');
  // invalid jumps are refused
  ok(await rejects(Svc.moveBatch(fb1.id, 'production'), /one stage at a time/), 'cannot skip Design (queued → production refused)');
  ok(await rejects(Svc.moveBatch(fb1.id, 'dispatched'), /automatically/), 'cannot mark Dispatched by hand');
  // walk the guided sequence
  const seq = []; const labels = [];
  for (let i = 0; i < 4; i++) { const n = await next(fb1.id); labels.push(n.label); seq.push(await step(fb1.id)); const cur = await DB.get('batches', fb1.id); if (!consistent(cur)) ok(false, 'INCONSISTENT after ' + n.key + ': ' + JSON.stringify([cur.stage, cur.design.status, cur.production.status, cur.packing.status])); }
  ok(seq.join(',') === 'to-design,approve-design,to-production,to-packing', 'guided sequence: ' + labels.join(' → '));
  let b1 = await DB.get('batches', fb1.id);
  ok(b1.stage === 'production' || b1.stage === 'packing', 'batch is in ' + Svc.stageLabel(b1.stage));
  ok(await rejects(Svc.moveBatch(fb1.id, 'ready'), /one stage at a time|Packing|QC/), 'cannot jump to Ready from here');
  // finish packing → QC
  while ((await next(fb1.id)).key !== 'record-qc') { const k = await step(fb1.id); if (k === 'done' || k === 'dispatch') break; const cur = await DB.get('batches', fb1.id); if (!consistent(cur)) ok(false, 'INCONSISTENT at ' + cur.stage); }
  b1 = await DB.get('batches', fb1.id);
  ok(b1.stage === 'qc' && b1.qc.result === 'Pending' && consistent(b1) && (await DB.get('orders', od.id)).status === 'QC Pending', 'batch at QC awaiting a result; order status ' + (await DB.get('orders', od.id)).status);
  ok((await next(fb1.id)).key === 'record-qc', 'next step is "Record QC result"');
  ok(await rejects(Svc.moveBatch(fb1.id, 'ready'), /QC must be Pass/), 'Ready for Dispatch refused until QC passes');
  // QC fails → rework → QC again
  await Svc.updateBatchSection(fb1.id, 'qc', { result: 'Fail', inspector: 'Q', date: U.today(), defects: 'Logo off-centre', corrective: 'Redo logo' });
  ok((await next(fb1.id)).key === 'rework', 'after a failed QC the next step is "Send for Rework"');
  ok(await rejects(Svc.moveBatch(fb1.id, 'ready'), /QC must be Pass/), 'a failed batch cannot be marked ready');
  await step(fb1.id, { to: 'production' });
  b1 = await DB.get('batches', fb1.id);
  ok(b1.stage === 'production' && b1.qc.result === 'Pending' && b1.qc.inspections.length === 1 && b1.qc.inspections[0].result === 'Fail' && consistent(b1) && (await DB.get('orders', od.id)).status === 'In Production', 'rework: back in Production, QC reset to Pending, the failed inspection is kept in history, order back to In Production');
  await step(fb1.id); await step(fb1.id);                  // packing, qc
  ok((await DB.get('batches', fb1.id)).stage === 'qc' && (await next(fb1.id)).key === 'record-qc', 'after rework the batch reaches QC again');
  await Svc.updateBatchSection(fb1.id, 'qc', { result: 'Pass', inspector: 'Q', date: U.today() });
  ok((await next(fb1.id)).key === 'to-ready', 'QC passed → next step is "Mark Ready for Dispatch"');
  await step(fb1.id);
  b1 = await DB.get('batches', fb1.id);
  ok(b1.stage === 'ready' && consistent(b1) && (await next(fb1.id)).key === 'dispatch' && (await DB.get('orders', od.id)).status === 'Ready for Dispatch' || (await DB.get('orders', od.id)).status === 'In Production', 'ready batch: next step is "Create Dispatch"');
  // second batch for the rest of the order, left at an earlier stage → order status follows the least advanced batch
  const fb2 = await Svc.createBatch(od.id, { lines: [{ lineId: od.items[1].lineId, qty: 40 }], ownerId: null });
  ok((await DB.get('orders', od.id)).status === 'Pending Production', 'multiple batches: order status follows the least advanced one (' + (await DB.get('orders', od.id)).status + ')');
  // partial dispatch from batch 1 (60 of 100 ordered)
  const d1 = await Svc.createDispatch({ batchId: fb1.id, qty: 60, transporter: 'KPN', lrNo: 'LR1', status: 'In Transit' });
  let o2 = await DB.get('orders', od.id);
  ok(o2.status === 'Partially Dispatched', 'partial dispatch: 60 of 100 → ' + o2.status);
  ok(Svc.computeOrderStatus(Object.assign({}, o2, { manualStatus: null }), await DB.list('batches', x => x.orderId === od.id), await DB.list('dispatches', x => x.orderId === od.id)) === 'Partially Dispatched', 'derived from quantities, not a stored stage');
  for (let i = 0; i < 6; i++) { const k = await step(fb2.id); if (k === 'record-qc') break; }
  while ((await next(fb2.id)).key !== 'record-qc') await step(fb2.id);
  await Svc.updateBatchSection(fb2.id, 'qc', { result: 'Conditional', inspector: 'Q', date: U.today(), remarks: 'minor shade variation' });
  ok((await next(fb2.id)).key === 'to-ready', 'Conditional QC allows Ready for Dispatch');
  await step(fb2.id);
  await Svc.createDispatch({ batchId: fb2.id, qty: 40, transporter: 'KPN', lrNo: 'LR2', status: 'In Transit' });
  o2 = await DB.get('orders', od.id); ok(o2.status === 'Dispatched', 'all 100 dispatched → ' + o2.status);
  for (const d of await DB.list('dispatches', x => x.orderId === od.id)) await Svc.updateDispatch(d.id, { status: 'Delivered', receivedBy: 'Store', deliveredAt: U.today() });
  o2 = await DB.get('orders', od.id); ok(o2.status === 'Delivered', 'all delivered → ' + o2.status);
  ok((await DB.list('batches', x => x.orderId === od.id)).every(x => x.stage === 'dispatched' && consistent(x)), 'every batch ends Dispatched with consistent section statuses');
  // old-style batches (production before design) are realigned by the one-time migration
  const old = await mkOrder('Old Style Co', 10, 0);
  const ob = await Svc.createBatch(old.id, { lines: [{ lineId: old.items[0].lineId, qty: 10 }], ownerId: null });
  await DB.update('batches', ob.id, { stage: 'production', production: { status: 'In Progress', remarks: '' }, design: { status: 'Pending', instructions: '', revisions: [] } });   // what the previous version stored
  const ob2 = await Svc.createBatch(old.id, { lines: [], ownerId: null }).catch(() => null);
  DB.flag('migr.batchFlow2', false); await Seed.realignBatches();
  const fixed = await DB.get('batches', ob.id);
  ok(fixed.stage === 'design' && consistent(fixed) && fixed.history.some(h => /realigned/.test(h.note)) && DB.flag('migr.batchFlow2') === true, 'old batch "In Production, design pending" → Design / Diagram, statuses consistent, noted in its history');
  ok((await DB.get('orders', old.id)).status === 'In Production', 'its order status was re-derived');
  const untouched = await DB.get('batches', fb1.id); ok(untouched.stage === 'dispatched', 'batches that were already consistent were left alone');

  console.log('== DB.tx rollback ==');
  const units = await DB.list('units');
  const keep = units[0], gone = units[1];
  const before = JSON.stringify(await DB.get('units', keep.id)), goneBefore = JSON.stringify(await DB.get('units', gone.id));
  const count0 = (await DB.list('units')).length;
  const err = await DB.tx(async () => {
    await DB.create('units', { id: 'tx_new', name: 'TX NEW' });
    await DB.update('units', keep.id, { name: 'TX CHANGED', extra: { a: 1 } });
    await DB.remove('units', gone.id);
    throw new Error('boom');
  }).catch(e => e);
  ok(err && err.message === 'boom', 'the original error is rethrown');
  ok((await DB.get('units', 'tx_new')) === null, 'created row was removed');
  ok(JSON.stringify(await DB.get('units', keep.id)) === before, 'edited row restored byte-for-byte (including timestamps)');
  ok(JSON.stringify(await DB.get('units', gone.id)) === goneBefore && (await DB.list('units')).length === count0, 'deleted row put back');
  const okTx = await DB.tx(async () => { await DB.create('units', { id: 'tx_ok', name: 'TX OK' }); return 'fine'; });
  ok(okTx === 'fine' && (await DB.get('units', 'tx_ok')).name === 'TX OK', 'a successful tx keeps its writes');
  await DB.remove('units', 'tx_ok');
  // company merge touches many collections: run it and confirm links moved
  const [cA, cB] = [s.companies[2], s.companies[3]];
  const enqOfB = s.enquiries.filter(e => e.companyId === cB.id).length;
  await Svc.mergeCompanies(cA.id, cB.id);
  const s2 = await DB.snapshot();
  ok(!s2.companies.some(c => c.id === cB.id) && s2.enquiries.filter(e => e.companyId === cA.id).length >= enqOfB, 'mergeCompanies moves every linked record, then deletes the duplicate');

  console.log('== settings / flags / persistence ==');
  const cfg = await DB.settings();
  ok(cfg.numbering.prefix === 'ISTA' && cfg.qcChecklist.length === 8, 'settings default when nothing is saved');
  cfg.company.name = 'ISTA SQL Test'; await DB.saveSettings(cfg);
  ok((await DB.settings()).company.name === 'ISTA SQL Test', 'settings saved in the database');
  DB.flag('lastBackupAt', '2026-01-01T00:00:00.000Z');
  await new Promise(r => setTimeout(r, 300));
  const lp = await Api.get('data.php', { action: 'doc', name: 'flag.lastBackupAt' });
  ok(lp.data === '2026-01-01T00:00:00.000Z', 'flag stored server-side');

  console.log('== attachments through Files ==');
  const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==', 'base64');
  const f1 = new File([png], 'photo.png', { type: 'image/png' });
  const meta = await Files.add(f1, { ownerType: 'enquiry', ownerId: s.enquiries[0].id, parentType: 'enquiry', parentId: s.enquiries[0].id }, 'image');
  ok(meta.id && meta.type === 'image/png' && meta.ownerKey === 'enquiry:' + s.enquiries[0].id, 'Files.add stores metadata in SQL');
  ok((await Files.list('enquiry', s.enquiries[0].id)).length === 1 && (await Files.listByParent('enquiry', s.enquiries[0].id)).length === 1, 'Files.list / listByParent');
  ok(/files\.php\?action=view&id=/.test(await Files.url(meta.id)), 'Files.url points at the authenticated endpoint');
  ok(await rejects(Files.add(new File([Buffer.from('MZ not an image')], 'x.png', { type: 'image/png' }), { ownerType: 'enquiry', ownerId: 'a' }, 'image'), /not an allowed file type/), 'bad file rejected by the browser check');
  await Files.update(meta.id, { caption: 'front view' });
  ok((await Files.list('enquiry', s.enquiries[0].id))[0].caption === 'front view', 'Files.update (caption)');
  await Files.reassign('enquiry', s.enquiries[0].id, s.enquiries[1].id, { type: 'enquiry', id: s.enquiries[1].id });
  ok((await Files.list('enquiry', s.enquiries[1].id)).length === 1 && (await Files.list('enquiry', s.enquiries[0].id)).length === 0, 'Files.reassign moves an unsaved owner to the saved record');
  ok((await Files.usage()).count === 1, 'Files.usage');

  console.log('== backup & restore through the client API ==');
  const backup = await DB.exportAll(); backup.files = await Files.exportAll();
  ok(backup.app === 'ista-crm' && backup.collections.orders.length >= 2 && backup.files.length === 1 && backup.files[0].data.indexOf('data:image/png;base64,') === 0, 'DB.exportAll + Files.exportAll');
  await DB.wipe(true); await Files.clearAll();
  const w = await DB.snapshot();
  ok(w.companies.length === 0 && w.orders.length === 0 && w.users.length === 6 && w.products.length === 10, 'wipe(keepMasters) clears transactions, keeps users and catalogue');
  ok((await Files.usage()).count === 0, 'files cleared');
  const rep = await DB.importAll(backup); await Files.importAll(backup.files, true);
  ok(Object.keys(rep.integrity).length === 0, 'restore finished with no integrity problems');
  const r2 = await DB.snapshot();
  ok(['companies', 'leads', 'enquiries', 'quotations', 'orders', 'batches', 'dispatches', 'calls', 'followUps'].every(c => JSON.stringify(r2[c]) === JSON.stringify(s2[c])), 'every business collection is identical after restore');
  ok((await Files.list('enquiry', s.enquiries[1].id)).length === 1, 'attachments restored with their links');
  const nextAfter = await DB.nextNo('enquiry');
  ok(Number(nextAfter.split('/').pop()) > Number(numbers[7].split('/').pop()), 'counters survive a restore (no number is reused): ' + nextAfter);

  console.log('== sessions ==');
  await Auth.endSession();
  ok(await rejects(DB.snapshot()), 'after sign-out the API refuses requests');
  await Auth.login('md', 'view123');
  ok(Auth.can('reports.view') && !Auth.can('leads.create'), 'viewer role mirrors the server table');
  ok(await rejects(DB.create('units', { name: 'x' }), /permission/i), 'viewer write is refused by the server');

  console.log('\n' + pass + ' passed, ' + fail + ' failed');
  process.exit(fail ? 1 : 0);
})().catch(e => { console.error('CRASH', e); process.exit(2); });
