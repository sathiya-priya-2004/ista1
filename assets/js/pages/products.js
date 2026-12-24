/* ISTA — Product catalogue, categories and category-scoped specification fields */
App.page(async function () {
  var tab = U.param('tab') || 'products', L, fields, esc = U.esc, canEdit = Auth.can('products.edit');
  var TYPES = [{ value: 'text', label: 'Text' }, { value: 'number', label: 'Number' }, { value: 'select', label: 'Dropdown' }, { value: 'textarea', label: 'Long text' }, { value: 'checkbox', label: 'Yes / No' }];
  async function load() { L = await UI.lookups(); fields = (await DB.list('specFields')).sort(U.by('sort')); }
  function actions() {
    UI.actions(tab === 'products' ? [{ label: '+ Add product', cls: 'btn-primary', perm: 'products.edit', onClick: function () { editProduct(null); } }]
      : tab === 'categories' ? [{ label: '+ Add category', cls: 'btn-primary', perm: 'products.edit', onClick: function () { editCat(null); } }]
      : [{ label: '+ Add field', cls: 'btn-primary', perm: 'products.edit', onClick: function () { editField(null); } }]);
  }
  function tabs() { UI.tabs(U.qs('#catTabs'), [{ key: 'products', label: 'Products', count: L.products.length }, { key: 'categories', label: 'Categories', count: L.categories.length }, { key: 'fields', label: 'Specification fields', count: fields.length }], tab, function (k) { tab = k; history.replaceState(null, '', U.url('products.php', k === 'products' ? {} : { tab: k })); actions(); draw(); }); }
  function catNames(ids) { return (ids || []).map(function (i) { return (L.categoryMap[i] || {}).name; }).filter(Boolean); }
  function draw() {
    var box = U.qs('#catBody'); box.innerHTML = '<div id="cT"></div>'; var el = U.qs('#cT');
    if (tab === 'products') UI.table(el, { id: 'products', rows: L.products.slice().sort(U.by('name')), exportName: 'ista_products', searchKeys: ['name', 'sku', 'description'],
      filters: [{ key: 'categoryId', label: 'Category', options: L.categories.map(function (c) { return { value: c.id, label: c.name }; }) }, { key: 'active', label: 'Status', options: [{ value: 'y', label: 'Active' }, { value: 'n', label: 'Inactive' }], test: function (r, v) { return (r.active !== false) === (v === 'y'); } }],
      columns: [{ key: 'name', label: 'Product', render: function (p) { return '<strong>' + esc(p.name) + '</strong><span class="sub mono">' + esc(p.sku || '') + '</span>'; } },
        { key: 'categoryId', label: 'Category', sort: function (p) { return (L.categoryMap[p.categoryId] || {}).name; }, render: function (p) { var c = L.categoryMap[p.categoryId] || {}; return (c.icon || '') + ' ' + esc(c.name || '—'); }, csv: function (p) { return (L.categoryMap[p.categoryId] || {}).name; } },
        { key: 'unit', label: 'Unit' },
        { key: 'defaults', label: 'Standard specifications', sort: false, render: function (p) { return '<div class="spec-list">' + Object.keys(p.defaults || {}).filter(function (k) { return p.defaults[k] !== ''; }).map(function (k) { var f = fields.find(function (x) { return x.key === k; }); return '<span class="spec-chip">' + esc(f ? f.label : k) + ': <b>' + esc(p.defaults[k]) + '</b></span>'; }).join('') + '</div>'; }, csv: function (p) { return JSON.stringify(p.defaults || {}); } },
        { key: 'active', label: 'Status', render: function (p) { return UI.badge(p.active === false ? 'Inactive' : 'Active'); } }],
      onRow: function (p) { editProduct(p); }, empty: UI.empty('🧵', 'No products', 'Add beds, linen, pillows, towels…') });
    if (tab === 'categories') UI.table(el, { id: 'cats', rows: L.categories.slice().sort(U.by('sort')), searchKeys: ['name'],
      columns: [{ key: 'name', label: 'Category', render: function (c) { return (c.icon || '') + ' <strong>' + esc(c.name) + '</strong>'; } },
        { key: 'np', label: 'Products', cls: 'r', sort: false, render: function (c) { return L.products.filter(function (p) { return p.categoryId === c.id; }).length; } },
        { key: 'nf', label: 'Spec fields', cls: 'r', sort: false, render: function (c) { return fields.filter(function (f) { return (f.categoryIds || []).indexOf(c.id) >= 0; }).length; } },
        { key: 'active', label: 'Status', render: function (c) { return UI.badge(c.active === false ? 'Inactive' : 'Active'); } }],
      onRow: function (c) { editCat(c); } });
    if (tab === 'fields') UI.table(el, { id: 'fields', rows: fields, searchKeys: ['label', 'key', 'help'],
      filters: [{ key: 'cat', label: 'Category', options: L.categories.map(function (c) { return { value: c.id, label: c.name }; }), test: function (r, v) { return (r.categoryIds || []).indexOf(v) >= 0; } }],
      columns: [{ key: 'label', label: 'Field', render: function (f) { return '<strong>' + esc(f.label) + '</strong>' + (f.required ? ' <span class="req">*</span>' : '') + '<span class="sub mono">' + esc(f.key) + '</span>'; } },
        { key: 'type', label: 'Type', render: function (f) { return esc((TYPES.find(function (t) { return t.value === f.type; }) || {}).label || f.type) + (f.type === 'select' ? '<span class="sub">' + esc((f.options || []).join(', ')).slice(0, 80) + '</span>' : ''); } },
        { key: 'cats', label: 'Applies to', sort: false, render: function (f) { return UI.tags(catNames(f.categoryIds)); }, csv: function (f) { return catNames(f.categoryIds).join('; '); } },
        { key: 'sort', label: 'Order', cls: 'r' }, { key: 'active', label: 'Status', render: function (f) { return UI.badge(f.active === false ? 'Inactive' : 'Active'); } }],
      onRow: function (f) { editField(f); } });
  }
  function ro(m) { if (!canEdit) m.el.querySelectorAll('.prod-modal-body input,.prod-modal-body select,.prod-modal-body textarea').forEach(function (x) { x.disabled = true; }); }

  function editProduct(p) {
    var isNew = !p; p = p || { active: true, unit: 'Piece', defaults: {}, categoryId: (L.categories[0] || {}).id };
    var pid = p.id || U.uid('prd');
    var specHTML = function (catId, vals) {
      var fs = fields.filter(function (f) { return f.active !== false && (f.categoryIds || []).indexOf(catId) >= 0; });
      return fs.length ? '<div class="spec-grid">' + fs.map(function (f) { return f.type === 'select' ? '<div class="form-field"><label>' + esc(f.label) + '</label><select data-spec="' + f.key + '">' + UI.opts(f.options || [], vals[f.key], '—') + '</select></div>' : '<div class="form-field"><label>' + esc(f.label) + '</label><input data-spec="' + f.key + '" type="' + (f.type === 'number' ? 'number' : 'text') + '" value="' + esc(vals[f.key] == null ? '' : vals[f.key]) + '"></div>'; }).join('') + '</div>' : '<p class="muted" style="font-size:12px">No spec fields for this category.</p>';
    };
    var m = UI.modal({ title: isNew ? 'Add product' : p.name, size: 'lg', body: '<div class="fgrid" id="pf">' +
      UI.field({ k: 'name', label: 'Product name', required: true, value: p.name, col: 'c8' }) + UI.field({ k: 'sku', label: 'SKU / code', value: p.sku, col: 'c4' }) +
      UI.field({ k: 'categoryId', label: 'Category', type: 'select', options: L.categories.map(function (c) { return { value: c.id, label: c.name }; }), value: p.categoryId, required: true, col: 'c4' }) +
      UI.field({ k: 'unit', label: 'Unit', type: 'select', options: L.units.map(function (u) { return u.name; }), value: p.unit, placeholder: null, col: 'c4' }) +
      UI.field({ k: 'active', label: 'Active (available for enquiries)', type: 'checkbox', value: p.active !== false, col: 'c4' }) +
      UI.field({ k: 'description', label: 'Description (shown on quotations)', type: 'textarea', value: p.description, rows: 2, col: 'c12' }) +
      '<div class="c12"><label class="form-label">Standard specifications</label><div id="pSpecs">' + specHTML(p.categoryId, p.defaults || {}) + '</div></div>' +
      '<div class="c12"><label class="form-label">Product images</label><div id="pGal"></div></div></div>',
      actions: [{ label: 'Close' }].concat(!isNew && canEdit ? [{ label: 'Delete', cls: 'btn-secondary danger', onClick: async function () {
        var used = (await DB.list('enquiries', function (e) { return e.items.some(function (i) { return i.productId === p.id; }); })).length;
        if (used) { UI.toast('Used in ' + used + ' enquiries — mark it inactive instead.', 'warn', 5000); return false; }
        var inQ = (await DB.list('quotations', function (q) { return q.revisions.some(function (r) { return (r.items || []).some(function (i) { return i.productId === p.id; }); }); })).length +
          (await DB.list('orders', function (o) { return (o.items || []).some(function (i) { return i.productId === p.id; }); })).length;
        if (inQ) { UI.toast('Used in ' + inQ + ' quotation(s)/order(s) — mark it inactive instead.', 'warn', 5000); return false; }
        if (!await UI.confirm('Delete ' + p.name + '?', { danger: true })) return false; await DB.remove('products', p.id); await Svc.log('product', p.id, 'delete', 'Deleted product ' + p.name); reload();
      } }] : []).concat(canEdit ? [{ label: 'Save', cls: 'btn-primary', onClick: async function (mm) {
        var f = mm.el.querySelector('#pf'); if (!UI.validate(f)) return false;
        var v = UI.read(f); v.defaults = {}; U.qsa('[data-spec]', f).forEach(function (el) { if (el.value !== '') v.defaults[el.dataset.spec] = el.type === 'number' ? Number(el.value) : el.value; });
        if (L.products.some(function (x) { return x.id !== p.id && U.normName(x.name) === U.normName(v.name); })) { UI.toast('A product with this name already exists', 'warn'); return false; }
        if (isNew) { v.id = pid; await DB.create('products', v); } else await DB.update('products', p.id, v);
        await Svc.log('product', pid, isNew ? 'create' : 'update', (isNew ? 'Added' : 'Updated') + ' product ' + v.name); UI.toast('Saved', 'ok'); reload();
      } }] : []) });
    ro(m);
    Files.gallery(m.el.querySelector('#pGal'), { ownerType: 'product', ownerId: pid, accept: 'image', editable: canEdit, emptyText: 'No images.' });
    m.el.querySelector('[data-k=categoryId]').addEventListener('change', function (e) { m.el.querySelector('#pSpecs').innerHTML = specHTML(e.target.value, {}); });
  }
  function editCat(c) {
    var isNew = !c; c = c || { active: true, sort: L.categories.length, icon: '🧵' };
    var m = UI.modal({ title: isNew ? 'Add category' : c.name, size: 'sm', body: '<div class="fgrid" id="cf">' + UI.field({ k: 'name', label: 'Name', required: true, value: c.name, col: 'c8' }) + UI.field({ k: 'icon', label: 'Icon', value: c.icon, col: 'c4' }) +
      UI.field({ k: 'sort', label: 'Display order', type: 'number', value: c.sort, col: 'c6' }) + UI.field({ k: 'active', label: 'Active', type: 'checkbox', value: c.active !== false, col: 'c6' }) + '</div>',
      actions: [{ label: 'Close' }].concat(!isNew && canEdit ? [{ label: 'Delete', cls: 'btn-secondary danger', onClick: async function () { var why = await Svc.canDelete('categories', c.id); if (why) { UI.toast(why, 'warn', 5000); return false; } if (!await UI.confirm('Delete category ' + c.name + '?', { danger: true })) return false; await DB.remove('categories', c.id); reload(); } }] : [])
        .concat(canEdit ? [{ label: 'Save', cls: 'btn-primary', onClick: async function (mm) { var f = mm.el.querySelector('#cf'); if (!UI.validate(f)) return false; var v = UI.read(f); if (isNew) await DB.create('categories', v); else await DB.update('categories', c.id, v); await Svc.log('product', c.id || '', 'category', 'Category ' + v.name + ' saved'); reload(); } }] : []) });
    ro(m);
  }
  function editField(f) {
    var isNew = !f; f = f || { type: 'text', options: [], categoryIds: [], active: true, required: false, sort: fields.length };
    var m = UI.modal({ title: isNew ? 'Add specification field' : f.label, size: 'lg', sub: 'Fields appear on enquiry lines for the ticked categories. Customized lines can edit them.',
      body: '<div class="fgrid" id="ff">' + UI.field({ k: 'label', label: 'Label', required: true, value: f.label, col: 'c6' }) +
        UI.field({ k: 'key', label: 'Key (internal)', value: f.key, col: 'c3', attrs: f.system ? 'disabled' : '', help: f.system ? 'Built-in key' : 'Auto from label if blank' }) +
        UI.field({ k: 'type', label: 'Type', type: 'select', options: TYPES, value: f.type, placeholder: null, col: 'c3' }) +
        UI.field({ k: 'options', label: 'Dropdown options / suggestions (comma separated)', value: (f.options || []).join(', '), col: 'c12' }) +
        UI.field({ k: 'help', label: 'Placeholder / hint', value: f.help, col: 'c6' }) + UI.field({ k: 'sort', label: 'Order', type: 'number', value: f.sort, col: 'c2' }) +
        UI.field({ k: 'required', label: 'Required on customized lines', type: 'checkbox', value: f.required, col: 'c4' }) +
        '<div class="c12"><label class="form-label">Applies to categories</label><div style="display:flex;flex-wrap:wrap;gap:6px 16px">' + L.categories.map(function (c) { return '<label class="check-row"><input type="checkbox" data-cat="' + c.id + '"' + ((f.categoryIds || []).indexOf(c.id) >= 0 ? ' checked' : '') + '> ' + esc(c.name) + '</label>'; }).join('') + '</div></div>' +
        UI.field({ k: 'active', label: 'Active', type: 'checkbox', value: f.active !== false, col: 'c4' }) + '</div>',
      actions: [{ label: 'Close' }].concat(!isNew && canEdit && !f.system ? [{ label: 'Delete', cls: 'btn-secondary danger', onClick: async function () { if (!await UI.confirm('Delete field ' + f.label + '? Existing enquiries keep their stored values.', { danger: true })) return false; await DB.remove('specFields', f.id); reload(); } }] : [])
        .concat(canEdit ? [{ label: 'Save', cls: 'btn-primary', onClick: async function (mm) {
          var el = mm.el.querySelector('#ff'); if (!UI.validate(el)) return false;
          var v = UI.read(el); v.options = v.options.split(',').map(function (x) { return x.trim(); }).filter(Boolean);
          v.categoryIds = U.qsa('[data-cat]', el).filter(function (x) { return x.checked; }).map(function (x) { return x.dataset.cat; });
          if (f.system) v.key = f.key; else v.key = U.slug(v.key || v.label).replace(/_(\w)/g, function (_, c) { return c.toUpperCase(); });
          if (!v.categoryIds.length) { UI.toast('Tick at least one category', 'warn'); return false; }
          if (v.type === 'select' && !v.options.length) { UI.toast('Add dropdown options', 'warn'); return false; }
          if (fields.some(function (x) { return x.id !== f.id && x.key === v.key; })) { UI.toast('Key "' + v.key + '" is already used', 'warn'); return false; }
          if (isNew) await DB.create('specFields', v); else await DB.update('specFields', f.id, v); await Svc.log('product', f.id || '', 'field', 'Spec field ' + v.label + ' saved'); reload();
        } }] : []) });
    ro(m);
  }
  async function reload() { await load(); tabs(); draw(); }
  await load(); actions(); tabs(); draw();
});
