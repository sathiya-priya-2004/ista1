<?php
/**
 * Authentication endpoints.
 *   GET  ?action=status                          -> {needsSetup, setupAllowed}                (public)
 *   POST {action:'login', username, password}    -> {user, csrf}
 *   POST {action:'logout'}                       -> {csrf}
 *   POST {action:'password', current, next}      -> {ok:true}
 *   POST {action:'setup'}                        -> {user, csrf}   first run only, while the users table is empty
 */
require_once __DIR__ . '/../includes/bootstrap.php';

api_run(function () {
    if ($_SERVER['REQUEST_METHOD'] === 'GET') {
        $needs = Seeder::needed();
        return array('needsSetup' => $needs, 'setupAllowed' => $needs && (APP_ENV !== 'production' || Env::bool('ALLOW_WEB_SETUP', false)));
    }
    $b = api_body();
    $action = isset($b->action) ? $b->action : '';

    if ($action === 'login') {
        $u = Auth::login(isset($b->username) ? $b->username : '', isset($b->password) ? $b->password : '');
        return array('user' => Auth::publicUser($u), 'csrf' => Auth::csrf());
    }
    if ($action === 'logout') {
        return array('csrf' => Auth::logout());
    }
    if ($action === 'password') {
        Auth::changePassword(isset($b->current) ? $b->current : '', isset($b->next) ? $b->next : '');
        $u = Auth::user();
        Repository::create('activity', (object)array('at' => gmdate('Y-m-d\TH:i:s') . '.000Z', 'userId' => $u->id, 'userName' => $u->name, 'entity' => 'user', 'entityId' => $u->id,
            'action' => 'password', 'summary' => $u->name . ' changed their password'));
        return array('ok' => true);
    }
    if ($action === 'setup') {
        if (APP_ENV === 'production' && !Env::bool('ALLOW_WEB_SETUP', false)) throw new ApiError(403, 'Web setup is disabled. Run "php bin/seed.php" on the server.', 'SETUP_DISABLED');
        Seeder::masters();                       // throws 409 if any user already exists
        $row = Database::q("SELECT id FROM users WHERE username = 'admin'")->fetch();
        $csrf = Auth::startFor($row['id']);      // lets the browser load the optional demo data as admin; it signs out right after
        return array('user' => Auth::publicUser(Auth::user()), 'csrf' => $csrf);
    }
    throw new ApiError(400, 'Unknown action');
});
