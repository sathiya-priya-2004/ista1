/* ISTA — shared production dialogs (batch creation and workspace) used by the orders and production pages; plus the read-only dispatch history dialog */
(function () {
  'use strict';
  var K = {};
  var esc = U.esc;

  /** Product details entered at the enquiry, one card per product line (lines: [{lineId, productName, qty, unit}]; only(item) filters, e.g. Customized only).
   *  The enquiry item has the same id as the quotation / order / batch line, so nothing is copied — the original data and images are read in place. */
  K.enquiryDetailsHTML = function (enq, lines, only, L) {
    return lines.map(function (l) {
      var it = enq && (enq.items || []).find(function (x) { return x.id === l.lineId; });
      if (only && !(it && only(it))) return '';
      var custom = !!it && it.mode === 'Customized', fb = ((L || {}).fieldByKey) || {};
      var chips = it ? Object.keys(it.specs || {}).filter(function (k) { var v = it.specs[k]; return v !== '' && v != null && v !== false && v !== 'undefined' && v !== 'null'; }).map(function (k) {
        return '<span class="spec-chip">' + esc((fb[k] || {}).label || k) + ': <b>' + esc(it.specs[k] === true ? 'Yes' : it.specs[k]) + '</b></span>';
      }).join('') : '';
      return '<div class="card" data-enq="' + esc(l.lineId) + '"><div class="card-title"><h3>' + esc(l.productName) + ' <span class="muted" style="font-weight:500">× ' + esc(l.qty) + ' ' + esc(l.unit || '') + '</span>' + (it ? ' <span class="tag">' + esc(it.mode || 'Standard') + '</span>' : '') + '</h3><span class="muted" style="font-size:11.5px">from the enquiry</span></div>' +
        (it
          ? '<label class="form-label">Product specifications</label><div class="spec-list">' + (chips || '<span class="muted" style="font-size:12px">No specifications recorded</span>') + '</div>' +
            (custom
              ? '<label class="form-label" style="margin-top:12px">Reference images for this product</label><div data-egal="' + esc(l.lineId) + '"></div><div data-ezip="' + esc(l.lineId) + '" style="margin-top:8px"></div>' +
                '<label class="form-label" style="margin-top:12px">Customer Requirements / Notes</label><div class="enq-note" style="white-space:pre-wrap;font-size:13px">' + (UI.clean(it.customerNotes) ? esc(it.customerNotes) : '<span class="muted">No notes</span>') + '</div>' +
                '<label class="form-label" style="margin-top:12px">Internal Notes <span class="tag">Internal · not shown to the customer</span></label><div class="enq-note" style="white-space:pre-wrap;font-size:13px">' + (UI.clean(it.internalNotes) ? esc(it.internalNotes) : '<span class="muted">No notes</span>') + '</div>'
              : '')
          : '<p class="muted" style="font-size:12.5px;margin:0">This line was added after the enquiry, so there are no enquiry details for it.</p>') + '</div>';
    }).join('');
  };
  /** Read-only galleries (thumbnails, full-size view, original-file download) for the cards made by enquiryDetailsHTML. Nothing is uploaded or copied. */
  /** Packing photos / logistics photos of a batch: every [data-pg="packing|logistics"] inside root becomes an editable gallery (JPG, PNG, WEBP up to 10 MB, several at once)
   *  stored against the batch id with the order as parent, with a "Download all" ZIP button in the matching [data-pgzip]. Adding / removing a picture is written to the batch history. */
  K.mountPhotos = function (root, b, editable) {
    U.qsa('[data-pg]', root).forEach(function (el) {
      var type = el.dataset.pg, what = type === 'packing' ? 'packing photo' : 'logistics photo', n = null;
      Files.gallery(el, { ownerType: type, ownerId: b.id, parentType: 'order', parentId: b.orderId, accept: 'photo', editable: editable, emptyText: 'Nothing uploaded.', dlTitle: 'Download image',
        onChange: function (items) {
          var z = root.querySelector('[data-pgzip="' + type + '"]');
          if (z) {
            z.innerHTML = items.length ? '<button type="button" class="btn-secondary btn-xs" style="margin-top:8px" title="Download all ' + what + 's as a ZIP file">⬇ Download all (' + items.length + ')</button>' : '';
            var zb = z.querySelector('button'); if (zb) zb.onclick = function () { Files.downloadZip(type, b.id, b.batchNo.split('/').pop() + '-' + type + '-photos'); };
          }
          if (n !== null && items.length !== n) {
            var did = items.length > n ? 'added' : 'removed';
            DB.get('batches', b.id).then(function (fresh) {
              return DB.update('batches', b.id, { history: (fresh.history || []).concat([{ at: U.nowISO(), by: Auth.user().name, field: what, from: '', to: did, note: '' }]) });
            }).then(function () { return Svc.log('production', b.id, 'file', b.batchNo + ' · ' + what + ' ' + did, Svc.custKey(b)); }).catch(function () {});
          }
          n = items.length;
        } });
    });
  };
  /** The Completed date's red asterisk follows the production status (required once it is Completed). */
  K.completedStar = function (root) {
    var st = root.querySelector('[data-k=status]'), c = root.querySelector('[data-k=completedAt]'), star = c && c.closest('.form-field').querySelector('.req');
    if (!st || !star) return;
    st.addEventListener('change', function () { star.hidden = st.value !== 'Completed'; });
    star.hidden = st.value !== 'Completed';
  };
  K.mountEnquiryGalleries = function (root) {
    U.qsa('[data-egal]', root).forEach(function (g) {
      var id = g.dataset.egal, z = root.querySelector('[data-ezip="' + id + '"]');
      g.classList.add('g-acts-on');   // the download icon is always visible here (not only on hover)
      Files.gallery(g, { ownerType: 'enquiryItem', ownerId: id, accept: 'image', editable: false, emptyText: 'Not uploaded', dlTitle: 'Download image',
        onChange: function (items) {   // "Download all" only when there is more than one image
          if (!z) return;
          z.innerHTML = items.length > 1 ? '<button type="button" class="btn-secondary btn-xs" title="Download all reference images as a ZIP file">⬇ Download all (' + items.length + ')</button>' : '';
          var zb = z.querySelector('button'); if (zb) zb.onclick = function () { Files.downloadZip('enquiryItem', id, 'reference-images'); };
        } });
    });
  };

  /* ── Create batch (partial quantities supported) ─────────────────── */
  K.createBatch = async function (orderId, onDone) {
    var L = await UI.lookups();
    var orders = (await DB.list('orders')).filter(function (o) { return ['Delivered', 'Cancelled', 'Dispatched'].indexOf(o.status) < 0 && !o.manualStatus; });
    var allB = await DB.list('batches');
    // only orders that still have something left to produce can be batched
    orders = orders.filter(function (o) { return Svc.unbatched(o, allB.filter(function (b) { return b.orderId === o.id; })).some(function (r) { return r.remaining > 0; }); });
    if (!orders.length) {
      return UI.modal({ title: 'New production batch', size: 'sm', sub: 'A batch is made from a confirmed order.',
        body: '<p style="margin:0;font-size:13.5px">There is no order waiting for production. Create an order first (an accepted quotation becomes an order), then come back here to start its batch.</p>',
        actions: [{ label: 'Close' }, { label: 'Create an order', cls: 'btn-primary', onClick: function () { location.href = U.url('orders.php', { new: 1 }); return false; } }] });
    }
    var m = UI.modal({ title: 'New production batch', size: 'lg', sub: 'Split an order into batches for partial production.',
      body: '<div class="fgrid" id="nb">' +
        UI.field({ k: 'orderId', label: 'Order', type: 'select', required: true, col: 'c12', value: orderId, options: orders.map(function (o) { return { value: o.id, label: o.orderNo + ' · ' + ((L.companyMap[Svc.custKey(o)] || {}).name || '') }; }) }) +
        '<div class="c12" style="margin-top:-6px"><a href="' + U.url('orders.php', { new: 1 }) + '" style="font-size:12px">Order not listed? Create an order →</a></div>' +
        '<div class="c12" id="nbLines"></div><div class="c12" id="nbEnq"></div>' +
        UI.field({ k: 'ownerId', label: 'Production owner', type: 'select', col: 'c4', value: (L.users.find(function (u) { return u.role === 'production'; }) || {}).id, options: L.users.filter(function (u) { return u.active !== false && ['production', 'admin'].indexOf(u.role) >= 0; }).map(function (u) { return { value: u.id, label: u.name }; }) }) +
        UI.field({ k: 'startDate', label: 'Start date', type: 'date', value: U.today(), col: 'c4', required: true }) +
        UI.field({ k: 'expectedDate', label: 'Expected completion', type: 'date', col: 'c4', required: true }) +
        UI.field({ k: 'isSample', label: 'This is a sample / trial batch', type: 'checkbox', col: 'c6' }) +
        UI.field({ k: 'notes', label: 'Notes for the floor', type: 'textarea', rows: 2, col: 'c12' }) + '</div>',
      actions: [{ label: 'Cancel' }, { label: 'Create batch', cls: 'btn-primary', onClick: async function (mm) {
        var f = mm.el.querySelector('#nb'); if (!UI.validate(f)) return false;
        var v = UI.read(f); v.lines = U.qsa('[data-bl]', f).map(function (i) { return { lineId: i.dataset.bl, qty: U.n(i.value), max: U.n(i.dataset.max), el: i }; });
        var badLine = v.lines.filter(function (l) { return l.qty < 0 || l.qty > l.max || l.qty !== Math.floor(l.qty); })[0];
        if (badLine) { badLine.el.focus(); UI.toast('Batch quantity must be a whole number between 0 and the quantity still left to produce (' + badLine.max + ').', 'warn', 5000); return false; }
        if (!v.lines.some(function (l) { return l.qty > 0; })) { UI.toast('Enter a quantity for at least one line.', 'warn'); return false; }
        v.lines = v.lines.map(function (l) { return { lineId: l.lineId, qty: l.qty }; });
        if (v.expectedDate < v.startDate) { UI.toast('Expected completion is before start date', 'warn'); return false; }
        var b = await Svc.createBatch(v.orderId, v); UI.toast('Batch ' + b.batchNo + ' created', 'ok'); if (onDone) onDone(b);
      } }] });
    var f = m.el.querySelector('#nb');
    function lines() {
      var o = orders.find(function (x) { return x.id === f.querySelector('[data-k=orderId]').value; }), box = f.querySelector('#nbLines');
      if (!o) { box.innerHTML = '<p class="muted" style="font-size:12.5px">Pick an order to see what is left to produce.</p>'; return; }
      var rem = Svc.unbatched(o, allB.filter(function (b) { return b.orderId === o.id; }));
      f.querySelector('[data-k=expectedDate]').value = f.querySelector('[data-k=expectedDate]').value || o.expectedDelivery || '';
      box.innerHTML = '<div class="table-wrap"><table class="data-table" style="min-width:0"><thead><tr><th>Line</th><th class="r">Ordered</th><th class="r">Already batched</th><th class="r">Balance (to batch)</th><th class="r">This batch</th><th class="r">Balance after</th></tr></thead><tbody>' + rem.map(function (r) {
        return '<tr><td><strong>' + esc(r.productName) + '</strong></td><td class="r">' + r.ordered + '</td><td class="r">' + r.batched + '</td><td class="r"><strong>' + r.remaining + '</strong></td><td class="r"><input type="number" min="0" max="' + r.remaining + '" step="1" inputmode="numeric" data-bl="' + r.lineId + '" data-max="' + r.remaining + '" value="' + r.remaining + '"' + (r.remaining ? '' : ' disabled') + ' aria-label="Quantity in this batch" title="Quantity for this batch — at most ' + r.remaining + '" style="width:90px;text-align:right" class="line-input"></td><td class="r" data-after="' + r.lineId + '">0</td></tr>';
      }).join('') + '</tbody></table></div><p class="muted" style="font-size:12px;margin:6px 0 0">Enter only what is ready now (at most the balance). The rest stays on the order for a later batch.</p>';
      function after() {
        U.qsa('[data-bl]', box).forEach(function (inp) {
          var max = U.n(inp.dataset.max), v = U.n(inp.value), td = box.querySelector('[data-after="' + inp.dataset.bl + '"]');
          inp.style.borderColor = (v > max || v < 0 || v !== Math.floor(v)) ? 'var(--danger)' : '';
          if (td) td.textContent = (v >= 0 && v <= max) ? (max - v) : '—';
        });
      }
      box.oninput = function (e) { var inp = e.target; if (inp.dataset.bl && U.n(inp.value) > U.n(inp.dataset.max)) { inp.value = inp.dataset.max; UI.toast('Only ' + inp.dataset.max + ' left to batch for this line.', 'warn', 3000); } after(); };
      after();
      var eb = f.querySelector('#nbEnq'); eb.innerHTML = '';
      if (o.enquiryId) DB.get('enquiries', o.enquiryId).then(function (enq) {   // customized products: the enquiry's reference images and notes
        if (f.querySelector('[data-k=orderId]').value !== o.id) return;
        var html = K.enquiryDetailsHTML(enq, rem.map(function (r) { return { lineId: r.lineId, productName: r.productName, qty: r.ordered, unit: r.unit }; }), null, L);
        eb.innerHTML = html ? '<p class="muted" style="font-size:12.5px;margin:6px 0 8px">Product details from the enquiry</p>' + html : '';
        K.mountEnquiryGalleries(eb);
      });
    }
    f.addEventListener('change', function (e) { if (e.target.dataset.k === 'orderId') lines(); });
    lines();
  };

  /* ── Guided next step ───────────────────────────────────────────────
   * The user never picks a stage: the system knows the next valid one (Svc.batchNext) and offers exactly that. */
  /** Mini progress bar of the batch steps: Batch created → Production → Packing → Packing Complete */
  K.stepsHTML = function (b) {
    return '<div class="stepper mini">' + Svc.batchSteps(b).map(function (x, i) { return '<div class="step-i ' + (x.state === 'done' ? 'done' : x.state === 'cur' ? 'cur' : '') + '"><div class="sd">' + (x.state === 'done' ? '✓' : i + 1) + '</div>' + esc(x.label) + '</div>'; }).join('') + '</div>';
  };
  /** "Current stage / Next step / [button]" block. The button carries data-next="<batchId>". */
  K.nextHTML = function (b, opts) {
    var n = Svc.batchNext(b), can = n.perm && Auth.can(n.perm), cur = Svc.stageLabel(b.stage);
    opts = opts || {};
    return '<div class="next-card' + (opts.compact ? ' compact' : '') + '">' + (opts.noStage ? '' : '<div class="nc-line"><span class="nc-k">Current stage</span><strong>' + esc(cur) + '</strong></div>') +
      (n.label ? '<div class="nc-line"><span class="nc-k">Next step</span><strong>' + esc(n.label) + '</strong></div><p class="nc-hint">' + esc(n.hint) + '</p>' +
        (can ? '<button class="btn-primary" data-next="' + b.id + '">' + esc(n.label) + '</button>' : '<p class="nc-hint"><em>You do not have permission to do this step.</em></p>')
        : '<p class="nc-hint">' + esc(n.hint) + '</p>') + '</div>';
  };
  /** Do the next step for a batch: the button of the current stage opens that stage's form; saving it moves the batch on (and so the order's single progress tracker).
   *  onDone() is called after anything changed. */
  K.runNext = async function (batchId, onDone) {
    var b = await DB.get('batches', batchId); if (!b) return UI.toast('Batch not found', 'err');
    var n = Svc.batchNext(b);
    if (n.key === 'done') return;
    return K.stageForm(b, n.key, onDone);
  };

  /* ── The form behind each stage button ──────────────────────────────
   *   to-production → Production details   (started on, remarks)                         → Production
   *   to-packing    → Packing details      (production finished on, packages, instructions) → Packing
   *   to-packed     → Packing completion   (packed on, packages, remarks, confirmation)    → Packing Complete (packedAt = now)
   * They use the same fields and the same save operations as the Production / Packing / Completion tabs of the batch window. */
  K.stageForm = function (b, key, onDone) {
    var pr = b.production || {}, pk = b.packing || {}, today = U.today();
    var cfg = {
      'to-production': { title: 'Production details', ok: 'Start Production', to: 'production', toast: ' → Production started', sub: 'Record when production starts. The batch then moves to Production.',
        body: UI.field({ k: 'status', label: 'Production status', type: 'select', options: Svc.PROD_STATUSES, value: 'In Progress', placeholder: null, col: 'c4', help: 'Starting production sets In Progress; pick another if needed' }) +
          UI.field({ k: 'startedAt', label: 'Started', type: 'date', required: true, value: String(pr.startedAt || today).slice(0, 10), col: 'c4', attrs: 'max="' + today + '"' }) +
          UI.field({ k: 'completedAt', label: 'Completed', type: 'date', reqMark: true, reqHidden: true, value: String(pr.completedAt || '').slice(0, 10), col: 'c4', help: 'Required once the status is Completed' }) +
          UI.field({ k: 'delayReason', label: 'Delay reason', type: 'select', options: Svc.DELAY_REASONS, value: pr.delayReason, placeholder: '— none —', col: 'c6' }) +
          UI.field({ k: 'delayNote', label: 'Delay details', value: pr.delayNote, col: 'c6' }) +
          UI.field({ k: 'remarks', label: 'Remarks', type: 'textarea', value: UI.clean(pr.remarks), col: 'c12', rows: 3 }) },
      'to-packing': { title: 'Delivery details', ok: 'Start Delivery', to: 'packing', toast: ' → Delivery started', sub: 'Production is finished — record it and the delivery details. The batch then moves to Delivery.',
        body: UI.field({ k: 'completedAt', label: 'Production completed on', type: 'date', required: true, value: String(pr.completedAt || today).slice(0, 10), col: 'c6', attrs: 'max="' + today + '"' + (pr.startedAt ? ' min="' + String(pr.startedAt).slice(0, 10) + '"' : '') }) +
          UI.field({ k: 'packageCount', label: 'Packages / cartons', type: 'number', required: true, value: pk.packageCount, col: 'c6', attrs: 'min="1" step="1"' }) +
          UI.field({ k: 'dispatchOn', label: 'Dispatch on date', type: 'date', value: pk.dispatchOn, col: 'c6' }) +
          UI.field({ k: 'qcCheck', label: 'QC check', type: 'select', required: true, options: ['Yes', 'No'], value: pk.qcCheck, placeholder: 'Select QC Status', col: 'c6' }) +
          UI.field({ k: 'instructions', label: 'Packing instructions', type: 'textarea', value: UI.clean(pk.instructions), col: 'c12', rows: 3, placeholder: 'Bundle size, poly-bag, carton marking, labels…' }) +
          '<div class="form-field c12"><label>Packing photos</label><div data-pg="packing"></div><div data-pgzip="packing"></div></div>' +
          UI.field({ k: 'logisticsName', label: 'Logistics name', value: UI.clean(pk.logisticsName), col: 'c12', attrs: 'maxlength="120"', placeholder: 'Enter logistics company name' }) +
          '<div class="form-field c12"><label>Logistics photos</label><p class="field-help" style="margin:0 0 6px">Transport vehicle, loading photos, courier receipt or dispatch proof</p><div data-pg="logistics"></div><div data-pgzip="logistics"></div></div>' },
      'to-packed': { title: 'Delivery completion', ok: 'Delivery Completed', to: 'packed', toast: ' → Delivery Completed', sub: 'Confirm that delivery is finished. The completion date and time are saved as packedAt and the batch is finished.',
        body: UI.field({ k: 'packedOn', label: 'Packed on', type: 'date', required: true, value: String(pk.packedOn || today).slice(0, 10), col: 'c6', attrs: 'max="' + today + '"' }) +
          UI.field({ k: 'packageCount', label: 'Packages / cartons', type: 'number', required: true, value: pk.packageCount, col: 'c6', attrs: 'min="1" step="1"' }) +
          UI.field({ k: 'dispatchOn', label: 'Dispatch on date', type: 'date', value: pk.dispatchOn, col: 'c6' }) +
          UI.field({ k: 'qcCheck', label: 'QC check', type: 'select', required: true, options: ['Yes', 'No'], value: pk.qcCheck, placeholder: 'Select QC Status', col: 'c6' }) +
          UI.field({ k: 'remarks', label: 'Remarks', type: 'textarea', value: UI.clean(pk.remarks), col: 'c12', rows: 2 }) +
          UI.field({ k: 'confirm', label: 'Delivery of this batch is completed', type: 'checkbox', col: 'c12', required: true }) }
    }[key];
    if (!cfg) return;
    var canEdit = Auth.can('production.edit');
    var sm = UI.modal({ title: cfg.title + ' — ' + b.batchNo, size: 'lg', sub: cfg.sub,
      body: '<div class="fgrid" id="sfF">' + cfg.body + '</div>',
      actions: [{ label: 'Cancel' }, { label: cfg.ok, cls: 'btn-primary', onClick: async function (m) {
        if (!canEdit) { UI.toast('You do not have permission to do this step.', 'warn'); return false; }
        var f = m.el.querySelector('#sfF'); if (!UI.validate(f)) return false;
        var v = UI.read(f), fresh = await DB.get('batches', b.id), frPr = fresh.production || {};
        if (key === 'to-production') {
          var cDate = String(v.completedAt || '').slice(0, 10);
          if (v.status === 'Completed' && !/^\d{4}-\d{2}-\d{2}$/.test(cDate)) { UI.setErr(f.querySelector('[data-k=completedAt]'), 'Select the completion date'); return false; }
          if (cDate && cDate < v.startedAt) { UI.setErr(f.querySelector('[data-k=completedAt]'), 'Completed date cannot be earlier than started date'); return false; }
          var badTxt = [['delayNote', 'Delay details'], ['remarks', 'Remarks']].filter(function (x) { return v[x[0]] && !Svc.hasMeaningfulText(v[x[0]]); })[0];
          if (badTxt) { UI.setErr(f.querySelector('[data-k=' + badTxt[0] + ']'), Svc.hasEmoji(v[badTxt[0]]) ? badTxt[1] + ' cannot contain emojis' : badTxt[1] + ' must contain meaningful text'); return false; }
          if (Svc.PROD_STATUSES.indexOf(v.status) < 0) { UI.setErr(f.querySelector('[data-k=status]'), 'Choose a production status'); return false; }
          await Svc.moveBatch(b.id, 'production');   // moving to Production first (it resets the completed date), then the form's values are saved on top
          await Svc.updateBatchSection(b.id, 'production', { status: v.status, startedAt: v.startedAt, completedAt: v.completedAt, delayReason: v.delayReason, delayNote: v.delayNote, remarks: v.remarks }, 'Production details');
          UI.toast(b.batchNo + cfg.toast, 'ok'); if (onDone) onDone(); return;
        } else if (key === 'to-packing') {
          var st = String(frPr.startedAt || '').slice(0, 10);
          if (st && v.completedAt < st) { UI.setErr(f.querySelector('[data-k=completedAt]'), 'Cannot be earlier than the production start (' + U.fmtDate(st) + ')'); return false; }
          if (!(U.n(v.packageCount) >= 1) || U.n(v.packageCount) !== Math.floor(U.n(v.packageCount))) { UI.setErr(f.querySelector('[data-k=packageCount]'), 'Enter the number of packages / cartons (a whole number, 1 or more)'); return false; }
          if (v.logisticsName && (v.logisticsName.length > 120 || !Svc.hasMeaningfulText(v.logisticsName))) { UI.setErr(f.querySelector('[data-k=logisticsName]'), Svc.hasEmoji(v.logisticsName) ? 'Logistics name cannot contain emojis' : v.logisticsName.length > 120 ? 'Logistics name is too long (max 120 characters)' : 'Enter a meaningful name'); return false; }
          await Svc.updateBatchSection(b.id, 'production', { completedAt: v.completedAt }, 'Production finished');
          await Svc.updateBatchSection(b.id, 'packing', { instructions: v.instructions, packageCount: U.n(v.packageCount), dispatchOn: v.dispatchOn, qcCheck: v.qcCheck, logisticsName: v.logisticsName }, 'Packing details');
        } else {
          if (!(U.n(v.packageCount) >= 1) || U.n(v.packageCount) !== Math.floor(U.n(v.packageCount))) { UI.setErr(f.querySelector('[data-k=packageCount]'), 'Enter the number of packages / cartons (a whole number, 1 or more)'); return false; }
          if (!v.confirm) { UI.setErr(f.querySelector('[data-k=confirm]'), 'Tick to confirm that delivery is completed'); return false; }
          await Svc.updateBatchSection(b.id, 'packing', { packedOn: v.packedOn, packageCount: U.n(v.packageCount), dispatchOn: v.dispatchOn, qcCheck: v.qcCheck, remarks: v.remarks }, 'Packing completion');
        }
        await Svc.moveBatch(b.id, cfg.to);
        UI.toast(b.batchNo + cfg.toast, 'ok'); if (onDone) onDone();
      } }] });
    K.completedStar(sm.el);
    if (key === 'to-packing') K.mountPhotos(sm.el, b, canEdit);   // the photo sections work inside the form (stored against this batch as soon as they are added)
    return sm;
  };

  /* ── Batch detail (overview, production, packing, completion, attachments, history; old design / QC records are shown read-only) ── */
  K.batch = async function (batchId, tab, onChange) {
    var b = await DB.get('batches', batchId); if (!b) return UI.toast('Batch not found', 'err');
    var o = await DB.get('orders', b.orderId), L = await UI.lookups();
    var enq = o.enquiryId ? await DB.get('enquiries', o.enquiryId) : null;   // product details entered at the enquiry are read from it (never copied), so they are always the original
    var co = L.companyMap[Svc.custKey(b)] || {};
    var canEdit = Auth.can('production.edit');
    var dsp = await DB.list('dispatches', function (d) { return d.batchId === b.id; });
    var late = b.expectedDate && b.expectedDate < U.today() && b.stage !== 'packed';
    var hasDesign = !!(b.design && (b.design.approvedBy || UI.clean(b.design.instructions) || (b.design.revisions || []).length || ['Pending', undefined].indexOf(b.design.status) < 0));
    var hasQc = !!(b.qc && ((b.qc.inspections || []).length || (b.qc.result && b.qc.result !== 'Pending')));
    var m = UI.modal({ title: b.batchNo + ' · ' + (co.name || ''), size: 'xl',
      sub: '<a href="' + U.url('order.php', { id: o.id }) + '">' + esc(o.orderNo) + '</a> · ' + b.qty + ' pcs · ' + Svc.stageLabel(b.stage) + (late ? ' · <span class="delay-flag">DELAYED</span>' : '') + (b.isSample ? ' · <span class="tag">Sample</span>' : ''),
      body: '<div id="bTabs"></div><div id="bBody"></div>', onClose: function () { if (onChange && changed) onChange(); } });
    var changed = false, cur = tab || 'overview';
    if (['overview', 'production', 'packing', 'completion', 'attachments', 'history', 'design', 'qc'].indexOf(cur) < 0 || (cur === 'design' && !hasDesign) || (cur === 'qc' && !hasQc)) cur = 'overview';
    var tabList = [{ key: 'overview', label: 'Overview' }, { key: 'production', label: 'Production' }, { key: 'packing', label: 'Delivery' }, { key: 'completion', label: 'Completion' }, { key: 'attachments', label: 'Attachments' }];
    if (hasDesign) tabList.push({ key: 'design', label: 'Design (old record)' });
    if (hasQc) tabList.push({ key: 'qc', label: 'QC (old record)' });
    tabList.push({ key: 'history', label: 'History', count: (b.history || []).length });
    UI.tabs(m.el.querySelector('#bTabs'), tabList, cur, function (k) { cur = k; draw(); });
    var body = m.el.querySelector('#bBody');
    async function reload() { b = await DB.get('batches', batchId); changed = true; draw(); }
    function saveBtn(sec, label) { return canEdit ? '<div style="display:flex;justify-content:flex-end;gap:8px;margin-top:14px"><button class="btn-primary" data-save="' + sec + '">' + (label || 'Save') + '</button></div>' : ''; }
    function draw() {
      var h = '', dis = function () { return canEdit ? '' : ' disabled'; }, pr = b.production || {}, pk = b.packing || {}, cp = b.completion || {};
      if (cur === 'overview') {
        h += K.stepsHTML(b) + K.nextHTML(b);
        h += '<div class="two-col"><div><div class="card"><div class="card-title"><h3>Lines in this batch</h3></div><table class="data-table" style="min-width:0"><thead><tr><th>Product</th><th class="r">Qty</th><th>Specs</th></tr></thead><tbody>' +
          b.lines.map(function (l) { var it = o.items.find(function (x) { return x.lineId === l.lineId; }) || {}; return '<tr><td><strong>' + esc(l.productName) + '</strong><span class="sub">' + esc(it.mode || '') + '</span></td><td class="r">' + l.qty + ' ' + esc(l.unit || '') + '</td><td style="font-size:11.5px">' + esc(UI.specText(L, it.specs)) + (UI.clean(it.description) ? '<div class="muted">' + esc(UI.clean(it.description)) + '</div>' : '') + '</td></tr>'; }).join('') + '</tbody></table></div>' +
          K.enquiryDetailsHTML(enq, b.lines, null, L) + '</div>' +
          '<div><div class="card"><dl class="kv"><dt>Assigned To</dt><dd>' + UI.userName(L, b.ownerId) + '</dd><dt>Start</dt><dd>' + U.fmtDate(b.startDate) + '</dd><dt>Expected</dt><dd>' + U.fmtDate(b.expectedDate) + (late ? ' <span class="delay-flag">' + Math.abs(U.daysFromToday(b.expectedDate)) + 'd late</span>' : '') + '</dd>' +
          '<dt>Production</dt><dd>' + UI.badge(pr.status || 'Queued') + '</dd><dt>Delivery</dt><dd>' + UI.badge(pk.status || 'Pending') + '</dd>' + (b.packedAt ? '<dt>Delivery completed</dt><dd>' + U.fmtDT(b.packedAt) + '</dd>' : '') + (pk.dispatchOn ? '<dt>Dispatch on</dt><dd>' + U.fmtDate(pk.dispatchOn) + '</dd>' : '') + (pk.qcCheck ? '<dt>QC check</dt><dd>' + esc(pk.qcCheck) + '</dd>' : '') +
          (pr.delayReason ? '<dt>Delay reason</dt><dd>' + esc(pr.delayReason) + (pr.delayNote ? ' — ' + esc(pr.delayNote) : '') + '</dd>' : '') + (dsp.length ? '<dt>Dispatched (old record)</dt><dd>' + U.sum(dsp.filter(function (d) { return d.status !== 'Returned'; }), 'qty') + ' of ' + b.qty + ' · ' + dsp.map(function (d) { return esc(d.dspNo.split('/').pop()); }).join(', ') + '</dd>' : '') + (UI.clean(pk.logisticsName) ? '<dt>Logistics</dt><dd>' + esc(pk.logisticsName) + '</dd>' : '') + (UI.clean(b.notes) ? '<dt>Notes</dt><dd>' + esc(UI.clean(b.notes)) + '</dd>' : '') + '</dl></div>' +
          '<div class="card"><div class="card-title"><h3>Packing photos</h3></div><div data-ogal="packing"></div></div><div class="card"><div class="card-title"><h3>Logistics photos</h3></div><div data-ogal="logistics"></div></div>' +
          '</div></div>';
      }
      if (cur === 'production') {
        var sVal = String(pr.startedAt || '').slice(0, 10);
        var cVal = String(pr.completedAt || '').slice(0, 10);
        h += '<div class="fgrid" data-sec="production">' + UI.field({ k: 'status', label: 'Production status', type: 'select', options: Svc.PROD_STATUSES, value: pr.status, placeholder: null, col: 'c4', attrs: dis(), help: 'Set by the stage buttons; you can also change it here' }) +
          UI.field({ k: 'startedAt', label: 'Started', type: 'date', value: sVal, col: 'c4', attrs: dis() }) +
          UI.field({ k: 'completedAt', label: 'Completed', type: 'date', reqMark: true, reqHidden: pr.status !== 'Completed', value: cVal, col: 'c4', help: 'Required once the status is Completed', attrs: dis() + (sVal ? ' min="' + sVal + '"' : '') }) +
          UI.field({ k: 'delayReason', label: 'Delay reason', type: 'select', options: Svc.DELAY_REASONS, value: pr.delayReason, placeholder: '— none —', col: 'c6', attrs: dis(), help: late ? 'This batch is past its expected date — record why.' : '' }) +
          UI.field({ k: 'delayNote', label: 'Delay details', value: pr.delayNote, col: 'c6', attrs: dis() }) +
          UI.field({ k: 'remarks', label: 'Remarks', type: 'textarea', value: UI.clean(pr.remarks), col: 'c12', rows: 3, attrs: dis() }) + '</div>' + saveBtn('production');
      }
      if (cur === 'packing') {
        h += (b.stage === 'packing' ? K.nextHTML(b, { compact: true }) : '') +
          '<div data-sec="packing"><div class="two-col"><div><div class="fgrid">' + UI.field({ k: 'status', label: 'Packing status', type: 'select', options: ['Pending', 'In Progress', 'Packed'], value: pk.status, placeholder: null, col: 'c4', attrs: ' disabled', help: 'Follows the batch stage' }) +
          UI.field({ k: 'packageCount', label: 'Packages / cartons', type: 'number', required: true, value: pk.packageCount, col: 'c4', min: 1, step: '1', attrs: dis() }) +
          UI.field({ k: 'packedOn', label: 'Packed on', type: 'date', value: pk.packedOn, col: 'c4', attrs: dis() }) +
          UI.field({ k: 'dispatchOn', label: 'Dispatch on date', type: 'date', value: pk.dispatchOn, col: 'c6', attrs: dis(), help: 'Expected dispatch date' }) +
          UI.field({ k: 'qcCheck', label: 'QC check', type: 'select', required: true, options: ['Yes', 'No'], value: pk.qcCheck, placeholder: 'Select QC Status', col: 'c6', attrs: dis(), help: 'Have the packed items passed the QC check?' }) +
          UI.field({ k: 'instructions', label: 'Packing instructions', type: 'textarea', value: UI.clean(pk.instructions), col: 'c12', rows: 3, attrs: dis(), placeholder: 'Bundle size, poly-bag, carton marking, labels…' }) + '</div></div>' +
          '<div><div class="card"><div class="card-title"><h3>Packing photos</h3></div><div id="pGal" data-pg="packing"></div><div data-pgzip="packing"></div></div>' +
          '<div class="card"><div class="card-title"><h3>Logistics details</h3></div><div class="fgrid">' + UI.field({ k: 'logisticsName', label: 'Logistics name', value: UI.clean(pk.logisticsName), col: 'c12', attrs: dis() + ' maxlength="120"', placeholder: 'e.g. VRL Logistics, Professional Couriers, DTDC', help: 'Courier / transport company' }) + '</div>' +
          '<label class="form-label" style="margin-top:12px">Logistics photos</label><p class="field-help" style="margin:0 0 6px">Logistics receipt, consignment slip or transport document</p><div id="lGal" data-pg="logistics"></div><div data-pgzip="logistics"></div></div></div></div>' +
          '<div class="fgrid" style="margin-top:6px">' + UI.field({ k: 'remarks', label: 'Remarks', type: 'textarea', value: pk.remarks, col: 'c12', rows: 2, attrs: dis() }) + '</div></div>' + saveBtn('packing') +
          (b.packedAt ? '<p class="muted" style="font-size:12px;margin-top:10px">Delivery completed ' + U.fmtDT(b.packedAt) + '.</p>' : '');
      }
      if (cur === 'completion') {
        h += '<div class="fgrid" data-sec="completion" style="max-width:720px">' + UI.field({ k: 'date', label: 'Completion date', type: 'date', value: cp.date, col: 'c4', attrs: dis() }) +
          UI.field({ k: 'completedQty', label: 'Completed good qty', type: 'number', value: cp.completedQty, col: 'c4', min: 0, attrs: dis() + ' max="' + b.qty + '"' }) +
          UI.field({ k: 'rejectedQty', label: 'Damaged / rejected qty', type: 'number', value: cp.rejectedQty, col: 'c4', min: 0, attrs: dis() }) +
          UI.field({ k: 'shortReason', label: 'Reason for short quantity', value: cp.shortReason, col: 'c12', attrs: dis(), help: 'Required when completed + damaged is less than the batch quantity' }) +
          UI.field({ k: 'remarks', label: 'Remarks', type: 'textarea', value: cp.remarks, col: 'c12', rows: 2, attrs: dis() }) + '</div>' + saveBtn('completion') +
          '<p class="muted" style="font-size:12px">Batch quantity: ' + b.qty + '. Short = batch qty − completed − damaged = <strong>' + Math.max(0, b.qty - U.n(cp.completedQty) - U.n(cp.rejectedQty)) + '</strong>.</p>';
      }
      if (cur === 'attachments') {
        h += '<div class="card"><div class="card-title"><h3>Artwork, design files &amp; attachments</h3></div><p class="muted" style="font-size:11.5px;margin-top:-6px">Artwork, measurement diagrams, embroidery layouts and any other file for this batch (PDF or image). Files uploaded earlier under Design stay here.</p><div id="dGal"></div></div>';
      }
      if (cur === 'design' && hasDesign) {   // old record, read-only
        var d = b.design;
        h += '<div class="alert-strip info"><span class="as-ico">ℹ</span><div class="as-body">Design approval is no longer a step in the workflow. This is the record saved earlier — it cannot be changed.</div></div>' +
          '<dl class="kv"><dt>Status</dt><dd>' + UI.badge(d.status || 'Pending') + '</dd><dt>Approved by</dt><dd>' + esc(UI.clean(d.approvedBy) || '—') + '</dd><dt>Approval date</dt><dd>' + (d.approvedAt ? U.fmtDate(d.approvedAt) : '—') + '</dd><dt>Instructions</dt><dd>' + esc(UI.clean(d.instructions) || '—') + '</dd></dl>' +
          '<div class="timeline">' + ((d.revisions || []).slice().reverse().map(function (r) { return '<div class="tl-item"><div class="tl-when">v' + r.rev + ' · ' + U.fmtDT(r.at) + '</div><div class="tl-what">' + esc(r.note) + '</div><div class="tl-who">' + esc(r.by) + '</div></div>'; }).join('')) + '</div>';
      }
      if (cur === 'qc' && hasQc) {   // old record, read-only
        var qc = b.qc;
        h += '<div class="alert-strip info"><span class="as-ico">ℹ</span><div class="as-body">QC is no longer a step in the workflow. This is the inspection record saved earlier — it cannot be changed.</div></div>' +
          '<dl class="kv"><dt>Result</dt><dd>' + UI.badge(qc.result || 'Pending') + (qc.override && qc.override.reason ? ' ' + UI.badge('Overridden') : '') + '</dd><dt>Inspector</dt><dd>' + esc(qc.inspector || '—') + '</dd><dt>Date</dt><dd>' + (qc.date ? U.fmtDate(qc.date) : '—') + '</dd>' + (qc.defects ? '<dt>Defects</dt><dd>' + esc(qc.defects) + '</dd>' : '') + (qc.corrective ? '<dt>Corrective action</dt><dd>' + esc(qc.corrective) + '</dd>' : '') + (qc.remarks ? '<dt>Remarks</dt><dd>' + esc(qc.remarks) + '</dd>' : '') + '</dl>' +
          ((qc.checklist || []).length ? '<table class="data-table" style="min-width:0"><tbody>' + qc.checklist.map(function (c) { return '<tr><td>' + esc(c.item) + '</td><td>' + (c.ok === true ? '✓ OK' : c.ok === false ? '✕ Issue' : '—') + '</td></tr>'; }).join('') + '</tbody></table>' : '') +
          '<div class="timeline">' + ((qc.inspections || []).slice().reverse().map(function (x) { return '<div class="tl-item"><div class="tl-when">' + U.fmtDT(x.at) + '</div><div class="tl-what">' + UI.badge(x.result) + ' · ' + esc(x.inspector || '') + '</div>' + (x.defects ? '<div class="tl-who">' + esc(x.defects) + '</div>' : '') + '</div>'; }).join('')) + '</div>' +
          '<div class="card" style="margin-top:12px"><div class="card-title"><h3>QC photos</h3></div><div id="qGal"></div></div>';
      }
      if (cur === 'history') {
        var lbl = function (k) { return Svc.stageLabel(k) !== k ? Svc.stageLabel(k) : ({ design: 'Design / Diagram', qc: 'QC', ready: 'Ready for Dispatch', dispatched: 'Dispatched' }[k] || k); };
        h += '<div class="timeline">' + (b.history || []).slice().reverse().map(function (x) {
          return '<div class="tl-item k-production"><div class="tl-when">' + U.fmtDT(x.at) + ' · ' + esc(x.by) + '</div><div class="tl-what"><strong>' + esc(x.field) + '</strong>: ' + (x.from != null && x.from !== '' ? esc(x.field === 'stage' ? lbl(x.from) : x.from) + ' → ' : '') + esc(x.field === 'stage' ? lbl(x.to) : x.to) + '</div>' + (x.note ? '<div class="tl-who">' + esc(x.note) + '</div>' : '') + '</div>';
        }).join('') + '</div>';
      }
      body.innerHTML = h;
      // adding / removing a packing or logistics picture is written to the batch history and the activity log
      var track = function (what) {
        var n = null;
        return function (items) {
          if (n !== null && items.length !== n) {
            var did = items.length > n ? 'added' : 'removed';
            DB.get('batches', b.id).then(function (fresh) {
              return DB.update('batches', b.id, { history: (fresh.history || []).concat([{ at: U.nowISO(), by: Auth.user().name, field: what, from: '', to: did, note: '' }]) });
            }).then(function () { return Svc.log('production', b.id, 'file', b.batchNo + ' · ' + what + ' ' + did, Svc.custKey(b)); }).catch(function () {});
          }
          n = items.length;
        };
      };
      var own = function (type, el, accept, editable, what) { var e = body.querySelector(el); if (e) Files.gallery(e, { ownerType: type, ownerId: b.id, parentType: 'order', parentId: b.orderId, accept: accept, editable: editable, emptyText: 'Nothing uploaded.', onChange: what ? track(what) : undefined }); };
      own('design', '#dGal', 'doc', canEdit); K.mountPhotos(body, b, canEdit); own('qc', '#qGal', 'image', false);
      U.qsa('[data-ogal]', body).forEach(function (g) { Files.gallery(g, { ownerType: g.dataset.ogal, ownerId: b.id, accept: 'photo', editable: false, emptyText: 'None uploaded.' }); });
      K.mountEnquiryGalleries(body); K.completedStar(body);
      if (cur === 'production') {
        var sIn = body.querySelector('[data-sec="production"] [data-k="startedAt"]');
        var cIn = body.querySelector('[data-sec="production"] [data-k="completedAt"]');
        var chk = function () { if (cIn.value && sIn.value && cIn.value < sIn.value) UI.setErr(cIn, 'Completed date cannot be earlier than started date'); else UI.clearErr(cIn); };
        if (sIn && cIn) { sIn.addEventListener('input', function () { cIn.min = sIn.value; chk(); }); cIn.addEventListener('input', chk); }
        [['delayNote', 'Delay details'], ['remarks', 'Remarks']].forEach(function (x) {
          var el = body.querySelector('[data-sec="production"] [data-k="' + x[0] + '"]');
          if (el) el.addEventListener('input', function () { if (el.value && !Svc.hasMeaningfulText(el.value)) UI.setErr(el, Svc.hasEmoji(el.value) ? x[1] + ' cannot contain emojis' : 'Enter meaningful text'); else UI.clearErr(el); });
        });
      }
    }
    body.addEventListener('click', async function (e) {
      var t = e.target, sb = null;
      try {
        sb = t.closest('[data-save]');
        if (sb) {
          var sec = sb.dataset.save, box = body.querySelector('[data-sec="' + sec + '"]');
          var v = UI.read(box);
          if (sec === 'completion' && U.n(v.completedQty) + U.n(v.rejectedQty) > b.qty) { UI.toast('Completed + rejected cannot exceed the batch quantity (' + b.qty + ')', 'warn'); return; }
          if (sec === 'packing') {
            if (!UI.validate(box)) { UI.toast('Fill in the required fields (packages / cartons and QC check).', 'warn'); return; }
            var pcn = U.n(v.packageCount); if (!(pcn >= 1) || pcn !== Math.floor(pcn)) { UI.setErr(box.querySelector('[data-k="packageCount"]'), 'Enter a whole number, 1 or more'); return; }
          }
          if (sec === 'production') {
            if (v.status === 'Completed' && !/^\d{4}-\d{2}-\d{2}$/.test(String(v.completedAt || '').slice(0, 10))) { UI.setErr(box.querySelector('[data-k="completedAt"]'), 'Select the completion date'); UI.toast('Select the completion date', 'warn'); return; }
            var sDate = String(v.startedAt || '').slice(0, 10), cDate = String(v.completedAt || '').slice(0, 10);
            if (sDate && cDate && cDate < sDate) { var cInput = box.querySelector('[data-k="completedAt"]'); if (cInput) UI.setErr(cInput, 'Completed date cannot be earlier than started date'); UI.toast('Completed date cannot be earlier than started date', 'warn'); return; }
            var bad = [['delayNote', 'Delay details'], ['remarks', 'Remarks']].filter(function (x) { return v[x[0]] && !Svc.hasMeaningfulText(v[x[0]]); })[0];
            if (bad) { var inp = box.querySelector('[data-k="' + bad[0] + '"]'); var msg = Svc.hasEmoji(v[bad[0]]) ? bad[1] + ' cannot contain emojis' : bad[1] + ' must contain meaningful text'; if (inp) UI.setErr(inp, msg); UI.toast(msg, 'warn'); return; }
          }
          sb.disabled = true;
          await Svc.updateBatchSection(b.id, sec, v); UI.toast('Saved', 'ok'); await reload();
        }
        var nx = t.closest('[data-next]');
        if (nx) {
          nx.disabled = true;
          await K.runNext(b.id, async function () { changed = true; await reload(); });
          nx.disabled = false;
        }
      } catch (ex) { if (sb) sb.disabled = false; UI.fail(ex); }
    });
    draw();
  };

  /* ── Dispatch detail: READ-ONLY history of shipments made before dispatch left the workflow ── */
  K.dispatchDetail = async function (id) {
    var d = await DB.get('dispatches', id), L = await UI.lookups();
    if (!d) return UI.toast('Dispatch not found', 'err');
    var co = L.companyMap[Svc.custKey(d)] || {}, fb = d.feedback || {}, cp = d.complaint || {};
    var m = UI.modal({ title: d.dspNo, size: 'xl', sub: esc(co.name || '') + ' · <a href="' + U.url('order.php', { id: d.orderId }) + '">' + esc(d.orderNo) + '</a> · ' + esc(d.batchNo) + ' · ' + d.qty + ' pcs',
      body: '<div class="alert-strip info" style="margin:0 0 12px"><span class="as-ico">ℹ</span><div class="as-body"><strong>Read-only.</strong> Dispatch is no longer part of the order workflow; this record is kept for history.</div></div>' +
        '<div class="two-col"><div>' +
        '<div class="card"><div class="card-title"><h3>Shipment</h3>' + UI.badge(d.status) + '</div><dl class="kv"><dt>Date</dt><dd>' + U.fmtDate(d.date) + '</dd><dt>Transporter</dt><dd>' + esc(d.transporter || '—') + '</dd><dt>LR no.</dt><dd class="mono">' + esc(d.lrNo || '—') + '</dd><dt>Tracking</dt><dd class="mono">' + esc(d.trackingNo || '—') + '</dd><dt>Vehicle</dt><dd class="mono">' + esc(d.vehicleNo || '—') + '</dd><dt>Packages</dt><dd>' + (d.packageCount || '—') + '</dd><dt>Deliver to</dt><dd>' + esc(d.deliveryAddress || '') + '</dd>' +
        (d.status === 'Delivered' ? '<dt>Delivered on</dt><dd>' + (d.deliveredAt ? U.fmtDate(d.deliveredAt) : '—') + '</dd><dt>Received by</dt><dd>' + esc(UI.clean(d.receivedBy) || '—') + '</dd><dt>Delivered qty</dt><dd>' + U.n(d.deliveredQty) + ' of ' + d.qty + (U.n(d.shortQty) ? ' · <span class="delay-flag">' + d.shortQty + ' short</span>' : '') + (U.n(d.damagedQty) ? ' · <span class="delay-flag">' + d.damagedQty + ' damaged</span>' : '') + '</dd>' + (d.issueNote ? '<dt>Issue note</dt><dd>' + esc(d.issueNote) + '</dd>' : '') : '') + (d.remarks ? '<dt>Remarks</dt><dd>' + esc(d.remarks) + '</dd>' : '') + '</dl></div>' +
        '<div class="card"><div class="card-title"><h3>Customer feedback</h3></div>' + (fb.rating || fb.comments || cp.text ? '<dl class="kv"><dt>Rating</dt><dd>' + (fb.rating ? '<span class="stars">' + '★★★★★'.slice(0, fb.rating) + '</span>' : '—') + '</dd><dt>Comments</dt><dd>' + esc(UI.clean(fb.comments) || '—') + '</dd>' + (cp.text ? '<dt>Complaint</dt><dd>' + esc(cp.text) + ' · ' + UI.badge(cp.status || 'Open') + '</dd>' + (cp.resolution ? '<dt>Resolution</dt><dd>' + esc(cp.resolution) + '</dd>' : '') : '') + '</dl>' : '<p class="muted" style="font-size:12.5px;margin:0">No feedback was recorded.</p>') + '</div></div>' +
        '<div><div class="card"><div class="card-title"><h3>LR copies</h3></div><div id="lrGal"></div></div>' +
        '<div class="card"><div class="card-title"><h3>Proof of delivery</h3></div><div id="podGal"></div></div>' +
        '<div class="card"><div class="card-title"><h3>History</h3></div><div class="timeline">' + (d.history || []).slice().reverse().map(function (x) { return '<div class="tl-item k-dispatch"><div class="tl-when">' + U.fmtDT(x.at) + ' · ' + esc(x.by) + '</div><div class="tl-what">' + (x.from ? esc(x.from) + ' → ' : '') + esc(x.to) + '</div>' + (x.note ? '<div class="tl-who">' + esc(x.note) + '</div>' : '') + '</div>'; }).join('') + '</div></div></div></div>' });
    Files.gallery(m.el.querySelector('#lrGal'), { ownerType: 'lr', ownerId: d.id, parentType: 'order', parentId: d.orderId, accept: 'doc', editable: false, emptyText: 'No LR copy uploaded.' });
    Files.gallery(m.el.querySelector('#podGal'), { ownerType: 'pod', ownerId: d.id, parentType: 'order', parentId: d.orderId, accept: 'doc', editable: false, emptyText: 'No proof of delivery.' });
  };

  window.ProdKit = K;
})();
