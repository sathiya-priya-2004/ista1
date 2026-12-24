<?php
/**
 * Server-side sessions, sign-in and permission checks.
 *   - Passwords: bcrypt via password_hash(). Hashes imported from the old browser app (SHA-256) are accepted once
 *     and silently upgraded to bcrypt on the user's first successful sign-in.
 *   - Sessions: PHP sessions, HttpOnly + SameSite=Lax cookie (Secure over HTTPS), id regenerated at sign-in.
 *   - CSRF: every state-changing request must carry the X-CSRF-Token header issued with the page.
 *   - Sign-in throttling: failed attempts are counted in the database per username/IP.
 */
class Auth
{
    const SESSION_HOURS = 12;
    private static $started = false;
    private static $csrf = null;
    private static $userId = null;
    private static $user = false;      // false = not loaded yet
    private static $roles = null;

    /** Roles come from the `roles` table (database/migrations/004_roles.sql): id, name, description, permissions, status. users.role holds the role id.
     *  Before that migration has run, the five built-in roles from config/roles.php are used so nothing stops working. */
    public static function roles()
    {
        if (self::$roles !== null) return self::$roles;
        $cfg = require dirname(__DIR__) . '/config/roles.php';
        $out = null;
        try {
            $out = array();
            foreach (Database::q('SELECT * FROM roles ORDER BY seq')->fetchAll() as $r) {
                $perms = json_decode($r['permissions'], true);
                $out[$r['id']] = array('label' => $r['name'], 'color' => $r['color'], 'desc' => $r['description'], 'perms' => is_array($perms) ? $perms : array(),
                    'builtin' => (bool)$r['is_builtin'], 'custom' => !$r['is_builtin'], 'active' => (bool)$r['active']);
            }
            if (!isset($out['admin'])) $out = array_merge(array('admin' => array_merge($cfg['admin'], array('builtin' => true, 'custom' => false, 'active' => true))), $out);   // the Admin role can never be missing
            $out['admin']['active'] = true;
        } catch (Exception $e) {
            $out = null;
        }
        if ($out === null) {   // migration not run yet (or database not reachable): the built-in roles
            $out = array();
            foreach ($cfg as $k => $r) $out[$k] = array_merge($r, array('builtin' => true, 'custom' => false, 'active' => true));
        }
        self::$roles = $out;
        return self::$roles;
    }
    public static function resetRoles() { self::$roles = null; }

    /* ── permission matching (same grammar as the browser) ───────── */
    private static function match($granted, $perm)
    {
        if ($granted === '*' || $granted === $perm) return true;
        $g = explode('.', $granted);
        $p = explode('.', $perm);
        if (count($g) < 2 || count($p) < 2) return false;
        if ($g[0] === '*' && $g[1] === $p[1]) return true;
        if ($g[1] === '*' && $g[0] === $p[0]) return true;
        return false;
    }
    public static function roleCan($role, $perm)
    {
        $r = self::roles();
        if (!isset($r[$role])) return false;
        foreach ($r[$role]['perms'] as $g) if (self::match($g, $perm)) return true;
        return false;
    }
    public static function can($perm)
    {
        $u = self::user();
        return $u ? self::roleCan($u->role, $perm) : false;
    }
    public static function canAny($perms)
    {
        foreach ($perms as $p) if (self::can($p)) return true;
        return false;
    }

    /* ── session ──────────────────────────────────────────────────── */
    public static function isHttps()
    {
        if (!empty($_SERVER['HTTPS']) && strtolower($_SERVER['HTTPS']) !== 'off') return true;
        if (!empty($_SERVER['HTTP_X_FORWARDED_PROTO']) && strtolower($_SERVER['HTTP_X_FORWARDED_PROTO']) === 'https') return true;
        return false;
    }

    private static function open()
    {
        if (session_status() === PHP_SESSION_ACTIVE) return;
        $secure = self::isHttps();
        if (PHP_VERSION_ID >= 70300) {
            session_set_cookie_params(array('lifetime' => 0, 'path' => '/', 'secure' => $secure, 'httponly' => true, 'samesite' => 'Lax'));
        } else {
            session_set_cookie_params(0, '/; samesite=Lax', '', $secure, true);
        }
        session_name('ISTASESSID');
        ini_set('session.use_strict_mode', '1');
        ini_set('session.use_only_cookies', '1');
        ini_set('session.gc_maxlifetime', (string)(self::SESSION_HOURS * 3600));
        session_start();
    }

    /** Start (or resume) the session, load identity, then release the session lock so requests run in parallel. */
    public static function boot()
    {
        if (self::$started) return;
        self::$started = true;
        self::open();
        if (empty($_SESSION['csrf'])) $_SESSION['csrf'] = bin2hex(random_bytes(24));
        self::$csrf = $_SESSION['csrf'];
        if (!empty($_SESSION['uid']) && !empty($_SESSION['exp']) && $_SESSION['exp'] > time()) self::$userId = $_SESSION['uid'];
        session_write_close();
    }

