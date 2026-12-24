/* ISTA — UI kit built on classes (prod-modal, data-table, status pills, kpi-card) */
(function () {
  'use strict';
  var esc = U.esc;
  var UI = {};

  /* ── Toast ───────────────────────────────────────────────────────── */
  UI.toast = function (msg, type, ms) {
    var st = document.getElementById('toastStack');
    if (!st) { st = document.createElement('div'); st.id = 'toastStack'; st.className = 'toast-stack'; document.body.appendChild(st); }
    var t = document.createElement('div');
    t.className = 'toast ' + (type || '');
    t.setAttribute('role', type === 'err' ? 'alert' : 'status');
    t.innerHTML = '<span>' + (type === 'ok' ? '✓' : type === 'err' ? '⚠' : type === 'warn' ? '!' : 'ℹ') + '</span><span style="white-space:pre-line">' + esc(msg) + '</span>';
    st.appendChild(t);
    setTimeout(function () { t.style.opacity = '0'; t.style.transition = 'opacity .3s'; setTimeout(function () { t.remove(); }, 300); }, ms || 3200);
  };
  UI.fail = function (e) { console.error(e); UI.toast((e && e.message) || String(e), 'err', 6000); };

  /* ── Modal ────────────────────────────────── */
  var openModals = [];
  UI.modal = function (o) {
    var wrap = document.createElement('div');
    wrap.className = 'prod-modal';
    wrap.setAttribute('role', 'dialog'); wrap.setAttribute('aria-modal', 'true');
    var acts = (o.actions || []).map(function (a, i) {
      return '<button type="button" class="' + (a.cls || 'btn-secondary') + '" data-ai="' + i + '"' + (a.hidden ? ' hidden' : '') + '>' + esc(a.label) + '</button>';
    }).join('');
    wrap.innerHTML = '<div class="prod-modal-content ' + (o.size || '') + '">' +
      '<div class="prod-modal-head"><div><h3>' + esc(o.title || '') + '</h3>' + (o.sub ? '<small>' + o.sub + '</small>' : '') + '</div>' +
      '<button type="button" class="modal-x" aria-label="Close">×</button></div>' +
      '<div class="prod-modal-body">' + (o.body || '') + '</div>' +
      (acts ? '<div class="prod-modal-foot">' + acts + '</div>' : '') + '</div>';
    var prevFocus = document.activeElement;
    var m = {
      el: wrap, body: wrap.querySelector('.prod-modal-body'),
      close: function () {
        wrap.remove(); openModals = openModals.filter(function (x) { return x !== m; });
        if (!openModals.length) document.body.style.overflow = '';
        if (o.onClose) o.onClose();
        if (prevFocus && prevFocus.focus) try { prevFocus.focus(); } catch (e) {}
      },
      btn: function (i) { return wrap.querySelector('[data-ai="' + i + '"]'); }
    };
    wrap.querySelector('.modal-x').onclick = m.close;
    wrap.addEventListener('mousedown', function (e) { if (e.target === wrap && o.dismiss !== false && (o.dismiss === true || !wrap.querySelector('.prod-modal-body input, .prod-modal-body textarea, .prod-modal-body select'))) m.close(); });
    wrap.querySelectorAll('[data-ai]').forEach(function (b) {
      b.onclick = function () {
        var a = o.actions[+b.dataset.ai];
        if (!a.onClick) return m.close();
        var r;
        try { r = a.onClick(m); } catch (e) { return UI.fail(e); }
        if (r && r.then) {
          b.disabled = true;
          r.then(function (v) { b.disabled = false; if (v !== false) m.close(); }, function (e) { b.disabled = false; UI.fail(e); });
        } else if (r !== false) m.close();
      };
    });
    document.body.appendChild(wrap);
    document.body.style.overflow = 'hidden';
    openModals.push(m);
    if (o.onOpen) o.onOpen(m);
    var first = wrap.querySelector('.prod-modal-body input:not([type=hidden]):not([disabled]), .prod-modal-body select, .prod-modal-body textarea');
    setTimeout(function () { (first || wrap.querySelector('.modal-x')).focus(); }, 30);
    return m;
  };
  document.addEventListener('keydown', function (e) {
    if (e.key === 'Escape' && openModals.length && !document.querySelector('.lightbox')) openModals[openModals.length - 1].close();
  });
  UI.confirm = function (msg, o) {
    o = o || {};
    return new Promise(function (res) {
      var done = false;
      UI.modal({
        title: o.title || 'Please confirm', size: 'sm', body: '<p style="margin:0;font-size:13.5px;white-space:pre-line;">' + esc(msg) + '</p>',
        onClose: function () { if (!done) res(false); },
        actions: [
          { label: 'Cancel', onClick: function () { done = true; res(false); } },
          { label: o.ok || 'Confirm', cls: o.danger ? 'btn-primary' : 'btn-navy', onClick: function () { done = true; res(true); } }
        ]
      });
    });
  };
  UI.prompt = function (title, label, o) {
    o = o || {};
    return new Promise(function (res) {
      var done = false;
      var field = o.multiline ? '<textarea id="pmVal" rows="3">' + esc(o.value || '') + '</textarea>' : '<input id="pmVal" value="' + esc(o.value || '') + '">';
      UI.modal({
        title: title, size: 'sm',
        body: '<div class="form-field"><label>' + esc(label) + (o.required ? ' <span class="req">*</span>' : '') + '</label>' + field + '<span class="field-err" id="pmErr"></span></div>',
        onClose: function () { if (!done) res(null); },
        onOpen: function (m) {
          var i = m.el.querySelector('#pmVal');
          if (i) {
            i.addEventListener('keydown', function (e) {
              if (e.key === 'Enter' && !o.multiline) {
                e.preventDefault();
                var saveBtn = m.btn(1);
                if (saveBtn) saveBtn.click();
              }
            });
          }
        },
        actions: [
          { label: 'Cancel', onClick: function () { done = true; res(null); } },
          { label: o.ok || 'Save', cls: 'btn-primary', onClick: function (m) {
            if (done) return false;
            var valEl = m.el.querySelector('#pmVal');
            var v = (valEl ? valEl.value : '').trim();
            if (o.required && !v) {
              var errEl = m.el.querySelector('#pmErr');
              if (errEl) errEl.textContent = 'Required';
              return false;
            }
            if (v && U.hasEmoji && U.hasEmoji(v)) {
              var errEl = m.el.querySelector('#pmErr');
              if (errEl) errEl.textContent = 'Emojis are not allowed';
              return false;
            }
            if (valEl) valEl.value = '';
            done = true;
            res(v);
          } }
        ]
      });
    });
  };

  /* ── Status pills ────────────────────────────────────────────────── */
  var STATUS = {
    // leads
    'New': 'open', 'Contacted': 'info', 'Qualified': 'violet', 'Converted': 'done', 'Not Relevant': 'muted', 'Lost': 'bad',
    // enquiry
    'Draft': 'muted', 'Under Review': 'info', 'In Progress': 'warn', 'Quotation Pending': 'warn', 'Quotation Sent': 'violet',
    'Converted to Order': 'done', 'Closed': 'muted', 'Cancelled': 'bad',
    // pipeline
    'Quotation Status': 'violet', 'Future': 'info', 'Current': 'warn', 'Order Confirmed': 'done',
    // quotation
    'Sent': 'info', 'Revised': 'warn', 'Accepted': 'done', 'Rejected': 'bad', 'Expired': 'muted', 'Superseded': 'muted',
    // order
    'Confirmed': 'navy', 'Batch': 'muted', 'Production': 'warn', 'Packing Complete': 'done', 'Pending Production': 'muted', 'In Production': 'warn', 'QC Pending': 'violet', 'Packing': 'info',
    'Ready for Dispatch': 'open', 'Partially Dispatched': 'info', 'Dispatched': 'info', 'Delivered': 'done', 'On Hold': 'bad',
    // production
    'Not Started': 'muted', 'Queued': 'muted', 'Completed': 'done', 'Pending': 'muted', 'Approved': 'done', 'Awaiting Approval': 'warn',
    'Pass': 'done', 'Fail': 'bad', 'Conditional': 'warn', 'Packed': 'done', 'Overridden': 'violet',
    // delivery
    'In Transit': 'info', 'Delivery Issue': 'bad', 'Returned': 'bad', 'Resolved': 'done', 'Open': 'warn',
    // company / user
    'Active': 'done', 'Inactive': 'muted', 'Hospital': 'info', 'Hotel': 'violet', 'Other': 'muted'
  };
  UI.statusCls = function (s) { return STATUS[s] || 'muted'; };
  UI.badge = function (s, cls) {
    if (!s) return '<span class="muted">—</span>';
    return '<span class="status ' + (cls || UI.statusCls(s)) + '"><span class="dot"></span>' + esc(window.Svc && Svc.statusLabel ? Svc.statusLabel(s) : s) + '</span>';
  };
  UI.tags = function (arr) { return (arr || []).map(function (t) { return '<span class="tag">' + esc(t) + '</span>'; }).join(''); };

  UI.empty = function (ico, title, text, action) {
    return '<div class="empty-state"><div class="es-ico">' + ico + '</div><strong>' + esc(title) + '</strong><p>' + esc(text || '') + '</p>' + (action || '') + '</div>';
  };

  /* ── Page chrome helpers ─────────────────────────────────────────── */
  UI.setTitle = function (h1, sub) {
    var a = document.getElementById('pageH1'), b = document.getElementById('pageSub');
    if (a && h1 != null) a.textContent = h1; if (b && sub != null) b.innerHTML = sub;
    if (h1) document.title = h1 + ' · ' + (window.APP ? APP.name : 'ISTA');
  };
  /** actions: [{label, cls, href|onClick, perm}] — hidden when the user lacks perm. */
  UI.actions = function (list) {
    var box = document.getElementById('pageActions'); if (!box) return;
    box.innerHTML = '';
    list.forEach(function (a) {
      if (a.perm && !Auth.can(a.perm)) return;
      var el = document.createElement(a.href ? 'a' : 'button');
      el.className = a.cls || 'btn-secondary'; el.innerHTML = a.label;
      if (a.href) el.href = a.href; else { el.type = 'button'; el.onclick = a.onClick; }
      if (a.id) el.id = a.id;
      box.appendChild(el);
    });
  };

  /* ── Tabs ────────────────────────────────────────────────────────── */
  /** UI.tabs(container, [{key,label,count}], active, onChange) → renders .tabs buttons */
  UI.tabs = function (el, tabs, active, onChange) {
    el.className = 'tabs'; el.setAttribute('role', 'tablist');
    el.innerHTML = tabs.map(function (t) {
      return '<button type="button" role="tab" data-tab="' + t.key + '" class="' + (t.key === active ? 'active' : '') + '" aria-selected="' + (t.key === active) + '">' +
        esc(t.label) + (t.count != null ? ' <span class="tab-count">' + t.count + '</span>' : '') + '</button>';
    }).join('');
    el.onclick = function (e) {
      var b = e.target.closest('button[data-tab]'); if (!b) return;
      el.querySelectorAll('button').forEach(function (x) { x.classList.toggle('active', x === b); x.setAttribute('aria-selected', x === b); });
      onChange(b.dataset.tab);
    };
  };
  /** Show .tab-panel[data-panel=key] inside root */
  UI.showPanel = function (root, key) {
    root.querySelectorAll('.tab-panel').forEach(function (p) { p.classList.toggle('active', p.dataset.panel === key); });
  };

  /* ── Forms ───────────────────────────────────────────────────────── */
  UI.opts = function (list, selected, placeholder, valueKey, labelKey) {
    valueKey = valueKey || 'value'; labelKey = labelKey || 'label';
    var h = placeholder != null ? '<option value="">' + esc(placeholder) + '</option>' : '';
    return h + list.map(function (o) {
      var v = typeof o === 'object' ? o[valueKey] : o, l = typeof o === 'object' ? o[labelKey] : o;
      return '<option value="' + esc(v) + '"' + (String(v) === String(selected == null ? '' : selected) ? ' selected' : '') + '>' + esc(l) + '</option>';
    }).join('');
  };
  /**
   * UI.field({k, label, type, value, required, options, placeholder, col, help, attrs, rows})
   */
  /** Display value for optional text: empty for null / undefined / the literal text "null" (never show raw values to the user). */
  UI.clean = function (v) { var t = v == null ? '' : String(v).trim(); return /^(null|undefined)$/i.test(t) ? '' : t; };
  UI.field = function (f) {
    var v = f.value == null ? '' : f.value, id = f.id || ('f_' + String(f.k).replace(/\W/g, '_') + '_' + Math.random().toString(36).slice(2, 6));
    var req = f.required ? ' required' : '', attrs = f.attrs || '';
    var ctl;
    if (f.type === 'select') ctl = '<select id="' + id + '" data-k="' + f.k + '"' + req + ' ' + attrs + '>' + UI.opts(f.options || [], v, f.placeholder === undefined ? 'Select…' : f.placeholder, f.valueKey, f.labelKey) + '</select>';
    else if (f.type === 'textarea') ctl = '<textarea id="' + id + '" data-k="' + f.k + '" rows="' + (f.rows || 3) + '"' + req + ' placeholder="' + esc(f.placeholder || '') + '" ' + attrs + '>' + esc(v) + '</textarea>';
    else if (f.type === 'checkbox') return '<div class="form-field ' + (f.col || '') + '"><label class="check-row" style="text-transform:none;letter-spacing:0;font-size:13px;font-weight:500;color:var(--text);"><input type="checkbox" data-k="' + f.k + '"' + (v ? ' checked' : '') + ' ' + attrs + '> ' + esc(f.label) + '</label>' + (f.help ? '<span class="field-help">' + esc(f.help) + '</span>' : '') + '</div>';
    else {
      var isTel = f.type === 'tel' || f.phone;   // phone fields: letters are stripped as you type and the number is validated (see the capture-phase listener below)
      ctl = '<input id="' + id + '" type="' + (isTel ? 'tel' : (f.type || 'text')) + '" data-k="' + f.k + '" value="' + esc(v) + '"' + req + ' placeholder="' + esc(f.placeholder || '') + '"' + (f.type === 'number' ? ' step="' + (f.step || 'any') + '" min="' + (f.min != null ? f.min : '') + '"' : '') + (isTel ? ' data-phone inputmode="tel" maxlength="20" autocomplete="tel"' : '') + ' ' + attrs + '>';
    }
    return '<div class="form-field ' + (f.col || '') + '"><label for="' + id + '">' + esc(f.label) + (f.required || f.reqMark ? ' <span class="req"' + (f.reqHidden ? ' hidden' : '') + '>*</span>' : '') + '</label>' + ctl +
      (f.help ? '<span class="field-help">' + esc(f.help) + '</span>' : '') + '<span class="field-err"></span></div>';
  };
  /* Phone inputs (data-phone, data-mobile10, type=tel, the phone repeater): drop anything that is not part of a phone number the moment it is typed or pasted.
   * Text inputs & textareas across all pages/modals: drop emojis immediately.
   * Capture phase, so page handlers already see the cleaned value. */
  document.addEventListener('input', function (e) {
    var t = e.target;
    if (!t || !t.matches) return;
    if (t.matches('input[data-mobile10]')) {
      var c = t.value.replace(/\D/g, '').slice(0, 10);
      if (c !== t.value) { var p = t.selectionStart; t.value = c; try { t.setSelectionRange(p - 1, p - 1); } catch (x) {} }
      return;
    }
    if (t.matches('input[data-phone], input[type=tel], .phone-rows input[data-pk=number]')) {
      var c = U.cleanPhone(t.value);
      if (c !== t.value) { var p = t.selectionStart; t.value = c; try { t.setSelectionRange(p - 1, p - 1); } catch (x) {} }
      return;
    }
    if (t.matches('input:not([type=file]):not([type=checkbox]):not([type=radio]):not([type=range]):not([type=color]):not([type=hidden]):not([type=date]):not([type=time]):not([type=datetime-local]):not([type=button]):not([type=submit]):not([type=reset]), textarea')) {
      if (U.hasEmoji && U.hasEmoji(t.value)) {
        var p = t.selectionStart;
        var before = t.value.slice(0, p);
        var cleanBefore = U.cleanEmoji(before);
        var newPos = cleanBefore.length;
        t.value = U.cleanEmoji(t.value);
        try { t.setSelectionRange(newPos, newPos); } catch (x) {}
      }
    }
  }, true);

  /* Paste listener: immediately strip emojis when pasting into any text field */
  document.addEventListener('paste', function (e) {
    var t = e.target;
    if (!t || !t.matches) return;
    if (!t.matches('input:not([type=file]):not([type=checkbox]):not([type=radio]):not([type=range]):not([type=color]):not([type=hidden]):not([type=date]):not([type=time]):not([type=datetime-local]):not([type=button]):not([type=submit]):not([type=reset]), textarea')) return;
    var pasteData = (e.clipboardData || window.clipboardData) ? (e.clipboardData || window.clipboardData).getData('text') : '';
    if (pasteData && U.hasEmoji && U.hasEmoji(pasteData)) {
      e.preventDefault();
      var clean = U.cleanEmoji(pasteData);
      var start = t.selectionStart != null ? t.selectionStart : t.value.length;
      var end = t.selectionEnd != null ? t.selectionEnd : t.value.length;
      var val = t.value;
      t.value = val.slice(0, start) + clean + val.slice(end);
      var newPos = start + clean.length;
      try { t.setSelectionRange(newPos, newPos); } catch (x) {}
      t.dispatchEvent(new Event('input', { bubbles: true }));
      t.dispatchEvent(new Event('change', { bubbles: true }));
    }
  }, true);

  /** Mark one control invalid with a message under it (or clear it with an empty message). */
  UI.setErr = function (el, msg) {
    var ff = el.closest('.form-field'); if (!ff) return;
    ff.classList.toggle('has-err', !!msg); var e = ff.querySelector('.field-err'); if (e) e.textContent = msg || '';
  };
  UI.clearErr = function (el) { UI.setErr(el, ''); };
  UI.read = function (root) {
    var o = {};
    root.querySelectorAll('[data-k]').forEach(function (el) {
      var k = el.dataset.k, v;
      if (el.type === 'checkbox') v = el.checked;
      else if (el.type === 'number') v = el.value === '' ? null : Number(el.value);
      else v = (U.cleanEmoji ? U.cleanEmoji(el.value) : el.value).trim();
      o[k] = v;
    });
    return o;
  };
  UI.validate = function (root) {
    var ok = true, first = null;
    root.querySelectorAll('.form-field').forEach(function (ff) { ff.classList.remove('has-err'); var e = ff.querySelector('.field-err'); if (e) e.textContent = ''; });
    root.querySelectorAll('[data-k]').forEach(function (el) {
      if (el.closest('[hidden]')) return;
      var msg = '';
      var v = el.type === 'checkbox' ? el.checked : el.value.trim();
      var isEmailField = el.type === 'email' || el.dataset.k === 'email' || el.name === 'email' || (el.id && el.id.toLowerCase().indexOf('email') !== -1);
      if (el.required && (v === '' || v === false)) msg = el.dataset.reqmsg || 'Required';
      else if (typeof v === 'string' && U.hasEmoji && U.hasEmoji(v)) msg = 'Emojis are not allowed';
      else if (v && isEmailField && !U.isEmail(v)) msg = 'Please enter a valid email address.';
      else if (v && el.dataset.mobile10 != null && !/^[6-9][0-9]{9}$/.test(v)) msg = 'Enter a valid 10-digit mobile number';
      else if (v && el.dataset.phone != null && U.phoneError(v)) msg = U.phoneError(v);
      else if (v && el.dataset.gstin != null && !U.isGSTIN(v)) msg = 'GSTIN format looks wrong (15 characters)';
      else if (el.type === 'number' && v !== '') {
        var n = Number(v);
        if (el.min !== '' && n < Number(el.min)) msg = 'Must be ≥ ' + el.min;
        if (el.max !== '' && el.max != null && n > Number(el.max)) msg = 'Must be ≤ ' + el.max;
      }
      if (msg) {
        ok = false;
        var ff = el.closest('.form-field');
        if (ff) { ff.classList.add('has-err'); var e = ff.querySelector('.field-err'); if (e) e.textContent = msg; }
        if (!first) first = el;
      }
    });
    if (first) { first.focus(); first.scrollIntoView({ block: 'center', behavior: 'smooth' }); }
    return ok;
  };

  /* ── Data table with search / filters / sort / pagination / bulk / export ── */
  UI.table = function (el, o) {
    o = Object.assign({ pageSize: 15, rows: [], columns: [], filters: [], selectable: false, bulkActions: [], searchKeys: null }, o);
    var skey = o.id ? 'ista.tbl.' + o.id : null;
    var saved = {};
    try { saved = skey ? JSON.parse(sessionStorage.getItem(skey) || '{}') : {}; } catch (e) { saved = {}; }
    var st = Object.assign({ q: '', f: {}, sort: o.sort || null, page: 1, size: o.pageSize, from: '', to: '' }, saved, o.initial || {});
    var selected = {};
    var rows = o.rows;

    function persist() { if (skey) sessionStorage.setItem(skey, JSON.stringify({ q: st.q, f: st.f, sort: st.sort, size: st.size, from: st.from, to: st.to })); }
    function searchText(r) {
      if (o.searchText) return o.searchText(r).toLowerCase();
      var keys = o.searchKeys || o.columns.map(function (c) { return c.key; });
      return keys.map(function (k) { return r[k]; }).join(' ').toLowerCase();
    }
    function filtered() {
      var q = st.q.trim().toLowerCase();
      var out = rows.filter(function (r) {
        if (q && q.split(/\s+/).some(function (w) { return searchText(r).indexOf(w) < 0; })) return false;
        for (var i = 0; i < o.filters.length; i++) {
          var f = o.filters[i], v = st.f[f.key];
          if (v === undefined || v === '' || v === null) continue;
          if (f.test ? !f.test(r, v) : String(r[f.key]) !== String(v)) return false;
        }
        if (o.dateKey && (st.from || st.to)) {
          var d = String(typeof o.dateKey === 'function' ? o.dateKey(r) : r[o.dateKey] || '').slice(0, 10);
          if (st.from && (!d || d < st.from)) return false;
          if (st.to && (!d || d > st.to)) return false;
        }
        return true;
      });
      if (st.sort) {
        var col = o.columns.find(function (c) { return c.key === st.sort.key; });
        var getter = col && typeof col.sort === 'function' ? col.sort : function (r) { return r[st.sort.key]; };
        out.sort(U.by(getter, st.sort.dir));
      }
      return out;
    }
    function toolbar() {
      var h = '<div class="filter-strip">';
      h += '<div class="fs-search"><input type="search" data-q placeholder="' + esc(o.searchPlaceholder || 'Search…') + '" value="' + esc(st.q) + '" aria-label="Search"></div>';
      o.filters.forEach(function (f) {
        var opts = typeof f.options === 'function' ? f.options() : f.options;
        h += '<select data-f="' + f.key + '" aria-label="' + esc(f.label) + '">' + UI.opts(opts, st.f[f.key], f.label + ': All') + '</select>';
      });
      if (o.dateKey) {
        h += '<span class="fs-lbl">' + esc(o.dateLabel || 'Date') + '</span><input type="date" data-from value="' + esc(st.from) + '" aria-label="From"><input type="date" data-to value="' + esc(st.to) + '"' + (st.from ? ' min="' + esc(st.from) + '"' : '') + ' aria-label="To">';
      }
      var any = st.q || st.from || st.to || Object.keys(st.f).some(function (k) { return st.f[k]; });
      h += '<div class="fs-right">' + (any ? '<button type="button" class="pill-clear" data-clear>✕ Clear</button>' : '');
      if (o.exportName && Auth.can(o.exportPerm || 'reports.export')) h += '<button type="button" class="btn-secondary btn-sm" data-export="csv">⬇ CSV</button><button type="button" class="btn-secondary btn-sm" data-export="xlsx">⬇ XLSX</button>';
      h += (o.toolbarRight || '') + '</div></div>';
      return h;
    }
    function render() {
      var list = filtered();
      var pages = Math.max(1, Math.ceil(list.length / st.size));
      if (st.page > pages) st.page = pages;
      var start = (st.page - 1) * st.size, pageRows = list.slice(start, start + st.size);
      var selIds = Object.keys(selected).filter(function (k) { return selected[k]; });
      var h = toolbar();
      if (o.selectable && selIds.length) {
        h += '<div class="bulk-bar"><strong>' + selIds.length + ' selected</strong>' + o.bulkActions.filter(function (b) { return !b.perm || Auth.can(b.perm); }).map(function (b, i) {
          return '<button type="button" class="btn-secondary btn-sm' + (b.danger ? ' danger' : '') + '" data-bulk="' + i + '">' + esc(b.label) + '</button>';
        }).join('') + '<button type="button" class="btn-ghost" style="color:#fff;margin-left:auto" data-unsel>Clear selection</button></div>';
      }
      h += '<div class="table-wrap"><table class="data-table"><thead><tr>';
      if (o.selectable) h += '<th style="width:34px"><input type="checkbox" data-all aria-label="Select page"' + (pageRows.length && pageRows.every(function (r) { return selected[r.id]; }) ? ' checked' : '') + '></th>';
      o.columns.forEach(function (c) {
        var sortable = c.sort !== false && c.key;
        var ind = st.sort && st.sort.key === c.key ? '<span class="sort-ind">' + (st.sort.dir === 'desc' ? '▼' : '▲') + '</span>' : '';
        h += '<th class="' + (sortable ? 'sortable ' : '') + (c.cls || '') + '"' + (sortable ? ' data-sort="' + c.key + '" tabindex="0" aria-sort="' + (ind ? (st.sort.dir === 'desc' ? 'descending' : 'ascending') : 'none') + '"' : '') + (c.width ? ' style="width:' + c.width + '"' : '') + '>' + esc(c.label) + ind + '</th>';
      });
      h += '</tr></thead><tbody>';
      if (!pageRows.length) {
        h += '<tr><td colspan="' + (o.columns.length + (o.selectable ? 1 : 0)) + '">' + (rows.length ? UI.empty('🔍', 'No matches', 'Try clearing a filter or searching for something else.') : (o.empty || UI.empty('📭', 'Nothing here yet', ''))) + '</td></tr>';
      }
      pageRows.forEach(function (r) {
        h += '<tr data-id="' + esc(r.id) + '" class="' + (o.onRow ? 'clickable ' : '') + (o.rowCls ? o.rowCls(r) : '') + '">';
        if (o.selectable) h += '<td data-nc><input type="checkbox" data-sel="' + esc(r.id) + '"' + (selected[r.id] ? ' checked' : '') + ' aria-label="Select row"></td>';
        o.columns.forEach(function (c) {
          h += '<td class="' + (c.cls || '') + '"' + (c.noClick ? ' data-nc' : '') + '>' + (c.render ? c.render(r) : esc(r[c.key] == null ? '' : r[c.key])) + '</td>';
        });
        h += '</tr>';
      });
      h += '</tbody></table></div>';
      h += '<div class="pager"><span>' + (list.length ? (start + 1) + '–' + Math.min(start + st.size, list.length) + ' of ' + list.length : '0 records') + (list.length !== rows.length ? ' (filtered from ' + rows.length + ')' : '') + '</span>';
      h += '<span style="display:flex;gap:10px;align-items:center;"><select data-size aria-label="Rows per page">' + UI.opts([10, 15, 25, 50, 100], st.size, null) + '</select><span class="pg-btns">';
      h += '<button type="button" data-pg="' + (st.page - 1) + '"' + (st.page <= 1 ? ' disabled' : '') + ' aria-label="Previous">‹</button>';
      var from = Math.max(1, st.page - 2), to = Math.min(pages, from + 4); from = Math.max(1, to - 4);
      for (var p = from; p <= to; p++) h += '<button type="button" data-pg="' + p + '" class="' + (p === st.page ? 'active' : '') + '">' + p + '</button>';
      h += '<button type="button" data-pg="' + (st.page + 1) + '"' + (st.page >= pages ? ' disabled' : '') + ' aria-label="Next">›</button></span></span></div>';
      el.innerHTML = h;
      if (o.afterRender) o.afterRender(pageRows, list);
    }
    el.addEventListener('input', U.debounce(function (e) {
      if (e.target.matches('[data-q]')) { st.q = e.target.value; st.page = 1; persist(); render(); var i = el.querySelector('[data-q]'); i.focus(); i.setSelectionRange(i.value.length, i.value.length); }
    }, 180));
    el.addEventListener('change', function (e) {
      var t = e.target;
      if (t.matches('[data-f]')) { st.f[t.dataset.f] = t.value; st.page = 1; persist(); render(); }
      else if (t.matches('[data-from]')) {
        var toEl = el.querySelector('[data-to]');
        if (toEl) toEl.min = t.value || '';
        if (st.to && t.value && st.to < t.value) {
          st.to = t.value;
          if (toEl) toEl.value = t.value;
          UI.toast('End date adjusted to match start date', 'warn');
        }
        st.from = t.value; st.page = 1; persist(); render();
      }
      else if (t.matches('[data-to]')) {
        if (st.from && t.value && t.value < st.from) {
          t.value = st.from;
          st.to = st.from;
          UI.toast('End date cannot be earlier than start date', 'warn');
          return;
        }
        st.to = t.value; st.page = 1; persist(); render();
      }
      else if (t.matches('[data-size]')) { st.size = +t.value; st.page = 1; persist(); render(); }
      else if (t.matches('[data-sel]')) { selected[t.dataset.sel] = t.checked; render(); }
      else if (t.matches('[data-all]')) {
        var list = filtered(), start = (st.page - 1) * st.size;
        list.slice(start, start + st.size).forEach(function (r) { selected[r.id] = t.checked; }); render();
      }
    });
    function sortBy(k) {
      st.sort = st.sort && st.sort.key === k ? { key: k, dir: st.sort.dir === 'asc' ? 'desc' : 'asc' } : { key: k, dir: 'asc' };
      persist(); render();
    }
    el.addEventListener('keydown', function (e) { if (e.key === 'Enter' && e.target.matches('th[data-sort]')) sortBy(e.target.dataset.sort); });
    el.addEventListener('click', function (e) {
      var t = e.target;
      var th = t.closest('th[data-sort]'); if (th) return sortBy(th.dataset.sort);
      var pg = t.closest('[data-pg]'); if (pg && !pg.disabled) { st.page = +pg.dataset.pg; render(); return; }
      if (t.closest('[data-clear]')) { st.q = ''; st.f = {}; st.from = ''; st.to = ''; st.page = 1; persist(); render(); return; }
      if (t.closest('[data-unsel]')) { selected = {}; render(); return; }
      var ex = t.closest('[data-export]');
      if (ex) {
        var cols = o.columns.filter(function (c) { return c.csv !== false && c.key; }).map(function (c) {
          return { label: c.label, value: c.csv || function (r) { return r[c.key]; } };
        });
        var go = function () { U.exportRows(o.exportName + '_' + U.today(), filtered(), o.exportColumns || cols, ex.dataset.export); };
        if (ex.dataset.export === 'xlsx') U.needXLSX().then(go, UI.fail); else go();
        return;
      }
      var bk = t.closest('[data-bulk]');
      if (bk) {
        var acts = o.bulkActions.filter(function (b) { return !b.perm || Auth.can(b.perm); });
        var ids = Object.keys(selected).filter(function (k) { return selected[k]; });
        Promise.resolve(acts[+bk.dataset.bulk].run(ids)).then(function (clear) { if (clear !== false) selected = {}; });
        return;
      }
      if (t.closest('[data-nc]') || t.closest('a,button,input,select,label')) return;
      var tr = t.closest('tbody tr[data-id]');
      if (tr && o.onRow) { var r = rows.find(function (x) { return String(x.id) === tr.dataset.id; }); if (r) o.onRow(r, e); }
    });
    render();
    return {
      setRows: function (r) { rows = r; render(); },
      refresh: render,
      filtered: filtered,
      setFilter: function (k, v) { st.f[k] = v; st.page = 1; persist(); render(); },
      setQuery: function (q) { st.q = q; st.page = 1; render(); }
    };
  };

  /* ── Charts (inline SVG, style) ────────────────────────── */
  UI.barChart = function (o) {
    var W = o.width || 640, H = o.height || 220, pl = 34, pr = 10, pt = 12, pb = 28;
    var n = o.labels.length, series = o.series;
    var max = Math.max(1, Math.max.apply(null, series.map(function (s) { return Math.max.apply(null, s.values.concat([0])); })));
    var step = Math.pow(10, Math.floor(Math.log10(max))); var top = Math.ceil(max / step) * step; if (top < 4) top = 4;
    var cw = (W - pl - pr) / Math.max(1, n), bw = Math.min(22, (cw - 8) / series.length);
    var h = '<svg viewBox="0 0 ' + W + ' ' + H + '" role="img" aria-label="' + esc(o.title || 'Chart') + '">';
    for (var g = 0; g <= 4; g++) {
      var y = pt + (H - pt - pb) * g / 4, val = Math.round(top * (1 - g / 4));
      h += '<line x1="' + pl + '" x2="' + (W - pr) + '" y1="' + y + '" y2="' + y + '" stroke="#EEF0F3"/><text class="axis" x="' + (pl - 6) + '" y="' + (y + 3) + '" text-anchor="end">' + val + '</text>';
    }
    o.labels.forEach(function (lb, i) {
      var x0 = pl + cw * i + (cw - bw * series.length) / 2;
      series.forEach(function (s, si) {
        var v = s.values[i] || 0, bh = (H - pt - pb) * v / top;
        h += '<rect x="' + (x0 + si * bw) + '" y="' + (H - pb - bh) + '" width="' + (bw - 2) + '" height="' + Math.max(0, bh) + '" rx="2" fill="' + s.color + '"><title>' + esc(s.name + ' · ' + lb + ': ' + v) + '</title></rect>';
      });
      h += '<text class="axis" x="' + (pl + cw * i + cw / 2) + '" y="' + (H - 10) + '" text-anchor="middle">' + esc(lb) + '</text>';
    });
    h += '</svg><div class="chart-legend">' + series.map(function (s) { return '<span><i style="background:' + s.color + '"></i>' + esc(s.name) + '</span>'; }).join('') + '</div>';
    return h;
  };
  UI.hbars = function (items, fmt, color) {
    var max = Math.max(1, Math.max.apply(null, items.map(function (i) { return i.value; }).concat([0])));
    if (!items.length) return '<p class="muted" style="font-size:12px;">No data for this period.</p>';
    return items.map(function (i) {
      return '<div class="hbar"><span title="' + esc(i.label) + '" style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">' + esc(i.label) + '</span><div class="hb-track"><div class="hb-fill" style="width:' + (i.value / max * 100) + '%;background:' + (i.color || color || 'var(--navy)') + '"></div></div><span class="hb-val">' + (fmt ? fmt(i.value) : i.value) + '</span></div>';
    }).join('');
  };

  /* ── Lookups (id → record) ───────────────────────────────────────── */
  UI.lookups = function () {
    return Promise.all([DB.list('users'), DB.list('companies'), DB.list('leadSources'), DB.list('products'), DB.list('categories'), DB.list('units'), DB.list('specFields'), DB.list('leads'), DB.settings()]).then(function (r) {
      function map(a) { var m = {}; a.forEach(function (x) { m[x.id] = x; }); return m; }
      // companyMap answers for a company id OR a lead id (a lead shown like a company, isLead:true) so every page can name the customer of a record
      var custMap = map(r[1]); r[7].forEach(function (l) { if (!custMap[l.id]) custMap[l.id] = Svc.leadAsCustomer(l); });
      return { users: r[0], userMap: map(r[0]), companies: r[1], companyMap: custMap, leads: r[7], leadMap: map(r[7]), sources: r[2], sourceMap: map(r[2]),
        products: r[3], productMap: map(r[3]), categories: r[4], categoryMap: map(r[4]), units: r[5], fieldByKey: (function () { var m = {}; r[6].forEach(function (f) { m[f.key] = f; }); return m; })() };
    });
  };
  /** "Colour: White · GSM: 500" using spec-field labels */
  UI.specText = function (L, specs) {
    specs = specs || {};
    return Object.keys(specs).filter(function (k) { return specs[k] !== '' && specs[k] != null && specs[k] !== false; })
      .map(function (k) { return (((L.fieldByKey || {})[k] || {}).label || k) + ': ' + (specs[k] === true ? 'Yes' : specs[k]); }).join(' · ');
  };
  UI.userName = function (L, id) { return id && L.userMap[id] ? L.userMap[id].name : '<span class="muted">Unassigned</span>'; };
  /** Where a customer lives: its company page, or (still a lead) the lead in the Leads list. */
  UI.custUrl = function (c) { return c && c.isLead ? U.url('customer-form.php', { id: c.id }) : U.url('company.php', { id: (c || {}).id }); };
  UI.companyLink = function (L, id) {
    var c = L.companyMap[id]; if (!c) return '<span class="muted">—</span>';
    return '<a href="' + UI.custUrl(c) + '"><strong>' + esc(c.name) + '</strong></a>' + (c.isLead ? ' <span class="tag">Customer</span>' : '');
  };
  UI.fmtAddr = function (a) {
    if (!a) return '<span class="muted">—</span>';
    return [a.line1, a.line2, [a.city, a.state].filter(Boolean).join(', ') + (a.pincode ? ' – ' + a.pincode : ''), a.country && a.country !== 'India' ? a.country : '']
      .filter(Boolean).map(esc).join('<br>');
  };
  UI.addrText = function (a) { return a ? [a.label, a.line1, a.line2, a.city, a.state, a.pincode].filter(Boolean).join(', ') : ''; };
  UI.phones = function (arr) {
    return (arr || []).filter(function (p) { return p.number; }).map(function (p) {
      return '<div class="phone-line"><span class="lbl">' + esc(p.label || '') + '</span><a href="tel:' + esc(p.number) + '">' + esc(p.number) + '</a></div>';
    }).join('') || '<span class="muted">—</span>';
  };

  /** Denied panel for pages the role cannot access. */
  UI.denied = function () {
    var p = document.getElementById('page');
    if (p) p.innerHTML = '<div class="card" style="max-width:520px;margin:60px auto;">' + UI.empty('🔒', 'You don\'t have access to this page', 'Your role (' + (Auth.ROLES[Auth.role()] || {}).label + ') cannot open this module. Ask an admin if you need it.', '<a class="btn-primary" href="' + U.url('index.php') + '">Go to Overview</a>') + '</div>';
  };

  window.UI = UI;
})();

