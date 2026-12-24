/* ISTA — attachments (images, PDFs, LR copies, design files)
 * Metadata lives in MySQL (`files` table) and the bytes on the server's disk, both behind api/files.php.
 * The browser only ever holds file ids and short-lived requests; downloads are streamed after a login check.
 */
(function () {
  'use strict';

  var TYPES = {
    image: { mimes: ['image/jpeg', 'image/png', 'image/webp', 'image/gif'], max: 10 * 1024 * 1024, label: 'JPG, PNG, WEBP or GIF up to 10 MB' },
    photo: { mimes: ['image/jpeg', 'image/png', 'image/webp'], max: 10 * 1024 * 1024, label: 'JPG, PNG or WEBP up to 10 MB' },
    doc:   { mimes: ['image/jpeg', 'image/png', 'image/webp', 'application/pdf'], max: 15 * 1024 * 1024, label: 'PDF, JPG, PNG or WEBP up to 15 MB' },
    any:   { mimes: ['image/jpeg', 'image/png', 'image/webp', 'image/gif', 'application/pdf'], max: 15 * 1024 * 1024, label: 'PDF or image up to 15 MB' }
  };

  /** Check magic bytes so a renamed .exe cannot pose as an image (the server checks again). */
  function sniff(file) {
    return new Promise(function (res) {
      var fr = new FileReader();
      fr.onload = function () {
        var b = new Uint8Array(fr.result), h = Array.prototype.map.call(b, function (x) { return ('0' + x.toString(16)).slice(-2); }).join('');
        if (h.indexOf('ffd8ff') === 0) return res('image/jpeg');
        if (h.indexOf('89504e47') === 0) return res('image/png');
        if (h.indexOf('47494638') === 0) return res('image/gif');
        if (h.indexOf('52494646') === 0 && h.slice(16, 24) === '57454250') return res('image/webp');
        if (h.indexOf('25504446') === 0) return res('application/pdf');
        res(null);
      };
      fr.onerror = function () { res(null); };
      fr.readAsArrayBuffer(file.slice(0, 12));
    });
  }

  function data(p) { return p.then(function (r) { return r.data; }); }

  var Files = {
    TYPES: TYPES,
    validate: function (file, accept) {
      var t = TYPES[accept || 'any'];
      if (file.size > t.max) return Promise.resolve(file.name + ': too large (' + Math.round(file.size / 1048576) + ' MB). ' + t.label + '.');
      if (file.size === 0) return Promise.resolve(file.name + ': empty file.');
      return sniff(file).then(function (real) {
        if (!real || t.mimes.indexOf(real) < 0) return file.name + ': not an allowed file type. ' + t.label + '.';
        return null;
      });
    },
    /** Add one file. owner = {ownerType, ownerId, parentType?, parentId?, caption?} */
    add: function (file, owner, accept) {
      return Files.validate(file, accept).then(function (err) {
        if (err) throw new Error(err);
        var fd = new FormData();
        fd.append('action', 'add'); fd.append('file', file, file.name); fd.append('accept', accept || 'any');
        fd.append('ownerType', owner.ownerType); fd.append('ownerId', owner.ownerId);
        if (owner.parentType) { fd.append('parentType', owner.parentType); fd.append('parentId', owner.parentId); }
        if (owner.caption) fd.append('caption', owner.caption);
        return data(Api.upload('files.php', fd));
      });
    },
    list: function (ownerType, ownerId) { return data(Api.get('files.php', { action: 'list', ownerType: ownerType, ownerId: ownerId })); },
    listByParent: function (parentType, parentId) { return data(Api.get('files.php', { action: 'by_parent', parentType: parentType, parentId: parentId })); },
    count: function (ownerType, ownerId) { return Files.list(ownerType, ownerId).then(function (a) { return a.length; }); },
    /** URL usable in <img>, <iframe> or a link (the session cookie authorises it). */
    url: function (id) { return Promise.resolve(Api.url('files.php', { action: 'view', id: id })); },
    update: function (id, patch) { return data(Api.post('files.php', { action: 'update', id: id, patch: patch })); },
    remove: function (id) { return Api.post('files.php', { action: 'remove', id: id }).then(function () { return true; }); },
    /** Move files from a temp owner to the real one (e.g. unsaved → saved record). */
    reassign: function (ownerType, fromId, toId, parent) {
      return Files.list(ownerType, fromId).then(function (arr) {
        return Promise.all(arr.map(function (m) {
          var p = { ownerId: toId };
          if (parent) { p.parentType = parent.type; p.parentId = parent.id; }
          return Files.update(m.id, p);
        }));
      });
    },
    /** All files of one owner as a single ZIP (original bytes). */
    downloadZip: function (ownerType, ownerId, name) {
      var a = document.createElement('a');
      a.href = Api.url('files.php', { action: 'zip', ownerType: ownerType, ownerId: ownerId, name: name || '' }); a.rel = 'noopener';
      document.body.appendChild(a); a.click(); a.remove();
    },
    download: function (id) {
      var a = document.createElement('a');
      a.href = Api.url('files.php', { action: 'download', id: id }); a.rel = 'noopener';
      document.body.appendChild(a); a.click(); a.remove();
      return Promise.resolve();
    },
    all: function () { return data(Api.get('files.php', { action: 'all' })); },
    usage: function () { return data(Api.get('files.php', { action: 'stats' })); },
    /** Backup: metadata + bytes (as data: URLs), fetched one file at a time. */
    exportAll: function () {
      return Files.all().then(function (rows) {
        var out = [];
        return rows.reduce(function (p, m) {
          return p.then(function () {
            return fetch(Api.url('files.php', { action: 'view', id: m.id }), { credentials: 'same-origin' }).then(function (r) { return r.ok ? r.blob() : null; }).then(function (blob) {
              if (!blob) { out.push(m); return null; }
              return new Promise(function (res) {
                var fr = new FileReader();
                fr.onload = function () { var c = Object.assign({}, m); c.data = fr.result; out.push(c); res(); };
                fr.onerror = function () { out.push(m); res(); };
                fr.readAsDataURL(blob);
              });
            });
          });
        }, Promise.resolve()).then(function () { return out; });
      });
    },
    /** Restore: optionally empties the store first, then uploads every file keeping its original id and dates. */
    importAll: function (arr, replace) {
      var p = replace ? Files.clearAll() : Promise.resolve();
      return p.then(function () {
        return (arr || []).filter(function (m) { return m.data; }).reduce(function (chain, m) {
          return chain.then(function () {
            return fetch(m.data).then(function (r) { return r.blob(); }).then(function (blob) {
              var fd = new FormData();
              fd.append('action', 'add'); fd.append('restore', '1'); fd.append('accept', 'any');
              fd.append('file', blob, m.name || 'file'); fd.append('id', m.id);
              fd.append('ownerType', m.ownerType); fd.append('ownerId', m.ownerId);
              if (m.parentType) { fd.append('parentType', m.parentType); fd.append('parentId', m.parentId); }
              if (m.caption) fd.append('caption', m.caption);
              if (m.createdAt) fd.append('createdAt', m.createdAt);
              if (m.uploadedBy) fd.append('uploadedBy', m.uploadedBy);
              return Api.upload('files.php', fd);
            });
          });
        }, Promise.resolve());
      });
    },
    clearAll: function () { return Api.post('files.php', { action: 'clear_all' }).then(function () { return true; }); },

    /* ── Gallery widget ─────────────────────────────────────────────── */
    /**
     * Files.gallery(el, { ownerType, ownerId, parentType, parentId, accept, editable, emptyText, onChange })
     * Multi-upload (picker or drag & drop), previews, captions, lightbox, download, delete.
     */
    gallery: function (el, o) {
      o = Object.assign({ accept: 'image', editable: true, emptyText: 'No files yet.' }, o);
      var items = [];
      var acceptAttr = TYPES[o.accept].mimes.join(',');
      function render() {
        var h = '<div class="gallery">';
        items.forEach(function (f, i) {
          var isImg = f.type.indexOf('image/') === 0;
          h += '<div class="g-item" data-id="' + f.id + '">' +
            '<div class="g-thumb" data-i="' + i + '" role="button" tabindex="0" aria-label="Open ' + U.esc(f.name) + '">' + (isImg ? '' : '📄') + '</div>' +
            '<div class="g-meta"><div class="g-cap ' + (f.caption ? '' : 'empty') + '" title="' + U.esc(f.name) + '">' + U.esc(f.caption || (o.editable ? 'Add caption…' : f.name)) + '</div>' +
            '<div class="g-date">' + U.fmtDate(f.createdAt) + ' · ' + Math.max(1, Math.round(f.size / 1024)) + ' KB</div></div>' +
            '<div class="g-acts"><button type="button" data-act="dl" title="' + (o.dlTitle || 'Download') + '" aria-label="' + (o.dlTitle || 'Download') + '">⬇</button>' +
            (o.editable ? '<button type="button" data-act="cap" title="Edit caption">✎</button><button type="button" data-act="del" title="Delete">✕</button>' : '') + '</div></div>';
        });
        if (o.editable) {
          h += '<label class="g-drop" tabindex="0"><span><b>+</b>Add ' + (o.accept === 'image' || o.accept === 'photo' ? 'photos' : 'files') + '<br><small>' + U.esc(TYPES[o.accept].label) + '</small></span>' +
            '<input type="file" multiple accept="' + acceptAttr + '" hidden></label>';
        }
        h += '</div>';
        if (!items.length && !o.editable) h = '<p class="muted" style="font-size:12px;margin:0;">' + U.esc(o.emptyText) + '</p>';
        el.innerHTML = h;
        items.forEach(function (f) {
          if (f.type.indexOf('image/') === 0) Files.url(f.id).then(function (u) {
            var t = el.querySelector('.g-item[data-id="' + f.id + '"] .g-thumb'); if (t && u) t.style.backgroundImage = 'url("' + u + '")';
          });
        });
      }
      function load() { return Files.list(o.ownerType, o.ownerId).then(function (a) { items = a; render(); if (o.onChange) o.onChange(items); return items; }); }
      function upload(fileList) {
        var arr = Array.prototype.slice.call(fileList || []);
        if (!arr.length) return;
        var errs = [], ok = 0;
        UI.toast('Uploading ' + arr.length + ' file' + (arr.length > 1 ? 's' : '') + '…');
        arr.reduce(function (p, f) {
          return p.then(function () {
            return Files.add(f, { ownerType: o.ownerType, ownerId: o.ownerId, parentType: o.parentType, parentId: o.parentId }, o.accept)
              .then(function () { ok++; }, function (e) { errs.push(e.message); });
          });
        }, Promise.resolve()).then(function () {
          if (ok) UI.toast(ok + ' file' + (ok > 1 ? 's' : '') + ' saved', 'ok');
          if (errs.length) UI.toast(errs.join('\n'), 'err', 7000);
          return load();
        });
      }
      el.addEventListener('change', function (e) { if (e.target.type === 'file') { upload(e.target.files); e.target.value = ''; } });
      el.addEventListener('dragover', function (e) { var d = el.querySelector('.g-drop'); if (d) { e.preventDefault(); d.classList.add('drag'); } });
      el.addEventListener('dragleave', function () { var d = el.querySelector('.g-drop'); if (d) d.classList.remove('drag'); });
      el.addEventListener('drop', function (e) { if (!o.editable) return; e.preventDefault(); upload(e.dataTransfer.files); });
      el.addEventListener('keydown', function (e) { if (e.key === 'Enter' && e.target.classList.contains('g-drop')) e.target.querySelector('input').click(); });
      el.addEventListener('click', function (e) {
        var t = e.target.closest('.g-thumb');
        if (t) return Files.lightbox(items, +t.dataset.i);
        var b = e.target.closest('button[data-act]'); if (!b) {
          var cap = e.target.closest('.g-cap'); if (cap && o.editable) b = { dataset: { act: 'cap' } }; else return;
        }
        var id = e.target.closest('.g-item').dataset.id;
        var f = items.find(function (x) { return x.id === id; });
        if (b.dataset.act === 'dl') Files.download(id);
        if (b.dataset.act === 'cap') UI.prompt('Caption', 'Describe this file', { value: f.caption || '' }).then(function (v) {
          if (v === null) return; Files.update(id, { caption: v }).then(load).catch(UI.fail);
        });
        if (b.dataset.act === 'del') UI.confirm('Delete "' + f.name + '"? This cannot be undone.', { danger: true, ok: 'Delete' }).then(function (yes) {
          if (yes) Files.remove(id).then(function () { UI.toast('File deleted'); load(); }).catch(UI.fail);
        });
      });
      load();
      return { reload: load, items: function () { return items; }, setOwner: function (id) { o.ownerId = id; return load(); } };
    },

    lightbox: function (items, i) {
      var lb = document.createElement('div'); lb.className = 'lightbox'; lb.tabIndex = -1;
      function show() {
        var f = items[i];
        Files.url(f.id).then(function (u) {
          var isImg = f.type.indexOf('image/') === 0;
          lb.innerHTML = '<div class="lb-bar"><a href="' + u + '" download="' + U.esc(f.name) + '">⬇ Download</a>' +
            (isImg ? '' : '<a href="' + u + '" target="_blank" rel="noopener">Open ↗</a>') + '<button type="button" data-x>✕ Close</button></div>' +
            (items.length > 1 ? '<button class="lb-nav lb-prev" data-p>‹</button><button class="lb-nav lb-next" data-n>›</button>' : '') +
            (isImg ? '<img src="' + u + '" alt="">' : '<iframe src="' + u + '" style="width:80vw;height:76vh;border:0;background:#fff;border-radius:6px;"></iframe>') +
            '<div class="lb-cap">' + U.esc(f.caption || f.name) + ' · ' + (i + 1) + '/' + items.length + '</div>';
        });
      }
      function close() { lb.remove(); document.removeEventListener('keydown', key); }
      function key(e) { if (e.key === 'Escape') close(); if (e.key === 'ArrowRight') { i = (i + 1) % items.length; show(); } if (e.key === 'ArrowLeft') { i = (i - 1 + items.length) % items.length; show(); } }
      lb.addEventListener('click', function (e) {
        if (e.target === lb || e.target.hasAttribute('data-x')) close();
        if (e.target.hasAttribute('data-n')) { i = (i + 1) % items.length; show(); }
        if (e.target.hasAttribute('data-p')) { i = (i - 1 + items.length) % items.length; show(); }
      });
      document.addEventListener('keydown', key);
      document.body.appendChild(lb); show(); lb.focus();
    }
  };

  window.Files = Files;
})();