    public static function csrf() { self::boot(); return self::$csrf; }

    public static function checkCsrf()
    {
        self::boot();
        $sent = isset($_SERVER['HTTP_X_CSRF_TOKEN']) ? $_SERVER['HTTP_X_CSRF_TOKEN'] : '';
        if (!is_string($sent) || $sent === '' || !hash_equals(self::$csrf, $sent)) throw new ApiError(403, 'Security token missing or expired. Reload the page.', 'CSRF');
    }

    /** Current signed-in user (stdClass without secrets) or null. Re-reads the DB so deactivation / role change apply at once. */
    public static function user()
    {
        if (self::$user !== false) return self::$user;
        self::boot();
        self::$user = null;
        if (self::$userId) {
            $row = Database::q('SELECT * FROM users WHERE id = ?', array(self::$userId))->fetch();
            if ($row) {
                $u = Repository::decode('users', $row);
                if ($u->active !== false) self::$user = $u;
            }
        }
        return self::$user;
    }

    public static function requireUser()
    {
        $u = self::user();
        if (!$u) throw new ApiError(401, 'Your session has ended. Please sign in again.', 'UNAUTHENTICATED');
        return $u;
    }
    public static function requirePerm($perms)
    {
        $u = self::requireUser();
        $perms = (array)$perms;
        if (!self::canAny($perms)) throw new ApiError(403, 'You do not have permission to do that.', 'FORBIDDEN');
        return $u;
    }

    private static function setSession($userId)
    {
        self::open();
        session_regenerate_id(true);
        $_SESSION['uid'] = $userId;
        $_SESSION['exp'] = time() + self::SESSION_HOURS * 3600;
        $_SESSION['csrf'] = bin2hex(random_bytes(24));
        self::$csrf = $_SESSION['csrf'];
        session_write_close();
        self::$userId = $userId;
        self::$user = false;
    }

    public static function logout()
    {
        self::boot();
        self::open();
        $_SESSION = array();
        session_regenerate_id(true);
        $_SESSION['csrf'] = bin2hex(random_bytes(24));
        self::$csrf = $_SESSION['csrf'];
        session_write_close();
        self::$userId = null;
        self::$user = null;
        return self::$csrf;
    }

    /** Start a session for a user that was just verified / created (setup, login). */
    public static function startFor($userId) { self::setSession($userId); return self::csrf(); }

    /* ── sign-in ──────────────────────────────────────────────────── */
    public static function clientIp()
    {
        return isset($_SERVER['REMOTE_ADDR']) ? substr($_SERVER['REMOTE_ADDR'], 0, 45) : '0.0.0.0';
    }

    private static function throttled($username, $ip)
    {
        Database::q('DELETE FROM login_attempts WHERE attempted_at < (UTC_TIMESTAMP() - INTERVAL 1 DAY)');
        $a = (int)Database::q('SELECT COUNT(*) FROM login_attempts WHERE username = ? AND ip = ? AND attempted_at > (UTC_TIMESTAMP() - INTERVAL 15 MINUTE)', array($username, $ip))->fetchColumn();
        $b = (int)Database::q('SELECT COUNT(*) FROM login_attempts WHERE ip = ? AND attempted_at > (UTC_TIMESTAMP() - INTERVAL 15 MINUTE)', array($ip))->fetchColumn();
        return $a >= 8 || $b >= 40;
    }

    private static function verify($row, $username, $password)
    {
        $h = $row['password_hash'];
        if (strncmp($h, 'sha256:', 7) === 0) {
            // legacy hash imported from the browser-only version: sha256('ista|<username>|<password>')
            return hash_equals(substr($h, 7), hash('sha256', 'ista|' . strtolower($username) . '|' . $password));
        }
        return password_verify($password, $h);
    }

