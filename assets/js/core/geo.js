/* ISTA — Country → State → City searchable dropdowns for address rows.
 * Data: assets/data/geo (offline copy of an open dataset, see SOURCE.txt there), loaded only when needed.
 * The inputs keep their data-k names and hold the plain name, so saving, validation and old records are unchanged.
 *  - Country and State must be picked from the list (when the list has entries).
 *  - City is picked from the list, but a name that is not listed can still be typed (no dataset has every village).
 *  - A saved value is never rewritten just by opening a record. */
var Geo = (function () {
  var G = {}, cache = {}, seq = 0, LIMIT = 100;
  // defaults for a new address; the state default applies only to the default country
  G.DEFAULT_COUNTRY = 'India'; G.DEFAULT_STATE = 'Tamil Nadu';
  // compare names ignoring case, spaces, punctuation and accents, so "TamilNadu" finds "Tamil Nadu"
  var norm = function (s) { return String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^\p{L}\p{N}]/gu, ''); };
  var find = function (list, v) { var n = norm(v); return n ? list.filter(function (x) { return norm(x) === n; })[0] : undefined; };
  function load(name) {
    if (!cache[name]) cache[name] = fetch(U.url('assets/data/geo/' + name + '.json')).then(function (r) { if (!r.ok) throw new Error('geo ' + r.status); return r.json(); })
      .catch(function (e) { delete cache[name]; throw e; });
    return cache[name];
  }
  G.countries = function () { return load('countries'); };

  /** A searchable dropdown on an existing text input. */
  function combo(input, o) {
    var self = { options: [], free: !!o.free, last: input.value }, active = -1, shown = [], typed = false;
    var box = document.createElement('div'), list = document.createElement('ul'), id = 'geo' + (++seq);
    box.className = 'geo-box'; list.className = 'geo-list'; list.id = id; list.hidden = true; list.setAttribute('role', 'listbox');
    input.parentNode.insertBefore(box, input); box.appendChild(input); box.appendChild(list);
    input.setAttribute('autocomplete', 'off'); input.setAttribute('role', 'combobox'); input.setAttribute('aria-expanded', 'false'); input.setAttribute('aria-controls', id); input.setAttribute('aria-autocomplete', 'list');

    function close() { list.hidden = true; active = -1; input.setAttribute('aria-expanded', 'false'); input.removeAttribute('aria-activedescendant'); }
    function open() {
      if (input.disabled) return;
      var q = typed ? norm(input.value) : '', starts = [], rest = [];
      self.options.forEach(function (x) { var n = norm(x); if (!q || n.indexOf(q) === 0) starts.push(x); else if (n.indexOf(q) > 0) rest.push(x); });
      var all = starts.concat(rest);
      shown = all.slice(0, LIMIT).map(function (x) { return { value: x, text: x }; });
      var own = input.value.trim();
      if (self.free && typed && own && !find(self.options, own)) shown.push({ value: own, text: 'Use "' + own + '" (not in the list)' });
      list.innerHTML = shown.map(function (x, i) { return '<li role="option" id="' + id + '-' + i + '" data-i="' + i + '">' + U.esc(x.text) + '</li>'; }).join('') +
        (all.length > LIMIT ? '<li class="geo-note">Type to narrow ' + all.length + ' names</li>' : '') +
        (!shown.length ? '<li class="geo-note">' + (self.options.length ? 'No match' : 'No list available — type the name') + '</li>' : '');
      list.hidden = false; input.setAttribute('aria-expanded', 'true');
      setActive(typed && shown.length ? 0 : -1);
      if (!typed) { var cur = shown.map(function (x) { return norm(x.value); }).indexOf(norm(input.value)); if (cur >= 0) setActive(cur); }
    }
    function setActive(i) {
      var items = list.querySelectorAll('[role=option]');
      active = items.length ? Math.max(-1, Math.min(i, items.length - 1)) : -1;
      items.forEach(function (li, n) { li.classList.toggle('active', n === active); li.setAttribute('aria-selected', n === active ? 'true' : 'false'); });
      if (active >= 0) { input.setAttribute('aria-activedescendant', items[active].id); var li = items[active]; if (li.offsetTop < list.scrollTop) list.scrollTop = li.offsetTop; else if (li.offsetTop + li.offsetHeight > list.scrollTop + list.clientHeight) list.scrollTop = li.offsetTop + li.offsetHeight - list.clientHeight; }
    }
    function pick(i) { if (!shown[i]) return; input.value = shown[i].value; typed = false; close(); input.dispatchEvent(new Event('change', { bubbles: true })); }
    function commit() {
      if (input.value === self.last) { typed = false; return; }   // untouched: keep a stored value exactly as it is
      var v = input.value.trim(), m = find(self.options, v);
      if (m) input.value = m;
      else if (v && !self.free && self.options.length) {   // not a listed name: put the previous value back
        input.value = self.last; typed = false;
        return UI.toast('Please choose ' + o.what + ' from the list', 'warn');
      }
      var changed = norm(input.value) !== norm(self.last);
      self.last = input.value; typed = false;
      if (input.value) UI.clearErr(input);
      if (changed && o.onChange) o.onChange();
    }
    input.addEventListener('focus', function () { typed = false; input.select(); open(); });
    input.addEventListener('click', function () { if (list.hidden) open(); });
    input.addEventListener('input', function () { typed = true; open(); });
    input.addEventListener('change', function () { commit(); close(); });
    input.addEventListener('blur', close);
    input.addEventListener('keydown', function (e) {
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); if (list.hidden) return open(); setActive(active + (e.key === 'ArrowDown' ? 1 : -1)); }
      else if (e.key === 'Enter' && !list.hidden) { e.preventDefault(); if (active >= 0) pick(active); else close(); }
      else if (e.key === 'Escape' && !list.hidden) { e.preventDefault(); e.stopPropagation(); close(); }
    });
    list.addEventListener('mousedown', function (e) { e.preventDefault(); var li = e.target.closest('[data-i]'); if (li) pick(+li.dataset.i); });

    self.setOptions = function (options, free) { self.options = options; self.free = free || !options.length; if (!list.hidden) open(); };
    self.enable = function (on, hint) { input.disabled = !on; input.placeholder = on ? 'Type to search…' : hint; if (!on) close(); };
    self.clear = function () { input.value = ''; self.last = ''; };
    return self;
  }

  /** Wire one address row: elements with data-k = country, state, city, pincode. */
  G.attach = function (row) {
    var el = function (k) { return row.querySelector('[data-k=' + k + ']'); };
    var pin = el('pincode'), run = 0, country, state, city;
    function pinRules() {
      var india = !el('country').value.trim() || norm(el('country').value) === 'india';
      pin.setAttribute('maxlength', india ? '6' : '10'); pin.setAttribute('inputmode', india ? 'numeric' : 'text');
    }
    // reload the state and city lists for what is currently selected
    async function refresh() {
      var me = ++run, cName = el('country').value.trim(), sName = el('state').value.trim();
      pinRules();
      state.enable(!!cName, 'Select a country first');
      city.enable(!!sName && !!cName, 'Select a state first');
      state.setOptions([], false); city.setOptions([], true);
      if (!cName) return;
      try {
        var found = (await G.countries()).filter(function (c) { return norm(c[1]) === norm(cName); })[0];
        var data = found ? await load(found[0]) : {};
        if (me !== run) return;   // the selection changed while loading
        var names = Object.keys(data);
        state.setOptions(names, false);
        var key = find(names, el('state').value);
        city.setOptions(key ? data[key] : [], true);
      } catch (e) {   // data files unreachable: leave plain text boxes so the form still works
        if (me !== run) return;
        state.setOptions([], true); state.enable(true); city.setOptions([], true); city.enable(true);
      }
    }
    country = combo(el('country'), { what: 'a country', onChange: function () {
      state.clear(); city.clear();
      if (norm(el('country').value) === norm(G.DEFAULT_COUNTRY)) { el('state').value = G.DEFAULT_STATE; state.last = G.DEFAULT_STATE; UI.clearErr(el('state')); }
      refresh();
    } });
    state = combo(el('state'), { what: 'a state', onChange: function () { city.clear(); refresh(); } });
    city = combo(el('city'), { what: 'a city', free: true });
    country.enable(true);
    G.countries().then(function (all) { country.setOptions(all.map(function (c) { return c[1]; }), false); }).catch(function () { country.setOptions([], true); });
    return refresh();
  };
  return G;
})();
