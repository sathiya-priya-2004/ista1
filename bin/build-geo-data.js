/* Rebuild assets/data/geo/ from the open dr5hn "countries-states-cities-database" (ODbL 1.0).
 *   node bin/build-geo-data.js path/to/countries+states+cities.json
 * Output: countries.json = [[iso2, name]]  and  XX.json per country = {"State name": ["City", ...]}.  Only names are kept. */
const fs = require('fs'), path = require('path');
const src = process.argv[2];
if (!src) { console.error('Usage: node bin/build-geo-data.js <countries+states+cities.json>'); process.exit(1); }
const out = path.join(__dirname, '..', 'assets', 'data', 'geo');
fs.mkdirSync(out, { recursive: true });
const sort = (a, b) => a.localeCompare(b, 'en');
const clean = (s) => String(s || '').replace(/[\u0000-\u001f<>]/g, '').trim();
// State and city names must pass the app's own rule (Svc.validCity / Rules.php): letters, spaces, . - ' only.
// Typographic apostrophes, "&", slashes and bracketed notes are tidied; names still outside the rule are left out.
const place = (s) => {
  const t = clean(s).normalize('NFC').replace(/[‘’ʼʻ`´]/g, "'").replace(/[–—]/g, '-')
    .replace(/\s*[([][^)\]]*[)\]]?/g, '').replace(/\s*&\s*/g, ' and ').replace(/\s*\/\s*/g, '-').replace(/,.*$/, '').replace(/\s+/g, ' ').trim();
  return /^[\p{L}\s.\-']{2,}$/u.test(t) ? t : '';
};
const countries = [];
let states = 0, cities = 0;
for (const c of JSON.parse(fs.readFileSync(src, 'utf8'))) {
  if (!/^[A-Z]{2}$/.test(c.iso2) || !clean(c.name)) continue;   // iso2 becomes a file name
  countries.push([c.iso2, clean(c.name)]);
  const m = {};
  for (const s of c.states || []) {
    const name = place(s.name);
    if (!name) continue;
    m[name] = [...new Set([...(m[name] || []), ...(s.cities || []).map((x) => place(x.name)).filter(Boolean)])].sort(sort);
  }
  const ordered = {};
  Object.keys(m).sort(sort).forEach((k) => { ordered[k] = m[k]; states++; cities += m[k].length; });
  fs.writeFileSync(path.join(out, c.iso2 + '.json'), JSON.stringify(ordered));
}
countries.sort((a, b) => sort(a[1], b[1]));
fs.writeFileSync(path.join(out, 'countries.json'), JSON.stringify(countries));
fs.writeFileSync(path.join(out, 'SOURCE.txt'), 'Country, state and city names from the "countries-states-cities-database" by dr5hn,\nhttps://github.com/dr5hn/countries-states-cities-database, licensed under the Open Database License (ODbL) 1.0,\nhttps://opendatacommons.org/licenses/odbl/1-0/ . Rebuild with: node bin/build-geo-data.js <downloaded json>\n');
console.log(countries.length + ' countries, ' + states + ' states, ' + cities + ' cities');
