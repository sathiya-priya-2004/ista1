/* ISTA — core utilities (no dependencies) */
(function () {
  'use strict';
  var U = {};

  U.esc = function (s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  };
  U.attr = U.esc;

  var _c = 0;
  U.uid = function (prefix) {
    _c = (_c + 1) % 1296;
    return (prefix ? prefix + '_' : '') + Date.now().toString(36) + Math.random().toString(36).slice(2, 7) + _c.toString(36);
  };

  U.nowISO = function () { return new Date().toISOString(); };
  U.pad = function (n, w) { n = String(n); while (n.length < (w || 2)) n = '0' + n; return n; };
  /** Local date as YYYY-MM-DD (not UTC). */
  U.ymd = function (d) { d = d ? new Date(d) : new Date(); return d.getFullYear() + '-' + U.pad(d.getMonth() + 1) + '-' + U.pad(d.getDate()); };
  U.today = function () { return U.ymd(new Date()); };
  U.addDays = function (ymd, n) { var d = U.parseYmd(ymd); d.setDate(d.getDate() + n); return U.ymd(d); };
  U.parseYmd = function (s) {
    if (!s) return null;
    if (s instanceof Date) return new Date(s);
    var m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(s));
    if (m && String(s).length <= 10) return new Date(+m[1], +m[2] - 1, +m[3]);
    return new Date(s);
  };
  U.localDT = function (d) { d = d ? new Date(d) : new Date(); return U.ymd(d) + 'T' + U.pad(d.getHours()) + ':' + U.pad(d.getMinutes()); };
  var MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  U.MON = MON;
  U.fmtDate = function (s) {
    if (!s) return '—';
    var d = U.parseYmd(s); if (!d || isNaN(d)) return '—';
    return d.getDate() + ' ' + MON[d.getMonth()] + ' ' + d.getFullYear();
  };
  U.fmtDT = function (s) {
    if (!s) return '—';
    var d = new Date(s); if (isNaN(d)) return '—';
    var h = d.getHours(), ap = h >= 12 ? 'pm' : 'am'; h = h % 12 || 12;
    return d.getDate() + ' ' + MON[d.getMonth()] + ' ' + d.getFullYear() + ', ' + h + ':' + U.pad(d.getMinutes()) + ' ' + ap;
  };
  U.daysFromToday = function (ymd) {
    if (!ymd) return null;
    var a = U.parseYmd(U.today()), b = U.parseYmd(String(ymd).slice(0, 10));
    return Math.round((b - a) / 86400000);
  };
  U.ago = function (iso) {
    if (!iso) return '';
    var s = (Date.now() - new Date(iso).getTime()) / 1000;
    if (s < 60) return 'just now';
    if (s < 3600) return Math.floor(s / 60) + 'm ago';
    if (s < 86400) return Math.floor(s / 3600) + 'h ago';
    if (s < 86400 * 30) return Math.floor(s / 86400) + 'd ago';
    return U.fmtDate(iso);
  };
  U.relDay = function (ymd) {
    var n = U.daysFromToday(ymd);
    if (n === null) return '—';
    if (n === 0) return 'today';
    if (n === 1) return 'tomorrow';
    if (n === -1) return 'yesterday';
    return n < 0 ? Math.abs(n) + 'd overdue' : 'in ' + n + 'd';
  };
  /** Indian FY label for a date, e.g. 2026-27 */
  U.fy = function (d) {
    d = d ? new Date(d) : new Date();
    var y = d.getFullYear(), start = d.getMonth() >= 3 ? y : y - 1;
    return start + '-' + String(start + 1).slice(2);
  };

  /** ₹ — rule: lakhs abbreviation on summary cards, exact in tables. */
  U.inr = function (n, short) {
    var v = Number(n) || 0;
    if (short) {
      var a = Math.abs(v);
      if (a >= 10000000) return '₹' + (v / 10000000).toFixed(2) + ' Cr';
      if (a >= 100000) return '₹' + (v / 100000).toFixed(2) + ' L';
      if (a >= 1000) return '₹' + (v / 1000).toFixed(1) + 'K';
    }
    return '₹' + v.toLocaleString('en-IN', { minimumFractionDigits: v % 1 ? 2 : 0, maximumFractionDigits: 2 });
  };
  U.money2 = function (n) { return '₹' + (Number(n) || 0).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 }); };
  U.n = function (v) { v = parseFloat(v); return isNaN(v) ? 0 : v; };
  U.round2 = function (v) { return Math.round((Number(v) || 0) * 100) / 100; };
  U.fmtNum = function (v) { return (Number(v) || 0).toLocaleString('en-IN'); };
  U.pct = function (a, b) { return b ? Math.round((a / b) * 1000) / 10 : 0; };

  U.normName = function (s) {
    return String(s || '').toLowerCase()
      .replace(/\b(pvt|private|ltd|limited|llp|inc|the|co|company|&)\b/g, ' ')
      .replace(/[^a-z0-9]/g, '');
  };
  U.normPhone = function (s) { var d = String(s || '').replace(/\D/g, ''); return d.length > 10 ? d.slice(-10) : d; };
  var EMOJI_TEST_REGEX = /[\p{Extended_Pictographic}\u{1F300}-\u{1F9FF}\u{1F600}-\u{1F64F}\u{1F680}-\u{1F6FF}\u{1F700}-\u{1F77F}\u{1F780}-\u{1F7FF}\u{1F800}-\u{1F8FF}\u{1FA00}-\u{1FAFF}\u{2600}-\u{26FF}\u{2700}-\u{27BF}\u{1F1E6}-\u{1F1FF}\u{FE00}-\u{FE0F}\u{200D}\u{20E3}]/u;
  U.hasEmoji = function (s) { return EMOJI_TEST_REGEX.test(String(s == null ? '' : s)); };
  U.cleanEmoji = function (s) { return String(s == null ? '' : s).replace(new RegExp(EMOJI_TEST_REGEX.source, 'gu'), ''); };

  U.normEmail = function (s) { return String(s || '').trim().toLowerCase(); };
  U.isEmail = function (s) {
    s = String(s == null ? '' : s).trim();
    if (!s || U.hasEmoji(s)) return false;
    return /^[a-zA-Z0-9.!#$%&'*+/=?^_`{|}~-]+@[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?(?:\.[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?)*\.[a-zA-Z]{2,}$/.test(s);
  };
  /** Error text for a phone number, or '' when valid. Mirrors Validate::phone() in includes/Validate.php (the server re-checks).
   *  Allowed: digits, spaces, hyphens, brackets and one leading "+" for the country code. +91 numbers need exactly 10 digits after the code;
   *  other international numbers 8–15 digits (E.164); numbers without a country code 8–13 digits (10-digit mobile, 0 + STD + landline, or 91 + mobile). */
  U.phoneError = function (s) {
    s = String(s == null ? '' : s).trim();
    if (!s) return '';
    if (!/^\+?[0-9][0-9\s\-()]*$/.test(s)) return 'Phone numbers can contain only digits, spaces, - ( ) and a leading + for the country code.';
    var d = s.replace(/\D/g, '');
    if (s.charAt(0) === '+') {
      if (/^91/.test(d)) return d.length === 12 ? '' : 'An Indian (+91) number needs exactly 10 digits after the country code.';
      return d.length >= 8 && d.length <= 15 ? '' : 'An international number needs 8 to 15 digits including the country code.';
    }
    return d.length >= 8 && d.length <= 13 ? '' : 'Enter a valid phone number (10-digit mobile, or landline with area code).';
  };
  U.isPhone = function (s) { return !U.phoneError(s); };
  /** Remove characters that can never be part of a phone number (used while typing / pasting). */
  U.cleanPhone = function (s) {
    s = String(s == null ? '' : s).replace(/[^0-9+\s\-()]/g, '');
    return (s.charAt(0) === '+' ? '+' : '') + s.replace(/\+/g, '');
  };
  U.isGSTIN = function (s) { return /^\d{2}[A-Z]{5}\d{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/.test(String(s || '').trim().toUpperCase()); };

  U.qs = function (sel, root) { return (root || document).querySelector(sel); };
  U.qsa = function (sel, root) { return Array.prototype.slice.call((root || document).querySelectorAll(sel)); };
  U.param = function (name) { return new URLSearchParams(location.search).get(name); };
  U.url = function (path, params) {
    var base = (window.APP && APP.base) || '';
    var q = params ? '?' + Object.keys(params).filter(function (k) { return params[k] != null && params[k] !== ''; })
      .map(function (k) { return encodeURIComponent(k) + '=' + encodeURIComponent(params[k]); }).join('&') : '';
    return base + '/' + String(path).replace(/^\/+/, '') + (q === '?' ? '' : q);
  };
  U.go = function (path, params) { location.href = U.url(path, params); };
  U.debounce = function (fn, ms) { var t; return function () { var a = arguments, s = this; clearTimeout(t); t = setTimeout(function () { fn.apply(s, a); }, ms || 200); }; };
  U.clone = function (o) { return o == null ? o : JSON.parse(JSON.stringify(o)); };
  U.by = function (key, dir) {
    dir = dir === 'desc' ? -1 : 1;
    return function (a, b) {
      var x = typeof key === 'function' ? key(a) : a[key], y = typeof key === 'function' ? key(b) : b[key];
      if (x == null) x = ''; if (y == null) y = '';
      if (typeof x === 'number' && typeof y === 'number') return (x - y) * dir;
      return String(x).localeCompare(String(y), undefined, { numeric: true, sensitivity: 'base' }) * dir;
    };
  };
  U.groupBy = function (arr, fn) { var o = {}; arr.forEach(function (x) { var k = typeof fn === 'function' ? fn(x) : x[fn]; (o[k] = o[k] || []).push(x); }); return o; };
  U.sum = function (arr, fn) { return arr.reduce(function (s, x) { return s + (Number(typeof fn === 'function' ? fn(x) : x[fn]) || 0); }, 0); };
  U.initials = function (name) { var p = String(name || '?').trim().split(/\s+/); return ((p[0] || '?')[0] + (p.length > 1 ? p[p.length - 1][0] : '')).toUpperCase(); };
  U.slug = function (s) { return String(s || '').toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, ''); };
  U.titleCase = function (s) { return String(s || '').replace(/_/g, ' ').replace(/\b\w/g, function (c) { return c.toUpperCase(); }); };

  /* ── CSV ─────────────────────────────────────────────────────────── */
  U.toCSV = function (rows, cols) {
    function cell(v) { v = v == null ? '' : String(v); return /[",\n\r]/.test(v) ? '"' + v.replace(/"/g, '""') + '"' : v; }
    var out = [cols.map(function (c) { return cell(c.label); }).join(',')];
    rows.forEach(function (r) { out.push(cols.map(function (c) { return cell(typeof c.value === 'function' ? c.value(r) : r[c.key]); }).join(',')); });
    return '\ufeff' + out.join('\r\n');
  };
  U.parseCSV = function (text) {
    text = String(text).replace(/^\ufeff/, '');
    var rows = [], row = [], cell = '', q = false;
    for (var i = 0; i < text.length; i++) {
      var ch = text[i];
      if (q) {
        if (ch === '"') { if (text[i + 1] === '"') { cell += '"'; i++; } else q = false; }
        else cell += ch;
      } else if (ch === '"') q = true;
      else if (ch === ',') { row.push(cell); cell = ''; }
      else if (ch === '\n' || ch === '\r') {
        if (ch === '\r' && text[i + 1] === '\n') i++;
        row.push(cell); cell = '';
        if (row.some(function (c) { return c.trim() !== ''; })) rows.push(row);
        row = [];
      } else cell += ch;
    }
    row.push(cell);
    if (row.some(function (c) { return c.trim() !== ''; })) rows.push(row);
    return rows;
  };
  U.download = function (filename, content, mime) {
    var blob = content instanceof Blob ? content : new Blob([content], { type: mime || 'text/plain;charset=utf-8' });
    var a = document.createElement('a');
    a.href = URL.createObjectURL(blob); a.download = filename;
    document.body.appendChild(a); a.click();
    setTimeout(function () { URL.revokeObjectURL(a.href); a.remove(); }, 500);
  };
  /** Export rows as CSV or XLSX (XLSX needs SheetJS loaded; falls back to CSV). */
  U.exportRows = function (name, rows, cols, kind) {
    if (kind === 'xlsx' && window.XLSX) {
      var data = [cols.map(function (c) { return c.label; })].concat(rows.map(function (r) {
        return cols.map(function (c) { var v = typeof c.value === 'function' ? c.value(r) : r[c.key]; return v == null ? '' : v; });
      }));
      var ws = XLSX.utils.aoa_to_sheet(data), wb = XLSX.utils.book_new();
      XLSX.utils.book_append_sheet(wb, ws, 'Data');
      XLSX.writeFile(wb, name + '.xlsx');
    } else {
      U.download(name + '.csv', U.toCSV(rows, cols), 'text/csv;charset=utf-8');
    }
  };
  U.loadScript = function (src) {
    return new Promise(function (res, rej) {
      if (document.querySelector('script[data-src="' + src + '"]')) return res();
      var s = document.createElement('script'); s.src = src; s.dataset.src = src;
      s.onload = res; s.onerror = function () { rej(new Error('Could not load ' + src)); };
      document.head.appendChild(s);
    });
  };
  U.needXLSX = function () { return window.XLSX ? Promise.resolve() : U.loadScript(U.url('assets/vendor/xlsx.full.min.js')); };

  /* ── SHA-256 (pure JS, works on plain http where crypto.subtle is absent) ── */
  U.sha256 = function (ascii) {
    function rr(v, a) { return (v >>> a) | (v << (32 - a)); }
    var mp = Math.pow, maxWord = mp(2, 32), result = '', words = [], i, j;
    ascii = unescape(encodeURIComponent(ascii));
    var bitLen = ascii.length * 8, hash = [], k = [], pc = 0, isC = {};
    for (var c = 2; pc < 64; c++) {
      if (!isC[c]) {
        for (i = 0; i < 313; i += c) isC[i] = c;
        hash[pc] = (mp(c, .5) * maxWord) | 0;
        k[pc++] = (mp(c, 1 / 3) * maxWord) | 0;
      }
    }
    hash = hash.slice(0, 8);
    ascii += '\x80';
    while (ascii.length % 64 - 56) ascii += '\x00';
    for (i = 0; i < ascii.length; i++) { j = ascii.charCodeAt(i); words[i >> 2] |= j << ((3 - i) % 4) * 8; }
    words[words.length] = ((bitLen / maxWord) | 0);
    words[words.length] = (bitLen);
    for (j = 0; j < words.length;) {
      var w = words.slice(j, j += 16), oldHash = hash;
      hash = hash.slice(0, 8);
      for (i = 0; i < 64; i++) {
        var w15 = w[i - 15], w2 = w[i - 2], a = hash[0], e = hash[4];
        var t1 = hash[7] + (rr(e, 6) ^ rr(e, 11) ^ rr(e, 25)) + ((e & hash[5]) ^ ((~e) & hash[6])) + k[i] +
          (w[i] = (i < 16) ? w[i] : (w[i - 16] + (rr(w15, 7) ^ rr(w15, 18) ^ (w15 >>> 3)) + w[i - 7] + (rr(w2, 17) ^ rr(w2, 19) ^ (w2 >>> 10))) | 0);
        var t2 = (rr(a, 2) ^ rr(a, 13) ^ rr(a, 22)) + ((a & hash[1]) ^ (a & hash[2]) ^ (hash[1] & hash[2]));
        hash = [(t1 + t2) | 0].concat(hash); hash[4] = (hash[4] + t1) | 0;
      }
      for (i = 0; i < 8; i++) hash[i] = (hash[i] + oldHash[i]) | 0;
    }
    for (i = 0; i < 8; i++) for (j = 3; j + 1; j--) { var b = (hash[i] >> (j * 8)) & 255; result += ((b < 16) ? 0 : '') + b.toString(16); }
    return result;
  };

  window.U = U;
})();
