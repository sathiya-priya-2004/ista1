<?php
/* ISTA — PHP view helpers (subset of includes/functions.php) */

function e($s) { return htmlspecialchars((string)$s, ENT_QUOTES, 'UTF-8'); }

/** Base path of the app, e.g. '' or '/ista'. Works in sub-folders. */
function base_path() {
    static $b = null;
    if ($b === null) {
        $script = str_replace('\\', '/', isset($_SERVER['SCRIPT_NAME']) ? $_SERVER['SCRIPT_NAME'] : '/');
        $b = rtrim(str_replace('\\', '/', dirname($script)), '/');
        if ($b === '.' ) $b = '';
    }
    return $b;
}
function base_url($path = '') { return base_path() . '/' . ltrim($path, '/'); }

/** Cache-busted asset URL (filemtime), same idea as asset_url(). */
function asset_url($path) {
    $file = dirname(__DIR__) . '/' . ltrim($path, '/');
    $v = is_file($file) ? filemtime($file) : APP_VERSION;
    return base_url($path) . '?v=' . $v;
}

/**
 * Navigation map. perm = permission key checked client-side (auth.js).
 * Grouped like ISTA's topbar, with dropdowns because ISTA has more modules.
 */
function nav_items() {
    $items = array(
        array('key' => 'overview',  'label' => 'Overview',   'href' => 'index.php',     'perm' => 'dashboard.view', 'ico' => '📊'),
        array('key' => 'sales', 'label' => 'Sales', 'ico' => '💼', 'children' => array(
            array('key' => 'leads',      'label' => 'Customers',              'sub' => 'Capture, import & convert to hotels',        'href' => 'leads.php',      'perm' => 'leads.view',      'ico' => '📥'),
            array('key' => 'companies',  'label' => 'Hotels',             'sub' => 'Hotels, contacts & addresses',      'href' => 'companies.php',  'perm' => 'companies.view',  'ico' => '🏢'),
            array('key' => 'enquiries',  'label' => 'Enquiries',          'sub' => 'Product lines, specs & photos',    'href' => 'enquiries.php',  'perm' => 'enquiries.view',  'ico' => '📝'),
            array('key' => 'quotations', 'label' => 'Quotations',         'sub' => 'Builder, revisions & approval',    'href' => 'quotations.php', 'perm' => 'quotations.view', 'ico' => '🧾'),
        )),
        array('key' => 'orders', 'label' => 'Orders', 'href' => 'orders.php', 'perm' => 'orders.view', 'ico' => '📦'),
        // Batch → Production → Packing. Dispatch is no longer part of the workflow; its old records stay readable at dispatch.php (linked from Orders).
        array('key' => 'production', 'label' => 'Production', 'href' => 'production.php', 'perm' => 'production.view', 'ico' => '🏭', 'alias' => array('packing')),
        array('key' => 'reports', 'label' => 'Reports', 'href' => 'reports.php', 'perm' => 'reports.view', 'ico' => '📈'),
    );
    // Team Calling is for the built-in Admin role only (the page and its API re-check this on the server)
    $u = class_exists('Auth') ? Auth::user() : null;
    if ($u && $u->role === 'admin') {
        foreach ($items as $i => $it) if ($it['key'] === 'sales') $items[$i]['children'][] = array('key' => 'team', 'label' => 'Team Calling', 'sub' => 'Calls by employee, hour and day', 'href' => 'team.php', 'perm' => 'dashboard.view', 'ico' => '📞');
    }
    return $items;
}

function settings_items() {
    return array(
        array('key' => 'products', 'label' => 'Product Catalogue', 'href' => 'products.php',               'perm' => 'products.view',  'ico' => '🧵'),
        array('key' => 'specs',    'label' => 'Specification Fields', 'href' => 'products.php?tab=fields', 'perm' => 'products.view',  'ico' => '🧩'),
        array('key' => 'users',    'label' => 'Users & Roles',     'href' => 'settings.php?tab=users',     'perm' => 'settings.users', 'ico' => '👥'),
        array('key' => 'settings', 'label' => 'Settings',          'href' => 'settings.php',               'perm' => 'settings.view',  'ico' => '⚙️'),
        array('key' => 'backup',   'label' => 'Backup & Restore',  'href' => 'settings.php?tab=backup',    'perm' => 'settings.backup','ico' => '💾'),
        array('key' => 'activity', 'label' => 'Activity Log',      'href' => 'activity.php',               'perm' => 'activity.view',  'ico' => '🕘'),
        array('key' => 'me',       'label' => 'My account / password', 'href' => 'settings.php?tab=me',    'perm' => 'dashboard.view', 'ico' => '🔑'),
    );
}
