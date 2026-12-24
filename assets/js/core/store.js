/* ISTA — data layer
 *
 * Every page talks to data ONLY through `DB` (async, Promise-based). Records live in MySQL/MariaDB and are
 * reached through api/data.php; this file is the browser half of that API (HttpAdapter). The public DB methods
 * are unchanged from the browser-only edition, so pages and services.js did not need to change.
 * Binary files do NOT live here — see files.js (api/files.php).
 */
(function () {
  'use strict';

  var COLLECTIONS = [
    'users', 'leadSources', 'units', 'categories', 'specFields', 'products',
    'companies', 'leads', 'importBatches', 'enquiries', 'calls', 'followUps',
    'quotations', 'orders', 'batches', 'dispatches', 'activity'
  ];
  var PFX = {
    users: 'usr', leadSources: 'src', units: 'unt', categories: 'cat', specFields: 'fld', products: 'prd',
    companies: 'co', leads: 'ld', importBatches: 'imp', enquiries: 'enq', calls: 'call', followUps: 'fu',
    quotations: 'qtn', orders: 'ord', batches: 'pb', dispatches: 'dsp', activity: 'act'
  };

  /* ── HttpAdapter ─────────────────────────────────────────────────── */
  /** `undefined` means "remove this property" (it did in the old JSON store); JSON would silently drop it, so send null. */
  function nullify(patch) {
    var out = {};
    Object.keys(patch || {}).forEach(function (k) { out[k] = patch[k] === undefined ? null : patch[k]; });
    return out;
  }

  var HttpAdapter = {
    name: 'http',
    list: function (c) { return Api.get('data.php', { action: 'list', c: c }).then(function (r) { return r.data; }); },
    get: function (c, id) { return Api.get('data.php', { action: 'get', c: c, id: id }).then(function (r) { return r.data; }); },
    create: function (c, rec) {
      rec = U.clone(rec) || {};
      if (!rec.id) rec.id = U.uid(PFX[c] || c);
      return Api.post('data.php', { action: 'create', c: c, record: rec }).then(function (r) { return r.data; });
    },
    /** resolves {data, previous} so a failed multi-step change can be undone */
    update: function (c, id, patch) { return Api.post('data.php', { action: 'update', c: c, id: id, patch: nullify(patch) }); },
    remove: function (c, id) { return Api.post('data.php', { action: 'remove', c: c, id: id }); },
    put: function (c, rec) { return Api.post('data.php', { action: 'put', c: c, record: rec }).then(function (r) { return r.data; }); },
    getDoc: function (name, def) {
      return Api.get('data.php', { action: 'doc', name: name }).then(function (r) { return r.data == null ? (def === undefined ? null : U.clone(def)) : r.data; });
    },
    setDoc: function (name, obj) { return Api.post('data.php', { action: 'save_doc', name: name, value: obj }).then(function () { return obj; }); }
  };

  /* ── Public DB API ───────────────────────────────────────────────── */
  function emit(c, action, id) {
    try { window.dispatchEvent(new CustomEvent('ista:change', { detail: { collection: c, action: action, id: id } })); } catch (e) {}
  }

  var DEFAULT_SETTINGS = {
    companyTypes: ['Hospital', 'Hotel', 'Institutional', 'Other'],
    company: { name: 'ISTA', legalName: 'ISTA', address: 'Coimbatore, Tamil Nadu', state: 'Tamil Nadu', stateCode: '33', gstin: '', phone: '', email: '', website: '', bank: '' },
    numbering: { prefix: 'ISTA', lead: 'LD', company: 'CUST', enquiry: 'ENQ', quotation: 'QTN', order: 'SO', batch: 'PB', dispatch: 'DSP', pad: 4, yearly: true },
    tax: { defaultGst: 18, homeState: 'Tamil Nadu' },
    quantityBands: [],   // Settings → Quantity bands (no built-in values; used by the customer import template)
    quotation: { validityDays: 15, paymentTerms: '50% advance with PO, balance before dispatch', deliveryEstimate: '21–28 days from design approval', terms: 'Prices are ex-works Coimbatore. Freight extra at actuals unless stated. Colours may vary slightly between lots. Custom-made goods cannot be returned.' },
    salesSeeOwnOnly: true,
    qcChecklist: ['Measurements match spec', 'GSM / TC verified', 'Colour matches approved shade', 'Logo / embroidery placement correct', 'Stitching & finishing quality', 'No stains, holes or loose threads', 'Labels & tags correct', 'Packed count matches order'],
    deliveryStatuses: ['Pending', 'In Transit', 'Delivered', 'Delivery Issue', 'Returned']
  };

  /* Undo log for DB.tx — see tx() below */
  var txDepth = 0, undoLog = null;
  function track(entry) { if (undoLog) undoLog.push(entry); }

  var DB = {
    COLLECTIONS: COLLECTIONS,
    adapter: HttpAdapter,

    list: function (c, filter) {
      return DB.adapter.list(c).then(function (rows) { return filter ? rows.filter(filter) : rows; });
    },
    get: function (c, id) { return id ? DB.adapter.get(c, id) : Promise.resolve(null); },
    create: function (c, rec) {
      return DB.adapter.create(c, rec).then(function (r) { if (c !== 'activity') track({ op: 'create', c: c, id: r.id }); emit(c, 'create', r.id); return r; });
    },
    update: function (c, id, patch) {
      return DB.adapter.update(c, id, patch).then(function (r) { track({ op: 'update', c: c, id: id, prev: r.previous }); emit(c, 'update', id); return r.data; });
    },
    remove: function (c, id) {
      return DB.adapter.remove(c, id).then(function (r) { if (r.previous) track({ op: 'remove', c: c, prev: r.previous }); emit(c, 'remove', id); return true; });
    },

    settings: function () {
      return DB.adapter.getDoc('settings', DEFAULT_SETTINGS).then(function (s) {
        // shallow-merge defaults so new keys appear after upgrades
        var out = U.clone(DEFAULT_SETTINGS);
        Object.keys(s || {}).forEach(function (k) {
          out[k] = (s[k] && typeof s[k] === 'object' && !Array.isArray(s[k])) ? Object.assign({}, out[k], s[k]) : s[k];
        });
        if (window.Svc && Svc.syncTypes) Svc.syncTypes(out.companyTypes);
        return out;
      });
    },
    saveSettings: function (s) { return DB.adapter.setDoc('settings', s).then(function (r) { emit('settings', 'update'); return r; }); },
    DEFAULT_SETTINGS: DEFAULT_SETTINGS,

    /** Next human number, e.g. ISTA/ENQ/2026-27/0001. The counter is incremented atomically in MySQL, so two users can never get the same number. */
    nextNo: function (kind, dateISO) {
      return DB.settings().then(function (s) {
        var n = s.numbering, fy = U.fy(dateISO || new Date());
        var ck = kind + (n.yearly ? ':' + fy : '');
        return Api.post('data.php', { action: 'next', key: ck }).then(function (r) {
          var seq = U.pad(r.data, n.pad || 4);
          var code = n[kind] || kind.toUpperCase();
          if (kind === 'lead' || kind === 'company') return code + '-' + seq;
          return [n.prefix, code, n.yearly ? fy : null, seq].filter(Boolean).join('/');
        });
      });
    },

    /**
     * Multi-step change with rollback. Each step is its own request, so on failure the steps that already
     * succeeded are reversed in reverse order (created rows deleted, edited/deleted rows put back exactly as they were).
     * Document numbers already handed out are not reused (gaps are possible, duplicates are not).
     */
    tx: function (fn) {
      if (txDepth > 0) { try { return Promise.resolve(fn()); } catch (e) { return Promise.reject(e); } }
      txDepth = 1; undoLog = [];
      var log = undoLog;
      function done() { txDepth = 0; undoLog = null; }
      function rollback(err) {
        done();
        var chain = Promise.resolve();
        log.slice().reverse().forEach(function (e) {
          chain = chain.then(function () {
            if (e.op === 'create') return DB.adapter.remove(e.c, e.id);
            return DB.adapter.put(e.c, e.prev);       // update → previous state, remove → re-insert
          }).catch(function () { err.rollbackIncomplete = true; });
        });
        return chain.then(function () { throw err; });
      }
      var p;
      try { p = Promise.resolve(fn()); } catch (e) { return rollback(e); }
      return p.then(function (v) { done(); return v; }, rollback);
    },

    /** Audit / activity log. The server stamps the real user from the session. */
    log: function (entry) {
      var u = window.Auth && Auth.user ? Auth.user() : null;
      var rec = Object.assign({
        at: U.nowISO(), userId: u ? u.id : null, userName: u ? u.name : 'System',
        entity: '', entityId: '', action: '', summary: '', companyId: null
      }, entry);
      rec.id = U.uid('act'); rec.createdAt = rec.at;
      return DB.adapter.create('activity', rec);   // the audit log is append-only and is never rolled back
    },

    /** Full JSON export of all collections + docs (attachments are handled by Files.exportAll). Admin only. */
    exportAll: function () { return Api.get('system.php', { action: 'export' }); },
    /** Replace everything in the database with a backup file, in one SQL transaction. Admin only. */
    importAll: function (data) {
      if (!data || data.app !== 'ista-crm' || !data.collections) return Promise.reject(new Error('Not an ISTA backup file.'));
      var slim = Object.assign({}, data); delete slim.files;
      return Api.post('system.php', { action: 'import', mode: 'replace', backup: slim }).then(function (r) { return r.data; });
    },
    wipe: function (keepMasters) { return Api.post('system.php', { action: 'wipe', keepMasters: !!keepMasters }).then(function () { return true; }); },
    /** Row counts and database size (Settings → Backup & restore). */
    stats: function () { return Api.get('system.php', { action: 'stats' }).then(function (r) { return r.data; }); },

    /** Small named values kept in the database (last backup time, one-time migration markers…). Read from the page payload, written through. */
    flag: function (name, val) {
      var f = (window.APP.flags = window.APP.flags || {});
      if (val === undefined) return Object.prototype.hasOwnProperty.call(f, name) ? f[name] : null;
      f[name] = val;
      Api.post('data.php', { action: 'save_doc', name: 'flag.' + name, value: val }).catch(function () {});
      return val;
    },

    /** Every collection in one request, for render-heavy views (dashboard/reports/search). Read-only. */
    snapshot: function () { return Api.get('data.php', { action: 'snapshot' }).then(function (r) { return r.data; }); }
  };

  window.DB = DB;
})();
