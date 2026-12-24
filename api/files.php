<?php
/**
 * Attachment API (replaces the browser IndexedDB store).
 *   GET  ?action=list&ownerType=&ownerId=            -> {data:[meta]}
 *   GET  ?action=by_parent&parentType=&parentId=     -> {data:[meta]}
 *   GET  ?action=all                                 -> {data:[meta]}
 *   GET  ?action=stats                               -> {data:{count,bytes}}
 *   GET  ?action=view&id=      stream inline         GET ?action=download&id=   stream as attachment
 *   POST multipart: action=add, file, ownerType, ownerId, [parentType, parentId, caption, accept]
 *        (admin restore may also send id, createdAt, uploadedBy to keep the original values)
 *   POST json {action:'update', id, patch:{caption?, ownerId?, parentType?, parentId?}}
 *   POST json {action:'remove', id}                  POST json {action:'clear_all'}   (settings.backup)
 */
require_once __DIR__ . '/../includes/bootstrap.php';

function file_write_perms()
{
    return array('enquiries.create', 'enquiries.edit', 'orders.create', 'orders.edit', 'production.edit', 'production.qc',
        'dispatch.create', 'dispatch.edit', 'products.edit', 'quotations.edit', 'quotations.approve', 'settings.edit');
}

$act = isset($_GET['action']) ? $_GET['action'] : '';

// Streaming responses are not JSON, so they are handled before api_run().
if ($_SERVER['REQUEST_METHOD'] === 'GET' && ($act === 'view' || $act === 'download' || $act === 'zip')) {
    try {
        Auth::requireUser();
        if ($act === 'zip') {   // all files of one owner (e.g. the reference images of an enquiry product), original bytes, as one ZIP
            $zrows = Database::q('SELECT * FROM files WHERE owner_type = ? AND owner_id = ? ORDER BY created_at, seq', array(isset($_GET['ownerType']) ? $_GET['ownerType'] : '', isset($_GET['ownerId']) ? $_GET['ownerId'] : ''))->fetchAll();
            $zrows = array_values(array_filter($zrows, function ($zr) { return Visibility::fileVisible($zr); }));
            if (!$zrows) throw new ApiError(404, 'There are no files to download.');
            if (!class_exists('ZipArchive')) throw new ApiError(501, 'ZIP downloads are not available on this server.');
            $tmp = tempnam(sys_get_temp_dir(), 'istazip');
            $zip = new ZipArchive();
            if ($zip->open($tmp, ZipArchive::OVERWRITE) !== true) throw new ApiError(503, 'Could not build the ZIP.');
            $used = array();
            foreach ($zrows as $zr) {
                $zp = FileStore::path($zr);
                if (!is_file($zp)) continue;
                $n = str_replace(array('\\', '/', ':', '*', '?', '"', '<', '>', '|', "\r", "\n"), '_', (string)$zr['name']);
                if ($n === '') $n = 'file';
                $base = $n; $i = 1;
                while (isset($used[strtolower($n)])) {   // two files with the same name keep both
                    $dot = strrpos($base, '.');
                    $i++;
                    $n = $dot === false ? $base . '-' . $i : substr($base, 0, $dot) . '-' . $i . substr($base, $dot);
                }
                $used[strtolower($n)] = 1;
                $zip->addFile($zp, $n);
            }
            if (!$used) { $zip->close(); @unlink($tmp); throw new ApiError(404, 'The files are no longer on the server.'); }
            $zip->close();
            header('Content-Type: application/zip');
            header('Content-Length: ' . filesize($tmp));
            header('X-Content-Type-Options: nosniff');
            header('Cache-Control: private, no-store');
            $zn = isset($_GET['name']) ? trim(preg_replace('/[^A-Za-z0-9._-]+/', '-', (string)$_GET['name']), '-.') : '';
            if ($zn === '') $zn = 'files';
            header('Content-Disposition: attachment; filename="' . $zn . '.zip"');
            readfile($tmp);
            @unlink($tmp);
            exit;
        }
        $row = FileStore::find(isset($_GET['id']) ? $_GET['id'] : '');
        $path = $row ? FileStore::path($row) : null;
        if (!$row || !is_file($path) || !Visibility::fileVisible($row)) throw new ApiError(404, 'File not found');
        header('Content-Type: ' . $row['mime']);
        header('Content-Length: ' . filesize($path));
        header('X-Content-Type-Options: nosniff');
        header('Cache-Control: private, max-age=3600');
        $name = str_replace(array('"', "\r", "\n", '\\'), '_', $row['name']);
        header('Content-Disposition: ' . ($act === 'download' ? 'attachment' : 'inline') . '; filename="' . $name . '"; filename*=UTF-8\'\'' . rawurlencode($row['name']));
        readfile($path);
    } catch (ApiError $e) {
        http_response_code($e->status);
        header('Content-Type: text/plain; charset=utf-8');
        echo $e->getMessage();
    } catch (Exception $e) {
        http_response_code(503);
        header('Content-Type: text/plain; charset=utf-8');
        echo 'Unavailable';
    }
    exit;
}

