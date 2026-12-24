<?php
/**
 * Role management (admins only) — roles live in the `roles` table (database/migrations/004_roles.sql); users.role holds the role id.
 *   POST {action:'save',   key?, label, desc?, perms:[...], active?}  -> {data:role}   creates a role (no key) or changes any role (rename, description, permissions, on/off)
 *   POST {action:'remove', key}                                       -> {data:true}   a role that no user has; the Admin role can never be removed
 * The Admin role keeps full access (its permissions cannot be edited) and always stays active. Every permission is checked on each request from this table
 * (includes/Auth.php). Who sees which customers is NOT decided here — that is the Account Owner (includes/Visibility.php).
 */
require_once __DIR__ . '/../includes/bootstrap.php';

function all_permission_keys()
{
    $k = array();
    foreach (Auth::permissionGroups() as $g) foreach ($g[1] as $p) $k[$p] = true;
    return $k;
}

api_run(function () {
    Auth::requirePerm(array('settings.users'));
    if ($_SERVER['REQUEST_METHOD'] !== 'POST') throw new ApiError(400, 'Unknown action');
    try { Database::q('SELECT 1 FROM roles LIMIT 1'); }
    catch (Exception $e) { throw new ApiError(503, 'Roles are not set up yet. Run  php bin/migrate.php  once, then try again.', 'ROLES_MIGRATION'); }
    $b = api_body();
    $action = isset($b->action) ? $b->action : '';

    if ($action === 'save') {
        $key = isset($b->key) && is_string($b->key) ? $b->key : '';
        $cur = null;
        if ($key !== '') {
            $cur = Database::q('SELECT * FROM roles WHERE id = ?', array($key))->fetch();
            if (!$cur) throw new ApiError(404, 'Role not found.', 'NOT_FOUND');
        }
        $label = trim(preg_replace('/\s+/', ' ', (string)(isset($b->label) ? $b->label : '')));
        if ($label === '' || mb_strlen($label, 'UTF-8') > 40) throw new ApiError(422, 'Enter a role name (up to 40 characters).', 'BAD_ROLE');
        if (Rules::hasEmoji($label)) throw new ApiError(422, 'The role name cannot contain emojis.', 'BAD_ROLE');
        $desc = trim((string)(isset($b->desc) ? $b->desc : ''));
        if (mb_strlen($desc, 'UTF-8') > 120) throw new ApiError(422, 'The description is too long (up to 120 characters).', 'BAD_ROLE');
        $dup = Database::q('SELECT id FROM roles WHERE LOWER(name) = LOWER(?) AND id <> ?', array($label, $key))->fetch();
        if ($dup) throw new ApiError(409, 'A role with this name already exists.', 'ROLE_EXISTS');

        $isAdmin = $key === 'admin';
        $active = isset($b->active) ? ($b->active ? 1 : 0) : ($cur ? (int)$cur['active'] : 1);
        if ($isAdmin) $active = 1;
        if ($isAdmin) {
            $permsJson = $cur['permissions'];   // Admin always has full access
        } else {
            $valid = all_permission_keys();
            $perms = array();
            foreach ((isset($b->perms) && is_array($b->perms) ? $b->perms : array()) as $p) {
                if (!is_string($p) || !isset($valid[$p])) throw new ApiError(422, 'Unknown permission: ' . (is_string($p) ? $p : '?'), 'BAD_ROLE');
                $perms[$p] = true;
            }
            $perms['dashboard.view'] = true;   // every role can at least open the dashboard
            $permsJson = json_encode(array_keys($perms));
        }
        if ($cur) {
            Database::q('UPDATE roles SET name = ?, description = ?, permissions = ?, active = ? WHERE id = ?', array($label, $desc, $permsJson, $active, $key));
        } else {
            $key = 'r_' . substr(preg_replace('/[^a-z0-9]+/', '', strtolower($label)), 0, 12) . substr(md5(uniqid('', true)), 0, 5);
            Database::q('INSERT INTO roles (id, name, description, color, permissions, active, is_builtin) VALUES (?, ?, ?, ?, ?, ?, 0)', array($key, $label, $desc, 'navy', $permsJson, $active));
        }
        Auth::resetRoles();
        return array('data' => array('key' => $key, 'label' => $label));
    }
    if ($action === 'remove') {
        $key = isset($b->key) && is_string($b->key) ? $b->key : '';
        if ($key === 'admin') throw new ApiError(403, 'The Admin role cannot be removed.', 'ROLE_BUILTIN');
        if (!Database::q('SELECT id FROM roles WHERE id = ?', array($key))->fetch()) throw new ApiError(404, 'Role not found.', 'NOT_FOUND');
        $n = (int)Database::q('SELECT COUNT(*) FROM users WHERE role = ?', array($key))->fetchColumn();
        if ($n) throw new ApiError(409, $n . ' user' . ($n === 1 ? ' has' : 's have') . ' this role. Reassign them to another role first, then delete it.', 'ROLE_IN_USE');
        Database::q('DELETE FROM roles WHERE id = ?', array($key));
        Auth::resetRoles();
        return array('data' => true);
    }
    throw new ApiError(400, 'Unknown action');
});
