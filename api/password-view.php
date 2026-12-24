<?php
/**
 * View a saved password. Built-in Admin role only (editable role permissions are deliberately not used).
 *   POST {action:'status', userId?}                 -> {enabled, available}
 *   POST {action:'reveal', userId}                  -> {password}     built-in admin only; logged
 * POST only, so the CSRF token is required and nothing sensitive appears in a URL. One user per request.
 */
require_once __DIR__ . '/../includes/bootstrap.php';

api_run(function () {
    $me = Auth::requireUser();
    if ($me->role !== 'admin') throw new ApiError(403, 'Only an admin can view saved passwords.', 'FORBIDDEN');
    if ($_SERVER['REQUEST_METHOD'] !== 'POST') throw new ApiError(405, 'Use POST.');
    $b = api_body(8192);
    $action = isset($b->action) ? $b->action : '';
    $userId = isset($b->userId) && is_string($b->userId) && preg_match('/^[A-Za-z0-9_\-]{1,64}$/', $b->userId) ? $b->userId : null;

    if ($action === 'status') {
        $on = PasswordVault::enabled();
        return array('enabled' => $on, 'available' => $on && $userId !== null && PasswordVault::reveal($userId) !== null);
    }
    if ($action === 'reveal') {
        if (!PasswordVault::enabled()) throw new ApiError(409, 'Viewing saved passwords is not switched on.', 'DISABLED');
        $target = $userId !== null ? Repository::get('users', $userId) : null;
        if (!$target) throw new ApiError(404, 'User not found.', 'NOT_FOUND');
        $password = PasswordVault::reveal($target->id);
        if ($password === null) throw new ApiError(404, 'No saved password for this user yet.', 'NOT_AVAILABLE');
        Repository::create('activity', (object)array('at' => gmdate('Y-m-d\TH:i:s') . '.000Z', 'userId' => $me->id, 'userName' => $me->name, 'entity' => 'user', 'entityId' => $target->id,
            'action' => 'password', 'summary' => $me->name . ' viewed the saved password of ' . $target->name));
        return array('password' => $password);
    }
    throw new ApiError(400, 'Unknown action');
});
