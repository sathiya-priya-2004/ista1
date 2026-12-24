/* ISTA — HTTP client for the PHP/MySQL backend (api/*.php).
 * The browser never sees database credentials: it only talks to these endpoints with the
 * session cookie + a CSRF token that the server issued with the page (window.APP.csrf).
 */
(function () {
  'use strict';

  function url(file, params) {
    var q = '';
    if (params) q = '?' + Object.keys(params).filter(function (k) { return params[k] != null; }).map(function (k) { return encodeURIComponent(k) + '=' + encodeURIComponent(params[k]); }).join('&');
    return (window.APP.base || '') + '/api/' + file + q;
  }

  function toError(res, j) {
    var err = new Error((j && j.error) || ('Request failed (' + res.status + ')'));
    err.status = res.status; err.code = j && j.code;
    return err;
  }

  function sessionEnded() {
    if (window.APP && APP.page === 'login') return;
    var here = location.pathname.split('/').pop() + location.search;
    location.replace((APP.base || '') + '/login.php?next=' + encodeURIComponent(here));
  }

  function send(file, params, init, opts) {
    init.credentials = 'same-origin';
    init.headers = Object.assign({ 'Accept': 'application/json', 'X-CSRF-Token': window.APP.csrf || '' }, init.headers || {});
    return fetch(url(file, params), init).then(function (res) {
      return res.json().catch(function () { return {}; }).then(function (j) {
        if (res.ok) return j;
        if (res.status === 401 && !(opts && opts.noRedirect)) sessionEnded();
        throw toError(res, j);
      });
    }, function () {
      var e = new Error('Cannot reach the server. Check your connection and try again.'); e.code = 'NETWORK'; throw e;
    });
  }

  var Api = {
    url: url,
    get: function (file, params, opts) { return send(file, params, { method: 'GET' }, opts); },
    post: function (file, body, opts) {
      return send(file, null, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }, opts);
    },
    upload: function (file, formData) { return send(file, null, { method: 'POST', body: formData }); },
    setCsrf: function (t) { if (t) window.APP.csrf = t; }
  };
  window.Api = Api;
})();
