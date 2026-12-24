/* ISTA — builds the "Customer import template" .xlsx in the browser, with real Excel data-validation dropdowns.
 * (The bundled SheetJS community build cannot write dropdowns, so the file is assembled directly: a few XML parts in a store-only zip.)
 *   XlsxTemplate.build({ sources, types, bands, users, statuses }) -> Uint8Array
 */
(function () {
  var enc = new TextEncoder();
  var crcT = (function () { var t = [], c, n, k; for (n = 0; n < 256; n++) { c = n; for (k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return t; })();
  function crc32(b) { var c = 0xFFFFFFFF; for (var i = 0; i < b.length; i++) c = crcT[(c ^ b[i]) & 255] ^ (c >>> 8); return (c ^ 0xFFFFFFFF) >>> 0; }
  function zip(files) {   // files: [{name, data(string)}] — stored, no compression
    var parts = [], central = [], off = 0, d = new Date(), time = (d.getHours() << 11) | (d.getMinutes() << 5) | (d.getSeconds() >> 1), date = ((d.getFullYear() - 1980) << 9) | ((d.getMonth() + 1) << 5) | d.getDate();
    function u16(v) { return [v & 255, (v >> 8) & 255]; } function u32(v) { return [v & 255, (v >> 8) & 255, (v >> 16) & 255, (v >>> 24) & 255]; }
    files.forEach(function (f) {
      var name = enc.encode(f.name), data = enc.encode(f.data), crc = crc32(data);
      var head = [].concat(u32(0x04034b50), u16(20), u16(0x0800), u16(0), u16(time), u16(date), u32(crc), u32(data.length), u32(data.length), u16(name.length), u16(0));
      parts.push(new Uint8Array(head), name, data);
      central.push({ name: name, crc: crc, size: data.length, off: off });
      off += head.length + name.length + data.length;
    });
    var cdStart = off, cdSize = 0;
    central.forEach(function (c) {
      var h = [].concat(u32(0x02014b50), u16(20), u16(20), u16(0x0800), u16(0), u16(time), u16(date), u32(c.crc), u32(c.size), u32(c.size), u16(c.name.length), u16(0), u16(0), u16(0), u16(0), u32(0), u32(c.off));
      parts.push(new Uint8Array(h), c.name); cdSize += h.length + c.name.length;
    });
    parts.push(new Uint8Array([].concat(u32(0x06054b50), u16(0), u16(0), u16(central.length), u16(central.length), u32(cdSize), u32(cdStart), u16(0))));
    var total = parts.reduce(function (s, p) { return s + p.length; }, 0), out = new Uint8Array(total), p = 0;
    parts.forEach(function (x) { out.set(x, p); p += x.length; });
    return out;
  }
  function esc(s) { return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;'); }
  function colL(i) { return String.fromCharCode(65 + i); }
  function str(ref, text, s) { return '<c r="' + ref + '"' + (s ? ' s="' + s + '"' : '') + ' t="inlineStr"><is><t xml:space="preserve">' + esc(text) + '</t></is></c>'; }
  function num(ref, v, s) { return '<c r="' + ref + '"' + (s ? ' s="' + s + '"' : '') + '><v>' + v + '</v></c>'; }

  // the 14 columns: the ERP Lead Import specification plus Hotel Name (technical name, Customer-friendly label, required)
  var COLS = [
    ['lead_source', 'Customer Source', true], ['lead_date', 'Customer Date & Time', true], ['lead_name', 'Customer Name', true], ['mobile', 'Mobile Number', true], ['hotel_name', 'Hotel Name', true],
    ['city', 'City', false], ['state', 'State', false], ['product_interest', 'Product Interest', false], ['business_type', 'Business Type', false],
    ['quantity_band', 'Quantity Band', false], ['assigned_to', 'Assigned To', false], ['lead_status', 'Customer Status', false], ['remarks', 'Remarks', false], ['quote_value', 'Quote Value (INR ₹)', false]
  ];
  var LAST = 2001;   // data rows 2..2001 (the importer accepts up to 2,000 rows)

  function build(o) {
    var lists = [o.sources, o.types, o.bands, o.users, o.statuses];   // Lists sheet columns A..E
    var listCol = { 0: 0, 8: 1, 9: 2, 10: 3, 11: 4 };                   // template column index -> Lists column
    var maxLen = Math.max.apply(null, lists.map(function (l) { return l.length; }).concat([1]));
    // ── Lists (hidden)
    var lrows = '<row r="1">' + ['Customer Source', 'Business Type', 'Quantity Band', 'Assigned To', 'Customer Status'].map(function (h, i) { return str(colL(i) + '1', h, 7); }).join('') + '</row>';
    for (var r = 0; r < maxLen; r++) {
      lrows += '<row r="' + (r + 2) + '">' + lists.map(function (l, i) { return l[r] != null ? str(colL(i) + (r + 2), l[r]) : ''; }).join('') + '</row>';
    }
    var sheetLists = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData>' + lrows + '</sheetData></worksheet>';

    // ── Customers
    var now = new Date(), sample = new Date(now.getTime() - 86400000);
    var serial = Date.UTC(sample.getFullYear(), sample.getMonth(), sample.getDate(), sample.getHours(), sample.getMinutes()) / 86400000 + 25569;
    var head = '<row r="1" ht="30" customHeight="1">' + COLS.map(function (c, i) { return str(colL(i) + '1', c[1], c[2] ? 1 : (i === 9 && !o.bands.length ? 9 : 2)); }).join('') + '</row>';
    var sv = [o.sources.indexOf('Instagram') >= 0 ? 'Instagram' : (o.sources[0] || ''), null, 'SAMPLE - delete this row', '0000000000', 'Sample Hotel', 'Kochi', 'Kerala', 'Bedsheets', o.types.indexOf('Hotel') >= 0 ? 'Hotel' : (o.types[0] || ''), '', '', 'New', 'Sample row - ignored by the import', null];
    var srow = '<row r="2">' + COLS.map(function (c, i) {
      var ref = colL(i) + '2';
      if (i === 1) return num(ref, serial.toFixed(5), 6);
      if (i === 13) return num(ref, 25000, 10);
      return sv[i] === '' ? '' : str(ref, sv[i], 5);
    }).join('') + '</row>';
    var dvs = [];
    function listDv(ci) { var L = lists[listCol[ci]], c = colL(ci), rng = c + '2:' + c + LAST;
      if (!L.length) return '<dataValidation type="custom" allowBlank="1" showInputMessage="1" showErrorMessage="1" errorStyle="stop" errorTitle="Not configured" error="No ' + esc(COLS[ci][1]) + ' values have been set up yet. Ask an administrator to add them in Settings, then download a fresh template." promptTitle="' + esc(COLS[ci][1]) + '" prompt="Optional. No values have been configured yet - leave this blank." sqref="' + rng + '"><formula1>FALSE</formula1></dataValidation>';
      return '<dataValidation type="list" allowBlank="1" showInputMessage="1" showErrorMessage="1" errorStyle="stop" errorTitle="Invalid value" error="Please pick a value from the dropdown list." promptTitle="' + esc(COLS[ci][1]) + '" prompt="Pick from the list." sqref="' + rng + '"><formula1>Lists!$' + colL(listCol[ci]) + '$2:$' + colL(listCol[ci]) + '$' + (L.length + 1) + '</formula1></dataValidation>'; }
    [0, 8, 9, 10, 11].forEach(function (ci) { dvs.push(listDv(ci)); });
    dvs.push('<dataValidation type="date" operator="lessThanOrEqual" allowBlank="1" showInputMessage="1" showErrorMessage="1" errorStyle="stop" errorTitle="Invalid date and time" error="Enter a valid date and time that is not in the future, e.g. 18-11-2026 10:30." promptTitle="Customer Date &amp; Time" prompt="Required. dd-mm-yyyy hh:mm, not in the future." sqref="B2:B' + LAST + '"><formula1>NOW()</formula1></dataValidation>');
    dvs.push('<dataValidation type="textLength" operator="between" allowBlank="1" showInputMessage="1" showErrorMessage="1" errorStyle="stop" errorTitle="Customer Name" error="Enter the customer name (up to 255 characters)." promptTitle="Customer Name" prompt="Required. Text only." sqref="C2:C' + LAST + '"><formula1>1</formula1><formula2>255</formula2></dataValidation>');
    dvs.push('<dataValidation type="custom" allowBlank="1" showInputMessage="1" showErrorMessage="1" errorStyle="stop" errorTitle="Invalid mobile number" error="The mobile number must be exactly 10 digits (numbers only)." promptTitle="Mobile Number" prompt="Required. Exactly 10 digits." sqref="D2:D' + LAST + '"><formula1>AND(LEN(D2)=10,SUMPRODUCT(--ISNUMBER(--MID(D2,ROW($1:$10),1)))=10)</formula1></dataValidation>');
    dvs.push('<dataValidation type="decimal" operator="greaterThanOrEqual" allowBlank="1" showInputMessage="1" showErrorMessage="1" errorStyle="stop" errorTitle="Invalid quote value" error="Enter a number that is zero or more (in INR)." promptTitle="Quote Value" prompt="Optional. A number in INR, zero or more." sqref="N2:N' + LAST + '"><formula1>0</formula1></dataValidation>');
    dvs.push('<dataValidation type="textLength" operator="between" allowBlank="1" showInputMessage="1" showErrorMessage="1" errorStyle="stop" errorTitle="Hotel Name" error="Enter the hotel name (up to 255 characters)." promptTitle="Hotel Name" prompt="Required. Text only." sqref="E2:E' + LAST + '"><formula1>1</formula1><formula2>255</formula2></dataValidation>');
    var widths = [18, 22, 30, 16, 30, 16, 16, 24, 18, 18, 20, 18, 36, 18];
    var cols = '<cols>' + widths.map(function (w, i) { var st = i === 3 ? ' style="3"' : i === 1 ? ' style="4"' : i === 13 ? ' style="11"' : ''; return '<col min="' + (i + 1) + '" max="' + (i + 1) + '" width="' + w + '" customWidth="1"' + st + '/>'; }).join('') + '</cols>';
    var sheet1 = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetViews><sheetView workbookViewId="0" tabSelected="1"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews>' + cols +
      '<sheetData>' + head + srow + '</sheetData><dataValidations count="' + dvs.length + '">' + dvs.join('') + '</dataValidations></worksheet>';

    // ── Instructions
    var ins = [['Customer import template', 7], ['Fill one customer per row on the "Customers" sheet, then upload the file with Customers → Import CSV / Excel.', 0], ['The grey sample row is ignored automatically - you can leave it or delete it.', 0], ['', 0]];
    if (!o.bands.length) ins.push(['Quantity Band is optional - leave it blank if you do not use it. (Values for it can be added in Settings → Quantity bands.)', 0]);
    ins.push(['', 0]);
    var hdr = ['Column', 'Required', 'Rule'];
    var rules = [
      ['Customer Source', 'Yes', 'Pick from the list (Customer sources in Settings). Instagram and Trade India are available.'],
      ['Customer Date & Time', 'Yes', 'Date and time of the customer enquiry, e.g. 18-11-2026 10:30. Must not be in the future.'],
      ['Customer Name', 'Yes', 'The person you deal with. Emojis are not allowed.'],
      ['Mobile Number', 'Yes', 'Exactly 10 digits. Must be unique - a number already used by a customer or repeated in the file is not imported.'],
      ['Hotel Name', 'Yes', 'The name of the hotel, hospital or business. Emojis are not allowed.'],
      ['City / State', 'No', 'Text (letters only).'],
      ['Product Interest', 'No', 'Free text.'],
      ['Business Type', 'No', 'Pick from the list: ' + o.types.join(', ') + '.'],
      ['Quantity Band', 'No', o.bands.length ? 'Pick from the list: ' + o.bands.join(', ') + '.' : 'Not configured yet - leave blank.'],
      ['Assigned To', 'No', 'Pick an existing ERP user.'],
      ['Customer Status', 'No', 'Pick from the list: ' + o.statuses.join(', ') + '. (Converting to a hotel is done from the Customers page, not by import.)'],
      ['Remarks', 'No', 'Any text.'],
      ['Quote Value (INR ₹)', 'No', 'A number, zero or more.']
    ];
    var irows = ins.map(function (x, i) { return '<row r="' + (i + 1) + '">' + (x[0] ? str('A' + (i + 1), x[0], x[1]) : '') + '</row>'; }).join(''), rr = ins.length + 1;
    irows += '<row r="' + rr + '">' + hdr.map(function (h, i) { return str(colL(i) + rr, h, 1); }).join('') + '</row>';
    rules.forEach(function (x, i) { var n = rr + 1 + i; irows += '<row r="' + n + '">' + x.map(function (v, j) { return str(colL(j) + n, v, 8); }).join('') + '</row>'; });
    var sheet2 = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><cols><col min="1" max="1" width="26" customWidth="1"/><col min="2" max="2" width="10" customWidth="1"/><col min="3" max="3" width="100" customWidth="1"/></cols><sheetData>' + irows + '</sheetData></worksheet>';

    var styles = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><numFmts count="2"><numFmt numFmtId="164" formatCode="dd\\-mm\\-yyyy\\ hh:mm"/><numFmt numFmtId="165" formatCode="#,##0.00"/></numFmts>' +
      '<fonts count="5"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><color rgb="FFFFFFFF"/><name val="Calibri"/></font><font><i/><sz val="11"/><color rgb="FF808080"/><name val="Calibri"/></font><font><b/><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><color rgb="FFC00000"/><name val="Calibri"/></font></fonts>' +
      '<fills count="5"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill><fill><patternFill patternType="solid"><fgColor rgb="FF1F3A5F"/></patternFill></fill><fill><patternFill patternType="solid"><fgColor rgb="FF64748B"/></patternFill></fill><fill><patternFill patternType="solid"><fgColor rgb="FFF59E0B"/></patternFill></fill></fills>' +
      '<borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>' +
      '<cellXfs count="13"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>' +
      '<xf numFmtId="0" fontId="1" fillId="2" borderId="0" xfId="0" applyFont="1" applyFill="1" applyAlignment="1"><alignment vertical="center" wrapText="1"/></xf>' +   // 1 required header
      '<xf numFmtId="0" fontId="1" fillId="3" borderId="0" xfId="0" applyFont="1" applyFill="1" applyAlignment="1"><alignment vertical="center" wrapText="1"/></xf>' +   // 2 optional header
      '<xf numFmtId="49" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/>' +                                    // 3 text
      '<xf numFmtId="164" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/>' +                                  // 4 date-time
      '<xf numFmtId="49" fontId="2" fillId="0" borderId="0" xfId="0" applyNumberFormat="1" applyFont="1"/>' +                       // 5 sample text
      '<xf numFmtId="164" fontId="2" fillId="0" borderId="0" xfId="0" applyNumberFormat="1" applyFont="1"/>' +                     // 6 sample date
      '<xf numFmtId="0" fontId="3" fillId="0" borderId="0" xfId="0" applyFont="1"/>' +                                             // 7 bold
      '<xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0" applyAlignment="1"><alignment vertical="top" wrapText="1"/></xf>' + // 8 wrap
      '<xf numFmtId="0" fontId="3" fillId="4" borderId="0" xfId="0" applyFont="1" applyFill="1" applyAlignment="1"><alignment vertical="center" wrapText="1"/></xf>' + // 9 warning header
      '<xf numFmtId="165" fontId="2" fillId="0" borderId="0" xfId="0" applyNumberFormat="1" applyFont="1"/>' +                     // 10 sample number
      '<xf numFmtId="165" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/>' +                                  // 11 number
      '<xf numFmtId="0" fontId="4" fillId="0" borderId="0" xfId="0" applyFont="1"/></cellXfs></styleSheet>';                      // 12 red bold
    var ct = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>' +
      [1, 2, 3].map(function (n) { return '<Override PartName="/xl/worksheets/sheet' + n + '.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>'; }).join('') + '<Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/></Types>';
    var rels = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>';
    var wb = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="Customers" sheetId="1" r:id="rId1"/><sheet name="Instructions" sheetId="2" r:id="rId2"/><sheet name="Lists" sheetId="3" state="hidden" r:id="rId3"/></sheets></workbook>';
    var wbr = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' + [1, 2, 3].map(function (n) { return '<Relationship Id="rId' + n + '" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet' + n + '.xml"/>'; }).join('') + '<Relationship Id="rId4" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>';
    return zip([{ name: '[Content_Types].xml', data: ct }, { name: '_rels/.rels', data: rels }, { name: 'xl/workbook.xml', data: wb }, { name: 'xl/_rels/workbook.xml.rels', data: wbr }, { name: 'xl/styles.xml', data: styles },
      { name: 'xl/worksheets/sheet1.xml', data: sheet1 }, { name: 'xl/worksheets/sheet2.xml', data: sheet2 }, { name: 'xl/worksheets/sheet3.xml', data: sheetLists }]);
  }
  window.XlsxTemplate = { build: build, COLS: COLS };
})();