    /** Returns the user object, or throws ApiError (401 bad credentials, 403 deactivated, 429 throttled). */
    public static function login($username, $password)
    {
        $username = strtolower(trim((string)$username));
        $password = (string)$password;
        if ($username === '' || $password === '' || strlen($username) > 64 || strlen($password) > 1024) throw new ApiError(401, 'Incorrect username or password.', 'BAD_CREDENTIALS');
        $ip = self::clientIp();
        if (self::throttled($username, $ip)) throw new ApiError(429, 'Too many failed sign-in attempts. Try again in 15 minutes.', 'THROTTLED');

        $row = Database::q('SELECT * FROM users WHERE username = ?', array($username))->fetch();
        $ok = $row && self::verify($row, $username, $password);
        if (!$row) password_verify($password, '$2y$10$usesomesillystringforsalt$.invalidinvalidinvalidinvalidinvalid');   // keep timing similar
        if (!$ok) {
            Database::q('INSERT INTO login_attempts (username, ip, attempted_at) VALUES (?, ?, UTC_TIMESTAMP())', array($username, $ip));
            throw new ApiError(401, 'Incorrect username or password.', 'BAD_CREDENTIALS');
        }
        if ($row['active'] !== null && (int)$row['active'] === 0) throw new ApiError(403, 'This account is deactivated. Ask an admin.', 'DEACTIVATED');

        Database::q('DELETE FROM login_attempts WHERE username = ? AND ip = ?', array($username, $ip));
        if (strncmp($row['password_hash'], 'sha256:', 7) === 0 || password_needs_rehash($row['password_hash'], PASSWORD_DEFAULT)) {
            Database::q('UPDATE users SET password_hash = ? WHERE id = ?', array(password_hash($password, PASSWORD_DEFAULT), $row['id']));
        }
        Database::q('UPDATE users SET last_login_at = ? WHERE id = ?', array(Repository::now(), $row['id']));
        $u = Repository::get('users', $row['id']);
        Repository::create('activity', (object)array(
            'at' => gmdate('Y-m-d\TH:i:s') . '.000Z', 'userId' => $u->id, 'userName' => $u->name, 'entity' => 'user', 'entityId' => $u->id,
            'action' => 'login', 'summary' => $u->name . ' signed in', 'companyId' => null,
        ));
        self::setSession($u->id);
        return $u;
    }

    public static function changePassword($current, $new)
    {
        $u = self::requireUser();
        if (!is_string($new) || strlen($new) < 8 || strlen($new) > 1024) throw new ApiError(422, 'At least 8 characters');
        $row = Database::q('SELECT * FROM users WHERE id = ?', array($u->id))->fetch();
        if (!$row || !self::verify($row, $u->username, (string)$current)) throw new ApiError(422, 'Incorrect password', 'BAD_PASSWORD');
        Database::q('UPDATE users SET password_hash = ?, must_change_password = 0, updated_at = ? WHERE id = ?', array(password_hash($new, PASSWORD_DEFAULT), Repository::now(), $u->id));
        PasswordVault::store($u->id, $new);
    }

    /** Re-check the signed-in user's own password before a sensitive action; wrong tries are throttled like sign-in. */
    public static function confirmOwnPassword($password)
    {
        $u = self::requireUser();
        $name = substr('view:' . $u->username, 0, 64);   // separate counter: does not lock the sign-in itself
        $ip = self::clientIp();
        if (self::throttled($name, $ip)) throw new ApiError(429, 'Too many wrong attempts. Try again in 15 minutes.', 'THROTTLED');
        $row = Database::q('SELECT * FROM users WHERE id = ?', array($u->id))->fetch();
        if (!is_string($password) || strlen($password) > 1024 || !$row || !self::verify($row, $u->username, $password)) {
            Database::q('INSERT INTO login_attempts (username, ip, attempted_at) VALUES (?, ?, UTC_TIMESTAMP())', array($name, $ip));
            throw new ApiError(422, 'Incorrect password', 'BAD_PASSWORD');
        }
        Database::q('DELETE FROM login_attempts WHERE username = ? AND ip = ?', array($name, $ip));
    }

    /** Fields of the signed-in user that the browser may see. */
    public static function publicUser($u)
    {
        if (!$u) return null;
        return array('id' => $u->id, 'name' => $u->name, 'username' => $u->username, 'role' => $u->role, 'email' => $u->email,
            'phone' => $u->phone, 'active' => $u->active, 'mustChangePassword' => $u->mustChangePassword);
    }

    public static function permissionGroups()
    {
        return array(
            array('Dashboard', array('dashboard.view')),
            array('Customers', array('leads.view', 'leads.create', 'leads.edit', 'leads.delete', 'leads.import', 'leads.export')),
            array('Companies', array('companies.view', 'companies.create', 'companies.edit', 'companies.delete', 'companies.merge')),
            array('Enquiries', array('enquiries.view', 'enquiries.create', 'enquiries.edit', 'enquiries.delete')),
            array('Calls', array('calls.view', 'calls.create', 'calls.edit', 'calls.delete')),
            array('Quotations', array('quotations.view', 'quotations.create', 'quotations.edit', 'quotations.send', 'quotations.approve', 'quotations.delete')),
            array('Orders', array('orders.view', 'orders.create', 'orders.edit', 'orders.status', 'orders.cancel')),
            array('Production', array('production.view', 'production.edit', 'production.qc')),
            array('Dispatch', array('dispatch.view', 'dispatch.create', 'dispatch.edit', 'dispatch.override')),
            array('Reports', array('reports.view', 'reports.export')),
            array('Catalogue', array('products.view', 'products.edit')),
            array('Admin', array('settings.view', 'settings.edit', 'settings.users', 'settings.backup', 'activity.view', 'records.all')),
        );
    }
}
