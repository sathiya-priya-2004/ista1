/* ISTA — authentication & role permissions (browser half)
 *
 * Sign-in, the session and every permission check are enforced by the PHP backend (api/*.php, config/roles.php).
 * This file only mirrors them so menus, buttons and pages can hide what the signed-in user may not do —
 * hiding is a convenience, the server refuses the request regardless. The signed-in user and the role table
 * arrive with each page (window.APP.user / APP.roles); no password hash is ever sent to the browser.
 */
(function () {
  'use strict';

  var ROLES = (window.APP && APP.roles) || {};
  var PERMISSIONS = (window.APP && APP.permissions) || [];

  function match(granted, perm) {
    if (granted === '*' || granted === perm) return true;
    var g = granted.split('.'), p = perm.split('.');
    if (g[0] === '*' && g[1] === p[1]) return true;
    if (g[1] === '*' && g[0] === p[0]) return true;
    return false;
  }

  var Auth = {
    ROLES: ROLES,
    PERMISSIONS: PERMISSIONS,

    /** The signed-in user (id, name, username, role, …) or null. */
    user: function () { return (window.APP && APP.user) || null; },
    role: function () { var u = Auth.user(); return u ? u.role : null; },
    isAdmin: function () { return Auth.role() === 'admin'; },
    can: function (perm) {
      var u = Auth.user(); if (!u) return false;
      var r = ROLES[u.role]; if (!r) return false;
      return r.perms.some(function (g) { return match(g, perm); });
    },
    roleCan: function (role, perm) { var r = ROLES[role]; return !!r && r.perms.some(function (g) { return match(g, perm); }); },

    login: function (username, password) {
      return Api.post('auth.php', { action: 'login', username: username, password: password }, { noRedirect: true }).then(function (r) {
        APP.user = r.user; Api.setCsrf(r.csrf);
        return r.user;
      });
    },
    /** End the server session without leaving the page (used by first-run setup). */
    endSession: function () {
      return Api.post('auth.php', { action: 'logout' }, { noRedirect: true }).then(function (r) { APP.user = null; Api.setCsrf(r.csrf); });
    },
    logout: function () {
      Api.post('auth.php', { action: 'logout' }, { noRedirect: true }).catch(function () {}).then(function () { location.href = U.url('login.php'); });
    },
    changePassword: function (current, next) { return Api.post('auth.php', { action: 'password', current: current, next: next }); },

    /** Account-owner visibility. Admins (records.all) see everything; everyone else sees the customers / hotels they own and everything that belongs to them
     *  (enquiries, quotations, orders, batches, calls, follow-ups) — whoever created it. The role (Sales / Production …) does not matter here, only the owner.
     *  The server enforces the same rule on every request (includes/Visibility.php); this only keeps the screens tidy. Customer owners are loaded by Auth.loadOwners(). */
    owners: {},
    loadOwners: function () {
      if (Auth.can('records.all')) return Promise.resolve();
      return Promise.all([DB.list('leads'), DB.list('companies')]).then(function (r) {
        var m = {}; r[0].concat(r[1]).forEach(function (x) { if (x.ownerId) m[x.id] = x.ownerId; }); Auth.owners = m;
      }).catch(function () {});
    },
    scope: function (rows, field) {
      field = field || 'ownerId';
      if (Auth.can('records.all')) return rows;
      var me = Auth.user(); if (!me) return [];
      return rows.filter(function (r) {
        var k = r.companyId || r.leadId;
        return (k ? Auth.owners[k] : r[field]) === me.id;
      });
    },
    guardPage: function () {
      var page = (window.APP && APP.page) || '';
      if (page === 'login') return true;
      if (!Auth.user()) {
        location.replace(U.url('login.php', { next: location.pathname.split('/').pop() + location.search }));
        return false;
      }
      return Auth.can(APP.perm || 'dashboard.view');
    }
  };
  window.Auth = Auth;
})();
