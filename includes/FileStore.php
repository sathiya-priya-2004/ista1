<?php
/**
 * Attachments: metadata rows in the `files` table, bytes on disk under FILES_DIR (default storage/uploads,
 * which is outside any served folder's reach thanks to .htaccess and is only ever streamed through api/files.php
 * after an authentication check). File type is decided from the bytes, never from the name or client MIME.
 */
class FileStore
{
    public static $TYPES = array(
        'image' => array('mimes' => array('image/jpeg', 'image/png', 'image/webp', 'image/gif'), 'max' => 10485760, 'label' => 'JPG, PNG, WEBP or GIF up to 10 MB'),
        'photo' => array('mimes' => array('image/jpeg', 'image/png', 'image/webp'), 'max' => 10485760, 'label' => 'JPG, PNG or WEBP up to 10 MB'),
        'doc'   => array('mimes' => array('image/jpeg', 'image/png', 'image/webp', 'application/pdf'), 'max' => 15728640, 'label' => 'PDF, JPG, PNG or WEBP up to 15 MB'),
        'any'   => array('mimes' => array('image/jpeg', 'image/png', 'image/webp', 'image/gif', 'application/pdf'), 'max' => 15728640, 'label' => 'PDF or image up to 15 MB'),
    );
    const MAX_ANY = 15728640;

    public static function dir()
    {
        $d = Env::get('FILES_DIR', dirname(__DIR__) . '/storage/uploads');
        return rtrim(str_replace('\\', '/', $d), '/');
    }

    public static function sniff($path)
    {
        $h = file_get_contents($path, false, null, 0, 16);
        if ($h === false || strlen($h) < 4) return null;
        if (strncmp($h, "\xFF\xD8\xFF", 3) === 0) return 'image/jpeg';
        if (strncmp($h, "\x89PNG", 4) === 0) return 'image/png';
        if (strncmp($h, 'GIF8', 4) === 0) return 'image/gif';
        if (strncmp($h, 'RIFF', 4) === 0 && substr($h, 8, 4) === 'WEBP') return 'image/webp';
        if (strncmp($h, '%PDF', 4) === 0) return 'application/pdf';
        return null;
    }

    public static function safeName($n)
    {
        $n = preg_replace('/[^\w.\- ]+/u', '_', (string)$n);
        $n = mb_substr($n, 0, 120, 'UTF-8');
        return $n === '' ? 'file' : $n;
    }

    private static function checkRef($v, $what)
    {
        if (!is_string($v) || !preg_match('/^[A-Za-z0-9_.:-]{1,64}$/', $v)) throw new ApiError(400, 'Invalid ' . $what);
        return $v;
    }

    public static function meta($row)
    {
        return array(
            'id' => $row['id'], 'name' => $row['name'], 'type' => $row['mime'], 'size' => (int)$row['size'], 'caption' => $row['caption'],
            'ownerType' => $row['owner_type'], 'ownerId' => $row['owner_id'], 'ownerKey' => $row['owner_type'] . ':' . $row['owner_id'],
            'parentType' => $row['parent_type'], 'parentId' => $row['parent_id'],
            'parentKey' => $row['parent_type'] ? $row['parent_type'] . ':' . $row['parent_id'] : null,
            'createdAt' => Repository::dbToIso($row['created_at']), 'uploadedBy' => $row['uploaded_by'],
        );
    }

    public static function find($id)
    {
        self::checkRef($id, 'file id');
        return Database::q('SELECT * FROM files WHERE id = ?', array($id))->fetch();
    }

    public static function path($row)
    {
        return self::dir() . '/' . $row['storage_path'];
    }

    /**
     * Store an uploaded temp file. $o: ownerType, ownerId, parentType?, parentId?, caption?, accept, name, uploadedBy, id? (restore only), createdAt? (restore only)
     */
    public static function add($tmpPath, $o)
    {
        $accept = isset($o['accept']) && isset(self::$TYPES[$o['accept']]) ? $o['accept'] : 'any';
        $t = self::$TYPES[$accept];
        $size = filesize($tmpPath);
        if ($size === 0 || $size === false) throw new ApiError(422, 'Empty file.');
        if ($size > $t['max']) throw new ApiError(413, 'File too large. ' . $t['label'] . '.');
        $mime = self::sniff($tmpPath);
        if (!$mime || !in_array($mime, $t['mimes'], true)) throw new ApiError(422, 'Not an allowed file type. ' . $t['label'] . '.');

        $ownerType = self::checkRef($o['ownerType'], 'owner type');
        $ownerId = self::checkRef($o['ownerId'], 'owner id');
        $parentType = !empty($o['parentType']) ? self::checkRef($o['parentType'], 'parent type') : null;
        $parentId = $parentType ? self::checkRef(isset($o['parentId']) ? $o['parentId'] : '', 'parent id') : null;
        $id = !empty($o['id']) ? self::checkRef($o['id'], 'file id') : Repository::newId('file');
        $caption = mb_substr((string)(isset($o['caption']) ? $o['caption'] : ''), 0, 500, 'UTF-8');
        $created = !empty($o['createdAt']) ? Repository::isoToDb($o['createdAt']) : Repository::now();

        $rel = gmdate('Y') . '/' . bin2hex(random_bytes(16));
        $abs = self::dir() . '/' . $rel;
        if (!is_dir(dirname($abs)) && !@mkdir(dirname($abs), 0750, true) && !is_dir(dirname($abs))) {
            error_log('ISTA: cannot create upload directory');
            throw new ApiError(500, 'File storage is not writable.');
        }
        $moved = is_uploaded_file($tmpPath) ? move_uploaded_file($tmpPath, $abs) : copy($tmpPath, $abs);
        if (!$moved) throw new ApiError(500, 'Could not store the file.');
        @chmod($abs, 0640);

        try {
            Database::q('INSERT INTO files (id, owner_type, owner_id, parent_type, parent_id, name, mime, size, caption, uploaded_by, sha256, storage_path, created_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)',
                array($id, $ownerType, $ownerId, $parentType, $parentId, self::safeName(isset($o['name']) ? $o['name'] : 'file'), $mime, $size, $caption,
                    mb_substr((string)(isset($o['uploadedBy']) ? $o['uploadedBy'] : ''), 0, 150, 'UTF-8'), hash_file('sha256', $abs), $rel, $created));
        } catch (PDOException $e) {
            @unlink($abs);
            $t2 = Repository::translate($e);
            throw $t2 ? $t2 : $e;
        }
        return self::meta(self::find($id));
    }

    public static function remove($id)
    {
        $row = self::find($id);
        if (!$row) return false;
        Database::q('DELETE FROM files WHERE id = ?', array($id));
        @unlink(self::path($row));
        return true;
    }

    public static function clearAll()
    {
        $rows = Database::q('SELECT storage_path FROM files')->fetchAll();
        Database::q('DELETE FROM files');
        foreach ($rows as $r) @unlink(self::dir() . '/' . $r['storage_path']);
    }
}
