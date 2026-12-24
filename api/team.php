<?php
/**
 * Admin-only, read-only call statistics for the Team Calling page.
 *
 *   GET ?action=overview&date=YYYY-MM-DD            -> {data:{employees:[...], other, hourCalls, prevHourCalls, ranges, token, serverNow}}
 *   GET ?action=ping                                -> {data:{token, serverNow}}       cheap: the newest call's sequence number
 *   GET ?action=employee&user=<id>&date=YYYY-MM-DD  -> {data:{employee, calls:[...], ranges, token, serverNow}}
 *
 * Every request re-checks that the signed-in user is (still) an active user with the built-in Admin role. Editable role
 * permissions are deliberately not used for this check. No action writes anything.
 */
require_once __DIR__ . '/../includes/bootstrap.php';
require_once __DIR__ . '/../includes/TeamStats.php';

api_run(function () {
    $user = Auth::requireUser();   // 401 if signed out or deactivated (the user row is re-read on every request)
    if ($user->role !== 'admin') throw new ApiError(403, 'Only an admin can view team calling performance.', 'FORBIDDEN');
    if ($_SERVER['REQUEST_METHOD'] !== 'GET') throw new ApiError(405, 'Read-only endpoint.');
    $action = isset($_GET['action']) ? (string)$_GET['action'] : '';
    $now = time();   // the real clock only: nothing in the request can change it
    $date = isset($_GET['date']) && is_string($_GET['date']) && $_GET['date'] !== '' ? $_GET['date'] : date('Y-m-d', $now);
    if ($action === 'ping') return array('data' => array('token' => TeamStats::token(), 'hourKey' => TeamStats::ranges(date('Y-m-d', $now), $now)['hourKey'], 'serverNow' => gmdate('Y-m-d\TH:i:s\Z', $now)));
    if ($action === 'overview') return array('data' => TeamStats::overview($date, $now));
    if ($action === 'employee') return array('data' => TeamStats::employeeCalls(isset($_GET['user']) ? $_GET['user'] : null, $date, $now));
    throw new ApiError(400, 'Unknown action');
});
