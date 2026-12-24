/* ISTA — Settings: company & tax, numbering, lead sources, units, users, roles, backup/restore, my account */
App.page(async function () {
  var esc = U.esc, cfg, L;
  var avail = [['general', 'Company & defaults', 'settings.view'], ['numbering', 'Numbering', 'settings.view'], ['sources', 'Customer sources', 'settings.view'], ['bands', 'Quantity bands', 'settings.view'], ['units', 'Units', 'settings.view'],
    ['users', 'Users', 'settings.users'], ['backup', 'Backup & restore', 'settings.backup'], ['me', 'My account', 'dashboard.view']].filter(function (t) { return Auth.can(t[2]); });
  var tab = U.param('tab'); if (!avail.some(function (t) { return t[0] === tab; })) tab = avail[0][0];
  var canEdit = Auth.can('settings.edit');
  async function load() { cfg = await DB.settings(); L = await UI.lookups(); }
  function tabs() { UI.tabs(U.qs('#sTabs'), avail.map(function (t) { return { key: t[0], label: t[1] }; }), tab, function (k) { tab = k; history.replaceState(null, '', U.url('settings.php', { tab: k })); draw(); }); }
  function saveBar(id) { return canEdit ? '<div style="display:flex;justify-content:flex-end;margin-top:12px"><button class="btn-primary" id="' + id + '">Save</button></div>' : ''; }
  function draw() {
    var b = U.qs('#sBody'), h = '', dis = canEdit ? '' : 'disabled';
    if (tab === 'general') {
      var c = cfg.company, q = cfg.quotation;
      h = '<div class="form-section"><h3>Company profile</h3><p class="hint">Shown on quotations and order print-outs.</p><div class="fgrid" id="gCo">' +
        UI.field({ k: 'name', label: 'Display name', value: c.name, col: 'c4', required: true, attrs: dis }) + UI.field({ k: 'legalName', label: 'Legal name', value: c.legalName, col: 'c4', attrs: dis }) + UI.field({ k: 'gstin', label: 'GSTIN', value: c.gstin, col: 'c4', attrs: dis + ' data-gstin' }) +
        UI.field({ k: 'address', label: 'Address', type: 'textarea', value: c.address, col: 'c6', rows: 2, attrs: dis }) + UI.field({ k: 'phone', label: 'Phone', type: 'tel', value: c.phone, col: 'c3', attrs: dis }) + UI.field({ k: 'email', label: 'Email', type: 'email', value: c.email, col: 'c3', attrs: dis }) +
        UI.field({ k: 'website', label: 'Website', value: c.website, col: 'c4', attrs: dis }) + UI.field({ k: 'bank', label: 'Bank details (for quotations)', value: c.bank, col: 'c8', attrs: dis }) + '</div></div>' +
        '<div class="form-section"><h3>Tax &amp; quotation defaults</h3><div class="fgrid" id="gQ">' + UI.field({ k: 'homeState', label: 'Home state (for CGST/SGST)', value: cfg.tax.homeState, col: 'c4', required: true, attrs: dis }) +
        UI.field({ k: 'defaultGst', label: 'Default GST %', type: 'select', options: Svc.GST_RATES.map(function (r) { return { value: r, label: r + '%' }; }), value: Svc.defaultGst(cfg), placeholder: null, col: 'c4', attrs: dis }) + UI.field({ k: 'validityDays', label: 'Quotation validity (days)', type: 'number', value: q.validityDays, min: 1, col: 'c4', attrs: dis }) +
        UI.field({ k: 'paymentTerms', label: 'Default payment terms', value: q.paymentTerms, col: 'c6', attrs: dis }) + UI.field({ k: 'deliveryEstimate', label: 'Default delivery estimate', value: q.deliveryEstimate, col: 'c6', attrs: dis }) +
        UI.field({ k: 'terms', label: 'Default terms & conditions', type: 'textarea', value: q.terms, rows: 3, col: 'c12', attrs: dis }) +
        '</div></div>' + saveBar('gSave');
    }
    if (tab === 'numbering') {
      var n = cfg.numbering, ex = function (k) { return k === 'lead' || k === 'company' ? n[k] + '-' + U.pad(1, n.pad) : [n.prefix, n[k], n.yearly ? U.fy() : null, U.pad(1, n.pad)].filter(Boolean).join('/'); };
      h = '<div class="form-section"><h3>Document numbering</h3><p class="hint">Changing prefixes affects new numbers only; existing records keep theirs.</p><div class="fgrid" id="nF">' + UI.field({ k: 'prefix', label: 'Global prefix', value: n.prefix, col: 'c3', required: true, attrs: dis }) +
        UI.field({ k: 'pad', label: 'Digits', type: 'number', value: n.pad, min: 3, col: 'c3', attrs: dis + ' max="6"' }) + UI.field({ k: 'yearly', label: 'Restart every financial year', type: 'checkbox', value: n.yearly, col: 'c6', attrs: dis }) +
        [['lead', 'Customer'], ['company', 'Company'], ['enquiry', 'Enquiry'], ['quotation', 'Quotation'], ['order', 'Sales order'], ['batch', 'Production batch'], ['dispatch', 'Dispatch']].map(function (x) { return UI.field({ k: x[0], label: x[1] + ' code', value: n[x[0]], col: 'c3', required: true, attrs: dis, help: 'e.g. ' + ex(x[0]) }); }).join('') + '</div></div>' + saveBar('nSave');
    }
    if (tab === 'bands') {
      var bands = (cfg.quantityBands || []).slice();
      h = '<div class="card" style="max-width:640px"><div class="card-title"><h3>Quantity bands</h3>' + (canEdit ? '<button class="btn-primary btn-sm" data-addb>+ Add</button>' : '') + '</div>' +
        (bands.length ? '<table class="data-table" style="min-width:0"><tbody>' + bands.map(function (x, i) { return '<tr><td><strong>' + esc(x) + '</strong></td><td class="actions">' + (canEdit ? '<button class="btn-ghost btn-xs" style="color:var(--danger)" data-rmb="' + i + '">Remove</button>' : '') + '</td></tr>'; }).join('') + '</tbody></table>' :
          '<div class="alert-strip warn" style="margin:0 0 8px"><span class="as-ico">!</span><div class="as-body"><strong>No quantity bands are set up yet.</strong> The Quantity Band column of the customer import template stays closed until you add the values (for example the ranges your business uses).</div></div>') +
        '<p class="muted" style="font-size:12px">These values feed the Quantity Band dropdown of the customer import template. Nothing is added automatically. A band already used by a customer cannot be removed.</p></div>';
      b.innerHTML = h;
      b.onclick = async function (e) {
        if (e.target.closest('[data-addb]')) {
          if (document.querySelector('.prod-modal')) return;
          var v = await UI.prompt('Add quantity band', 'Value (e.g. 100-500 pcs)', { required: true });
          if (!v) return; v = v.trim().replace(/s+/g, ' ');
          if (v.length > 60 || Svc.hasEmoji(v)) return UI.toast('Use up to 60 characters and no emojis.', 'warn');
          if (bands.some(function (x) { return x.toLowerCase() === v.toLowerCase(); })) return UI.toast('Already exists', 'warn');
          cfg.quantityBands = bands.concat([v]); await DB.saveSettings(cfg); await Svc.log('settings', '', 'update', 'Added quantity band ' + v); UI.toast('Added', 'ok'); draw();
        }
        var rb = e.target.closest('[data-rmb]');
        if (rb) {
          var name = bands[+rb.dataset.rmb], used = (await DB.list('leads', function (l) { return l.quantityBand === name; })).length;
          if (used) return UI.toast('"' + name + '" is used by ' + used + ' customer(s) and cannot be removed.', 'warn', 6000);
          if (await UI.confirm('Remove "' + name + '"?', { danger: true, ok: 'Remove' })) { cfg.quantityBands = bands.filter(function (x) { return x !== name; }); await DB.saveSettings(cfg); await Svc.log('settings', '', 'update', 'Removed quantity band ' + name); UI.toast('Removed', 'ok'); draw(); }
        }
      };
      return;
    }
    if (tab === 'sources' || tab === 'units') {
      var coll = tab === 'sources' ? 'leadSources' : 'units', list = tab === 'sources' ? L.sources : L.units;
      h = '<div class="card" style="max-width:640px"><div class="card-title"><h3>' + (tab === 'sources' ? 'Customer sources' : 'Units of measure') + '</h3>' + (canEdit ? '<button class="btn-primary btn-sm" data-addm>+ Add</button>' : '') + '</div><table class="data-table" style="min-width:0"><tbody>' +
        list.map(function (x) { var used = tab === 'sources' ? L.companies.concat([]).filter(function (c) { return c.sourceId === x.id; }).length : 0; return '<tr><td><strong>' + esc(x.name) + '</strong></td><td>' + UI.badge(x.active === false ? 'Inactive' : 'Active') + '</td><td class="actions">' + (canEdit ? '<button class="btn-ghost btn-xs" data-rn="' + x.id + '">Rename</button><button class="btn-ghost btn-xs" data-tg="' + x.id + '">' + (x.active === false ? 'Activate' : 'Deactivate') + '</button><button class="btn-ghost btn-xs" style="color:var(--danger)" data-rm="' + x.id + '">Remove</button>' : '') + '</td></tr>'; }).join('') + '</tbody></table><p class="muted" style="font-size:12px">Remove deletes an entry that nothing uses. If it is already used by records, Remove is refused — Deactivate it instead so those records keep their label.</p></div>';
      b.innerHTML = h;
      b.onclick = async function (e) {
        var t = e.target;
        if (t.closest('[data-addm]')) {
          if (document.querySelector('.prod-modal')) return;
          var title = tab === 'sources' ? 'Add customer source' : (tab === 'units' ? 'Add unit' : 'Add');
          var v = await UI.prompt(title, 'Name', { required: true });
          if (v) {
            if (list.some(function (x) { return x.name.toLowerCase() === v.toLowerCase(); })) return UI.toast('Already exists', 'warn');
            await DB.create(coll, { name: v, active: true });
            reload();
          }
        }
        var r = t.closest('[data-rn]'); if (r) { var x = list.find(function (y) { return y.id === r.dataset.rn; }); var nv = await UI.prompt('Rename', 'Name', { value: x.name, required: true }); if (nv) { await DB.update(coll, x.id, { name: nv }); reload(); } }
        var rm = t.closest('[data-rm]');
        if (rm) {
          var z = list.find(function (y) { return y.id === rm.dataset.rm; }); if (!z) return;
          var usedBy = tab === 'sources'
            ? (await DB.list('leads', function (c) { return c.sourceId === z.id; })).length + (await DB.list('companies', function (c) { return c.sourceId === z.id; })).length
            : (await DB.list('products', function (p) { return p.unit === z.name; })).length;
          if (usedBy) return UI.toast('"' + z.name + '" is used by ' + usedBy + ' record(s) and cannot be removed. Deactivate it instead.', 'warn', 6000);
          if (await UI.confirm('Remove "' + z.name + '"? This cannot be undone.', { danger: true, ok: 'Remove' })) { await DB.remove(coll, z.id); UI.toast('Removed', 'ok'); reload(); }
        }
        var g = t.closest('[data-tg]'); if (g) { var y = list.find(function (z) { return z.id === g.dataset.tg; }); await DB.update(coll, y.id, { active: y.active === false }); reload(); }
      };
      return;
    }
    if (tab === 'users') {
      b.innerHTML = '<div id="uT"></div>'; b.onclick = null;
      UI.actions([{ label: 'Manage roles', cls: 'btn-secondary', perm: 'settings.users', onClick: manageRoles }, { label: '+ Add user', cls: 'btn-primary', perm: 'settings.users', onClick: function () { editUser(null); } }]);
      UI.table(U.qs('#uT'), { id: 'users', rows: L.users.slice().sort(U.by('name')), searchKeys: ['name', 'username', 'email', 'role'],
        filters: [{ key: 'role', label: 'Role', options: Object.keys(Auth.ROLES).map(function (k) { return { value: k, label: Auth.ROLES[k].label }; }) }],
        columns: [{ key: 'name', label: 'Name', render: function (u) { return '<strong>' + esc(u.name) + '</strong><span class="sub mono">@' + esc(u.username) + '</span>'; } }, { key: 'email', label: 'Email' }, { key: 'phone', label: 'Phone' },
          { key: 'role', label: 'Role', render: function (u) { return UI.badge(Auth.ROLES[u.role].label, Auth.ROLES[u.role].color); } }, { key: 'active', label: 'Status', render: function (u) { return UI.badge(u.active === false ? 'Inactive' : 'Active') + (u.mustChangePassword ? '<span class="sub">default password</span>' : ''); } },
          { key: 'lastLoginAt', label: 'Last sign-in', render: function (u) { return u.lastLoginAt ? U.ago(u.lastLoginAt) : '—'; } }],
        onRow: function (u) { editUser(u); } });
      return;
    }
    if (tab === 'roles') {
      var PG = { Companies: 'Hotels', Calls: 'Calls & follow-ups' };
      var PN = { leads: 'customers', companies: 'hotels', enquiries: 'enquiries', calls: 'calls', quotations: 'quotations', orders: 'orders', production: 'production batches', dispatch: 'dispatch records', reports: 'reports', products: 'products' };
      var PA = { view: 'View', create: 'Create', edit: 'Edit', delete: 'Delete', import: 'Import', export: 'Export', merge: 'Merge', send: 'Send', approve: 'Approve', status: 'Change status of', cancel: 'Cancel', qc: 'Quality check on', override: 'Override' };
      var PX = { 'dashboard.view': 'View dashboard', 'settings.view': 'View settings', 'settings.edit': 'Change settings', 'settings.users': 'Manage users', 'settings.backup': 'Backup & restore', 'activity.view': 'View activity log', 'records.all': 'See all records (not just own)', 'production.edit': 'Update production batches', 'dispatch.create': 'Create dispatch records', 'dispatch.edit': 'Edit dispatch records', 'products.edit': 'Edit products' };
      var permGroup = function (n) { return PG[n] || n; };
      var permLabel = function (p) { if (PX[p]) return PX[p]; var a = p.split('.'); return (PA[a[1]] || a[1]) + ' ' + (PN[a[0]] || a[0]); };
      var roles = Object.keys(Auth.ROLES);
      h = '<div class="alert-strip info"><span class="as-ico">ℹ</span><div class="as-body">Role permissions are fixed in this version. They are checked on every request, so they are a real access boundary, not just menu visibility.</div></div>' +
        '<div class="three-col" style="grid-template-columns:repeat(5,1fr);margin-bottom:14px">' + roles.map(function (k) { var r = Auth.ROLES[k]; return '<div class="card" style="margin:0">' + UI.badge(r.label, r.color) + '<p style="font-size:12px;margin:8px 0 0;color:var(--text-mid)">' + esc(r.desc) + '</p><p class="mono" style="font-size:11px;margin:6px 0 0">' + L.users.filter(function (u) { return u.role === k; }).length + ' user(s)</p></div>'; }).join('') + '</div>' +
        '<div class="table-wrap"><table class="data-table perm-matrix"><thead><tr><th>Module / permission</th>' + roles.map(function (k) { return '<th>' + esc(Auth.ROLES[k].label.split(' ')[0]) + '</th>'; }).join('') + '</tr></thead><tbody>' +
        Auth.PERMISSIONS.map(function (g) { return '<tr><td colspan="' + (roles.length + 1) + '" style="background:var(--surface-2);font-weight:700;font-size:11px;text-transform:uppercase;letter-spacing:.05em">' + esc(permGroup(g[0])) + '</td></tr>' + g[1].map(function (p) { return '<tr><td style="font-size:13px">' + esc(permLabel(p)) + '</td>' + roles.map(function (k) { return '<td>' + (Auth.roleCan(k, p) ? '<span class="perm-yes">✓</span>' : '<span class="perm-no">—</span>') + '</td>'; }).join('') + '</tr>'; }).join(''); }).join('') + '</tbody></table></div>';
    }
    if (tab === 'backup') {
      h = '<div class="two-col"><div><div class="card"><div class="card-title"><h3>Download a backup</h3></div><p style="font-size:13px;margin-top:-4px">All data is stored in the <strong>MySQL database</strong> on the server. Regular database backups are still recommended; this file is a portable copy you can restore here or import with <span class="mono">bin/import-local-data.php</span>.</p>' +
        '<label class="check-row" style="margin:10px 0"><input type="checkbox" id="bFiles" checked> Include images &amp; documents (larger file)</label><button class="btn-primary" id="bExport">⬇ Download backup (.json)</button><p class="muted" style="font-size:12px;margin:10px 0 0" id="bLast"></p></div>' +
        '<div class="card"><div class="card-title"><h3>Restore from backup</h3></div><p style="font-size:13px;margin-top:-4px">Replaces <strong>all</strong> current data in the database with the backup, in one transaction (nothing changes if it fails). Download a backup of the current state first if unsure.</p><label class="btn-secondary" style="cursor:pointer">Choose backup file…<input type="file" id="bImport" accept=".json,application/json" hidden></label></div></div>' +
        '<div><div class="card"><div class="card-title"><h3>Storage used</h3></div><div id="bUse" style="font-size:13px">Measuring…</div></div>' +
        '<div class="card"><div class="card-title"><h3>Maintenance</h3></div><p style="font-size:13px;margin-top:-4px"><strong>Clean orphan files</strong> removes images left behind by enquiries that were never saved.</p><button class="btn-secondary" id="bOrphans">Clean orphan files</button>' +
        '<hr style="margin:16px 0;border-color:var(--border)"><p style="font-size:13px"><strong>Clear demo / transaction data</strong> deletes leads, companies, enquiries, calls, quotations, orders, batches, dispatches, activity and all files — but keeps users, products, categories, spec fields, customer sources, units and settings. Use this before going live.</p><button class="btn-secondary danger" id="bClear">Clear transaction data…</button>' +
        '<hr style="margin:16px 0;border-color:var(--border)"><p style="font-size:13px"><strong>Factory reset</strong> wipes everything including users; you will see the first-run setup again.</p><button class="btn-secondary danger" id="bReset">Factory reset…</button></div></div></div>';
    }
    if (tab === 'me') {
      var me = Auth.user();
      h = '<div class="card" style="max-width:560px"><div class="card-title"><h3>' + esc(me.name) + '</h3>' + UI.badge(Auth.ROLES[me.role].label, Auth.ROLES[me.role].color) + '</div>' +
        (me.role === 'admin' && vaultOn ? '<div class="fgrid" id="myPwF" style="margin-bottom:12px"><div class="form-field c12"><label for="myPw">Saved password</label><input id="myPw" type="text" disabled><span class="field-help"></span></div></div>' : '') +
        '<div class="fgrid" id="pwF">' +
        // The browser must not drop a saved login (possibly another user's) into Current password: "new-password" stops
        // that autofill. The hidden username tells its password manager that this form belongs to the signed-in account.
        '<input type="text" name="username" autocomplete="username" value="' + esc(me.username) + '" readonly hidden>' +
        UI.field({ k: 'cur', label: 'Current password', type: 'password', required: true, col: 'c12', attrs: 'autocomplete="new-password"' }) + UI.field({ k: 'n1', label: 'New password', type: 'password', required: true, col: 'c6', attrs: 'autocomplete="new-password" minlength="8"', help: 'At least 8 characters' }) +
        UI.field({ k: 'n2', label: 'Repeat new password', type: 'password', required: true, col: 'c6', attrs: 'autocomplete="new-password"' }) + '</div><div style="display:flex;justify-content:flex-end;margin-top:12px"><button class="btn-primary" id="pwSave">Change password</button></div></div>';
    }
    b.innerHTML = h; b.onclick = null;
    if (tab === 'me' && Auth.user().role === 'admin') addPwToggles(U.qs('#pwF'));
    if (tab === 'me' && U.qs('#myPw')) savedPassword(U.qs('#myPw'), Auth.user().id);
    if (tab !== 'users') UI.actions([]);
    if (tab === 'backup') backupInit();
  }

  /* Show/hide (eye) buttons for the Admin's change-password fields and the Add / Edit user password field. They only reveal what is in the box (typed, or
     filled in by the browser): the stored password is a one-way hash and is never sent to the page. */
  var EYE = '<svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/>';
  var EYE_ON = EYE + '</svg>', EYE_OFF = EYE + '<path d="M4 4l16 16"/></svg>';
  function setPwShown(input, btn, shown) {
    var name = input.closest('.form-field').querySelector('label').textContent.replace(/\*|\(.*\)/g, '').trim().toLowerCase();
    input.type = shown ? 'text' : 'password';
    btn.innerHTML = shown ? EYE_OFF : EYE_ON;
    btn.title = (shown ? 'Hide ' : 'Show ') + name;
    btn.setAttribute('aria-label', btn.title);
    btn.setAttribute('aria-pressed', shown ? 'true' : 'false');
  }
  function addPwToggles(root) {
    root.querySelectorAll('input[type=password]').forEach(function (input) {
      var wrap = document.createElement('div'), btn = document.createElement('button');
      wrap.className = 'pw-wrap'; btn.type = 'button'; btn.className = 'pw-eye';
      input.setAttribute('autocapitalize', 'off'); input.setAttribute('spellcheck', 'false');
      input.parentNode.insertBefore(wrap, input); wrap.appendChild(input); wrap.appendChild(btn);
      btn.onclick = function () { setPwShown(input, btn, input.type === 'password'); };
      setPwShown(input, btn, false);
    });
  }

  // the toast sits in the bottom-right corner and can be off-screen, so the Save button itself also confirms
  function flash(id) { var bt = document.getElementById(id); if (!bt) return; var old = bt.textContent; bt.textContent = 'Saved ✓'; setTimeout(function () { if (bt.textContent === 'Saved ✓') bt.textContent = old; }, 2500); }
  U.qs('#sBody').addEventListener('click', async function (e) {
    var t = e.target;
    var guard = (t.id === 'gSave' || t.id === 'nSave' || t.id === 'pwSave') ? t : null;   // one click = one save (no double submit)
    if (guard) { if (guard.disabled) return; guard.disabled = true; }
    try {
      if (t.id === 'gSave') {
        var b = U.qs('#sBody'); if (!UI.validate(b)) return;
        var co = UI.read(U.qs('#gCo')), q = UI.read(U.qs('#gQ'));
        cfg.company = Object.assign(cfg.company, co); cfg.company.gstin = (co.gstin || '').toUpperCase();
        cfg.tax.homeState = q.homeState; cfg.tax.defaultGst = Number(q.defaultGst);
        cfg.quotation = { validityDays: q.validityDays, paymentTerms: q.paymentTerms, deliveryEstimate: q.deliveryEstimate, terms: q.terms };
        await DB.saveSettings(cfg); await Svc.log('settings', '', 'update', 'Company & default settings updated'); UI.toast('Settings saved', 'ok'); flash('gSave');
      }
      if (t.id === 'nSave') {
        var f = U.qs('#nF'); if (!UI.validate(f)) return;
        var v = UI.read(f); cfg.numbering = Object.assign(cfg.numbering, v, { pad: Math.min(6, Math.max(3, v.pad || 4)) });
        await DB.saveSettings(cfg); await Svc.log('settings', '', 'update', 'Numbering updated'); UI.toast('Numbering saved', 'ok'); draw(); flash('nSave');
      }
      if (t.id === 'pwSave') {
        var pf = U.qs('#pwF'); if (!UI.validate(pf)) return; var p = UI.read(pf);
        if (p.n1.length < 8) return UI.setErr(pf.querySelector('[data-k=n1]'), 'At least 8 characters');
        if (p.n1 !== p.n2) return UI.setErr(pf.querySelector('[data-k=n2]'), 'Passwords do not match');
        // the server checks the current password and records the change in the activity log
        try { await Auth.changePassword(p.cur, p.n1); }
        catch (pe) { if (pe.code === 'BAD_PASSWORD') return UI.setErr(pf.querySelector('[data-k=cur]'), 'Incorrect password'); throw pe; }
        UI.toast('Password changed', 'ok'); setTimeout(function () { location.reload(); }, 600);
      }
    } catch (ex) { UI.fail(ex); }
    finally { if (guard) guard.disabled = false; }
  });


  /* ── Roles: add, change and remove roles (the five built-in roles are fixed) ── */
  var PG = { Companies: 'Hotels', Calls: 'Calls & follow-ups' };
  var PN = { leads: 'customers', companies: 'hotels', enquiries: 'enquiries', calls: 'calls', quotations: 'quotations', orders: 'orders', production: 'production batches', dispatch: 'dispatch records', reports: 'reports', products: 'products' };
  var PA = { view: 'View', create: 'Create', edit: 'Edit', delete: 'Delete', import: 'Import', export: 'Export', merge: 'Merge', send: 'Send', approve: 'Approve', status: 'Change status of', cancel: 'Cancel', qc: 'Quality check on', override: 'Override' };
  var PX = { 'dashboard.view': 'View dashboard', 'settings.view': 'View settings', 'settings.edit': 'Change settings', 'settings.users': 'Manage users and roles', 'settings.backup': 'Backup & restore', 'activity.view': 'View activity log', 'records.all': 'See all records (not just own)', 'production.edit': 'Update production batches', 'dispatch.create': 'Create dispatch records', 'dispatch.edit': 'Edit dispatch records', 'products.edit': 'Edit products' };
  function permLabel(p) { if (PX[p]) return PX[p]; var a = p.split('.'); return (PA[a[1]] || a[1]) + ' ' + (PN[a[0]] || a[0]); }
  function roleForm(role, done) {
    var isAdminRole = !!role && role.key === 'admin';
    var r = role || { label: '', desc: '', active: true }, has = {};
    if (role && !isAdminRole) Auth.PERMISSIONS.forEach(function (g) { g[1].forEach(function (p) { if (Auth.roleCan(role.key, p)) has[p] = 1; }); }); else has['dashboard.view'] = 1;
    var grid = isAdminRole ? '<p class="muted" style="font-size:13px;margin:4px 0 0">The Admin role always has full access, so its permissions cannot be changed. You can rename it.</p>' : Auth.PERMISSIONS.map(function (g) {
      return '<div style="margin:10px 0 4px;font-weight:700;font-size:11px;text-transform:uppercase;letter-spacing:.05em;color:var(--text-mid)">' + esc(PG[g[0]] || g[0]) + '</div><div style="display:grid;grid-template-columns:repeat(auto-fill,minmax(210px,1fr));gap:2px 12px">' +
        g[1].map(function (p) { return '<label class="check-row" style="text-transform:none;letter-spacing:0;font-size:13px;font-weight:500"><input type="checkbox" data-perm="' + p + '"' + (has[p] ? ' checked' : '') + (p === 'dashboard.view' ? ' disabled checked' : '') + '> ' + esc(permLabel(p)) + '</label>'; }).join('') + '</div>';
    }).join('');
    UI.modal({ title: role ? 'Edit role' : 'Add new role', size: 'lg', sub: 'Choose what people with this role may do. Which customers someone sees is decided by who the customer is Assigned To, not by the role.',
      body: '<div class="fgrid" id="rf">' + UI.field({ k: 'label', label: 'Role name', required: true, value: r.label, col: 'c6', attrs: 'maxlength="40"', placeholder: 'e.g. Purchase Manager' }) +
        UI.field({ k: 'active', label: 'Status', type: 'select', options: [{ value: '1', label: 'Active' }, { value: '0', label: 'Inactive (cannot be given to new users)' }], value: r.active === false ? '0' : '1', placeholder: null, col: 'c6', attrs: isAdminRole ? 'disabled' : '' }) +
        UI.field({ k: 'desc', label: 'Description', value: r.desc, col: 'c12', attrs: 'maxlength="120"' }) + '</div><label class="form-label" style="margin-top:12px">Permissions</label><div id="rp">' + grid + '</div>',
      actions: [{ label: 'Cancel' }, { label: role ? 'Save role' : 'Add role', cls: 'btn-primary', onClick: async function (m) {
        var f = m.el.querySelector('#rf'); if (!UI.validate(f)) return false; var v = UI.read(f);
        var perms = U.qsa('#rp [data-perm]', m.el).filter(function (c) { return c.checked; }).map(function (c) { return c.dataset.perm; });
        try { await Api.post('roles.php', { action: 'save', key: role ? role.key : undefined, label: v.label, desc: v.desc, perms: perms, active: isAdminRole ? true : v.active === '1' }); } catch (ex) { UI.setErr(f.querySelector('[data-k=label]'), ex.message); return false; }
        await Svc.log('settings', '', 'roles', (role ? 'Changed role ' : 'Added role ') + v.label);
        UI.toast('Role saved', 'ok'); if (done) done();
      } }] });
  }
  function manageRoles() {
    var members = function (k) { return L.users.filter(function (u) { return u.role === k; }); };
    var body = '<div class="table-wrap"><table class="data-table" style="min-width:0"><thead><tr><th>Role name</th><th class="r">Assigned users</th><th>Status</th><th></th></tr></thead><tbody>' + Object.keys(Auth.ROLES).map(function (k) {
      var r = Auth.ROLES[k], n = members(k).length;
      return '<tr><td><strong>' + esc(r.label) + '</strong>' + (k === 'admin' ? ' <span class="tag">Default</span>' : '') + '<div class="muted" style="font-size:12px;margin-top:2px">' + esc(r.desc || '') + '</div></td><td class="r">' + n + '</td><td>' + UI.badge(r.active === false ? 'Inactive' : 'Active') + '</td>' +
        '<td class="actions" style="white-space:nowrap"><button class="btn-ghost btn-xs" data-redit="' + k + '">Edit</button>' + (k === 'admin' ? '' : '<button class="btn-ghost btn-xs" style="color:var(--danger)" data-rdel="' + k + '">Delete</button>') + '</td></tr>';
    }).join('') + '</tbody></table></div><p class="muted" style="font-size:12px;margin:10px 0 0">A role that users still have cannot be deleted — reassign those users first. Deleting a role never deletes user accounts. The Admin role cannot be deleted.</p>';
    var m = UI.modal({ title: 'Manage roles', size: 'lg', body: body, actions: [{ label: 'Close' }, { label: '+ Add new role', cls: 'btn-primary', onClick: function () { setTimeout(function () { roleForm(null, function () { location.reload(); }); }, 50); } }] });
    m.el.addEventListener('click', async function (e) {
      var ed = e.target.closest('[data-redit]'), del = e.target.closest('[data-rdel]');
      if (ed) { var k = ed.dataset.redit; setTimeout(function () { roleForm(Object.assign({ key: k }, Auth.ROLES[k]), function () { location.reload(); }); }, 50); }
      if (del) {
        var key = del.dataset.rdel, mem = members(key);
        if (mem.length) return UI.toast(mem.length + ' user' + (mem.length === 1 ? '' : 's') + ' (' + mem.slice(0, 4).map(function (u) { return u.name; }).join(', ') + (mem.length > 4 ? '…' : '') + ') ' + (mem.length === 1 ? 'has' : 'have') + ' this role. Reassign ' + (mem.length === 1 ? 'them' : 'them') + ' to another role first, then delete it.', 'warn', 8000);
        if (await UI.confirm('Delete the role "' + Auth.ROLES[key].label + '"? User accounts are not affected.', { danger: true, ok: 'Delete' })) {
          try { await Api.post('roles.php', { action: 'remove', key: key }); await Svc.log('settings', '', 'roles', 'Deleted role ' + Auth.ROLES[key].label); UI.toast('Role deleted', 'ok'); location.reload(); } catch (ex) { UI.fail(ex); }
        }
      }
    });
  }

  /* An existing password cannot be shown: only its one-way hash is stored. This box says so and holds no value (no
     data-k, so it is never read or saved). */
  var EXISTING_PW = '<div class="form-field c12"><label for="uCurPw">Current / existing password</label><input id="uCurPw" type="text" disabled placeholder="Stored securely — cannot be viewed"><span class="field-help">Only a one-way hash is saved, so nobody can see this password. If it is forgotten, set a new one below.</span></div>';

  function copyText(text, host) {
    var fallback = function () {
      var ta = document.createElement('textarea'); ta.value = text; ta.style.position = 'fixed'; ta.style.opacity = '0';
      host.appendChild(ta); ta.select();
      var done = false; try { done = document.execCommand('copy'); } catch (e) {}
      ta.remove(); return done;
    };
    if (!navigator.clipboard || !window.isSecureContext) return Promise.resolve(fallback());
    return navigator.clipboard.writeText(text).then(function () { return true; }, fallback);
  }
  /* Copy button beside the eye, for a password the admin is typing but has not saved yet. It only ever holds what is
     in that box; the password is not stored or logged by copying it. */
  var COPY = '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="9" y="9" width="12" height="12" rx="2"/><path d="M5 15H4a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1h10a1 1 0 0 1 1 1v1"/></svg>';
  function addPwCopy(input, host) {
    var btn = document.createElement('button');
    btn.type = 'button'; btn.className = 'pw-copy'; btn.innerHTML = COPY; btn.title = 'Copy the typed password'; btn.setAttribute('aria-label', btn.title);
    input.parentNode.classList.add('has-copy'); input.parentNode.insertBefore(btn, input.nextSibling);
    btn.onclick = function () {
      var typed = input.value.trim();   // the form saves the value without surrounding spaces
      if (typed.length < 8) return UI.toast('Type a password of at least 8 characters first.', 'warn');
      copyText(typed, host).then(function (done) {
        UI.toast(done ? 'Password copied. It works only after you press Save user. Paste it only to this user.' : 'Could not copy. Show the password and copy it by hand.', done ? 'ok' : 'warn', 6000);
      });
    };
  }
  /* ── View a saved password (built-in Admin only; off until bin/enable-password-view.php is run) ──
     The value is fetched for exactly one user id and is dropped from the page as soon as it is hidden or the screen is closed. */
  var vaultOn = false;
  async function savedPassword(input, userId) {
    if (Auth.user().role !== 'admin') return;
    var st;
    try { st = await Api.post('password-view.php', { action: 'status', userId: userId }); } catch (e) { return; }
    if (!st.enabled) return;
    var help = input.closest('.form-field').querySelector('.field-help');
    input.disabled = false; input.readOnly = true; input.value = '';
    if (!st.available) {
      input.disabled = true; input.placeholder = 'Not available yet';
      help.textContent = 'This password was set before viewing was switched on, so only its hash exists. It appears here after the next change or reset.';
      return;
    }
    input.placeholder = 'Hidden. Press the eye to view';
    help.textContent = 'Press the eye to view. Viewing is recorded in the activity log.';
    var wrap = input.parentNode.classList.contains('pw-wrap') ? input.parentNode : null;
    if (!wrap) { wrap = document.createElement('div'); wrap.className = 'pw-wrap'; input.parentNode.insertBefore(wrap, input); wrap.appendChild(input); }
    wrap.querySelectorAll('button').forEach(function (b) { b.remove(); });
    wrap.classList.remove('has-copy');
    var eye = document.createElement('button');
    eye.type = 'button'; eye.className = 'pw-eye pw-view'; wrap.appendChild(eye);
    var paint = function (shown) { eye.innerHTML = shown ? EYE_OFF : EYE_ON; eye.title = shown ? 'Hide saved password' : 'View saved password'; eye.setAttribute('aria-label', eye.title); };
    var hide = function () {
      input.value = ''; wrap.classList.remove('has-copy');
      var c = wrap.querySelector('.pw-copy'); if (c) c.remove();
      paint(false);
    };
    paint(false);
    var busy = false;
    eye.onclick = async function () {
      if (input.value) return hide();
      if (busy) return;
      busy = true; eye.disabled = true;
      try {
        var r = await Api.post('password-view.php', { action: 'reveal', userId: userId });
        input.value = r.password; paint(true);
        addPwCopy(input, wrap.closest('.prod-modal') || document.body);
      } catch (e) {
        UI.fail(e);
      } finally {
        busy = false; eye.disabled = false;
      }
    };
  }

  /* Shown once, right after a user is created, from what the admin just typed. Nothing keeps it after the box is closed. */
  function showInitialPassword(username, password) {
    var om = UI.modal({ title: 'User created', body: '<p style="font-size:13px;margin:0 0 12px">Give <strong>@' + esc(username) + '</strong> this password now. ' + (vaultOn ? 'You can view it again later from this user\'s edit screen.' : '<strong>It is shown only once</strong>: after you close this box it cannot be viewed again.') + '</p>' +
      '<div class="fgrid"><div class="form-field c12"><label for="uInitPw">Initial password</label><input id="uInitPw" type="password" readonly autocomplete="off"></div></div>',
      actions: [{ label: 'Done' }, { label: 'Copy password', cls: 'btn-primary', onClick: function (m) {
        copyText(password, m.el).then(function (done) { UI.toast(done ? 'Password copied' : 'Could not copy. Show the password and copy it by hand.', done ? 'ok' : 'warn'); });
        return false;
      } }] });
    om.el.querySelector('#uInitPw').value = password;
    addPwToggles(om.el);
  }

  function editUser(u) {
    var isNew = !u; u = u || { role: 'sales', active: true };
    var self = !isNew && u.id === Auth.user().id;
    var um = UI.modal({ title: isNew ? 'Add user' : u.name, body: '<div class="fgrid" id="uf">' + UI.field({ k: 'name', label: 'Full name', required: true, value: u.name, col: 'c6' }) +
      UI.field({ k: 'username', label: 'Username', required: true, value: u.username, col: 'c6', attrs: isNew ? 'autocomplete="off"' : 'disabled' }) +
      UI.field({ k: 'email', label: 'Email', type: 'email', value: u.email, col: 'c6' }) + UI.field({ k: 'phone', label: 'Phone', type: 'tel', value: u.phone, col: 'c6' }) +
      UI.field({ k: 'role', label: 'Role', type: 'select', required: true, value: u.role, placeholder: null, col: 'c6', attrs: self ? 'disabled' : '', options: Object.keys(Auth.ROLES).filter(function (k) { return Auth.ROLES[k].active !== false || k === u.role; }).map(function (k) { return { value: k, label: Auth.ROLES[k].label + (Auth.ROLES[k].active === false ? ' (inactive)' : '') }; }), help: self ? '' : 'Add, rename or delete roles from Manage roles on the Users tab.' }) +
      UI.field({ k: 'active', label: 'Active (can sign in)', type: 'checkbox', value: u.active !== false, col: 'c6', attrs: self ? 'disabled' : '' }) +
      (isNew ? '' : EXISTING_PW) +
      UI.field({ k: 'pw', label: isNew ? 'Password' : 'Reset password (leave blank to keep)', type: 'password', required: isNew, col: 'c12', attrs: 'autocomplete="new-password"', help: 'At least 8 characters. The user should change it after first sign-in.' }) + '</div>',
      actions: (isNew || self ? [] : [{ label: 'Remove user', cls: 'btn-ghost danger', onClick: async function () {
        if (!await UI.confirm('Remove ' + u.name + ' (@' + u.username + ')?\nThey will no longer be able to sign in, and the account cannot be restored. Their past activity log entries are kept.', { danger: true, ok: 'Remove user' })) return false;
        await DB.remove('users', u.id);   // the server refuses if any customer, hotel or record still names this user
        await Svc.log('user', u.id, 'delete', 'Removed user ' + u.name + ' (@' + u.username + ')');
        UI.toast('User removed', 'ok'); reload();
      } }]).concat([{ label: 'Cancel' }, { label: 'Save user', cls: 'btn-primary', onClick: async function (m) {
        var f = m.el.querySelector('#uf'); if (!UI.validate(f)) return false; var v = UI.read(f);
        if (isNew) { v.username = v.username.toLowerCase(); if (!/^[a-z0-9._-]{3,30}$/.test(v.username)) { UI.setErr(f.querySelector('[data-k=username]'), '3–30 letters, digits, . _ -'); return false; } if (L.users.some(function (x) { return x.username === v.username; })) { UI.setErr(f.querySelector('[data-k=username]'), 'Username taken'); return false; } }
        if (v.pw && v.pw.length < 8) { UI.setErr(f.querySelector('[data-k=pw]'), 'At least 8 characters'); return false; }
        var un = isNew ? v.username : u.username, rec = { name: v.name, email: v.email, phone: v.phone };
        if (!self) { rec.role = v.role; rec.active = v.active; }
        if (!self && u.role === 'admin' && (v.role !== 'admin' || !v.active) && L.users.filter(function (x) { return x.role === 'admin' && x.active !== false; }).length < 2) { UI.toast('Keep at least one active admin', 'warn'); return false; }
        if (v.pw) { rec.password = v.pw; rec.mustChangePassword = !self; }   // hashed (bcrypt) by the server; never stored or sent back in clear
        if (isNew) { rec.username = un; await DB.create('users', rec); } else await DB.update('users', u.id, rec);
        await Svc.log('user', u.id || '', isNew ? 'create' : 'update', (isNew ? 'Added user ' : 'Updated user ') + v.name + ' (' + Auth.ROLES[v.role || u.role].label + ')' + (v.pw && !isNew ? ' · password reset' : ''));
        UI.toast('User saved', 'ok'); reload();
        if (isNew) setTimeout(function () { showInitialPassword(un, v.pw); }, 0);
      } }]) });
    var rm = [].find.call(um.el.querySelectorAll('.prod-modal-foot button'), function (x) { return x.textContent === 'Remove user'; });
    if (rm) rm.style.marginRight = 'auto';   // keep the destructive button apart from Save
    addPwToggles(um.el);
    addPwCopy(um.el.querySelector('[data-k=pw]'), um.el);
    if (!isNew) savedPassword(um.el.querySelector('#uCurPw'), u.id);
  }

  function backupInit() {
    var last = DB.flag('lastBackupAt'); U.qs('#bLast').textContent = last ? 'Last backup downloaded: ' + U.fmtDT(last) : 'No backup file downloaded yet.';
    Promise.all([DB.stats(), Files.usage()]).then(function (r) { var s = r[0], u = r[1]; U.qs('#bUse').innerHTML = '<dl class="kv"><dt>Records</dt><dd>' + s.records.toLocaleString() + ' rows · database ' + (s.dbBytes / 1048576).toFixed(2) + ' MB (MySQL)</dd><dt>Files</dt><dd>' + u.count + ' files · ' + (u.bytes / 1048576).toFixed(1) + ' MB (server storage)</dd></dl>'; })
      .catch(function (ex) { U.qs('#bUse').textContent = 'Could not read usage: ' + ex.message; });
    U.qs('#bExport').onclick = async function () {
      var btn = this; btn.disabled = true; btn.textContent = 'Preparing…';
      try {
        var data = await DB.exportAll(); if (U.qs('#bFiles').checked) data.files = await Files.exportAll();
        U.download('ista-backup-' + U.today() + '.json', JSON.stringify(data), 'application/json');
        DB.flag('lastBackupAt', U.nowISO()); await Svc.log('settings', '', 'backup', 'Backup downloaded' + (data.files ? ' with ' + data.files.length + ' files' : ''));
        UI.toast('Backup downloaded', 'ok'); backupInit();
      } catch (ex) { UI.fail(ex); }
      btn.disabled = false; btn.textContent = '⬇ Download backup (.json)';
    };
    U.qs('#bImport').onchange = async function () {
      var f = this.files[0]; this.value = ''; if (!f) return;
      try {
        var data = JSON.parse(await f.text());
        if (data.app !== 'ista-crm') throw new Error('This is not an ISTA backup file.');
        var n = Object.keys(data.collections).reduce(function (s, k) { return s + (data.collections[k] || []).length; }, 0);
        if (!await UI.confirm('Restore backup from ' + U.fmtDT(data.exportedAt) + '?\n' + n + ' records' + (data.files ? ' and ' + data.files.length + ' files' : ' (no files in this backup — current files are kept)') + '.\nAll current data in the database will be replaced.', { danger: true, ok: 'Restore' })) return;
        var rep = await DB.importAll(data);
        if (data.files) {
          if (rep.signedOut) UI.toast('Records restored, but your account is not in this backup, so the attachments could not be restored. Sign in again and restore the file once more.', 'warn', 9000);
          else await Files.importAll(data.files, true);
        }
        if (rep.warnings && rep.warnings.length) console.warn('Restore warnings', rep.warnings);
        UI.toast('Backup restored' + (rep.warnings && rep.warnings.length ? ' (' + rep.warnings.length + ' value(s) adjusted — see browser console)' : '') + ' — please sign in again', 'ok'); setTimeout(function () { Auth.logout(); }, 1200);
      } catch (ex) { UI.fail(ex.name === 'SyntaxError' ? new Error('The file is not valid JSON.') : ex); }
    };
    U.qs('#bOrphans').onclick = async function () {
      var s = await DB.snapshot(), all = await Files.all(), ids = {};
      ['enquiries', 'companies', 'orders', 'batches', 'dispatches', 'quotations', 'products'].forEach(function (c) { s[c].forEach(function (r) { ids[r.id] = 1; }); });
      s.enquiries.forEach(function (e) { e.items.forEach(function (i) { ids[i.id] = 1; }); });
      var orphan = all.filter(function (f) { return !ids[f.ownerId]; });
      if (!orphan.length) return UI.toast('No orphan files found', 'ok');
      if (!await UI.confirm('Delete ' + orphan.length + ' orphan file(s) (' + (U.sum(orphan, 'size') / 1048576).toFixed(1) + ' MB)?', { danger: true })) return;
      for (var i = 0; i < orphan.length; i++) await Files.remove(orphan[i].id);
      UI.toast(orphan.length + ' files removed', 'ok'); backupInit();
    };
    U.qs('#bClear').onclick = async function () {
      var v = await UI.prompt('Clear transaction data', 'Type CLEAR to confirm', { required: true, ok: 'Clear data' }); if (v !== 'CLEAR') { if (v !== null) UI.toast('Not cleared — you must type CLEAR', 'warn'); return; }
      await DB.wipe(true); await Files.clearAll(); DB.flag('demo', false); await DB.log({ entity: 'settings', action: 'wipe', summary: 'Transaction data cleared (masters kept)' }); UI.toast('Transaction data cleared', 'ok'); setTimeout(function () { U.go('index.php'); }, 800);
    };
    U.qs('#bReset').onclick = async function () {
      var v = await UI.prompt('Factory reset', 'Type RESET to wipe everything', { required: true, ok: 'Reset' }); if (v !== 'RESET') { if (v !== null) UI.toast('Not reset — you must type RESET', 'warn'); return; }
      await Files.clearAll(); await DB.wipe(false); Auth.logout();   // files first: wiping the users table ends this admin's session
    };
  }
  async function reload() { await load(); draw(); }
  if (Auth.user().role === 'admin') { try { vaultOn = (await Api.post('password-view.php', { action: 'status' })).enabled; } catch (e) {} }
  await load(); tabs(); draw();
});
