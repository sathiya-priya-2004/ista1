<?php
/**
 * Administration endpoints (all need settings.backup, i.e. admin):
 *   GET  ?action=export                 -> backup JSON (same format the old browser app produced; file bytes are fetched separately)
 *   POST {action:'import', mode:'replace'|'merge', backup:{...}}   -> import report
 *   POST {action:'wipe', keepMasters:bool}                          -> clear transaction data (or everything)
 *   GET  ?action=stats                  -> row counts, database size, files
 */
require_once __DIR__ . '/../includes/bootstrap.php';

api_run(function () {
    Auth::requirePerm(array('settings.backup'));
    if ($_SERVER['REQUEST_METHOD'] === 'GET') {
        $action = isset($_GET['action']) ? $_GET['action'] : '';
        if ($action === 'export') return Importer::export(true);
        if ($action === 'stats') {
            $counts = array();
            foreach (Schema::order() as $c) $counts[$c] = (int)Database::q('SELECT COUNT(*) FROM `' . Schema::all()[$c]['table'] . '`')->fetchColumn();
            $size = Database::q('SELECT COALESCE(SUM(data_length + index_length), 0) FROM information_schema.tables WHERE table_schema = DATABASE()')->fetchColumn();
            $f = Database::q('SELECT COUNT(*) c, COALESCE(SUM(size),0) b FROM files')->fetch();
            return array('data' => array('counts' => $counts, 'records' => array_sum($counts), 'dbBytes' => (int)$size, 'files' => (int)$f['c'], 'fileBytes' => (int)$f['b']));
        }
        throw new ApiError(400, 'Unknown action');
    }
    $b = api_body(64 * 1024 * 1024);
    $action = isset($b->action) ? $b->action : '';
    $me = Auth::user();
    if ($action === 'import') {
        $mode = isset($b->mode) && $b->mode === 'merge' ? 'merge' : 'replace';
        $report = Importer::import(isset($b->backup) ? $b->backup : null, $mode);
        if ($mode === 'replace') {
            // the restore replaced every user row; the signed-in admin only stays signed in if their account is in the backup
            $report['signedOut'] = Auth::user() === null || !Repository::get('users', $me->id);
        }
        return array('data' => $report);
    }
    if ($action === 'wipe') {
        $keep = !empty($b->keepMasters);
        Importer::wipe($keep);
        if (!$keep) PasswordVault::clear();
        return array('data' => true);
    }
    throw new ApiError(400, 'Unknown action');
});
