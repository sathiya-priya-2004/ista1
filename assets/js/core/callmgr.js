/* ISTA — Calls & follow-ups management, used inside the Customers page (the separate Calls page is gone).
 *   CallMgr.mount({ follow: el, cal: el, hist: el }, onChange)   follow-up queues (Overdue / Today's / Tomorrow / Later), calendar and call history
 *   CallMgr.logCall(pre)                                         the Log call / Edit call dialog ({ leadId | companyId, enquiryId } preselects the customer)
 * Who sees what: admins everything; everyone else only the calls / follow-ups they made or that belong to a customer they own (account owner). */
var CallMgr = (function () {
  'use strict';
  var M = {}, L, s, cfg, V = {}, histTbl = null, calMonth = new Date(), changeCb = function () {}, loaded = null, bound = false;
  calMonth.setDate(1);

  M.load = function () {
    return Promise.all([DB.settings(), UI.lookups(), DB.snapshot()]).then(function (r) { cfg = r[0]; L = r[1]; s = r[2]; return M; });
  };
  function ensure() { return loaded || (loaded = M.load()); }
  function seeAll() { return Auth.can('records.all'); }
  /** Calls / follow-ups a person may see: made by them, or belonging to a customer they own. */
  function rel(rows) {
    if (seeAll()) return rows;
    var me = Auth.user(); if (!me) return [];
    return rows.filter(function (r) { return r.ownerId === me.id || (L.companyMap[Svc.custKey(r)] || {}).ownerId === me.id; });
  }
  /** Customers / hotels a person may pick in the Log call dialog: their own (plus the preselected one). */
  function own(rows, keep) {
    if (seeAll()) return rows;
    var me = Auth.user(); if (!me) return [];
    return rows.filter(function (r) { return r.ownerId === me.id || r.id === keep; });
  }
  M.rel = function (rows) { return ensure().then(function () { return rel(rows); }); };
  function reload() { loaded = null; return ensure().then(function () { renderAll(); changeCb(); }); }
  function renderAll() { if (V.follow) followups(); if (V.cal) calendar(); if (V.hist) callHistory(); }

  /* ── Follow-ups ──────────────────────────────────────────────────── */
  function followups() {
    var t = U.today(), tm = U.addDays(t, 1), open = rel(s.followUps.filter(function (f) { return f.status === 'Open'; }));
    var enqMap = {}; s.enquiries.forEach(function (e) { enqMap[e.id] = e; });
    var lastCall = {}; s.calls.slice().sort(U.by('callAt', 'desc')).forEach(function (c) { var k = Svc.custKey(c); if (!lastCall[k]) lastCall[k] = c; });
    var groups = [['hot', 'Overdue', open.filter(function (f) { return f.dueDate < t; })], ['fresh', "Today's follow-ups", open.filter(function (f) { return f.dueDate === t; })],
      ['sched', 'Tomorrow', open.filter(function (f) { return f.dueDate === tm; })], ['sched', 'Later', open.filter(function (f) { return f.dueDate > tm; })]];
    var h = '';
    groups.forEach(function (g) {
      h += '<div class="bucket ' + g[0] + '"><div class="bucket-head"><h2>' + g[1] + '</h2><span class="bucket-count">' + g[2].length + '</span></div>';
      if (!g[2].length) { h += '<p class="muted" style="font-size:12.5px;margin:0 0 10px">Nothing ' + (g[1] === 'Later' ? 'later' : g[1] === 'Tomorrow' ? 'tomorrow' : g[1] === 'Overdue' ? 'overdue' : 'today') + '.</p></div>'; return; }
      h += '<div class="table-wrap"><table class="data-table"><thead><tr><th>Due</th><th>Customer</th><th>Enquiry</th><th>Contact</th><th>Follow-up note</th><th>Last call &amp; notes</th><th>Assigned To</th><th></th></tr></thead><tbody>' +
        g[2].sort(U.by('dueDate')).map(function (f) {
          var key = Svc.custKey(f), co = L.companyMap[key] || {}, ct = (co.contacts || []).find(function (c) { return c.id === f.contactId; }) || (co.contacts || [])[0], en = enqMap[f.enquiryId], lc = lastCall[key];
          var ph = ct && (ct.phones || [])[0] ? ct.phones[0].number : ((co.phones || [])[0] || {}).number;
          return '<tr><td><strong>' + U.fmtDate(f.dueDate) + '</strong><span class="sub">' + U.relDay(f.dueDate) + '</span></td><td><a href="' + UI.custUrl(co) + '"><strong>' + U.esc(co.name || '—') + '</strong></a></td>' +
            '<td>' + (en ? '<a class="mono" style="font-size:11.5px" href="' + U.url('enquiry.php', { id: en.id }) + '">' + U.esc(en.enqNo) + '</a><span class="sub">' + U.esc(Svc.classOf(en)) + '</span>' : '<span class="muted">—</span>') + '</td>' +
            '<td>' + U.esc(ct ? ct.name : '—') + (ph ? '<span class="sub"><a href="tel:' + U.esc(ph) + '">' + U.esc(ph) + '</a></span>' : '') + '</td><td style="max-width:240px;white-space:pre-wrap">' + U.esc(f.note || '') + '</td>' +
            '<td style="max-width:300px;font-size:12.5px">' + (lc ? '<span class="muted">' + U.fmtDT(lc.callAt) + ' · ' + U.esc(lc.outcome || '') + '</span><div style="white-space:pre-wrap">' + (UI.clean(lc.notes) ? U.esc(UI.clean(lc.notes).slice(0, 160)) + (lc.notes.length > 160 ? '…' : '') : '<span class="muted">No notes</span>') + '</div>' : '<span class="muted">No call yet</span>') + '</td>' +
            '<td>' + UI.userName(L, f.ownerId) + '</td>' +
            '<td class="actions"><button class="btn-secondary btn-xs" data-fhist="' + key + '" title="All calls, notes and follow-ups of this customer">🕘 History</button> ' + (Auth.can('calls.create') ? '<button class="btn-primary btn-xs" data-fcall="' + f.id + '">📞 Log call</button> <button class="btn-secondary btn-xs" data-fres="' + f.id + '">Reschedule</button> <button class="btn-ghost btn-xs" data-fdone="' + f.id + '">Done</button>' : '') + '</td></tr>';
        }).join('') + '</tbody></table></div></div>';
    });
    V.follow.innerHTML = h;
  }

  /* ── Calendar ────────────────────────────────────────────────────── */
  function calendar() {
    var y = calMonth.getFullYear(), m = calMonth.getMonth(), first = new Date(y, m, 1), start = new Date(first); start.setDate(1 - ((first.getDay() + 6) % 7));
    var fus = rel(s.followUps.filter(function (f) { return f.status !== 'Cancelled'; })), byDay = U.groupBy(fus, 'dueDate'), t = U.today();
    var h = '<div class="cal"><div class="cal-head"><button class="btn-secondary btn-sm" data-cm="-1">‹ Prev</button><strong>' + first.toLocaleDateString('en-IN', { month: 'long', year: 'numeric' }) + '</strong><div style="display:flex;gap:6px"><button class="btn-secondary btn-sm" data-cm="0">Today</button><button class="btn-secondary btn-sm" data-cm="1">Next ›</button></div></div><div class="cal-grid">' +
      ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].map(function (d) { return '<div class="cal-dow">' + d + '</div>'; }).join('');
    for (var i = 0; i < 42; i++) {
      var d = new Date(start); d.setDate(start.getDate() + i); var k = U.ymd(d);
      h += '<div class="cal-cell ' + (d.getMonth() !== m ? 'other ' : '') + (k === t ? 'today' : '') + '"><div class="cd">' + d.getDate() + '</div>' + (byDay[k] || []).map(function (f) {
        var co = L.companyMap[Svc.custKey(f)] || {};
        return '<a class="cal-ev ' + (f.status === 'Done' ? 'done' : k < t ? 'overdue' : '') + '" href="' + UI.custUrl(co) + '" title="' + U.esc((co.name || '') + ' · ' + (f.note || '')) + '">' + U.esc(co.name || '—') + '</a>';
      }).join('') + '</div>';
    }
    U.qs('#cal').innerHTML = h + '</div></div><div class="chart-legend"><span><i style="background:var(--info-bg);border:1px solid var(--info)"></i>Upcoming</span><span><i style="background:var(--danger-bg);border:1px solid var(--danger)"></i>Overdue</span><span><i style="background:#F2F3F5"></i>Done</span></div>';
  }

  /* ── History ─────────────────────────────────────────────────────── */
  function callHistory() {
    var enqMap = {}; s.enquiries.forEach(function (e) { enqMap[e.id] = e; });
    var rows = rel(s.calls).map(function (c) { return Object.assign({}, c, { companyName: (L.companyMap[Svc.custKey(c)] || {}).name || '—', enqNo: (enqMap[c.enquiryId] || {}).enqNo || '' }); }).sort(U.by('callAt', 'desc'));
    if (histTbl) return histTbl.setRows(rows);
    histTbl = UI.table(V.hist, {
      id: 'calls', rows: rows, exportName: 'ista_calls', dateKey: 'callAt', dateLabel: 'Call date',
      searchKeys: ['companyName', 'enqNo', 'notes', 'outcome', 'phone'],
      filters: [{ key: 'pipeline', label: 'Classification', options: Svc.PIPELINE }, { key: 'outcome', label: 'Outcome', options: Svc.CALL_OUTCOMES }, { key: 'ownerId', label: 'Caller', options: function () { return L.users.map(function (u) { return { value: u.id, label: u.name }; }); } }],
      columns: [
        { key: 'callAt', label: 'When', render: function (c) { return U.fmtDT(c.callAt); } },
        { key: 'companyName', label: 'Company', render: function (c) { return '<a href="' + UI.custUrl(L.companyMap[Svc.custKey(c)]) + '"><strong>' + U.esc(c.companyName) + '</strong></a>' + (c.phone ? '<span class="sub mono">' + U.esc(c.phone) + '</span>' : ''); } },
        { key: 'enqNo', label: 'Enquiry', render: function (c) { return c.enqNo ? '<a class="mono" style="font-size:11.5px" href="' + U.url('enquiry.php', { id: c.enquiryId }) + '">' + U.esc(c.enqNo) + '</a>' : '—'; } },
        { key: 'outcome', label: 'Outcome' },
        { key: 'pipeline', label: 'Classification', render: function (c) { return UI.badge(c.pipeline) + (c.quoteSubStatus ? '<span class="sub">' + U.esc(c.quoteSubStatus) + '</span>' : '') + (c.notRelevantReason ? '<span class="sub">' + U.esc(c.notRelevantReason) + '</span>' : ''); } },
        { key: 'notes', label: 'Notes', render: function (c) { return '<div style="max-width:280px;font-size:12.5px">' + U.esc(c.notes || '') + '</div>'; } },
        { key: 'nextFollowUp', label: 'Next', render: function (c) { return c.nextFollowUp ? U.fmtDate(c.nextFollowUp) : '—'; } },
        { key: 'ownerId', label: 'By', render: function (c) { return UI.userName(L, c.ownerId); }, csv: function (c) { return (L.userMap[c.ownerId] || {}).name; } },
        { key: 'act', label: '', sort: false, render: function (c) { var mine = Auth.can('records.all') || c.ownerId === Auth.user().id; return mine ? (Auth.can('calls.edit') ? '<button class="btn-ghost btn-xs" data-cedit="' + c.id + '">Edit</button>' : '') + (Auth.can('calls.delete') ? '<button class="btn-ghost btn-xs" style="color:var(--danger)" data-cdel="' + c.id + '">Delete</button>' : '') : ''; }, csv: function () { return null; } }
      ], empty: UI.empty('📞', 'No calls logged yet', 'Every call is saved separately, so the full history is kept.')
    });
  }


  /* ── Log call modal ──────────────────────────────────────────────── */
  function logCall(pre) {
    var cos = own(L.companies, Svc.custKey(pre)).filter(function (c) { return c.status !== 'Inactive' || c.id === Svc.custKey(pre); }).sort(U.by('name'));
    var lds = own(L.leads, Svc.custKey(pre)).filter(function (l) { return (l.status !== 'Converted' && l.status !== 'Not Relevant') || l.id === Svc.custKey(pre); }).sort(U.by('companyName'));
    var editing = !!pre.editId;
    var m = UI.modal({ title: editing ? 'Edit call' : 'Log a call', size: 'lg', sub: editing ? 'Enquiry and company status are re-derived from the remaining calls.' : 'Each call is saved as its own record — history is never overwritten.',
      body: '<div class="fgrid" id="cf">' +
        '<div class="form-field c6"><label>Customer <span class="req">*</span></label><select data-k="companyId" required' + (editing ? ' disabled' : '') + '><option value="">Select company or customer…</option><optgroup label="Companies">' + cos.map(function (c) { return '<option value="' + c.id + '"' + (c.id === Svc.custKey(pre) ? ' selected' : '') + '>' + U.esc(c.name + ' (' + c.code + ')') + '</option>'; }).join('') + '</optgroup><optgroup label="Customers (not yet converted)">' + lds.map(function (l) { return '<option value="' + l.id + '"' + (l.id === Svc.custKey(pre) ? ' selected' : '') + '>' + U.esc(l.companyName + ' (' + l.leadNo + ')') + '</option>'; }).join('') + '</optgroup></select><span class="field-err"></span></div>' +
        '<div class="form-field c6"><label>Enquiry</label><select data-k="enquiryId" id="cfEnq"' + (editing ? ' disabled' : '') + '></select></div>' +
        '<div class="form-field c6"><label>Contact person</label><select data-k="contactId" id="cfCt"></select></div>' +
        '<div class="form-field c6"><label>Number called</label><input data-k="phone" data-mobile10 type="tel" inputmode="numeric" maxlength="10" id="cfPh" list="cfPhList" placeholder="10-digit mobile number"><span class="field-err"></span><datalist id="cfPhList"></datalist></div>' +
        UI.field({ k: 'callAt', label: 'Date & time', type: 'datetime-local', value: pre.callAt ? U.localDT(pre.callAt) : U.localDT(), required: true, col: 'c4' }) +
        UI.field({ k: 'outcome', label: 'Outcome', type: 'select', options: Svc.CALL_OUTCOMES, value: pre.outcome, required: true, col: 'c4' }) +
        UI.field({ k: 'pipeline', label: 'Classification', type: 'select', options: ['Quotation Status', 'Future', 'Current', 'Not Relevant'], value: pre.pipeline, required: true, col: 'c4' }) +
        '<div class="c12" id="cfSub"></div>' +
        UI.field({ k: 'durMin', label: 'Duration — minutes', type: 'number', col: 'c3', step: 1, value: pre.durationSec != null ? Math.floor(pre.durationSec / 60) : '', attrs: 'min="0" max="1439"', reqMark: true, reqHidden: true, help: 'Typed in by you — not measured from the phone' }) +
        UI.field({ k: 'durSec', label: 'Duration — seconds', type: 'number', col: 'c3', step: 1, value: pre.durationSec != null ? pre.durationSec % 60 : '', attrs: 'min="0" max="59"' }) +
        UI.field({ k: 'interest', label: 'Interest level', type: 'select', options: Svc.INTEREST_LEVELS, value: pre.interest, col: 'c3', placeholder: '—', reqMark: true, reqHidden: true }) +
        UI.field({ k: 'customerResponse', label: 'Customer response', type: 'select', options: Svc.CUSTOMER_RESPONSES, value: pre.customerResponse, col: 'c3', placeholder: '—' }) +
        UI.field({ k: 'notes', label: 'Discussion summary', type: 'textarea', col: 'c12', rows: 3, value: pre.notes }) +
        UI.field({ k: 'responseNote', label: 'Customer response — details', col: 'c6', value: pre.responseNote, placeholder: 'What the customer said' }) +
        UI.field({ k: 'remarks', label: 'Remarks', col: 'c6', value: pre.remarks }) +
        UI.field({ k: 'nextFollowUp', label: 'Next follow-up', type: 'date', col: 'c4', value: pre.nextFollowUp, attrs: editing ? '' : 'min="' + U.today() + '"' }) +
        UI.field({ k: 'nextFollowUpTime', label: 'Follow-up time', type: 'time', col: 'c2', value: pre.nextFollowUpTime }) +
        UI.field({ k: 'followUpNote', label: 'Follow-up note', col: 'c6', value: pre.followUpNote, placeholder: 'What to do next time' }) +
        '</div>',
      actions: [{ label: 'Cancel' }, { label: editing ? 'Save changes' : 'Save call', cls: 'btn-primary', onClick: async function (mm) {
        var f = mm.el.querySelector('#cf');
        if (!UI.validate(f)) return false;
        var v = UI.read(f);
        if (v.phone) {
          if (!/^[6-9][0-9]{9}$/.test(v.phone)) {
            UI.setErr(f.querySelector('#cfPh'), 'Enter a valid 10-digit mobile number (e.g. 9874563215)');
            return false;
          }
        }
        v.durationSec = (v.durMin == null && v.durSec == null) ? null : (Number(v.durMin) || 0) * 60 + (Number(v.durSec) || 0);
        if (Number(v.durSec) > 59 || Number(v.durMin) < 0 || Number(v.durSec) < 0) v.durationSec = -1;
        delete v.durMin; delete v.durSec;
        var det = Svc.validateCallDetails(v, { legacy: editing && !(pre.durationSec > 0) });   // an older call that never had a duration stays editable as it is
        if (det.duration) UI.setErr(f.querySelector('[data-k=durMin]'), det.duration);
        if (det.interest) UI.setErr(f.querySelector('[data-k=interest]'), det.interest);
        if (det.customerResponse) UI.setErr(f.querySelector('[data-k=customerResponse]'), det.customerResponse);
        if (det.nextFollowUpTime) UI.setErr(f.querySelector('[data-k=nextFollowUpTime]'), det.nextFollowUpTime);
        if (Object.keys(det).length) return false;
        if (v.durationSec == null) delete v.durationSec;
        if (v.pipeline === 'Future' && !v.nextFollowUp) { UI.setErr(f.querySelector('[data-k=nextFollowUp]'), 'Required for Future'); return false; }
        if (v.pipeline === 'Not Relevant' && !v.notRelevantReason) { UI.setErr(f.querySelector('[data-k=notRelevantReason]'), 'Give a reason'); return false; }
        v.callAt = new Date(v.callAt).toISOString(); v.enquiryId = v.enquiryId || null; v.contactId = v.contactId || null;
        if (!editing) { var cust = L.companyMap[v.companyId]; if (cust && cust.isLead) { v.leadId = v.companyId; v.companyId = null; } }   // the picked customer is a lead
        if (editing) { await Svc.updateCall(pre.editId, v); UI.toast('Call updated', 'ok'); reload(); return; }
        await Svc.logCall(v);
        UI.toast('Call logged' + (v.nextFollowUp ? ' · follow-up ' + U.fmtDate(v.nextFollowUp) : ''), 'ok');
        if (U.param('log')) history.replaceState(null, '', U.url('leads.php'));
        reload();
      } }] });
    var f = m.el.querySelector('#cf');
    var phInput = f.querySelector('#cfPh');
    if (phInput) phInput.addEventListener('input', function () { this.value = this.value.replace(/\D/g, '').slice(0, 10); });
    function fillContacts(co, sel) { f.querySelector('#cfCt').innerHTML = UI.opts((co.contacts || []).map(function (c) { return { value: c.id, label: c.name + (c.designation ? ' · ' + c.designation : '') }; }), sel, '—'); }
    function fillCompany(keepEnq) {
      var coId = f.querySelector('[data-k=companyId]').value, co = L.companyMap[coId] || {};
      var enqs = s.enquiries.filter(function (e) { return Svc.custKey(e) === coId && !e.isDraft && ['Closed', 'Cancelled', 'Converted to Order'].indexOf(e.status) < 0 || (keepEnq && e.id === pre.enquiryId); });   // editing keeps the call's own enquiry even if it was closed / converted since
      f.querySelector('#cfEnq').innerHTML = UI.opts(enqs.map(function (e) { return { value: e.id, label: e.enqNo + ' · ' + Svc.itemsSummary(e.items).slice(0, 50) }; }), keepEnq ? pre.enquiryId : (enqs[0] || {}).id, 'General call (no enquiry)');
      fillContacts(co, pre.contactId);
      var phs = (co.phones || []).slice(); (co.contacts || []).forEach(function (c) { (c.phones || []).forEach(function (p) { phs.push({ label: c.name + ' ' + p.label, number: p.number }); }); });
      f.querySelector('#cfPhList').innerHTML = phs.map(function (p) { var num = U.normPhone(p.number); return '<option value="' + U.esc(num) + '">' + U.esc(p.label + (num ? ' (' + num + ')' : '')) + '</option>'; }).join('');
      var rawPh = editing ? (pre.phone || '') : (phs[0] || {}).number || '';
      f.querySelector('#cfPh').value = U.normPhone(rawPh);
    }
    function fillSub() {
      var p = f.querySelector('[data-k=pipeline]').value, box = f.querySelector('#cfSub');
      if (p === 'Quotation Status') box.innerHTML = '<div class="fgrid">' + UI.field({ k: 'quoteSubStatus', label: 'Quotation sub-status', type: 'select', options: Svc.QUOTE_SUB, value: pre.quoteSubStatus, required: true, col: 'c4' }) + '<div class="c8 field-help" style="align-self:end">Tracks where the customer stands on the quotation. Actual quote revisions are managed in Quotations.</div></div>';
      else if (p === 'Not Relevant') box.innerHTML = '<div class="fgrid">' + UI.field({ k: 'notRelevantReason', label: 'Reason', type: 'select', options: ['Budget too low', 'Quantity too small', 'Bought elsewhere', 'No requirement', 'Wrong contact / number', 'Out of service area', 'Other'], value: pre.notRelevantReason, required: true, col: 'c6' }) + '</div>';
      else if (p === 'Future') box.innerHTML = '<p class="field-help" style="margin:0">Future requirement — set the date to call back below.</p>';
      else box.innerHTML = '';
    }
    function markDetails() {   // the * marks follow the outcome: connected calls need a duration (and an interest level, except "Not interested")
      var oc = f.querySelector('[data-k=outcome]').value, conn = Svc.isConnected(oc), legacy = editing && !(pre.durationSec > 0);
      var set = function (k, on) { var r = f.querySelector('[data-k=' + k + ']').closest('.form-field').querySelector('.req'); if (r) r.hidden = !on; };
      set('durMin', conn && !legacy); set('interest', conn && oc !== 'Not interested' && !legacy);
    }
    f.addEventListener('change', function (e) { if (e.target.dataset.k === 'companyId') fillCompany(false); if (e.target.dataset.k === 'pipeline') fillSub(); if (e.target.dataset.k === 'outcome') markDetails(); });
    var ctMgr = ContactMgr.attach({
      select: f.querySelector('#cfCt'),
      getCompany: function () { return L.companyMap[f.querySelector('[data-k=companyId]').value] || null; },
      onChange: function (co, sel) { L.companyMap[co.id] = co; L.companies = L.companies.map(function (x) { return x.id === co.id ? co : x; }); fillContacts(co, sel); ctMgr.sync(); }
    });
    f.addEventListener('change', function (e) { if (ctMgr && e.target.dataset.k === 'companyId') ctMgr.sync(); });
    fillCompany(true); fillSub(); markDetails(); if (ctMgr) ctMgr.sync();
  }


  function bindFollow() {
    V.follow.addEventListener('click', async function (e) {
      var b, f;
      if ((b = e.target.closest('[data-fhist]'))) { CallHist.open(b.dataset.fhist); return; }
      if ((b = e.target.closest('[data-fcall]'))) { f = s.followUps.find(function (x) { return x.id === b.dataset.fcall; }); logCall({ companyId: Svc.custKey(f), enquiryId: f.enquiryId, contactId: f.contactId }); }
      if ((b = e.target.closest('[data-fdone]'))) { await Svc.completeFollowUp(b.dataset.fdone); var ff = s.followUps.find(function (x) { return x.id === b.dataset.fdone; }); if (ff.enquiryId) await DB.update('enquiries', ff.enquiryId, { nextFollowUp: null }); UI.toast('Marked done', 'ok'); reload(); }
      if ((b = e.target.closest('[data-fres]'))) {
        f = s.followUps.find(function (x) { return x.id === b.dataset.fres; });
        UI.modal({ title: 'Reschedule follow-up', size: 'sm', body: UI.field({ k: 'd', label: 'New date', type: 'date', value: U.addDays(U.today(), 1), required: true, attrs: 'min="' + U.today() + '"' }) + '<div style="height:10px"></div>' + UI.field({ k: 'n', label: 'Note', value: f.note }),
          actions: [{ label: 'Cancel' }, { label: 'Reschedule', cls: 'btn-primary', onClick: async function (m) {
            if (!UI.validate(m.body)) return false; var v = UI.read(m.body);
            await DB.update('followUps', f.id, { dueDate: v.d, note: v.n }); if (f.enquiryId) await DB.update('enquiries', f.enquiryId, { nextFollowUp: v.d });
            await Svc.log('call', f.id, 'reschedule', 'Follow-up moved to ' + U.fmtDate(v.d), Svc.custKey(f)); UI.toast('Rescheduled', 'ok'); reload();
          } }] });
      }
    });


  }
  function bindCal() {
    V.cal.addEventListener('click', function (e) { var b = e.target.closest('[data-cm]'); if (!b) return; var v = +b.dataset.cm; if (!v) { calMonth = new Date(); calMonth.setDate(1); } else calMonth.setMonth(calMonth.getMonth() + v); calendar(); });


  }
  function bindHist() {
    V.hist.addEventListener('click', async function (e) {
      var b = e.target.closest('[data-cedit],[data-cdel]'); if (!b) return;
      var c = s.calls.find(function (x) { return x.id === (b.dataset.cedit || b.dataset.cdel); }); if (!c) return;
      try {
        if (b.dataset.cedit) return logCall(Object.assign({}, c, { editId: c.id }));
        var co = (L.companyMap[Svc.custKey(c)] || {}).name || 'this company';
        if (await UI.confirm('Delete this call to ' + co + ' on ' + U.fmtDT(c.callAt) + '? Any follow-up it created will be cancelled, and the enquiry status is recalculated from the remaining calls. This cannot be undone.', { danger: true, ok: 'Delete call' })) { await Svc.deleteCall(c.id); UI.toast('Call deleted', 'ok'); reload(); }
      } catch (ex) { UI.fail(ex); }
    });


  }

  M.mount = function (views, onChange) {
    V = views; changeCb = onChange || function () {};
    return ensure().then(function () {
      if (!bound) { bound = true; if (V.follow) bindFollow(); if (V.cal) bindCal(); if (V.hist) bindHist(); }
      renderAll();
    });
  };
  M.render = function () { return ensure().then(renderAll); };
  M.refresh = reload;
  M.logCall = function (pre) { return ensure().then(function () { logCall(pre || {}); }); };
  return M;
})();