api_run(function () use ($act) {
    $user = Auth::requireUser();

    if ($_SERVER['REQUEST_METHOD'] === 'GET') {
        $rows = null;
        if ($act === 'list') $rows = Database::q('SELECT * FROM files WHERE owner_type = ? AND owner_id = ? ORDER BY created_at, seq', array(isset($_GET['ownerType']) ? $_GET['ownerType'] : '', isset($_GET['ownerId']) ? $_GET['ownerId'] : ''))->fetchAll();
        elseif ($act === 'by_parent') $rows = Database::q('SELECT * FROM files WHERE parent_type = ? AND parent_id = ? ORDER BY created_at, seq', array(isset($_GET['parentType']) ? $_GET['parentType'] : '', isset($_GET['parentId']) ? $_GET['parentId'] : ''))->fetchAll();
        elseif ($act === 'all') $rows = Database::q('SELECT * FROM files ORDER BY seq')->fetchAll();
        elseif ($act === 'stats') {
            $r = Database::q('SELECT COUNT(*) c, COALESCE(SUM(size),0) b FROM files')->fetch();
            return array('data' => array('count' => (int)$r['c'], 'bytes' => (int)$r['b']));
        } else throw new ApiError(400, 'Unknown action');
        $out = array();
        foreach ($rows as $r) if (Visibility::fileVisible($r)) $out[] = FileStore::meta($r);
        return array('data' => $out);
    }

    // multipart upload
    if (isset($_POST['action']) && $_POST['action'] === 'add') {
        Auth::requirePerm(file_write_perms());
        if (empty($_FILES['file']) || !is_uploaded_file($_FILES['file']['tmp_name'])) {
            $err = isset($_FILES['file']) ? (int)$_FILES['file']['error'] : -1;
            if ($err === UPLOAD_ERR_INI_SIZE || $err === UPLOAD_ERR_FORM_SIZE) throw new ApiError(413, 'File too large for this server (check upload_max_filesize / post_max_size).');
            throw new ApiError(400, 'No file received.');
        }
        if (!Visibility::fileVisibleFor(isset($_POST['ownerType']) ? $_POST['ownerType'] : '', isset($_POST['ownerId']) ? $_POST['ownerId'] : '', isset($_POST['parentType']) ? $_POST['parentType'] : '', isset($_POST['parentId']) ? $_POST['parentId'] : '')) throw new ApiError(403, 'This record belongs to another account owner.', 'NOT_YOUR_CUSTOMER');
        $o = array(
            'ownerType' => isset($_POST['ownerType']) ? $_POST['ownerType'] : '', 'ownerId' => isset($_POST['ownerId']) ? $_POST['ownerId'] : '',
            'parentType' => isset($_POST['parentType']) ? $_POST['parentType'] : '', 'parentId' => isset($_POST['parentId']) ? $_POST['parentId'] : '',
            'caption' => isset($_POST['caption']) ? $_POST['caption'] : '', 'accept' => isset($_POST['accept']) ? $_POST['accept'] : 'any',
            'name' => $_FILES['file']['name'], 'uploadedBy' => $user->name,
        );
        if (!empty($_POST['restore'])) {              // keep original id / date / uploader when restoring a backup
            Auth::requirePerm(array('settings.backup'));
            foreach (array('id', 'createdAt', 'uploadedBy') as $k) if (!empty($_POST[$k])) $o[$k] = $_POST[$k];
        }
        return array('data' => FileStore::add($_FILES['file']['tmp_name'], $o));
    }

    $b = api_body();
    $action = isset($b->action) ? $b->action : '';
    if ($action === 'update') {
        Auth::requirePerm(file_write_perms());
        $row = FileStore::find(isset($b->id) ? $b->id : '');
        if (!$row) throw new ApiError(404, 'File not found');
        if (!Visibility::fileVisible($row)) throw new ApiError(403, 'This record belongs to another account owner.', 'NOT_YOUR_CUSTOMER');
        $p = isset($b->patch) && is_object($b->patch) ? $b->patch : new stdClass();
        $set = array(); $vals = array();
        if (isset($p->caption)) { $set[] = 'caption = ?'; $vals[] = mb_substr((string)$p->caption, 0, 500, 'UTF-8'); }
        foreach (array('ownerId' => 'owner_id', 'parentType' => 'parent_type', 'parentId' => 'parent_id') as $k => $col) {
            if (!property_exists($p, $k)) continue;
            $v = $p->$k;
            if ($v !== null && (!is_string($v) || !preg_match('/^[A-Za-z0-9_.:-]{1,64}$/', $v))) throw new ApiError(400, "Invalid $k");
            $set[] = "$col = ?"; $vals[] = $v;
        }
        if ($set) { $vals[] = $row['id']; Database::q('UPDATE files SET ' . implode(', ', $set) . ' WHERE id = ?', $vals); }
        return array('data' => FileStore::meta(FileStore::find($row['id'])));
    }
    if ($action === 'remove') {
        Auth::requirePerm(file_write_perms());
        $rmRow = FileStore::find(isset($b->id) ? $b->id : ''); if ($rmRow && !Visibility::fileVisible($rmRow)) throw new ApiError(403, 'This record belongs to another account owner.', 'NOT_YOUR_CUSTOMER');
        FileStore::remove(isset($b->id) ? $b->id : '');
        return array('data' => true);
    }
    if ($action === 'clear_all') {
        Auth::requirePerm(array('settings.backup'));
        FileStore::clearAll();
        return array('data' => true);
    }
    throw new ApiError(400, 'Unknown action');
});
