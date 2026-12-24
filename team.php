<?php
require_once __DIR__ . '/includes/bootstrap.php';
// Admin only, checked on the server against the real Admin role (not an editable permission). Signed-out visitors fall through to the login redirect in header.php.
$tcUser = Auth::user();
if ($tcUser && $tcUser->role !== 'admin') {
    http_response_code(403);
    echo '<!DOCTYPE html><html lang="en"><head><meta charset="UTF-8"><meta name="viewport" content="width=device-width, initial-scale=1.0"><title>Not allowed</title></head>'
       . '<body style="font-family:system-ui,sans-serif;max-width:480px;margin:15vh auto;padding:0 20px;color:#1f2937"><h1 style="font-size:20px">Only an admin can open this page</h1><p><a href="index.php">Back to the overview</a></p></body></html>';
    exit;
}
$current = 'team'; $pageTitle = 'Team Calling'; $pageSub = 'Calls logged by each employee — manually logged, not phone-system records';
$perm = 'dashboard.view'; $crumbs = array('Sales' => '', 'Team Calling' => null);
require __DIR__ . '/includes/header.php';
?>
<div id="teamRoot"></div>
<?php $pageScript = 'team'; require __DIR__ . '/includes/footer.php'; ?>
