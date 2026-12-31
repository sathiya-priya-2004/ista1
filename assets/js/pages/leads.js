/* ISTA — Customers: list with follow-up / call-status cards, Log call + History per customer, follow-ups, calendar, call history, Won (hotels), bulk actions, CSV/XLSX import */
App.page(async function () {
  var L = await UI.lookups(), cfg = await DB.settings(), tbl, itbl;
  // Quantity Band is optional: empty, spaces and placeholders such as null / n/a / - all mean 'no band'
  var isBlankBand = function (v) { return /^(|null|none|nil|n\/a|na|-+|—+)$/i.test(String(v == null ? '' : v).replace(/[\s\u00a0]+/g, ' ').trim()); };
  var IMPORT_STATUSES = ['New', 'Contacted', 'Qualified', 'Not Relevant'];   // Converted only ever comes from Convert to Hotel
  var root = U.qs('#page');
  var srcOpts = function () { return L.sources.filter(function (s) { return s.active !== false; }).map(function (s) { return { value: s.id, label: s.name }; }); };
  var userOpts = function () { return L.users.filter(function (u) { return u.active !== false && (u.role === 'sales' || u.role === 'admin'); }).map(function (u) { return { value: u.id, label: u.name }; }); };

  UI.actions([
    { label: '⬆ Import CSV / Excel', perm: 'leads.import', onClick: function () { importWizard(); } },
    { label: '+ Add Customer', cls: 'btn-primary', perm: 'leads.create', href: U.url('customer-form.php') }
  ]);
  var allRows = [], activeStat = null, everyone = [];
  var TABS = ['list', 'followups', 'calendar', 'history', 'imports'], startTab = TABS.indexOf(U.param('tab')) >= 0 ? U.param('tab') : 'list';
  function mountCalls() { return CallMgr.mount({ follow: U.qs('#fuWrap'), cal: U.qs('#cal'), hist: U.qs('#callTable') }, function () { refresh(); }); }
  function onTab(k) {
    UI.showPanel(root, k);
    if (k === 'imports') renderImports();
    if (k === 'followups' || k === 'calendar' || k === 'history') mountCalls();
  }
  var dueN = (await CallMgr.rel(await DB.list('followUps', function (x) { return x.status === 'Open' && x.dueDate <= U.today(); }))).length;
  UI.tabs(U.qs('#leadTabs'), [{ key: 'list', label: 'All customers' }, { key: 'followups', label: 'Follow-ups', count: dueN }, { key: 'calendar', label: 'Calendar' }, { key: 'history', label: 'Call history' }, { key: 'imports', label: 'Import history' }], startTab, onTab);

  /** Customers a person may see: admins all, everyone else only the customers they own (account owner). Each row carries its next open follow-up, last call and call status.
   *  A won customer (converted to a hotel) is looked up under its hotel, because the calls continue there. */
  async function loadAll() {
    var rows = Auth.scope(await DB.list('leads'), 'ownerId', cfg, true), next = {}, last = {};
    (await DB.list('followUps', function (x) { return x.status === 'Open'; })).forEach(function (x) { var k = Svc.custKey(x); if (!next[k] || x.dueDate < next[k].dueDate) next[k] = x; });
    (await DB.list('calls')).sort(U.by('callAt', 'desc')).forEach(function (c) { var k = Svc.custKey(c); if (!last[k]) last[k] = c; });
    rows.forEach(function (r) {
      r.key = r.status === 'Converted' && r.companyId ? r.companyId : r.id;
      r.nextFu = next[r.key] || next[r.id] || null; r.lastCall = last[r.key] || last[r.id] || null;
      r.callStatus = (r.lastCall && r.lastCall.pipeline) || r.pipeline || '';
      r.hotel = r.companyId ? L.companyMap[r.companyId] : null;
    });
    return rows.sort(U.by('createdAt', 'desc'));
  }
  async function load() { everyone = await loadAll(); return everyone.filter(function (r) { return r.status !== 'Converted'; }); }   // a converted customer leaves this list; it continues as a hotel

  /* ── Cards: click one to filter the list ── */
  function statDefs() {
    var t = U.today(), tm = U.addDays(t, 1), weekEnd = U.addDays(t, 6 - ((new Date().getDay() + 6) % 7)), month = t.slice(0, 7);
    var due = function (fn) { return function (r) { return !!r.nextFu && fn(r.nextFu.dueDate); }; };
    return [
      ['today', "Today's follow-up", due(function (d) { return d === t; }), '📅', 'fresh'], ['tomorrow', 'Tomorrow', due(function (d) { return d === tm; }), '📆', ''],
      ['week', 'This week', due(function (d) { return d >= t && d <= weekEnd; }), '🗓', ''], ['due', 'Overdue', due(function (d) { return d < t; }), '⏰', 'hot'],
      ['total', 'Total customers', function () { return true; }, '👥', ''], ['month', 'New this month', function (r) { return String(r.createdAt || '').slice(0, 7) === month; }, '📈', ''],
      ['current', 'Current', function (r) { return r.callStatus === 'Current'; }, '🔥', ''], ['future', 'Future', function (r) { return r.callStatus === 'Future'; }, '🌱', ''],
      ['quote', 'Quotation', function (r) { return r.callStatus === 'Quotation Status'; }, '🧾', ''], ['nocall', 'No call yet', function (r) { return !r.callStatus; }, '📞', '']
    ];
  }
  function renderStats() {
    var defs = statDefs();
    U.qs('#leadStats').innerHTML = '<div class="lead-stats">' + defs.map(function (d) {
      return '<button type="button" class="stat-card ' + d[4] + (activeStat === d[0] ? ' on' : '') + '" data-stat="' + d[0] + '"><span class="sc-ico">' + d[3] + '</span><span class="sc-body"><span class="sc-l">' + d[1] + '</span><span class="sc-v">' + allRows.filter(d[2]).length + '</span></span></button>';
    }).join('') + '</div>' + (activeStat ? '<p class="muted" style="font-size:12px;margin:-4px 0 10px">Showing: <strong>' + U.esc((defs.find(function (d) { return d[0] === activeStat; }) || [])[1] || '') + '</strong> · <a href="#" data-stat="">Show all</a></p>' : '');
  }
  function applyStat() { var d = statDefs().find(function (x) { return x[0] === activeStat; }); return d ? allRows.filter(d[2]) : allRows; }
  U.qs('#leadStats').addEventListener('click', function (e) {
    var b = e.target.closest('[data-stat]'); if (!b) return; e.preventDefault();
    activeStat = b.dataset.stat && b.dataset.stat !== activeStat ? b.dataset.stat : null;
    renderStats(); tbl.setRows(applyStat());
  });

  tbl = UI.table(U.qs('#leadTable'), {
    id: 'leads', rows: (allRows = await load()), selectable: Auth.can('leads.edit') || Auth.can('leads.delete'),
    searchPlaceholder: 'Search company, contact, phone, email, city…', exportName: 'ista_leads', exportPerm: 'leads.export',
    searchText: function (r) { return [r.leadNo, r.companyName, r.contactName, r.email, r.city, r.state, (r.phones || []).map(function (p) { return p.number; }).join(' '), r.sourceDetails].join(' '); },
    dateKey: 'createdAt', dateLabel: 'Created',
    filters: [
      { key: 'status', label: 'Status', options: Svc.LEAD_STATUSES.filter(function (x) { return x !== 'Converted'; }) },
      { key: 'companyType', label: 'Type', options: Svc.COMPANY_TYPES },
      { key: 'sourceId', label: 'Source', options: srcOpts },
      { key: 'ownerId', label: 'Assigned To', options: function () { return [{ value: '__none', label: 'Unassigned' }].concat(userOpts()); }, test: function (r, v) { return v === '__none' ? !r.ownerId : r.ownerId === v; } }
    ],
    columns: [
      { key: 'leadNo', label: 'Customer', render: function (r) { return '<span class="code">' + U.esc(r.leadNo) + '</span><span class="sub">' + U.fmtDate(r.createdAt) + '</span>'; } },
      { key: 'companyName', label: 'Company', render: function (r) { return '<strong>' + U.esc(r.companyName) + '</strong><span class="sub">' + U.esc(r.companyType || '') + (r.city ? ' · ' + U.esc(r.city) : '') + '</span>'; } },
      { key: 'contactName', label: 'Contact', render: function (r) { var p = (r.phones || [])[0]; return U.esc(r.contactName || '—') + '<span class="sub">' + (p ? U.esc(p.number) : '') + ((r.phones || []).length > 1 ? ' +' + (r.phones.length - 1) : '') + '</span>'; }, csv: function (r) { return r.contactName; } },
      { key: 'phone', label: 'Phones', sort: false, csv: function (r) { return (r.phones || []).map(function (p) { return p.number; }).join(' / '); }, render: function () { return ''; }, cls: 'd-none' },
      { key: 'email', label: 'Email', cls: 'd-none', csv: function (r) { return r.email; } },
      { key: 'sourceId', label: 'Source', sort: function (r) { return (L.sourceMap[r.sourceId] || {}).name; }, render: function (r) { return U.esc((L.sourceMap[r.sourceId] || {}).name || '—') + '<span class="sub">' + U.esc(r.sourceDetails || '') + '</span>'; }, csv: function (r) { return (L.sourceMap[r.sourceId] || {}).name; } },
      { key: 'ownerId', label: 'Assigned To', sort: function (r) { return (L.userMap[r.ownerId] || {}).name; }, render: function (r) { return UI.userName(L, r.ownerId); }, csv: function (r) { return (L.userMap[r.ownerId] || {}).name; } },
      { key: 'callStatus', label: 'Call status', sort: function (r) { return r.callStatus; }, csv: function (r) { return r.callStatus; }, render: function (r) { return r.callStatus ? UI.badge(r.callStatus) : '<span class="muted">No call yet</span>'; } },
      { key: 'lastCall', label: 'Last call', sort: function (r) { return r.lastCall ? r.lastCall.callAt : ''; }, csv: function (r) { return r.lastCall ? r.lastCall.callAt : ''; }, render: function (r) { return r.lastCall ? U.fmtDate(r.lastCall.callAt) + '<span class="sub">' + U.esc(r.lastCall.outcome || '') + '</span>' : '<span class="muted">—</span>'; } },
      { key: 'nextFu', label: 'Next follow-up', sort: function (r) { return r.nextFu ? r.nextFu.dueDate : '9999'; }, csv: function (r) { return r.nextFu ? r.nextFu.dueDate : ''; },
        render: function (r) { if (!r.nextFu) return '<span class="muted">—</span>'; var late = r.nextFu.dueDate < U.today(), today = r.nextFu.dueDate === U.today(); return '<span class="' + (late ? 'delay-flag' : today ? 'tag' : '') + '" style="font-weight:600">' + U.fmtDate(r.nextFu.dueDate) + '</span><span class="sub">' + (today ? "Today's follow-up" : U.relDay(r.nextFu.dueDate)) + '</span>'; } },
      { key: 'status', label: 'Status', noClick: true, render: function (r) { var co = r.companyId && L.companyMap[r.companyId]; var sel = Auth.can('leads.edit') ? '<select class="input" style="padding:3px 6px;font-size:12px;min-width:110px" data-status="' + r.id + '">' + Svc.LEAD_STATUSES.filter(function (x) { return x !== 'Converted'; }).map(function (x) { return '<option' + (x === r.status ? ' selected' : '') + '>' + x + '</option>'; }).join('') + '</select>' : UI.badge(r.status); return sel + (r.companyId && r.status !== 'Converted' ? ' ' + UI.badge('Hotel Linked') : '') + (co ? '<span class="sub">Hotel: <a href="' + U.url('company.php', { id: r.companyId }) + '">' + U.esc(co.name) + '</a></span>' : (r.status === 'Not Relevant' ? '' : '<span class="sub">Hotel: not converted yet</span>')); }, csv: function (r) { return r.status + (r.companyId ? ' → ' + ((L.companyMap[r.companyId] || {}).name || '') : ''); } },
      { key: '', label: '', sort: false, noClick: true, cls: 'actions', csv: false, render: function (r) {
        return (r.status === 'Converted' && r.companyId ? '<a class="btn-secondary btn-xs" href="' + U.url('company.php', { id: r.companyId }) + '">View Hotel</a> ' : '') +
          (r.status === 'Qualified' && Auth.can('leads.edit') ? '<button class="btn-primary btn-xs" data-conv="' + r.id + '">Convert to Hotel</button> ' : '') +
          (Auth.can('calls.create') ? '<button class="btn-secondary btn-xs" data-log="' + r.id + '" title="Log a call">📞 Log call</button> ' : '') + '<button class="btn-secondary btn-xs" data-hist="' + r.key + '" title="Call history, notes and follow-ups">🕘 History</button> ' +
          (Auth.can('leads.edit') ? '<button class="icon-btn" data-edit="' + r.id + '" title="Edit" aria-label="Edit">✎</button> ' : '') +
          (Auth.can('leads.delete') ? '<button class="icon-btn" data-del="' + r.id + '" title="Delete" aria-label="Delete">🗑</button>' : '');
      } }
    ],
    onRow: function (r) { U.go('customer-form.php', { id: r.id }); },
    bulkActions: [
      { label: 'Assign owner…', perm: 'records.all', run: bulkAssign },
      { label: 'Change status…', perm: 'leads.edit', run: bulkStatus },
      { label: 'Delete', danger: true, perm: 'leads.delete', run: bulkDelete }
    ],
    empty: UI.empty('📥', 'No customers yet', 'Add a customer manually or import a CSV / Excel file from scraping, social media or exhibitions.', Auth.can('leads.create') ? '<button class="btn-primary" onclick="document.querySelector(\'#pageActions .btn-primary\').click()">+ Add Customer</button>' : '')
  });
  async function refresh() { L = await UI.lookups(); allRows = await load(); renderStats(); tbl.setRows(applyStat()); }
  renderStats();

  U.qs('#leadTable').addEventListener('change', async function (e) {
    var b = e.target.closest('[data-status]'); if (!b) return;
    await DB.update('leads', b.dataset.status, { status: b.value }); await Svc.log('lead', b.dataset.status, 'status', 'Status → ' + b.value);
    UI.toast('Status changed to ' + b.value + (b.value === 'Qualified' ? ' — you can now Convert to Hotel' : ''), 'ok'); refresh();
  });
  U.qs('#leadTable').addEventListener('click', async function (e) {
    var b;
    if ((b = e.target.closest('[data-hist]'))) CallHist.open(b.dataset.hist);
    if ((b = e.target.closest('[data-log]'))) CallMgr.logCall({ leadId: b.dataset.log });
    if ((b = e.target.closest('[data-edit]'))) U.go('customer-form.php', { id: b.dataset.edit });
    if ((b = e.target.closest('[data-conv]'))) Leadflow.convertToHotel(b.dataset.conv, function (co) { U.go('company.php', { id: co.id }); });   // confirm → duplicate check → hotel; the customer is marked Converted
    if ((b = e.target.closest('[data-del]'))) {
      var l = await DB.get('leads', b.dataset.del);
      var blockWhy = await Svc.leadDeleteBlock(l.id); if (blockWhy) return UI.toast(blockWhy, 'warn', 9000);
      if (await UI.confirm('Delete customer ' + l.leadNo + ' (' + l.companyName + ')?' + (l.companyId ? '\nThe linked company is not affected.' : ''), { danger: true, ok: 'Delete' })) {
        await DB.remove('leads', l.id); await Svc.log('lead', l.id, 'delete', 'Deleted customer ' + l.leadNo + ' ' + l.companyName); UI.toast('Customer deleted', 'ok'); refresh();
      }
    }
  });

  /* ── Bulk ────────────────────────────────────────────────────────── */
  async function bulkAssign(ids) {
    var m = UI.modal({ title: 'Assign ' + ids.length + ' customer(s)', size: 'sm', body: UI.field({ k: 'ownerId', label: 'Assigned To', type: 'select', options: userOpts(), placeholder: 'Unassigned' }),
      actions: [{ label: 'Cancel' }, { label: 'Assign', cls: 'btn-primary', onClick: async function (mm) {
        var v = UI.read(mm.body).ownerId || null;
        for (var i = 0; i < ids.length; i++) await DB.update('leads', ids[i], { ownerId: v });
        await Svc.log('lead', '', 'bulk', 'Assigned ' + ids.length + ' customers to ' + (v ? L.userMap[v].name : 'nobody'));
        UI.toast(ids.length + ' customers assigned', 'ok'); refresh();
      } }] });
    return m;
  }
  async function bulkStatus(ids) {
    UI.modal({ title: 'Change status of ' + ids.length + ' customer(s)', size: 'sm', body: UI.field({ k: 'status', label: 'Status', type: 'select', options: Svc.LEAD_STATUSES.filter(function (s) { return s !== 'Converted'; }), placeholder: null }),
      actions: [{ label: 'Cancel' }, { label: 'Update', cls: 'btn-primary', onClick: async function (mm) {
        var v = UI.read(mm.body).status, n = 0;
        for (var i = 0; i < ids.length; i++) { var l = await DB.get('leads', ids[i]); if (l.status !== 'Converted') { await DB.update('leads', ids[i], { status: v }); n++; } }
        UI.toast(n + ' updated' + (n < ids.length ? ' (converted customers skipped)' : ''), 'ok'); refresh();
      } }] });
  }
  async function bulkDelete(ids) {
    for (var j = 0; j < ids.length; j++) { var why = await Svc.leadDeleteBlock(ids[j]); if (why) { UI.toast(why, 'warn', 9000); return false; } }   // nothing is deleted if any lead still has enquiries and no company
    if (!await UI.confirm('Delete ' + ids.length + ' customer(s)? Linked companies are not affected.', { danger: true, ok: 'Delete' })) return false;
    for (var i = 0; i < ids.length; i++) await DB.remove('leads', ids[i]);
    await Svc.log('lead', '', 'bulk-delete', 'Deleted ' + ids.length + ' leads');
    UI.toast(ids.length + ' customers deleted', 'ok'); refresh();
  }

  /* ── Import wizard: upload → map → preview/validate → import ───────
   *  Two file layouts are understood by the same wizard:
   *   · the previous layout (Company name, Type, Contact person … Account owner) — loose matching, exactly as before;
   *   · the Customer import template / ERP Lead Import specification (lead_source, lead_date, lead_name, mobile, city, state, product_interest,
   *     business_type, quantity_band, assigned_to, lead_status, remarks, quote_value) — strict checks against the configured lists. */
  var FIELDS = [
    { k: 'contactName', label: 'Customer name', strictReq: true, syn: ['customer name', 'lead_name', 'lead name', 'contact person', 'contact name', 'contact', 'person', 'name'] },
    { k: 'companyName', label: 'Hotel name', req: true, syn: ['hotel name', 'hotel_name', 'company name', 'company', 'hotel', 'hospital', 'organisation', 'organization', 'name of company', 'institution'] },
    { k: 'companyType', label: 'Business type (Hospital/Hotel/Institutional/Other)', syn: ['type', 'business type', 'business_type', 'category', 'company type', 'segment'] },
    { k: 'designation', label: 'Designation', syn: ['designation', 'title', 'role', 'position'] },
    { k: 'phone1', label: 'Mobile number / Phone 1', strictReq: true, syn: ['phone', 'mobile', 'mobile number', 'phone 1', 'phone1', 'contact number', 'number'] },
    { k: 'phone2', label: 'Phone 2', syn: ['phone 2', 'phone2', 'alternate', 'landline', 'office phone', 'whatsapp'] },
    { k: 'email', label: 'Email', syn: ['email', 'e-mail', 'mail', 'email id'] },
    { k: 'city', label: 'City', syn: ['city', 'town', 'location', 'district'] },
    { k: 'state', label: 'State', syn: ['state', 'region'] },
    { k: 'source', label: 'Customer source', strictReq: true, syn: ['source', 'customer source', 'lead_source', 'lead source', 'channel'] },
    { k: 'sourceDetails', label: 'Source details', syn: ['source details', 'campaign', 'details', 'reference'] },
    { k: 'notes', label: 'Remarks / Notes', syn: ['notes', 'remarks', 'comments', 'address'] },
    { k: 'owner', label: 'Assigned To', syn: ['account owner', 'owner', 'assigned to', 'assigned_to', 'assignee', 'sales person', 'salesperson', 'sales rep', 'relationship manager'] },
    { k: 'leadDate', label: 'Customer date & time', strictReq: true, syn: ['customer date & time', 'customer date and time', 'lead_date', 'lead date', 'date & time', 'date and time', 'enquiry date'] },
    { k: 'productInterest', label: 'Product interest', syn: ['product interest', 'product_interest', 'products interested', 'product'] },
    { k: 'quantityBand', label: 'Quantity band', syn: ['quantity band', 'quantity_band', 'qty band', 'quantity'] },
    { k: 'leadStatus', label: 'Customer status', syn: ['customer status', 'lead_status', 'lead status', 'status'] },
    { k: 'quoteValue', label: 'Quote value (INR ₹)', syn: ['quote value (inr ₹)', 'quote value (inr)', 'quote value', 'quote_value', 'quote'] }
  ];
  // headings that only exist in the new template / specification → the file is checked strictly
  var STRICT_HEADERS = ['customer name', 'lead_name', 'customer date & time', 'lead_date', 'lead_source', 'mobile number', 'customer status', 'lead_status', 'quantity band', 'quantity_band', 'product interest', 'product_interest', 'quote value (inr ₹)', 'quote_value', 'business_type', 'assigned_to'];
  var SAMPLE_NAME = /^sample\b.*delete this row/i;
  function p2(n) { return n < 10 ? '0' + n : '' + n; }
  function isoLocal(d) { return d.getFullYear() + '-' + p2(d.getMonth() + 1) + '-' + p2(d.getDate()) + 'T' + p2(d.getHours()) + ':' + p2(d.getMinutes()); }
  /** Customer date & time from an Excel serial number or text (dd-mm-yyyy hh:mm, dd/mm/yyyy, yyyy-mm-dd hh:mm …). Returns {date, noTime} or null. */
  function parseWhen(v) {
    v = String(v == null ? '' : v).trim(); if (!v) return null;
    var y, mo, d, H = 0, M = 0, S = 0, noTime = false, m;
    if (/^\d+(\.\d+)?$/.test(v)) {
      var n = parseFloat(v); if (n < 20000 || n > 80000) return null;
      var u = new Date(Math.round((n - 25569) * 1440) * 60000); y = u.getUTCFullYear(); mo = u.getUTCMonth() + 1; d = u.getUTCDate(); H = u.getUTCHours(); M = u.getUTCMinutes(); noTime = n === Math.floor(n);
    } else if ((m = /^(\d{4})-(\d{1,2})-(\d{1,2})(?:[ T]+(\d{1,2}):(\d{2})(?::(\d{2}))?)?$/.exec(v))) {
      y = +m[1]; mo = +m[2]; d = +m[3]; if (m[4] != null) { H = +m[4]; M = +m[5]; S = +(m[6] || 0); } else noTime = true;
    } else if ((m = /^(\d{1,2})[-\/.](\d{1,2})[-\/.](\d{4})(?:[ T,]+(\d{1,2}):(\d{2})(?::(\d{2}))?\s*([ap]m)?)?$/i.exec(v))) {
      d = +m[1]; mo = +m[2]; y = +m[3]; if (m[4] != null) { H = +m[4]; M = +m[5]; S = +(m[6] || 0); if (m[7]) { var pm = /p/i.test(m[7]); if (H < 1 || H > 12) return null; H = (H % 12) + (pm ? 12 : 0); } } else noTime = true;
    } else return null;
    var dt = new Date(y, mo - 1, d, H, M, S);
    if (dt.getFullYear() !== y || dt.getMonth() !== mo - 1 || dt.getDate() !== d || H > 23 || M > 59 || y < 2000) return null;
    return { date: dt, noTime: noTime };
  }
  /** The Customer-import template (real Excel dropdowns), filled from the live lists. */
  async function downloadTemplate() {
    try {
      var lk = await UI.lookups(), cfg = await DB.settings();
      var users = lk.users.filter(function (u) { return u.active !== false; }), cnt = {};
      users.forEach(function (u) { var k = u.name.toLowerCase(); cnt[k] = (cnt[k] || 0) + 1; });
      var bands = (cfg.quantityBands || []).slice();
      await U.loadScript(U.url('assets/js/core/xlsxtemplate.js', { v: '16' }));   // browsers keep scripts for 30 days: change v when the template changes
      var bytes = XlsxTemplate.build({ sources: lk.sources.filter(function (s) { return s.active !== false; }).map(function (s) { return s.name; }), types: Svc.COMPANY_TYPES.slice(), bands: bands,
        users: users.map(function (u) { return cnt[u.name.toLowerCase()] > 1 ? u.name + ' (' + u.username + ')' : u.name; }), statuses: IMPORT_STATUSES.slice() });
      U.download('ista_customer_import_template.xlsx', new Blob([bytes], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }));
      UI.toast('Customer import template downloaded', 'ok');
    } catch (ex) { UI.fail(ex); }
  }
  function importWizard() {
    var st = { step: 1, name: '', headers: [], rows: [], map: {}, preview: [], strict: false, defSource: '', fbDate: isoLocal(new Date()), defOwner: Auth.can('records.all') ? '' : (Auth.user() ? Auth.user().id : '') };   // a salesperson's own imports are theirs by default
    var bandList = [];
    DB.settings().then(function (c) { bandList = (c.quantityBands || []).slice(); });
    var m = UI.modal({ title: 'Import customers', size: 'xl', sub: 'CSV or Excel (.xlsx) · max 2,000 rows per file', body: '<div id="wiz"></div>', actions: [
      { label: 'Cancel' },
      { label: '← Back', onClick: function () { st.step = Math.max(1, st.step - 1); draw(); return false; } },
      { label: 'Next →', cls: 'btn-primary', onClick: function () { return next(); } }
    ] });
    var W = m.el.querySelector('#wiz');
    function steps() { return '<div class="wiz-steps">' + ['1 · Upload', '2 · Map columns', '3 · Review & validate', '4 · Done'].map(function (s, i) { return '<span class="' + (st.step === i + 1 ? 'on' : '') + '">' + s + '</span>'; }).join('') + '</div>'; }
    function counts() {
      var inv = st.preview.filter(function (r) { return r.errors.length; }).length, dup = st.preview.filter(function (r) { return !r.errors.length && r.dups.length; }).length;
      return { total: st.preview.length, invalid: inv, dup: dup, valid: st.preview.length - inv - dup };
    }
    function bandUsed() { var ix = st.map.quantityBand; return ix !== undefined && ix !== '' && st.rows.some(function (r) { return !isBlankBand(r[+ix]); }); }
    function bandWarn() { return !bandList.length && bandUsed() ? '<div class="alert-strip warn" style="margin:0 0 10px"><span class="as-ico">!</span><div class="as-body"><strong>Quantity Band values are not configured.</strong> Add them in Settings → Quantity bands before using this column. Rows that fill in a Quantity Band will be rejected until then.</div></div>' : ''; }
    function draw() {
      m.btn(1).hidden = st.step === 1 || st.step === 4; m.btn(2).hidden = st.step === 4;
      m.btn(2).textContent = st.step === 3 ? 'Import ' + st.preview.filter(function (r) { return r.action === 'import'; }).length + ' rows' : 'Next →';
      m.btn(0).textContent = st.step === 4 ? 'Close' : 'Cancel';
      var h = steps();
      if (st.step === 1) {
        h += '<div class="card" style="text-align:center;padding:30px;"><div style="font-size:30px;">📄</div><p style="margin:6px 0 14px;">Choose a <strong>.csv</strong> or <strong>.xlsx</strong> file. The first row must contain column headings.</p>' +
          '<label class="btn-primary" style="cursor:pointer;">Choose file<input type="file" id="impFile" accept=".csv,.xlsx,.xls" hidden></label>' +
          '<p class="muted" style="font-size:12px;margin-top:12px;">' + (st.name ? 'Loaded: <strong>' + U.esc(st.name) + '</strong> · ' + st.rows.length + ' rows' : 'No file chosen') + '</p>' +
          '<button type="button" class="btn-secondary" id="impXlsx">⬇ Download Excel template</button></div>';
      } else if (st.step === 2) {
        h += bandWarn() + '<div class="alert-strip ' + (st.strict ? 'ok' : 'info') + '" style="margin:0 0 10px"><span class="as-ico">' + (st.strict ? '✓' : 'i') + '</span><div class="as-body">' + (st.strict ? '<strong>Customer import template detected.</strong> Customer name, mobile number (exactly 10 digits), hotel name, customer source and date & time are required; list values must match the configured lists.' : '<strong>Previous file format.</strong> Only Hotel name is required. Dates, product interest, quantity band, status and quote value are optional.') + '</div></div>' +
          '<p class="muted" style="font-size:12.5px;margin-top:0;">We matched columns by their headings. Adjust anything that looks wrong.</p><div class="fgrid">' +
          '<div class="c6">' + FIELDS.map(function (f) {
            return '<div class="map-row"><span>' + f.label + (f.req || (st.strict && f.strictReq) ? ' <span class="req">*</span>' : '') + '</span><span class="muted">←</span><select data-map="' + f.k + '">' + UI.opts(st.headers.map(function (hh, i) { return { value: i, label: hh || '(column ' + (i + 1) + ')' }; }), st.map[f.k], '— not in file —') + '</select></div>';
          }).join('') + '</div><div class="c6"><div class="card"><h3 style="font-size:13px;margin:0 0 10px;">Defaults for rows without a value</h3>' +
          UI.field({ k: 'defSource', label: 'Customer source', type: 'select', options: srcOpts(), value: st.defSource }) + '<div style="height:10px"></div>' +
          UI.field({ k: 'fbDate', label: 'Use this date and time for rows without a date', type: 'datetime-local', value: st.fbDate, attrs: 'max="' + isoLocal(new Date()) + '"', help: 'A date and time in the file always wins. This is only used for rows that have none (for example older files).' }) + '<div style="height:10px"></div>' +
          UI.field({ k: 'defOwner', label: 'Assigned To (when the file has none)', type: 'select', options: userOpts(), value: st.defOwner, placeholder: 'Unassigned', help: 'Rows whose Assigned To column matches a user (by name, username or email) go to that user.' }) + '</div></div></div>';
      } else if (st.step === 3) {
        var c = counts();
        h += bandWarn() + '<div class="alert-strip ' + (c.invalid ? 'warn' : 'ok') + '"><span class="as-ico">' + (c.invalid ? '!' : '✓') + '</span><div class="as-body"><strong>Total rows: ' + c.total + '</strong> · Valid rows: ' + c.valid + ' · Duplicate rows: ' + c.dup + ' · Invalid rows: ' + c.invalid + '. Only valid rows are imported; duplicate mobile numbers are never imported.' + (st.sampleIgnored ? ' <span class="muted">The template sample row was ignored.</span>' : '') + '</div>' +
          (c.invalid || c.dup ? '<button type="button" class="btn-secondary btn-sm" id="impErrs">⬇ Error report</button>' : '') + '</div>' +
          '<div class="table-wrap" style="max-height:52vh;overflow:auto;"><table class="data-table"><thead><tr><th>Row</th><th>Import</th><th>Hotel</th><th>Customer name</th><th>Mobile / phones</th><th>Email</th><th>City</th><th>Source</th><th>Date &amp; time</th><th>Status</th><th>Issues</th></tr></thead><tbody>' +
          st.preview.map(function (r, i) {
            var x = [r.d.productInterest, r.d.quantityBand, r.d.quoteValue != null ? '₹' + r.d.quoteValue : ''].filter(Boolean).join(' · ');
            return '<tr class="' + (r.errors.length ? 'row-err' : r.dups.length ? 'row-dup' : '') + '"><td class="mono">' + r.line + '</td><td><input type="checkbox" data-imp="' + i + '"' + (r.action === 'import' ? ' checked' : '') + (r.errors.length || r.blockDup ? ' disabled' : '') + '></td><td><strong>' + U.esc(r.d.companyName) + '</strong><span class="sub">' + U.esc(r.d.companyType) + (x ? ' · ' + U.esc(x) : '') + '</span></td><td>' + U.esc(r.d.contactName) + '</td><td class="mono" style="font-size:11.5px">' + r.d.phones.map(function (p) { return U.esc(p.number); }).join('<br>') + '</td><td>' + U.esc(r.d.email) + '</td><td>' + U.esc(r.d.city) + '</td><td>' + U.esc((L.sourceMap[r.d.sourceId] || {}).name || '—') + '</td><td style="font-size:12px;white-space:nowrap">' + (r.d.leadDate ? U.esc(U.fmtDT(r.d.leadDate)) + (r.fallback ? '<span class="sub">fallback</span>' : '') : '—') + '</td><td>' + U.esc(r.d.status || 'New') + '</td><td style="font-size:11.5px">' +
              r.errors.map(function (e) { return '<div style="color:var(--danger)">✕ ' + U.esc(e) + '</div>'; }).join('') + r.dups.map(function (e) { return '<div style="color:var(--warning)">⚠ ' + U.esc(e) + '</div>'; }).join('') + (r.notes || []).map(function (e) { return '<div class="muted">ℹ ' + U.esc(e) + '</div>'; }).join('') + '</td></tr>';
          }).join('') + '</tbody></table></div>';
      } else {
        h += '<div class="empty-state"><div class="es-ico">✅</div><strong>' + st.result.imported + ' customers imported</strong><p>' + st.result.skipped + ' not imported · ' + st.result.errors + ' invalid · ' + st.result.duplicates + ' duplicates. The import is recorded in Import history.</p>' + (st.result.late ? '<p>' + st.result.late + ' row(s) were not saved because the mobile number already exists (added after the review).</p>' : '') + '</div>';
      }
      W.innerHTML = h;
    }
    W.addEventListener('change', async function (e) {
      if (e.target.id === 'impFile') {
        var f = e.target.files[0]; if (!f) return;
        try { await readFile(f); st.name = f.name; UI.toast(st.rows.length + ' rows read from ' + f.name, 'ok'); draw(); } catch (ex) { UI.fail(ex); }
      }
      if (e.target.dataset.map) { st.map[e.target.dataset.map] = e.target.value; }
      if (e.target.dataset.k === 'defSource') st.defSource = e.target.value;
      if (e.target.dataset.k === 'defOwner') st.defOwner = e.target.value;
      if (e.target.dataset.k === 'fbDate') st.fbDate = e.target.value;
      if (e.target.dataset.imp != null) { st.preview[+e.target.dataset.imp].action = e.target.checked ? 'import' : 'skip'; draw(); }
    });
    W.addEventListener('click', function (e) {
      if (e.target.id === 'impXlsx') downloadTemplate();
      if (e.target.id === 'impErrs') U.download('ista_import_errors.csv', U.toCSV(st.preview.filter(function (r) { return r.errors.length || r.dups.length; }), [{ label: 'Row', key: 'line' }, { label: 'Result', value: function (r) { return r.errors.length ? 'Invalid' : 'Duplicate'; } }, { label: 'Customer name', value: function (r) { return r.d.contactName; } }, { label: 'Hotel name', value: function (r) { return r.d.companyName; } }, { label: 'Mobile', value: function (r) { return (r.d.phones[0] || {}).number || ''; } }, { label: 'Reason', value: function (r) { return r.errors.concat(r.dups).join('; '); } }]), 'text/csv');
    });
    async function readFile(f) {
      if (f.size > 5 * 1024 * 1024) throw new Error('File is larger than 5 MB.');
      var rows;
      if (/\.xlsx?$/i.test(f.name)) {
        await U.needXLSX();
        var buf = await f.arrayBuffer(), wb = XLSX.read(buf, { type: 'array' });
        rows = XLSX.utils.sheet_to_json(wb.Sheets.Customers || wb.Sheets[wb.SheetNames[0]], { header: 1, raw: true, defval: '' });   // raw: Excel dates arrive as serial numbers and are converted here, independent of the PC's regional format
      } else if (/\.csv$/i.test(f.name)) rows = U.parseCSV(await f.text());
      else throw new Error('Unsupported file. Use .csv or .xlsx');
      rows = rows.filter(function (r) { return r.some(function (c) { return String(c).trim(); }); });
      if (rows.length < 2) throw new Error('The file has no data rows under the header.');
      if (rows.length > 2001) throw new Error('Maximum 2,000 rows per import. Split the file.');
      st.headers = rows[0].map(function (x) { return String(x).trim(); }); st.rows = rows.slice(1); st.map = {};
      var lower = st.headers.map(function (x) { return x.toLowerCase(); }), used = {};
      st.strict = lower.some(function (x) { return STRICT_HEADERS.indexOf(x) >= 0; });
      var take = function (fd, test) { if (st.map[fd.k] !== undefined) return; var idx = lower.findIndex(function (hh, i) { return !used[i] && test(hh, fd); }); if (idx >= 0) { st.map[fd.k] = String(idx); used[idx] = 1; } };
      // exact headings first for every field, so a looser match never takes a column that belongs to another field
      FIELDS.forEach(function (fd) { take(fd, function (hh) { return fd.syn.indexOf(hh) >= 0; }); });
      FIELDS.forEach(function (fd) { take(fd, function (hh) { return fd.syn.some(function (s) { return s.length > 3 && hh.indexOf(s) >= 0; }); }); });
    }
    async function buildPreview() {
      var strict = st.strict, bands = bandList;
      var srcByName = {}; L.sources.filter(function (s) { return s.active !== false; }).forEach(function (s) { srcByName[s.name.toLowerCase()] = s.id; });
      if (srcByName['trade india'] && !srcByName.tradeindia) srcByName.tradeindia = srcByName['trade india'];   // files and portal exports often write it as one word
      // old files only: common spellings in scraped / exported files -> the source names in Settings > Customer sources
      var SRC_ALIAS = { 'data scrap': 'data scraping', 'scrap': 'data scraping', 'scraped': 'data scraping', 'scraping': 'data scraping', 'web scraping': 'data scraping', 'data scrape': 'data scraping', 'scraper': 'data scraping',
        'social': 'social media', 'facebook': 'social media', 'instagram': 'social media', 'linkedin': 'social media', 'twitter': 'social media', 'whatsapp': 'social media',
        'web': 'website', 'site': 'website', 'web site': 'website', 'expo': 'exhibition', 'trade show': 'exhibition', 'tradeshow': 'exhibition', 'referred': 'referral', 'reference': 'referral', 'manual': 'manual entry' };
      var low = function (k) { return String(k || '').trim().toLowerCase().replace(/\s+/g, ' '); };
      var resolveSource = function (raw) { var k = low(raw); return srcByName[k] || (strict ? '' : srcByName[SRC_ALIAS[k]]) || ''; };
      var userKey = {};   // Assigned to / Account owner: matched by full name, "Name (username)", username or email
      L.users.filter(function (u) { return u.active !== false; }).forEach(function (u) { [u.name, u.username, u.email, u.name + ' (' + u.username + ')'].forEach(function (x) { if (x) userKey[low(x)] = u.id; }); });
      var seenPhone = {}, now = Date.now();
      var norm = function (x) { return String(x == null ? '' : x).trim(); };
      var col = function (row, k) { return st.map[k] !== undefined && st.map[k] !== '' ? norm(row[+st.map[k]]) : ''; };
      var typeByLow = {}; Svc.COMPANY_TYPES.forEach(function (t) { typeByLow[t.toLowerCase()] = t; });
      var statusByLow = {}; IMPORT_STATUSES.forEach(function (t) { statusByLow[t.toLowerCase()] = t; });
      var bandByLow = {}; bands.forEach(function (t) { bandByLow[t.toLowerCase()] = t; });
      var out = [], ignored = 0;
      st.rows.forEach(function (row, i) {
        var line = i + 2, errors = [], dups = [], notes = [], blockDup = false;
        var nm = col(row, 'companyName'), person = col(row, 'contactName'), rawMob = col(row, 'phone1');
        if (SAMPLE_NAME.test(person) || SAMPLE_NAME.test(nm) || (strict && /^0{10}$/.test(rawMob) && /^sample/i.test(person || nm))) { ignored++; return; }   // the template's sample row is never imported
        var type;
        var rawType = col(row, 'companyType');
        if (strict) {
          type = typeByLow[low(rawType)];
          if (rawType && !type) { errors.push('Business type "' + rawType + '" is not in the list (' + Svc.COMPANY_TYPES.join(', ') + ')'); type = 'Other'; }
          if (!rawType) type = 'Other';
        } else type = /hosp|clinic|medic|nursing|health/i.test(rawType) ? 'Hospital' : /hotel|resort|inn|stay|lodge|hospitality/i.test(rawType) ? 'Hotel' : /institution|school|college|universit|trust|corporate|government|office/i.test(rawType) ? 'Institutional' : (Svc.COMPANY_TYPES.indexOf(rawType) >= 0 ? rawType : 'Other');
        if (Svc.COMPANY_TYPES.indexOf(type) < 0) type = 'Other';   // a built-in type that was removed from the list
        var mobile = strict ? rawMob.replace(/[\s-]/g, '') : rawMob;
        var phones = [{ label: 'Mobile', number: mobile }, { label: 'Office', number: col(row, 'phone2') }].filter(function (p) { return p.number; });
        var d = { companyName: nm, companyType: type, contactName: col(row, 'contactName'), designation: col(row, 'designation'), phones: phones, email: col(row, 'email').toLowerCase(), city: col(row, 'city'), state: col(row, 'state'),
          sourceId: '', sourceDetails: col(row, 'sourceDetails'), notes: col(row, 'notes'), ownerId: st.defOwner || null };
        var rawOwner = col(row, 'owner');
        if (rawOwner) {
          var oid = userKey[low(rawOwner)];
          if (oid) { d.ownerId = oid; notes.push('Assigned To: ' + ((L.userMap[oid] || {}).name || rawOwner)); }
          else if (strict) errors.push('Assigned To "' + rawOwner + '" is not an ERP user');
          else notes.push('Assigned To "' + rawOwner + '" is not a user' + (st.defOwner ? ' - using the default owner' : ' - left unassigned'));
        }
        var rawSrc = col(row, 'source');
        d.sourceId = resolveSource(rawSrc);
        if (!d.sourceId && rawSrc) {
          if (strict) errors.push('Customer source "' + rawSrc + '" is not in the Customer sources list');
          else { notes.push('Source "' + rawSrc + '" is not in your source list' + (st.defSource ? ' - using the default; original kept in Source details' : '')); d.sourceDetails = ('Original source: ' + rawSrc + (d.sourceDetails ? ' · ' + d.sourceDetails : '')); }
        }
        if (!d.sourceId && !(strict && rawSrc)) d.sourceId = st.defSource || '';
        if (!d.sourceId && !rawSrc) errors.push('Customer source missing - fill the Customer Source column or choose a default source');
        if (strict && !person) errors.push('Customer name missing'); else if (Svc.hasEmoji(person)) errors.push('Customer name cannot contain emojis');
        if (!nm) errors.push('Hotel name missing'); else if (Svc.hasEmoji(nm)) errors.push('Hotel name cannot contain emojis');
        if (strict) {
          if (!mobile) errors.push('Mobile number missing');
          else if (!/^\d{10,11}$/.test(mobile)) errors.push('Mobile number "' + rawMob + '" must be 10 digits (mobile) or 11 digits (landline with area code)');
        }
        if (d.email && !U.isEmail(d.email)) errors.push('Invalid email');
        phones.forEach(function (p, j) { if (!(strict && !j) && !U.isPhone(p.number)) errors.push('Invalid phone ' + p.number); });
        if (d.city && !Svc.validCity(d.city)) errors.push('City must contain letters only');
        if (d.state && !Svc.validState(d.state)) errors.push('State must contain letters only');
        // customer date & time: the file's value, else the fallback chosen in step 2
        var rawDate = col(row, 'leadDate'), fallback = false, w = rawDate ? parseWhen(rawDate) : null;
        if (rawDate && !w) errors.push('Customer date & time "' + rawDate + '" is not a valid date and time (use dd-mm-yyyy hh:mm)');
        else if (w) {
          if (w.date.getTime() > now + 60000) errors.push('Customer date & time "' + rawDate + '" is in the future');
          else { d.leadDate = isoLocal(w.date); if (w.noTime) notes.push('No time given - 00:00 used'); }
        } else if (st.fbDate) { d.leadDate = st.fbDate; fallback = true; }
        else errors.push('Customer date & time missing and no fallback date was set');
        var rawStatus = col(row, 'leadStatus');
        if (rawStatus) {
          var ss = statusByLow[low(rawStatus)];
          if (ss) d.status = ss;
          else if (/^converted$/i.test(rawStatus)) errors.push('Customer status cannot be Converted - use Convert to Hotel on the Customers page');
          else errors.push('Customer status "' + rawStatus + '" is not valid (' + IMPORT_STATUSES.join(', ') + ')');
        }
        var rawBand = col(row, 'quantityBand');
        if (isBlankBand(rawBand)) rawBand = '';
        if (rawBand) {
          if (!bands.length) errors.push('Quantity Band values are not configured yet (Settings → Quantity bands), so "' + rawBand + '" cannot be used');
          else if (bandByLow[low(rawBand)]) d.quantityBand = bandByLow[low(rawBand)];
          else errors.push('Quantity Band "' + rawBand + '" is not in the configured list');
        }
        var rawQ = col(row, 'quoteValue');
        if (rawQ) {
          var qv = rawQ.replace(/[₹,\s]|inr|rs\.?/gi, '');
          if (/^\d+(\.\d+)?$/.test(qv)) d.quoteValue = Math.round(parseFloat(qv) * 100) / 100;
          else errors.push('Quote value "' + rawQ + '" must be a number of zero or more');
        }
        var pi = col(row, 'productInterest'); if (pi) { if (Svc.hasEmoji(pi)) errors.push('Product interest cannot contain emojis'); else d.productInterest = pi.slice(0, 250); }
        // duplicates are identified by the Mobile number only; numbers already in the CRM are checked by the server below
        var key = U.normPhone(mobile);
        if (key) {
          if (seenPhone[key]) { dups.push('Mobile number repeats row ' + seenPhone[key]); blockDup = true; }
          seenPhone[key] = seenPhone[key] || line;
        }
        out.push({ line: line, d: d, errors: errors, dups: dups, notes: notes, blockDup: blockDup, fallback: fallback, action: errors.length || dups.length ? 'skip' : 'import' });
      });
      // every customer and hotel in the CRM, whoever they are assigned to; the answer is only "taken or not"
      var mobileOf = function (r) { return U.normPhone(((r.d.phones || []).filter(function (p) { return p.label === 'Mobile'; })[0] || {}).number); };
      var asked = out.map(mobileOf).filter(Boolean), taken = {};
      if (asked.length) (await Api.post('phone-check.php', { numbers: asked })).taken.forEach(function (n) { taken[n] = 1; });
      out.forEach(function (r) { if (taken[mobileOf(r)]) { r.dups.unshift('Mobile number already exists.'); r.blockDup = true; r.action = 'skip'; } });
      st.sampleIgnored = ignored; st.preview = out;
    }
    async function next() {
      if (st.step === 1) { if (!st.rows.length) { UI.toast('Choose a file first', 'warn'); return false; } st.step = 2; draw(); return false; }
      if (st.step === 2) {
        if (st.map.companyName === undefined || st.map.companyName === '') { UI.toast('This file has no Hotel name column. Download the new Excel template, or choose the column that holds the hotel name.', 'warn', 9000); return false; }
        if (st.strict && (st.map.contactName === undefined || st.map.contactName === '')) { UI.toast('Map the Customer name column', 'warn'); return false; }
        if (st.strict && (st.map.phone1 === undefined || st.map.phone1 === '')) { UI.toast('Map the Mobile number column', 'warn'); return false; }
        if (st.fbDate && new Date(st.fbDate).getTime() > Date.now() + 60000) { UI.toast('The fallback date and time cannot be in the future', 'warn'); return false; }
        bandList = ((await DB.settings()).quantityBands || []).slice();
        try { await buildPreview(); } catch (ex) { UI.fail(ex); return false; }   // never review without the duplicate check
        st.step = 3; draw(); return false;
      }
      if (st.step === 3) {
        var go = st.preview.filter(function (r) { return r.action === 'import' && !r.errors.length && !r.blockDup; });
        if (!go.length) { UI.toast('Nothing selected to import', 'warn'); return false; }
        var srcNames = []; go.forEach(function (r) { var n = (L.sourceMap[r.d.sourceId] || {}).name; if (n && srcNames.indexOf(n) < 0) srcNames.push(n); });
        var batch = await DB.create('importBatches', { fileName: st.name, source: srcNames.join(', '), total: st.preview.length, imported: 0, skipped: 0, duplicates: 0, errorCount: 0, byUser: Auth.user().name, errors: [] });
        var saved = 0, late = 0;
        await DB.tx(async function () {
          for (var i = 0; i < go.length; i++) {
            try { await Svc.saveLead(Object.assign({}, go[i].d, { importBatchId: batch.id })); saved++; }
            catch (ex) {
              if (ex.code !== 'PHONE_TAKEN') throw ex;
              go[i].dups.unshift('Mobile number already exists.'); go[i].blockDup = true; go[i].action = 'skip'; late++;   // added by someone since the review
            }
          }
        });
        var c = counts();
        st.result = { imported: saved, skipped: st.preview.length - saved, errors: c.invalid, duplicates: c.dup, late: late };
        await DB.update('importBatches', batch.id, { imported: st.result.imported, skipped: st.result.skipped, duplicates: st.result.duplicates, errorCount: st.result.errors,
          errors: st.preview.filter(function (r) { return r.errors.length || r.dups.length; }).slice(0, 500).map(function (r) { return { line: r.line, company: r.d.companyName, issues: r.errors.concat(r.dups).join('; '), imported: r.action === 'import' }; }) });
        await Svc.log('lead', batch.id, 'import', 'Imported ' + saved + ' customers from ' + st.name);
        st.step = 4; draw(); refresh(); return false;
      }
    }
    draw();
  }

  async function renderImports() {
    var rows = (await DB.list('importBatches')).sort(U.by('createdAt', 'desc'));
    if (itbl) return itbl.setRows(rows);
    itbl = UI.table(U.qs('#importTable'), { id: 'imports', rows: rows, searchKeys: ['fileName', 'byUser', 'source'],
      columns: [
        { key: 'fileName', label: 'File name' }, { key: 'source', label: 'Customer source', render: function (r) { return U.esc(r.source || '—'); } },
        { key: 'createdAt', label: 'Import date & time', render: function (r) { return U.fmtDT(r.createdAt); } }, { key: 'byUser', label: 'By' },
        { key: 'total', label: 'Total rows', cls: 'r' }, { key: 'imported', label: 'Successful rows', cls: 'r' }, { key: 'skipped', label: 'Not imported', cls: 'r' },
        { key: 'duplicates', label: 'Duplicate rows', cls: 'r' }, { key: 'errorCount', label: 'Failed rows', cls: 'r' },
        { key: '', label: '', sort: false, cls: 'actions', render: function (r) { return (r.errors || []).length ? '<button class="btn-secondary btn-xs" data-rep="' + r.id + '">⬇ Issues</button>' : ''; } }
      ], empty: UI.empty('🗂', 'No imports yet', 'Imports you run appear here with their counts.') });
    U.qs('#importTable').addEventListener('click', async function (e) {
      var b = e.target.closest('[data-rep]'); if (!b) return;
      var r = await DB.get('importBatches', b.dataset.rep);
      U.download('import_issues_' + U.slug(r.fileName) + '.csv', U.toCSV(r.errors, [{ label: 'Row', key: 'line' }, { label: 'Hotel', key: 'company' }, { label: 'Issues', key: 'issues' }, { label: 'Imported anyway', value: function (x) { return x.imported ? 'Yes' : 'No'; } }]), 'text/csv');
    });
  }

  var open = U.param('open'); if (open) U.go('customer-form.php', { id: open });
  if (startTab !== 'list') onTab(startTab);
  if (U.param('log') && Auth.can('calls.create')) CallMgr.logCall({ companyId: U.param('company'), enquiryId: U.param('enquiry') });   // old "Log call" links
  if (U.param('add') && Auth.can('leads.create')) U.go('customer-form.php');   // the dashboard's "+ Add Customer"
});
