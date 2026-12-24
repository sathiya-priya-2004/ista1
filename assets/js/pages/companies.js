/* ISTA — Hotel directory */
App.page(async function () {
  var L, cfg = await DB.settings(), tbl, snap;
  // no "+ Add Hotel": hotels are created only by converting a customer (Customers → Convert to Hotel)

  async function rows() {
    L = await UI.lookups(); snap = await DB.snapshot();
    var enqOpen = U.groupBy(snap.enquiries.filter(function (e) { return ['Converted to Order', 'Closed', 'Cancelled'].indexOf(e.status) < 0; }), 'companyId');
    var ords = U.groupBy(snap.orders, 'companyId');
    return Auth.scope(snap.companies, 'ownerId', cfg).map(function (c) {
      var bill = (c.addresses || []).find(function (a) { return a.kind === 'billing'; }) || (c.addresses || [])[0] || {};
      var ph = (c.phones || []).length + U.sum(c.contacts || [], function (ct) { return (ct.phones || []).length; });
      return Object.assign({}, c, { city: bill.city || '', state: bill.state || '', openEnq: (enqOpen[c.id] || []).length, orderN: (ords[c.id] || []).length,
        orderVal: U.sum(ords[c.id] || [], function (o) { return o.totals.total; }), phoneN: ph, contactN: (c.contacts || []).length });
    }).sort(U.by('name'));
  }
  function kpis(r) {
    var k = function (lbl, v, sub) { return '<div class="kpi-card"><div class="kpi-label">' + lbl + '</div><div class="kpi-value">' + v + (sub ? '<small>' + sub + '</small>' : '') + '</div></div>'; };
    U.qs('#coKpis').innerHTML = k('Total', r.length) + k('Hospitals', r.filter(function (c) { return c.type === 'Hospital'; }).length) + k('Hotels', r.filter(function (c) { return c.type === 'Hotel'; }).length) +
      k('With open enquiries', r.filter(function (c) { return c.openEnq; }).length) + k('Order value', U.inr(U.sum(r, 'orderVal'), true), 'lifetime');
  }
  var data = await rows(); kpis(data);
  var tags = function () { var s = {}; data.forEach(function (c) { (c.tags || []).forEach(function (t) { s[t] = 1; }); }); return Object.keys(s).sort(); };
  tbl = UI.table(U.qs('#coTable'), {
    id: 'companies', rows: data, selectable: Auth.can('companies.edit'), exportName: 'ista_companies',
    searchPlaceholder: 'Search name, code, contact, phone, city, GSTIN…',
    searchText: function (c) {
      return [c.name, c.code, c.city, c.state, c.gstin, c.email, (c.tags || []).join(' '), (c.phones || []).map(function (p) { return p.number; }).join(' '),
        (c.contacts || []).map(function (ct) { return ct.name + ' ' + (ct.email || '') + ' ' + (ct.phones || []).map(function (p) { return p.number; }).join(' '); }).join(' ')].join(' ');
    },
    filters: [
      { key: 'type', label: 'Type', options: Svc.COMPANY_TYPES },
      { key: 'pipeline', label: 'Pipeline', options: Svc.PIPELINE },
      { key: 'ownerId', label: 'Assigned To', options: function () { return L.users.map(function (u) { return { value: u.id, label: u.name }; }); } },
      { key: 'tag', label: 'Tag', options: tags, test: function (r, v) { return (r.tags || []).indexOf(v) >= 0; } },
      { key: 'status', label: 'Status', options: ['Active', 'Inactive'] }
    ],
    columns: [
      { key: 'name', label: 'Hotel', render: function (c) { return '<a href="' + U.url('company.php', { id: c.id }) + '"><strong>' + U.esc(c.name) + '</strong></a><span class="sub"><span class="mono">' + U.esc(c.code) + '</span> · ' + U.esc(c.type) + (c.industry ? ' · ' + U.esc(c.industry) : '') + '</span>' + ((c.tags || []).length ? '<div>' + UI.tags(c.tags) + '</div>' : ''); } },
      { key: 'city', label: 'City', render: function (c) { return U.esc(c.city || '—') + '<span class="sub">' + U.esc(c.state) + '</span>'; } },
      { key: 'contactN', label: 'Contacts', render: function (c) { var p = (c.contacts || [])[0]; return (p ? U.esc(p.name) + '<span class="sub">' + U.esc(p.designation || '') + '</span>' : '<span class="muted">—</span>') + (c.contactN > 1 ? '<span class="sub">+' + (c.contactN - 1) + ' more</span>' : ''); }, csv: function (c) { return (c.contacts || []).map(function (x) { return x.name; }).join('; '); } },
      { key: 'phoneN', label: 'Phones', cls: 'r', csv: function (c) { return (c.phones || []).concat.apply([], (c.contacts || []).map(function (x) { return x.phones || []; })).map(function (p) { return p.number; }).join(' / '); } },
      { key: 'ownerId', label: 'Assigned To', sort: function (c) { return (L.userMap[c.ownerId] || {}).name; }, render: function (c) { return UI.userName(L, c.ownerId); }, csv: function (c) { return (L.userMap[c.ownerId] || {}).name; } },
      { key: 'pipeline', label: 'Pipeline', render: function (c) { return (Svc.classOf(c) ? UI.badge(c.pipeline) : '<span class="muted">—</span>'); } },
      { key: 'openEnq', label: 'Open enq.', cls: 'r' },
      { key: 'orderVal', label: 'Orders', cls: 'r', render: function (c) { return c.orderN ? U.inr(c.orderVal, true) + '<span class="sub">' + c.orderN + ' order' + (c.orderN > 1 ? 's' : '') + '</span>' : '<span class="muted">—</span>'; } },
      { key: 'lastContactAt', label: 'Last contact', render: function (c) { return c.lastContactAt ? U.ago(c.lastContactAt) : '<span class="muted">never</span>'; } },
      { key: '', label: '', sort: false, noClick: true, cls: 'actions', csv: false, render: function (c) {
        return '<a class="btn-secondary btn-xs" href="' + U.url('company.php', { id: c.id }) + '">View</a> ' +
          (Auth.can('companies.edit') ? '<a class="btn-secondary btn-xs" href="' + U.url('company-form.php', { id: c.id }) + '">Edit</a> ' : '') +
          (Auth.can('enquiries.create') ? '<a class="btn-primary btn-xs" href="' + U.url('enquiry-form.php', { company: c.id }) + '">Create Enquiry</a>' : '');
      } }
    ],
    onRow: function (c) { U.go('company.php', { id: c.id }); },
    bulkActions: [
      { label: 'Assign owner…', perm: 'companies.edit', run: function (ids) {
        UI.modal({ title: 'Assign ' + ids.length + ' compan' + (ids.length > 1 ? 'ies' : 'y'), size: 'sm', body: UI.field({ k: 'o', label: 'Assigned To', type: 'select', options: L.users.map(function (u) { return { value: u.id, label: u.name }; }), placeholder: 'Unassigned' }),
          actions: [{ label: 'Cancel' }, { label: 'Assign', cls: 'btn-primary', onClick: async function (m) { var v = UI.read(m.body).o || null; for (var i = 0; i < ids.length; i++) await DB.update('companies', ids[i], { ownerId: v }); UI.toast('Assigned', 'ok'); reload(); } }] });
      } },
      { label: 'Merge 2 duplicates…', perm: 'companies.merge', run: function (ids) {
        if (ids.length !== 2) { UI.toast('Select exactly 2 companies to merge', 'warn'); return false; }
        var a = data.find(function (c) { return c.id === ids[0]; }), b = data.find(function (c) { return c.id === ids[1]; });
        UI.modal({ title: 'Merge duplicate companies', sub: 'All enquiries, calls, quotations, orders, contacts, phones and addresses move to the company you keep.',
          body: '<div class="form-field"><label>Keep this company</label>' + [a, b].map(function (c, i) { return '<label class="check-row" style="text-transform:none;font-size:13px;"><input type="radio" name="keep" value="' + c.id + '"' + (i ? '' : ' checked') + '> <strong>' + U.esc(c.name) + '</strong> <span class="mono muted">' + c.code + '</span> · ' + c.openEnq + ' open enq · ' + c.orderN + ' orders</label>'; }).join('') + '</div><p class="muted" style="font-size:12px;">The other record is removed after its data is moved. This is logged and cannot be undone except from a backup.</p>',
          actions: [{ label: 'Cancel' }, { label: 'Merge', cls: 'btn-primary', onClick: async function (m) {
            var keep = m.el.querySelector('input[name=keep]:checked').value; await Svc.mergeCompanies(keep, keep === a.id ? b.id : a.id); UI.toast('Hotels merged', 'ok'); reload();
          } }] });
      } }
    ],
    empty: UI.empty('🏢', 'No hotels yet', 'Hotels appear here when you convert a customer — open Customers and use “Convert to Hotel”.', Auth.can('leads.view') ? '<a class="btn-primary" href="' + U.url('leads.php') + '">Go to Customers</a>' : '')
  });
  async function reload() { data = await rows(); kpis(data); tbl.setRows(data); }
});
