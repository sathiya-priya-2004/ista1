// Customer import: Excel template (real dropdowns), new-format Instagram/TradeIndia files, old 13-column file, validations, history, edit, convert.
// Scratch DB only (DB_NAME=ista_import with Instagram + TradeIndia added by bin/add-customer-sources.php). Run: BASE=http://127.0.0.1:8099 node tests/e2e/t_import.js
const fs = require('fs'), path = require('path');
const { start } = require('./lib');
const XLSX = require('../../assets/vendor/xlsx.full.min.js');
let pass = 0, fail = 0; const ok = (c, m) => { c ? pass++ : fail++; console.log((c ? '  ok   ' : '  FAIL ') + m); };
const OUT = process.env.TPL_OUT || path.join(__dirname, '..', '..', 'ista_customer_import_template_sample.xlsx');
const HDR = ['Customer Source', 'Customer Date & Time', 'Customer Name', 'Mobile Number', 'Hotel Name', 'City', 'State', 'Product Interest', 'Business Type', 'Quantity Band', 'Assigned To', 'Customer Status', 'Remarks', 'Quote Value (INR ₹)'];
const serialOf = (d) => Date.UTC(d.getFullYear(), d.getMonth(), d.getDate(), d.getHours(), d.getMinutes()) / 86400000 + 25569;
const yday = new Date(Date.now() - 86400000);
function xlsxB64(rows, head = HDR) { const ws = XLSX.utils.aoa_to_sheet([head].concat(rows)), wb = XLSX.utils.book_new(); XLSX.utils.book_append_sheet(wb, ws, 'Customers'); return XLSX.write(wb, { type: 'base64', bookType: 'xlsx' }); }
(async () => {
  const b = await start();
  const ev = (s) => b.eval(s);
  const feed = (name, b64, text) => ev(`(async()=>{ const inp=document.querySelector('#impFile'); let f; if(${JSON.stringify(!!b64)}){const bin=atob(${JSON.stringify(b64 || '')}); const u=new Uint8Array(bin.length); for(let i=0;i<bin.length;i++)u[i]=bin.charCodeAt(i); f=new File([u],${JSON.stringify(name)});} else f=new File([${JSON.stringify(text || '')}],${JSON.stringify(name)}); const dt=new DataTransfer(); dt.items.add(f); inp.files=dt.files; inp.dispatchEvent(new Event('change',{bubbles:true})); })()`);
  const clickRe = (sel, re) => ev(`(()=>{const e=[...document.querySelectorAll(${JSON.stringify(sel)})].filter(x=>!x.hidden).find(x=>${re}.test(x.textContent.trim()));if(!e)throw new Error('no button '+${JSON.stringify(re)});e.click();})()`);
  const next = async (n = 1) => { for (let i = 0; i < n; i++) { await clickRe('.prod-modal-foot button', '/^(Next|Import \\d+ rows)/'); await b.sleep(900); } };
  const openWiz = async () => { await b.goto(b.B + '/leads.php'); await b.sleep(2200); await b.clickText('#pageActions button', 'Import CSV'); await b.sleep(700); };
  const strip = () => ev("(document.querySelector('.prod-modal .alert-strip .as-body')||{}).innerText||''");
  const rowsOf = () => ev("[...document.querySelectorAll('.prod-modal tbody tr')].map(r=>({line:r.children[0].innerText.trim(),name:r.children[2].innerText.trim(),issues:r.children[r.children.length-1].innerText,dis:r.querySelector('input[data-imp]').disabled,on:r.querySelector('input[data-imp]').checked}))");
  const cancel = async () => { await clickRe('.prod-modal-foot button', '/^(Cancel|Close)$/'); await b.sleep(500); };
  try {
    // ── seed: a customer whose mobile is already in the system
    await b.goto(b.B + '/leads.php'); await b.sleep(2000);
    const seedErr = await ev("(async()=>{try{const s=(await DB.list('leadSources'))[0]; await Svc.saveLead({companyName:'Existing Customer Pvt',phones:[{label:'Mobile',number:'9111111111'}],email:'ex@example.com',sourceId:s.id,billing:{line1:'1 Rd',city:'Chennai',state:'Tamil Nadu',pincode:'600001',country:'India'},city:'Chennai',state:'Tamil Nadu'}); return '';}catch(e){return e.message}})()");
    ok(!seedErr, 'seed customer with mobile 9111111111 created ' + seedErr);

    // ── 1. Quantity bands start empty (no invented values) and the Settings list works
    await b.goto(b.B + '/settings.php?tab=bands'); await b.sleep(1800);
    ok(/No quantity bands are set up yet/.test(await ev("document.getElementById('sBody').innerText")), 'Settings → Quantity bands starts empty with a clear message');
    ok((await ev("DB.settings().then(s=>s.quantityBands.length)")) === 0, 'no quantity band values exist by default');

    // ── 2. Template with an EMPTY band list: Quantity Band is locked + warned
    await b.goto(b.B + '/leads.php'); await b.sleep(2000);
    ok(!(await ev("[...document.querySelectorAll('#pageActions button')].some(x=>/Download Excel Template/.test(x.textContent))")), 'the Customers page header has no separate template button (it is inside the Import window)');
    async function grabTemplate() {
      await ev("window.__dl=null; (function(){var o=U.download; U.download=function(n,c){ window.__dlName=n; var r=new FileReader(); r.onload=function(){window.__dl=r.result.split(',')[1];}; r.readAsDataURL(c instanceof Blob?c:new Blob([c])); };})()");
      await b.clickText('#pageActions button', 'Import CSV'); await b.sleep(700); await b.click('#impXlsx'); await b.sleep(1500); await b.eval("document.querySelector('.prod-modal-foot button').click()"); await b.sleep(400);
      const t = await b.toasts(); const data = await ev('window.__dl'); return { data, toasts: t, name: await ev('window.__dlName') };
    }
    let t1 = await grabTemplate();
    ok(t1.name === 'ista_customer_import_template.xlsx' && t1.data, 'an .xlsx template file is produced: ' + t1.name);
    ok(/template downloaded/i.test(t1.toasts.join(' ')) && !/not configured|locked/i.test(t1.toasts.join(' ')), 'no Quantity Band warning when the list is empty (the column is optional): ' + t1.toasts.join(' | ').slice(0, 120));
    const raw1 = Buffer.from(t1.data, 'base64'), txt1 = raw1.toString('latin1');
    ok(raw1.slice(0, 2).toString() === 'PK', 'file is a valid zip container');
    ok(/<dataValidation type="custom"[^>]*sqref="J2:J2001"[^>]*><formula1>FALSE<\/formula1>/.test(txt1), 'Quantity Band column rejects any value while the list is empty');
    const wb1 = XLSX.read(t1.data, { type: 'base64' });
    ok(wb1.SheetNames[0] === 'Customers' && wb1.SheetNames.indexOf('Instructions') > 0, 'first sheet is Customers: ' + wb1.SheetNames.join(','));
    const hdr = XLSX.utils.sheet_to_json(wb1.Sheets.Customers, { header: 1 })[0];
    ok(JSON.stringify(hdr) === JSON.stringify(HDR), 'exactly the 14 column labels in order');
    ok(/Quantity Band is optional/.test(XLSX.utils.sheet_to_csv(wb1.Sheets.Instructions)) && !/WARNING/.test(XLSX.utils.sheet_to_csv(wb1.Sheets.Instructions)), 'the Instructions sheet says Quantity Band is optional');

    // ── 3. Configure bands, template again: real dropdowns
    await ev("DB.settings().then(s=>{s.quantityBands=['100-500 pcs','500-1000 pcs']; return DB.saveSettings(s);})"); await b.sleep(500);
    await b.goto(b.B + '/settings.php?tab=bands'); await b.sleep(1800);
    ok(/100-500 pcs/.test(await ev("document.getElementById('sBody').innerText")), 'configured bands are listed in Settings');
    await b.goto(b.B + '/leads.php'); await b.sleep(2000);
    const t2 = await grabTemplate(); const raw2 = Buffer.from(t2.data, 'base64'), txt2 = raw2.toString('latin1');
    fs.writeFileSync(OUT, raw2);
    const lists = XLSX.utils.sheet_to_json(XLSX.read(t2.data, { type: 'base64' }).Sheets.Lists, { header: 1 });
    const col = (i) => lists.slice(1).map(r => r[i]).filter(Boolean);
    ok(col(0).includes('Instagram') && col(0).includes('Trade India'), 'Customer Source dropdown includes Instagram and TradeIndia: ' + col(0).join(', '));
    ok(JSON.stringify(col(1)) === JSON.stringify(['Hospital', 'Hotel', 'Institutional', 'Other']), 'Business Type dropdown = configured types');
    ok(JSON.stringify(col(2)) === JSON.stringify(['100-500 pcs', '500-1000 pcs']), 'Quantity Band dropdown = only the configured values');
    ok(col(3).includes('Priya Sundar') && col(3).includes('Arun Kumar'), 'Assigned To dropdown = ERP users');
    ok(JSON.stringify(col(4)) === JSON.stringify(['New', 'Contacted', 'Qualified', 'Not Relevant']), 'Customer Status dropdown excludes Converted');
    const dvList = (rng) => new RegExp('<dataValidation type="list"[^>]*sqref="' + rng + '2:' + rng + '2001"[^>]*><formula1>Lists!\\$[A-E]\\$2:\\$[A-E]\\$\\d+</formula1>').test(txt2);
    ok(['A', 'I', 'J', 'K', 'L'].every(dvList), 'Source, Business Type, Quantity Band, Assigned To, Status use real Excel list validation');
    ok(/type="date" operator="lessThanOrEqual"[^>]*sqref="B2:B2001"[^>]*><formula1>NOW\(\)/.test(txt2), 'date & time column rejects future values');
    ok(/sqref="D2:D2001"[^>]*><formula1>AND\(OR\(LEN\(SUBSTITUTE/.test(txt2) && /10 digits \(mobile\) or 11 digits/.test(txt2), 'mobile column accepts 10 digits (mobile) or 11 digits (landline)');
    ok(/type="decimal" operator="greaterThanOrEqual"[^>]*sqref="N2:N2001"/.test(txt2), 'quote value column enforces ≥ 0');
    ok(/errorStyle="stop"/.test(txt2) && !/Lists!.*state="visible"/.test(txt2) && /state="hidden"/.test(txt2), 'invalid entries are blocked; the Lists sheet is hidden');
    const sample = XLSX.utils.sheet_to_json(XLSX.read(t2.data, { type: 'base64' }).Sheets.Customers, { header: 1 })[1];
    ok(/^SAMPLE/.test(sample[2]) && sample[3] === '0000000000', 'row 2 is a clearly marked sample row');

    // ── 4. New-format Instagram file (strict) with every kind of bad row; bands configured
    const R = (o) => [o.src ?? 'Instagram', o.date ?? '10-11-2026 09:30', o.person ?? 'Agalya', o.mob ?? '', o.name ?? 'X', o.city ?? '', o.state ?? '', o.prod ?? '', o.type ?? '', o.band ?? '', o.own ?? '', o.st ?? '', o.rem ?? '', o.q ?? ''];
    const sheetRows = [
      R({ person: 'SAMPLE - delete this row', name: 'Sample Hotel', mob: '0000000000', date: serialOf(yday) }),                                               // 2 sample (ignored)
      R({ name: 'Imp Hotel One', mob: '9000000001', city: 'Kochi', state: 'Kerala', prod: 'Towels', type: 'Hotel', band: '100-500 pcs', own: 'Priya Sundar', st: 'Contacted', rem: 'Call back', q: 25000 }),  // 3 valid
      R({ src: 'TradeIndia', date: serialOf(yday), name: 'Imp Hotel Two', mob: '9000000002' }),                                       // 4 valid minimal
      R({ person: '', name: 'No Person Co', mob: '9000000003' }),                                                                                            // 5 missing name
      R({ name: 'Bad Mobile Co', mob: '90000004' }),                                                                                   // 6 bad mobile
      R({ name: 'Repeat In File', mob: '9000000001' }),                                                                                // 7 dup in file
      R({ name: 'Dup Existing', mob: '9111111111' }),                                                                                  // 8 dup existing
      R({ name: 'Future Co', mob: '9000000009', date: '01-01-2099 10:00' }),                                                           // 9 future
      R({ name: 'Bad Date Co', mob: '9000000010', date: 'not a date' }),                                                               // 10 invalid date
      R({ name: 'Bad Source Co', mob: '9000000011', src: 'Facebook Ads' }),                                                            // 11 bad source
      R({ name: 'Bad Type Co', mob: '9000000012', type: 'Resort' }),                                                                   // 12 bad type
      R({ name: 'Bad Band Co', mob: '9000000013', band: '9999 pcs' }),                                                                 // 13 bad band
      R({ name: 'Converted Co', mob: '9000000014', st: 'Converted' }),                                                                 // 14 converted
      R({ name: 'Bad Owner Co', mob: '9000000015', own: 'Nobody Here' }),                                                              // 15 bad owner
      R({ name: 'Neg Quote Co', mob: '9000000016', q: -5 }),                                                                           // 16 negative quote
      R({ name: 'No Source Co', mob: '9000000017', src: '' }),                                                                         // 17 missing source
      R({ name: 'Emoji Co 😀', mob: '9000000018' })                                                                                    // 18 emoji
    ];
    const f1 = xlsxB64(sheetRows);
    await openWiz(); await feed('instagram_leads.xlsx', f1); await b.sleep(1200);
    await next(); // → map
    ok(/Customer import template detected/.test(await ev("document.querySelector('.prod-modal').innerText")), 'new template is detected in the wizard');
    ok(await ev("!!document.querySelector('.prod-modal [data-k=fbDate]')"), 'the wizard has the fallback date and time setting');
    await next(); // → preview
    const s1 = await strip();
    ok(/Total rows: 16 /.test(s1) && /Valid rows: 2 /.test(s1) && /Duplicate rows: 2 /.test(s1) && /Invalid rows: 12/.test(s1), 'preview counts (sample row excluded): ' + s1.replace(/\s+/g, ' ').slice(0, 130));
    ok(/sample row was ignored/.test(s1), 'the sample row is ignored automatically');
    const rw = await rowsOf(); const by = (l) => rw.find(x => x.line === String(l));
    const has = (l, re) => by(l) && re.test(by(l).issues);
    ok(by(3).on && by(4).on && !by(3).dis, 'valid rows are pre-selected');
    ok(has(5, /Customer name missing/), 'row 5: ' + (by(5) || {}).issues);
    ok(has(6, /10 digits \(mobile\) or 11 digits/), 'row 6 bad mobile');
    ok(has(7, /Mobile number repeats row 3/) && by(7).dis && !by(7).on, 'row 7 duplicate mobile in file is blocked');
    ok(has(8, /Mobile number already exists\./) && !/LD-|CUST-/.test(by(8).issues) && by(8).dis, 'row 8 duplicate of an existing customer is blocked');
    ok(has(9, /in the future/), 'row 9 future date');
    ok(has(10, /not a valid date/), 'row 10 invalid date');
    ok(has(11, /Facebook Ads.*not in the Customer sources/), 'row 11 invalid source');
    ok(has(12, /Business type "Resort"/), 'row 12 invalid business type');
    ok(has(13, /Quantity Band "9999 pcs"/), 'row 13 invalid quantity band');
    ok(has(14, /cannot be Converted/), 'row 14 Converted status refused');
    ok(has(15, /Assigned To "Nobody Here"/), 'row 15 unknown ERP user');
    ok(has(16, /Quote value/), 'row 16 negative quote value');
    ok(has(17, /source missing/), 'row 17 missing source');
    ok(has(18, /emoji/i), 'row 18 emoji in name');
    ok(rw.filter(x => x.dis).length >= 14 && rw.filter(x => x.on).length === 2, 'invalid rows cannot be ticked; only 2 will import');
    ok(await ev("!!document.querySelector('#impErrs')"), 'an error report download is offered');
    const rep = await ev("(function(){var c=''; var o=U.download; U.download=function(n,x){c=x}; document.querySelector('#impErrs').click(); U.download=o; return c;})()");
    ok(/Row,Result,Customer name,Hotel name,Mobile,Reason/.test(rep) && /,Invalid,/.test(rep) && /,Duplicate,/.test(rep) && /10 digits \(mobile\) or 11 digits/.test(rep), 'error report lists row, result and exact reason');
    await next(); await b.sleep(1500);
    ok(/2 customers imported/.test(await ev("document.querySelector('.prod-modal').innerText")), 'only the 2 valid rows were imported');
    await cancel();
    const leads1 = await ev("DB.list('leads').then(a=>a.filter(l=>/^Imp Hotel/.test(l.companyName)||/Bad|Future|Repeat|Converted Co/.test(l.companyName)))");
    ok(leads1.length === 2, 'no invalid or duplicate row was saved (' + leads1.length + ')');
    const one = leads1.find(l => l.companyName === 'Imp Hotel One'), two = leads1.find(l => l.companyName === 'Imp Hotel Two');
    ok(one && one.phones[0].number === '9000000001' && one.city === 'Kochi' && one.state === 'Kerala' && one.companyType === 'Hotel' && one.status === 'Contacted', 'row 3 stored with city, state, type, status');
    ok(one.productInterest === 'Towels' && one.quantityBand === '100-500 pcs' && one.quoteValue === 25000 && /^2026-11-10T09:30/.test(one.leadDate) && one.notes === 'Call back', 'extra fields stored: product interest, quantity band, quote value, customer date, remarks');
    ok(one.ownerId && (await ev("DB.get('users','" + one.ownerId + "').then(u=>u.name)")) === 'Priya Sundar', 'Assigned To became the account owner (Priya Sundar)');
    ok(one.sourceId && (await ev("DB.get('leadSources','" + one.sourceId + "').then(s=>s.name)")) === 'Instagram', 'source is Instagram');
    ok(two && two.status === 'New' && /^\d{4}-\d\d-\d\dT\d\d:\d\d/.test(two.leadDate) && (await ev("DB.get('leadSources','" + two.sourceId + "').then(s=>s.name)")) === 'Trade India', 'minimal row: default status New, serial-number date parsed, source TradeIndia');

    ok(one.contactName === 'Agalya' && one.companyName === 'Imp Hotel One', 'Excel Customer Name is the customer name, Hotel Name is the hotel name');
    await b.goto(b.B + '/customer-form.php?id=' + one.id); await b.sleep(2500);
    ok((await ev("document.querySelector('[data-k=custName]').value + '|' + document.querySelector('#mainGrid [data-k=name]').value")) === 'Agalya|Imp Hotel One', 'the customer form shows them in the right boxes');
    await openWiz(); await feed('earlier_template.xlsx', xlsxB64([['Instagram', '10-11-2026 09:30', 'Agalya', '9000000077']], ['Customer Source', 'Customer Date & Time', 'Customer Name', 'Mobile Number'])); await b.sleep(1200);
    await next(); await next();
    ok(/no Hotel name column/.test((await b.toasts()).join(' ')), 'a file made with the earlier template asks for the hotel name column instead of guessing');
    await cancel();

    // ── 5. TradeIndia CSV using the technical field names
    const csv = ['lead_source,lead_date,lead_name,mobile,hotel_name,city,state,product_interest,business_type,quantity_band,assigned_to,lead_status,remarks,quote_value',
      'TradeIndia,2026-11-17 14:05,Dr Kumar,9222222221,TI Hospital A,Madurai,Tamil Nadu,Bedsheets,Hospital,500-1000 pcs,Arun Kumar,Qualified,"needs samples, urgent","₹1,20,000.50"',
      'TradeIndia,17/11/2026 15:10,Dr Devi,9222222222,TI Hospital B,,,,,,,,,',
      'TradeIndia,2026-11-17 16:00,Dr Mani,9222222223,TI Hospital C,,,,Other,,,Not Relevant,,0'].join('\n');
    await openWiz(); await feed('tradeindia.csv', null, csv); await b.sleep(900); await next(2);
    const s2 = await strip();
    ok(/Total rows: 3 /.test(s2) && /Valid rows: 3 /.test(s2) && /Invalid rows: 0/.test(s2), 'TradeIndia CSV (technical names): all 3 rows valid: ' + s2.replace(/\s+/g, ' ').slice(0, 110));
    await next(); await b.sleep(1500); await cancel();
    const ta = await ev("DB.list('leads').then(a=>a.find(l=>l.companyName==='TI Hospital A'))");
    ok(ta && ta.quoteValue === 120000.5 && ta.status === 'Qualified' && ta.quantityBand === '500-1000 pcs' && ta.notes === 'needs samples, urgent' && /^2026-11-17T14:05/.test(ta.leadDate), 'TradeIndia row stored (quote ₹1,20,000.50, Qualified, band, remarks with comma)');

    // ── 6. Old 13-column CSV: still imports, all old fields preserved, fallback date used
    const old = ['Company name,Type,Contact person,Designation,Phone 1,Phone 2,Email,City,State,Customer source,Source details,Notes,Account owner',
      'Old Format Resort,Resort,Meena R,Purchase Head,9333333331,04224501200,buy@oldresort.example,Ooty,Tamil Nadu,Data Scraping,Google Maps list,Old note,Priya Sundar',
      'Old Format Clinic,Hospital,Dr Ravi,Admin,9333333332,,,Salem,Tamil Nadu,Instagram,,,'].join('\n');
    await openWiz(); await feed('old_leads.csv', null, old); await b.sleep(900); await next();
    ok(/Previous file format/.test(await ev("document.querySelector('.prod-modal').innerText")), 'old file recognised as the previous format');
    await b.set('.prod-modal [data-k=fbDate]', '2026-11-16T10:15'); await b.sleep(200);
    await next(); const s3 = await strip(); const r3 = await rowsOf();
    ok(/Valid rows: 2 /.test(s3) && /Invalid rows: 0/.test(s3), 'old format rows are valid (loose Type matching kept): ' + s3.replace(/\s+/g, ' ').slice(0, 100));
    ok(/16-11-2026|16 Nov|Nov 16|16\/11/i.test(await ev("document.querySelector('.prod-modal tbody tr td:nth-child(9)').innerText")), 'preview shows the fallback date and time');
    await next(); await b.sleep(1500); await cancel();
    const o1 = await ev("DB.list('leads').then(a=>a.find(l=>l.companyName==='Old Format Resort'))");
    ok(o1 && o1.contactName === 'Meena R' && o1.designation === 'Purchase Head' && o1.phones.length === 2 && o1.phones[1].number === '04224501200' && o1.email === 'buy@oldresort.example' && o1.sourceDetails === 'Google Maps list' && o1.notes === 'Old note' && o1.companyType === 'Hotel', 'old columns preserved: contact, designation, phone 2, email, source details, notes (loose Type matching: Resort → Hotel as before)');
    ok(o1 && /^2026-11-16T10:15/.test(o1.leadDate) && o1.ownerId, 'fallback date stored and account owner matched');

    // ── 6b. Duplicates are identified by mobile number only (names and emails may repeat)
    const dupCsv = (head, rows) => [head].concat(rows).join(String.fromCharCode(10));
    const strictRows = [
      'Instagram,10-11-2026 09:30,Kumar,9555123000,Kumar Residency', // new number
      'Instagram,10-11-2026 09:30,Kumar,9555123001,Kumar Residency', // same names, new number
      'Instagram,10-11-2026 09:30,Ravi,9555123000,Another Hotel',    // number repeated, other name
      'Instagram,10-11-2026 09:30,Kumar,9555123000,Kumar Residency', // number repeated, same name
      'Instagram,10-11-2026 09:30,Someone,9111111111,Brand New Hotel', // number already in the CRM, other name
      'Instagram,10-11-2026 09:30,Meena R,9555123002,Existing Customer Pvt'  // name already in the CRM, new number
    ];
    await openWiz(); await feed('mobile_only.csv', null, dupCsv('Customer Source,Customer Date & Time,Customer Name,Mobile Number,Hotel Name', strictRows)); await b.sleep(900); await next(2);
    let r6 = await rowsOf(); const st6 = await strip();
    ok(r6.map(x => x.on ? 'in' : x.dis ? 'blocked' : 'off').join(',') === 'in,in,blocked,blocked,blocked,in', 'same name + new number is accepted; same number is blocked whatever the name: ' + r6.map(x => x.on ? 'in' : 'blocked').join(','));
    ok(/Valid rows: 3 /.test(st6) && /Duplicate rows: 3 /.test(st6) && !r6.some(x => /Name (matches|repeats)|Email matches/.test(x.issues)), 'no name or email duplicate warnings');
    await next(); await b.sleep(1500); await cancel();
    ok((await ev("DB.list('leads').then(a=>a.filter(l=>/^955512300[012]$/.test((l.phones[0]||{}).number)).length)")) === 3, 'exactly the three new numbers were saved');
    await openWiz(); await feed('mobile_only_old.csv', null, dupCsv('Company name,Contact person,Phone 1,Email,Customer source', [
      'Kumar Residency,Kumar,9555123000,ex@example.com,Instagram', 'Existing Customer Pvt,Kumar,9555123003,ex@example.com,Instagram'])); await b.sleep(900); await next(2);
    r6 = await rowsOf();
    ok(r6[0].dis && !r6[0].on && r6[1].on && r6[1].issues.trim().indexOf('matches') < 0, 'previous file format: used number blocked, same name and email with a new number accepted');
    await cancel();

    // ── 7. Import history
    await b.goto(b.B + '/leads.php?tab=imports'); await b.sleep(2200);
    const head = await ev("[...document.querySelectorAll('#importTable thead th')].map(x=>x.innerText.trim()).join('|')");
    ok(/File name\|Customer source\|Import date & time\|By\|Total rows\|Successful rows\|Not imported\|Duplicate rows\|Failed rows/i.test(head), 'history columns: ' + head);
    const ih = await ev("[...document.querySelectorAll('#importTable tbody tr')].map(r=>r.innerText.replace(/\\s+/g,' ')).join('\\n')");
    ok(/instagram_leads\.xlsx\s+Instagram, Trade India.* 16 2 /.test(ih), 'history row: file, sources, total 16, successful 2: ' + (ih.split('\n').find(x => /instagram_leads/.test(x)) || '').slice(0, 140));
    const row1 = (ih.split('\n').find(x => /instagram_leads/.test(x)) || '');
    ok(/ 16 2 14 2 12/.test(row1), 'history counts: 2 successful, 2 duplicate, 12 failed');

    // ── 8. Customers list, edit, convert
    await b.goto(b.B + '/leads.php'); await b.sleep(2200);
    const listTxt = await ev("document.querySelector('#page').innerText");
    ok(/Imp Hotel One/.test(listTxt) && /TI Hospital A/.test(listTxt) && /Old Format Resort/.test(listTxt), 'imported customers appear in the Customers list');
    ok(!/Imp Hotel One.*Converted/.test(listTxt), 'imports never create Converted customers');
    await b.goto(b.B + '/customer-form.php?id=' + one.id); await b.sleep(2200);
    const form = await ev("document.querySelector('#page').innerText");
        ok(/Towels/.test(form) && /100-500 pcs/.test(form) && /25,000/.test(form) && (await ev("[...document.querySelectorAll('#custForm input')].some(i=>i.value==='Kochi')")), 'Customer Edit shows the imported product interest, quantity band, quote value and city');
    await b.set('#custForm [data-k=notes]', 'Updated after import').catch(() => 0);
    await clickRe('#custForm button', '/Save changes/'); await b.sleep(2500);
    const after = await ev("DB.get('leads','" + one.id + "')");
    ok(after.productInterest === 'Towels' && after.quantityBand === '100-500 pcs' && after.quoteValue === 25000 && after.phones[0].number === '9000000001', 'editing and saving the customer keeps the imported fields');
    // convert a Qualified imported customer to a hotel
    const conv = await ev(`(async()=>{ const l=await DB.list('leads').then(a=>a.find(x=>x.companyName==='TI Hospital A')); await DB.update('leads',l.id,{addresses:[{id:'adr1',kind:'billing',line1:'1 Main Rd',city:'Madurai',state:'Tamil Nadu',pincode:'625001',country:'India'}]}); try{ const r=await Svc.convertLead(l.id); const co=await DB.list('companies').then(a=>a.find(c=>c.id===(r.company?r.company.id:r.id)||c.leadId===l.id)); const l2=await DB.get('leads',l.id); return {st:l2.status,co:!!co||!!l2.companyId}; }catch(e){return {err:e.message};} })()`);
    ok(conv.st === 'Converted' && conv.co, 'an imported Qualified customer converts to a Hotel as before: ' + JSON.stringify(conv));
    // an imported 'New' customer cannot be converted (rule unchanged)
    const blocked = await ev(`Svc.convertBlock({status:'Not Relevant'})`);
    ok(/Not Relevant/.test(blocked), 'conversion rules unchanged');
  } catch (e) { console.log('ERR', e.message); await b.dump('err'); }
  console.log(`\n${pass} passed, ${fail} failed`); await b.close();
})();
