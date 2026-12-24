<?php
/**
 * Notification read state for the signed-in user (the notifications themselves are derived from live records in the browser,
 * see initBell() in assets/js/core/shell.js, so the database stays the single source of truth).
 *
 *   GET  ?action=reads                          -> {data:[notif_key, ...]}   keys this user has read
 *   POST {action:'read',   keys:[key,...]}      -> {data:n}                  mark as read
 *   POST {action:'unread', keys:[key,...]}      -> {data:n}                  mark as unread again
 */
require_once __DIR__ . '/../includes/bootstrap.php';

function notif_keys($b)
{
    $keys = isset($b->keys) && is_array($b->keys) ? $b->keys : array();
    $out = array();
    foreach (array_slice($keys, 0, 500) as $k) {
        if (is_string($k) && preg_match('/^[A-Za-z0-9_.:\-T]{1,190}$/', $k)) $out[$k] = true;
    }
    return array_keys($out);
}

api_run(function () {
    $user = Auth::requireUser();
    if ($_SERVER['REQUEST_METHOD'] === 'GET') {
        $keys = array();
        foreach (Database::q('SELECT notif_key FROM notification_reads WHERE user_id = ?', array($user->id))->fetchAll() as $r) $keys[] = $r['notif_key'];
        return array('data' => $keys);
    }
    $b = api_body();
    $action = isset($b->action) ? $b->action : '';
    $keys = notif_keys($b);
    if ($action === 'read') {
        $now = Repository::now();
        foreach ($keys as $k) Database::q('INSERT INTO notification_reads (user_id, notif_key, read_at) VALUES (?, ?, ?) ON DUPLICATE KEY UPDATE read_at = VALUES(read_at)', array($user->id, $k, $now));
        // old read marks are useless once the notification is gone; keep the table small
        Database::q('DELETE FROM notification_reads WHERE read_at < ?', array(gmdate('Y-m-d H:i:s', time() - 120 * 86400)));
        return array('data' => count($keys));
    }
    if ($action === 'unread') {
        foreach ($keys as $k) Database::q('DELETE FROM notification_reads WHERE user_id = ? AND notif_key = ?', array($user->id, $k));
        return array('data' => count($keys));
    }
    throw new ApiError(400, 'Unknown action');
});
