/* ISTA — in-form master-data tools shared by the enquiry and quotation forms:
 *   Masters.manageProducts()  add / edit / delete products and categories without leaving the form
 *   Masters.manageOptions()   add / edit / delete the choices of a dropdown spec field (e.g. Logo Customisation)
 *   Masters.specControl()     one input for a spec field: suggestion + free typing (datalist) or a plain control
 * Master data lives in the products / categories / specFields collections (same data as the Products page). */
(function () {
  'use strict';
  var M = {}, esc = U.esc;

  /* ── Suggestion + free text fields ─────────────────────────────────
   * These keys never restrict the user: the field's own options (Products → Specification fields) are shown as
   * suggestions, falling back to the common values below when none are set up. Any typed value is saved as-is. */
  var COMBO_DEFAULTS = {
    color: ['White', 'Black', 'Sky Blue', 'Navy Blue', 'Beige', 'Cream', 'Grey', 'Maroon', 'Green'],
    size: ['60" × 90"', '90" × 100"', '108" × 108"', '120" × 120"'],
    gsm: ['200', '250', '300', '350', '400', '450', '500'],
    fabric: ['Cotton', 'Waffle Cotton', 'Polyester', 'Microfiber', 'Fleece', 'Linen', 'Cotton Blend'],
    pattern: ['Floral Print', 'Geometric', 'Stripe', 'Checks', 'Solid', 'Digital Print', 'Screen Print', 'Printed Logo', 'Paisley', 'Abstract'],
    stitching: ['Double Hem', 'Single Hem', 'Piping', 'Overlock', 'Plain Finish', 'Decorative Stitch', 'Satin Border', 'Double Stitch']
  };
  M.isCombo = function (f) { return !!COMBO_DEFAULTS[f.key] && f.type !== 'textarea' && f.type !== 'checkbox'; };
  M.suggestions = function (f) {
    var own = (f.options || []).filter(Boolean);
    return own.length ? own : (COMBO_DEFAULTS[f.key] || []);
  };

  /** HTML of the control for a spec field (uid is kept for callers; combos need no per-line ids). */
  /** Customisation fields that are always mandatory on a Customized line (plus any field flagged Required in Products). */
  M.REQUIRED_SPECS = ['logo', 'embroidery', 'pattern'];
  M.specRequired = function (f) { return !!f.required || M.REQUIRED_SPECS.indexOf(f.key) >= 0; };
  /** '' when the value is filled in, else the message to show under the field. */
  M.specMissing = function (f, v) {
    if (f.type === 'checkbox') return '';
    var t = v == null ? '' : String(v).trim();
    return (t === '' || t === '—') ? 'Please select or enter ' + f.label : '';
  };
  M.specControl = function (f, v, dis, uid) {
    var ph = ' placeholder="' + esc(f.help || '') + '"';
    if (M.isCombo(f)) {
      return '<input type="' + (f.type === 'number' ? 'number" min="0" step="any' : 'text') + '" data-spec="' + f.key + '" value="' + esc(v) + '"' + dis + ph + ' data-sugg="' + esc(JSON.stringify(M.suggestions(f))) + '" autocomplete="off" role="combobox" aria-autocomplete="list">';
    }
    if (f.type === 'select') return '<select data-spec="' + f.key + '"' + dis + '>' + UI.opts(f.options || [], v, '—') + '</select>';
    if (f.type === 'textarea') return '<textarea data-spec="' + f.key + '" rows="2"' + dis + ph + '>' + esc(v) + '</textarea>';
    if (f.type === 'checkbox') return '<label class="check-row"><input type="checkbox" data-spec="' + f.key + '"' + (v ? ' checked' : '') + dis + '> Yes</label>';
    return '<input type="' + (f.type === 'number' ? 'number' : 'text') + '" data-spec="' + f.key + '" value="' + esc(v) + '"' + dis + ph + (f.type === 'number' ? ' min="0" step="any"' : '') + '>';
  };

  /** Small "+ Add" link shown beside a label (only for people who may edit master data). */
  M.addLink = function (attr, text) {
    return Auth.can('products.edit') ? ' <a href="#" class="m-add" ' + attr + ' style="font-size:11px;font-weight:600;text-transform:none;letter-spacing:0;margin-left:6px">' + esc(text) + '</a>' : '';
  };

  /* ── Product & category manager ───────────────────────────────────── */
  M.manageProducts = async function (onChange) {
    if (!Auth.can('products.edit')) return UI.denied ? UI.denied() : UI.toast('You cannot edit products', 'warn');
    var L, changed = false;
    async function load() { L = await UI.lookups(); }
    await load();
    function html() {
      var cats = L.categories.slice().sort(U.by('sort'));
      return cats.map(function (c) {
        var ps = L.products.filter(function (p) { return p.categoryId === c.id; }).sort(U.by('name'));
        return '<div style="margin-bottom:14px"><div style="display:flex;align-items:center;gap:8px;border-bottom:1px solid var(--border-strong);padding-bottom:4px">' +
          '<strong style="flex:1">' + esc(c.icon || '') + ' ' + esc(c.name) + (c.active === false ? ' <span class="muted">(inactive)</span>' : '') + '</strong>' +
          '<button type="button" class="btn-secondary" data-ce="' + c.id + '">Edit</button><button type="button" class="btn-secondary danger" data-cd="' + c.id + '">Delete</button></div>' +
          (ps.length ? ps.map(function (p) {
            return '<div style="display:flex;align-items:center;gap:8px;padding:5px 0 5px 14px"><span style="flex:1">' + esc(p.name) + (p.active === false ? ' <span class="muted">(inactive)</span>' : '') + '</span>' +
              '<button type="button" class="btn-secondary" data-pe="' + p.id + '">Edit</button><button type="button" class="btn-secondary danger" data-pd="' + p.id + '">Delete</button></div>';
          }).join('') : '<div class="muted" style="padding:5px 0 5px 14px;font-size:12px">No products in this category.</div>') + '</div>';
      }).join('') || '<p class="muted">No categories yet.</p>';
    }
    var m = UI.modal({ title: 'Manage products', size: 'lg', sub: 'Add, rename or remove products and categories. Changes apply to every form.',
      body: '<div style="display:flex;gap:8px;margin-bottom:12px"><button type="button" class="btn-primary" data-pa>+ Add product</button><button type="button" class="btn-secondary" data-ca>+ Add category</button></div><div id="mpList"></div>',
      actions: [{ label: 'Done' }], onClose: function () { if (changed && onChange) onChange(); } });
    var box = m.el.querySelector('#mpList');
    async function refresh() { await load(); box.innerHTML = html(); changed = true; }
    box.innerHTML = html();

    function nextSku() {
      var max = 0; L.products.forEach(function (p) { var n = /^IST-(\d+)$/.exec(p.sku || ''); if (n) max = Math.max(max, +n[1]); });
      return 'IST-' + String(max + 1).padStart(3, '0');
    }
    /** Add / edit a product: Category (existing, or type a new one) + Product name */
    function productDialog(p, newCat) {
      var isNew = !p, NEW = '__new__';
      var sel = newCat ? NEW : (p ? p.categoryId : (L.categories[0] || {}).id) || NEW;
      var d = UI.modal({ title: isNew ? 'Add product' : 'Edit product', size: 'sm',
        body: '<div class="fgrid" id="mpf">' +
          UI.field({ k: 'categoryId', label: 'Category', type: 'select', required: true, col: 'c12', value: sel, placeholder: null,
            options: L.categories.slice().sort(U.by('sort')).map(function (c) { return { value: c.id, label: c.name }; }).concat([{ value: NEW, label: '＋ New category…' }]) }) +
          '<div class="c12" id="mpNewCat" hidden>' + UI.field({ k: 'newCategory', label: 'New category name', col: 'c12' }) + '</div>' +
          UI.field({ k: 'name', label: 'Product name', required: true, col: 'c12', value: p ? p.name : '' }) + '</div>',
        actions: [{ label: 'Cancel' }, { label: 'Save', cls: 'btn-primary', onClick: async function (mm) {
          var f = mm.el.querySelector('#mpf'), v = UI.read(f), catId = v.categoryId, name = (v.name || '').trim();
          if (catId === NEW && !(v.newCategory || '').trim()) { UI.toast('Enter the new category name', 'warn'); return false; }
          if (!name) { UI.toast('Enter the product name', 'warn'); return false; }
          if (L.products.some(function (x) { return (!p || x.id !== p.id) && U.normName(x.name) === U.normName(name); })) { UI.toast('A product with this name already exists', 'warn'); return false; }
          if (catId === NEW) {
            var cn = v.newCategory.trim();
            if (L.categories.some(function (c) { return U.normName(c.name) === U.normName(cn); })) { UI.toast('A category with this name already exists', 'warn'); return false; }
            catId = U.uid('cat'); await DB.create('categories', { id: catId, name: cn, icon: '🧵', active: true, sort: L.categories.length });
            await Svc.log('product', catId, 'category', 'Category ' + cn + ' saved');
          }
          if (isNew) {
            var id = U.uid('prd'); await DB.create('products', { id: id, name: name, categoryId: catId, unit: 'Piece', defaults: {}, description: '', active: true, sku: nextSku() });
            await Svc.log('product', id, 'create', 'Added product ' + name);
          } else {
            await DB.update('products', p.id, { name: name, categoryId: catId });
            await Svc.log('product', p.id, 'update', 'Updated product ' + name);
          }
          UI.toast('Saved', 'ok'); await refresh();
        } }] });
      var catSel = d.el.querySelector('[data-k=categoryId]'), nc = d.el.querySelector('#mpNewCat');
      function toggle() { nc.hidden = catSel.value !== NEW; }
      catSel.addEventListener('change', toggle); toggle();
    }
    function categoryDialog(c) {
      UI.modal({ title: 'Edit category', size: 'sm', body: '<div class="fgrid" id="mcf">' + UI.field({ k: 'name', label: 'Category name', required: true, col: 'c12', value: c.name }) + '</div>',
        actions: [{ label: 'Cancel' }, { label: 'Save', cls: 'btn-primary', onClick: async function (mm) {
          var name = (UI.read(mm.el.querySelector('#mcf')).name || '').trim();
          if (!name) { UI.toast('Enter the category name', 'warn'); return false; }
          if (L.categories.some(function (x) { return x.id !== c.id && U.normName(x.name) === U.normName(name); })) { UI.toast('A category with this name already exists', 'warn'); return false; }
          await DB.update('categories', c.id, { name: name }); await Svc.log('product', c.id, 'category', 'Category ' + name + ' saved'); await refresh();
        } }] });
    }
    async function deleteProduct(p) {
      var used = (await DB.list('enquiries', function (e) { return (e.items || []).some(function (i) { return i.productId === p.id; }); })).length;
      if (used) return UI.toast(p.name + ' is used in ' + used + ' enquiries — mark it inactive on the Products page instead.', 'warn', 5000);
      var inQ = (await DB.list('quotations', function (q) { return (q.revisions || []).some(function (r) { return (r.items || []).some(function (i) { return i.productId === p.id; }); }); })).length +
        (await DB.list('orders', function (o) { return (o.items || []).some(function (i) { return i.productId === p.id; }); })).length;
      if (inQ) return UI.toast(p.name + ' is used in ' + inQ + ' quotation(s)/order(s) — mark it inactive instead.', 'warn', 5000);
      if (!await UI.confirm('Delete ' + p.name + '?', { danger: true, ok: 'Delete' })) return;
      await DB.remove('products', p.id); await Svc.log('product', p.id, 'delete', 'Deleted product ' + p.name); UI.toast('Deleted', 'ok'); await refresh();
    }
    async function deleteCategory(c) {
      var why = await Svc.canDelete('categories', c.id);
      if (why) return UI.toast(why, 'warn', 5000);
      if (!await UI.confirm('Delete category ' + c.name + '?', { danger: true, ok: 'Delete' })) return;
      await DB.remove('categories', c.id); await Svc.log('product', c.id, 'category', 'Deleted category ' + c.name); UI.toast('Deleted', 'ok'); await refresh();
    }
    m.el.addEventListener('click', function (ev) {
      var t = ev.target.closest('button'); if (!t) return;
      var d = t.dataset, p = d.pe || d.pd ? L.productMap[d.pe || d.pd] : null, c = d.ce || d.cd ? L.categoryMap[d.ce || d.cd] : null;
      if ('pa' in d) productDialog(null);
      else if ('ca' in d) productDialog(null, true);   // same dialog with "New category…" preselected
      else if (d.pe && p) productDialog(p);
      else if (d.pd && p) deleteProduct(p).catch(UI.fail);
      else if (d.ce && c) categoryDialog(c);
      else if (d.cd && c) deleteCategory(c).catch(UI.fail);
    });
  };

  /* ── Option list manager (Logo Customisation …) ───────────────────── */
  M.manageOptions = function (field, title, onChange) {
    if (!Auth.can('products.edit')) return UI.toast('You cannot edit this list', 'warn');
    var opts = (field.options || []).slice();
    function row(v) {
      return '<div class="mo-row" style="display:flex;gap:8px;margin-bottom:6px"><input type="text" value="' + esc(v) + '" data-v="' + esc(v) + '" style="flex:1" aria-label="Name"><button type="button" class="btn-secondary danger" data-del>Delete</button></div>';
    }
    var m = UI.modal({ title: title, size: 'sm', sub: 'Rename, remove or add choices. Existing enquiries and quotations keep the value they were saved with.',
      body: '<div id="moList">' + opts.map(row).join('') + '</div><button type="button" class="btn-add" data-add>+ Add</button>',
      actions: [{ label: 'Cancel' }, { label: 'Save', cls: 'btn-primary', onClick: async function (mm) {
        var seen = {}, out = [], inputs = mm.el.querySelectorAll('#moList input');
        for (var i = 0; i < inputs.length; i++) {
          var v = inputs[i].value.trim(); if (!v) continue;
          var k = v.toLowerCase();
          if (seen[k]) { UI.toast('"' + v + '" appears twice', 'warn'); return false; }
          seen[k] = 1; out.push(v);
        }
        if (!out.length) { UI.toast('Keep at least one choice', 'warn'); return false; }
        var kept = {}; for (var j = 0; j < inputs.length; j++) if (inputs[j].dataset.v) kept[inputs[j].dataset.v] = 1;   // a renamed row still counts as kept
        var removed = opts.filter(function (o) { return !kept[o]; });
        if (removed.length && !await UI.confirm('Remove ' + removed.join(', ') + ' from the list?', { danger: true, ok: 'Remove' })) return false;
        await DB.update('specFields', field.id, { options: out });
        await Svc.log('product', field.id, 'field', 'Spec field ' + field.label + ' options updated'); UI.toast('Saved', 'ok');
        if (onChange) await onChange();
      } }] });
    var list = m.el.querySelector('#moList');
    m.el.addEventListener('click', function (ev) {
      var t = ev.target.closest('button'); if (!t) return;
      if (t.hasAttribute('data-del')) t.closest('.mo-row').remove();
      if (t.hasAttribute('data-add')) { list.insertAdjacentHTML('beforeend', row('')); var ins = list.querySelectorAll('input'); ins[ins.length - 1].focus(); }
    });
    return m;
  };

  /* ── Customer source manager (the "+ Add / Remove" link beside the Customer source field) ──
   * Same data as Settings → Customer sources, and the same permission. A source that records already use is never deleted:
   * it is only hidden from the dropdown (inactive), so those records keep showing it. onChange(sources, addedId) runs after every change. */
  M.manageSources = async function (onChange) {
    if (!Auth.can('settings.edit')) return UI.toast('You cannot edit customer sources', 'warn');
    var list = await DB.list('leadSources');
    var key = function (n) { return String(n).toLowerCase().replace(/\s+/g, ''); };   // "TradeIndia" and "Trade India" are the same source
    function rows() {
      return list.filter(function (s) { return s.active !== false; }).map(function (s) {
        return '<div style="display:flex;align-items:center;gap:8px;padding:5px 0;border-bottom:1px solid var(--border)"><span style="flex:1">' + esc(s.name) + '</span><button type="button" class="btn-secondary btn-sm danger" data-sd="' + s.id + '">Remove</button></div>';
      }).join('') || '<p class="muted">No customer sources yet.</p>';
    }
    var m = UI.modal({ title: 'Customer sources', size: 'sm', sub: 'Changes apply to every form straight away.',
      body: '<div style="display:flex;gap:8px;margin-bottom:12px"><input type="text" id="msName" maxlength="60" placeholder="New source name" aria-label="New source name" style="flex:1;padding:7px 9px;border:1px solid var(--border-strong);border-radius:7px"><button type="button" class="btn-primary" data-sa>+ Add</button></div><div id="msList"></div>',
      actions: [{ label: 'Done' }] });
    var box = m.el.querySelector('#msList'), name = m.el.querySelector('#msName'), busy = false;
    box.innerHTML = rows();
    async function refresh(addedId) { list = await DB.list('leadSources'); box.innerHTML = rows(); if (onChange) onChange(list, addedId); }
    async function add() {
      var v = name.value.trim().replace(/\s+/g, ' ');
      if (!v) return UI.toast('Enter the source name', 'warn');
      var same = list.find(function (s) { return key(s.name) === key(v); });
      if (same && same.active !== false) return UI.toast('"' + same.name + '" is already in the list', 'warn');
      var id = same ? same.id : U.uid('src');
      if (same) await DB.update('leadSources', id, { active: true }); else await DB.create('leadSources', { id: id, name: v, active: true });
      await Svc.log('settings', id, 'update', 'Added customer source ' + (same ? same.name : v));
      name.value = ''; UI.toast('Source added', 'ok'); await refresh(id);
    }
    async function remove(s) {
      var uses = function (r) { return r.sourceId === s.id; };
      var n = (await DB.list('leads', uses)).length + (await DB.list('companies', uses)).length;
      if (!await UI.confirm('Remove "' + s.name + '" from the list?' + (n ? '\n' + n + ' record(s) already use it. They keep it; it is only hidden from the dropdown.' : ''), { danger: true, ok: 'Remove' })) return;
      if (n) await DB.update('leadSources', s.id, { active: false }); else await DB.remove('leadSources', s.id);
      await Svc.log('settings', s.id, 'update', 'Removed customer source ' + s.name + (n ? ' from the list (kept on ' + n + ' records)' : ''));
      UI.toast('Source removed', 'ok'); await refresh();
    }
    var run = function (fn) { if (busy) return; busy = true; fn().catch(UI.fail).then(function () { busy = false; }); };
    name.addEventListener('keydown', function (e) { if (e.key === 'Enter') { e.preventDefault(); run(add); } });
    m.el.addEventListener('click', function (ev) {
      var t = ev.target.closest('button'); if (!t) return;
      if (t.hasAttribute('data-sa')) run(add);
      else if (t.dataset.sd) { var s = list.find(function (x) { return x.id === t.dataset.sd; }); if (s) run(function () { return remove(s); }); }
    });
    return m;
  };

  /* ── Business type manager (the "+ Add / Remove" link beside the Type field) ──
   * The list lives in Settings (companyTypes), no schema change. "Other" always stays (it is the fallback), and a type that customers or hotels
   * already use cannot be removed. onChange(types, addedName) runs after every change. */
  M.manageTypes = async function (onChange) {
    if (!Auth.can('settings.edit')) return UI.toast('You cannot edit business types', 'warn');
    var cfg = await DB.settings(), list = (cfg.companyTypes || []).slice();
    function rows() {
      return list.map(function (t) {
        return '<div style="display:flex;align-items:center;gap:8px;padding:5px 0;border-bottom:1px solid var(--border)"><span style="flex:1">' + esc(t) + '</span>' +
          (t === 'Other' ? '<span class="muted" style="font-size:11px">always kept</span>' : '<button type="button" class="btn-secondary btn-sm danger" data-td="' + esc(t) + '">Remove</button>') + '</div>';
      }).join('');
    }
    var m = UI.modal({ title: 'Business types', size: 'sm', sub: 'Changes apply to every form straight away.',
      body: '<div style="display:flex;gap:8px;margin-bottom:12px"><input type="text" id="mtName" maxlength="40" placeholder="New type name" aria-label="New type name" style="flex:1;padding:7px 9px;border:1px solid var(--border-strong);border-radius:7px"><button type="button" class="btn-primary" data-ta>+ Add</button></div><div id="mtList"></div>',
      actions: [{ label: 'Done' }] });
    var box = m.el.querySelector('#mtList'), name = m.el.querySelector('#mtName'), busy = false;
    box.innerHTML = rows();
    async function save(next, what) {
      var c = await DB.settings(); c.companyTypes = next; await DB.saveSettings(c);   // the server refuses a list that drops a type still in use
      list = next.slice(); Svc.syncTypes(list); await Svc.log('settings', '', 'update', what); box.innerHTML = rows();
    }
    async function add() {
      var v = name.value.trim().replace(/\s+/g, ' ');
      if (!v) return UI.toast('Enter the type name', 'warn');
      if (v.length > 40 || Svc.hasEmoji(v)) return UI.toast('Use up to 40 characters and no emojis.', 'warn');
      if (list.some(function (x) { return x.toLowerCase() === v.toLowerCase(); })) return UI.toast('"' + v + '" is already in the list', 'warn');
      var withoutOther = list.filter(function (x) { return x !== 'Other'; });
      await save(withoutOther.concat([v], list.indexOf('Other') >= 0 ? ['Other'] : []), 'Added business type ' + v);   // "Other" stays last
      name.value = ''; UI.toast('Type added', 'ok'); if (onChange) onChange(list, v);
    }
    async function remove(t) {
      var uses = function (r) { return r.type === t; }, usesL = function (r) { return r.companyType === t; };
      var n = (await DB.list('companies', uses)).length + (await DB.list('leads', usesL)).length;
      if (n) return UI.toast('"' + t + '" is used by ' + n + ' customer/hotel record(s) and cannot be removed.', 'warn', 6000);
      if (!await UI.confirm('Remove "' + t + '" from the list?', { danger: true, ok: 'Remove' })) return;
      await save(list.filter(function (x) { return x !== t; }), 'Removed business type ' + t);
      UI.toast('Type removed', 'ok'); if (onChange) onChange(list);
    }
    var run = function (fn) { if (busy) return; busy = true; fn().catch(UI.fail).then(function () { busy = false; }); };
    name.addEventListener('keydown', function (e) { if (e.key === 'Enter') { e.preventDefault(); run(add); } });
    m.el.addEventListener('click', function (ev) {
      var t = ev.target.closest('button'); if (!t) return;
      if (t.hasAttribute('data-ta')) run(add);
      else if (t.dataset.td) run(function () { return remove(t.dataset.td); });
    });
    return m;
  };

  /* ── Autocomplete menu for input[data-sugg] ───────────────────────────
   * Click/focus shows every suggestion, typing filters them, a click or Enter picks one, and anything typed stays valid. */
  var menu = null, cur = null, hi = -1;
  function closeMenu() { if (menu) { menu.remove(); menu = null; } cur = null; hi = -1; }
  function openMenu(inp) {
    var list; try { list = JSON.parse(inp.dataset.sugg || '[]'); } catch (e) { list = []; }
    var q = String(inp.value || '').trim().toLowerCase();
    var exact = list.some(function (o) { return String(o).toLowerCase() === q; });
    var shown = q && !exact ? list.filter(function (o) { return String(o).toLowerCase().indexOf(q) >= 0; }) : list;
    if (!shown.length || inp.disabled || inp.readOnly) return closeMenu();
    if (!menu) {
      menu = document.createElement('div'); menu.className = 'combo-menu'; menu.setAttribute('role', 'listbox');
      menu.style.cssText = 'position:fixed;z-index:10000;max-height:220px;overflow:auto;background:#fff;border:1px solid var(--border-strong,#ccc);border-radius:7px;box-shadow:0 6px 18px rgba(0,0,0,.14);font-size:13px;padding:3px 0';
      menu.addEventListener('mousedown', function (e) {
        e.preventDefault();   // keep focus in the input
        var it = e.target.closest('[data-i]'); if (!it || !cur) return;
        var inp2 = cur; inp2.value = it.dataset.v; closeMenu();
        inp2.dispatchEvent(new Event('input', { bubbles: true })); inp2.dispatchEvent(new Event('change', { bubbles: true }));
      });
      menu.addEventListener('mouseover', function (e) { var it = e.target.closest('[data-i]'); if (it) mark(+it.dataset.i); });
      document.body.appendChild(menu);
    }
    cur = inp; hi = -1;
    menu.innerHTML = shown.map(function (o, i) { return '<div data-i="' + i + '" data-v="' + esc(o) + '" role="option" style="padding:6px 11px;cursor:pointer">' + esc(o) + '</div>'; }).join('');
    var r = inp.getBoundingClientRect(), below = window.innerHeight - r.bottom;
    menu.style.minWidth = r.width + 'px'; menu.style.left = r.left + 'px';
    if (below < 160 && r.top > below) { menu.style.top = 'auto'; menu.style.bottom = (window.innerHeight - r.top + 2) + 'px'; }
    else { menu.style.bottom = 'auto'; menu.style.top = (r.bottom + 2) + 'px'; }
  }
  function mark(i) {
    hi = i; if (!menu) return;
    menu.querySelectorAll('[data-i]').forEach(function (el) { var on = +el.dataset.i === i; el.style.background = on ? 'var(--surface-2,#f3f4f6)' : ''; if (on) el.scrollIntoView({ block: 'nearest' }); });
  }
  document.addEventListener('focusin', function (e) { if (e.target.matches && e.target.matches('input[data-sugg]')) openMenu(e.target); });
  document.addEventListener('click', function (e) { if (e.target.matches && e.target.matches('input[data-sugg]')) { if (!menu || cur !== e.target) openMenu(e.target); } });
  document.addEventListener('input', function (e) { if (e.target.matches && e.target.matches('input[data-sugg]')) openMenu(e.target); });
  document.addEventListener('focusout', function (e) { if (e.target.matches && e.target.matches('input[data-sugg]')) closeMenu(); });
  document.addEventListener('keydown', function (e) {
    if (!menu || !cur || e.target !== cur) return;
    var n = menu.querySelectorAll('[data-i]').length;
    if (e.key === 'ArrowDown') { e.preventDefault(); mark((hi + 1) % n); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); mark((hi - 1 + n) % n); }
    else if (e.key === 'Enter' && hi >= 0) { e.preventDefault(); menu.querySelector('[data-i="' + hi + '"]').dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true })); }
    else if (e.key === 'Escape') { e.stopPropagation(); closeMenu(); }
  }, true);
  window.addEventListener('scroll', closeMenu, true);
  window.addEventListener('resize', closeMenu);

  window.Masters = M;
})();