/* ── Phone repeater (multiple labelled numbers) ─────────────────────── */
(function () {
  UI.phoneRows = function (el, phones, o) {
    o = o || {};
    var rows = (phones && phones.length ? U.clone(phones) : [{ label: 'Mobile', number: '' }]);
    function render() {
      el.className = 'phone-rows';
      el.innerHTML = rows.map(function (p, i) {
        return '<div class="pr"><select data-pi="' + i + '" data-pk="label" aria-label="Phone label">' + UI.opts(Svc.PHONE_LABELS, p.label, null) + '</select>' +
          '<input data-pi="' + i + '" data-pk="number" data-phone type="tel" maxlength="20" autocomplete="off" value="' + U.esc(p.number) + '" placeholder="Phone number" inputmode="tel" aria-label="Phone number">' +
          // o.single: no "add another"; ✕ only where an older record already holds more than one number
          (o.single && rows.length < 2 ? '' : '<button type="button" class="icon-btn" data-rm="' + i + '" title="Remove" aria-label="Remove phone">✕</button>') + '</div>';
      }).join('') + (o.single ? '' : '<button type="button" class="btn-ghost" data-addp>+ Add another number</button>');
    }
    el.addEventListener('input', function (e) { var t = e.target; if (t.dataset.pi != null) rows[+t.dataset.pi][t.dataset.pk] = t.value; });
    el.addEventListener('change', function (e) { var t = e.target; if (t.dataset.pi != null) rows[+t.dataset.pi][t.dataset.pk] = t.value; });
    el.addEventListener('click', function (e) {
      if (e.target.closest('[data-addp]')) { rows.push({ label: 'Mobile', number: '' }); render(); el.querySelectorAll('input')[rows.length - 1].focus(); }
      var rm = e.target.closest('[data-rm]'); if (rm) { rows.splice(+rm.dataset.rm, 1); if (!rows.length) rows.push({ label: 'Mobile', number: '' }); render(); }
    });
    render();
    return {
      get: function () { return rows.filter(function (p) { return String(p.number).trim(); }).map(function (p) { return { label: p.label, number: String(p.number).trim() }; }); },
      invalid: function () { return rows.filter(function (p) { return String(p.number).trim() && !U.isPhone(p.number); }).map(function (p) { return p.number; }); },
      /** Validate every number and show the reason under the repeater. Returns true when all are valid (empty rows are ignored). */
      check: function (required) {
        var msg = '', bad = el.querySelectorAll('input[data-pk=number]');
        rows.forEach(function (p, i) { var m = U.phoneError(p.number); bad[i] && bad[i].classList.toggle('has-err', !!m); if (m && !msg) msg = m + ' (' + p.number + ')'; });
        if (!msg) { var nl = rows.filter(function (p) { return String(p.number).trim() && !String(p.label || '').trim(); })[0]; if (nl) msg = 'Select the phone type for ' + nl.number; }
        if (!msg && required && !rows.some(function (p) { return String(p.number).trim(); })) msg = 'At least one phone number is required.';
        var ff = el.closest('.form-field'), fe = ff && ff.querySelector('.field-err'), host = fe;
        if (!host && ff) { host = document.createElement('span'); host.className = 'field-err'; ff.appendChild(host); }
        if (host) host.textContent = msg; if (ff) ff.classList.toggle('has-err', !!msg);
        return !msg;
      }
    };
  };
})();
