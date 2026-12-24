<?php
/**
 * Data access for every collection: list / get / create / update / put / remove, plus counters and JSON documents.
 * Every statement is a prepared statement; table and column names come only from Schema (never from the request).
 */
class ApiError extends Exception
{
    public $status;
    public $errorCode;
    public function __construct($status, $message, $errorCode = null)
    {
        parent::__construct($message);
        $this->status = $status;
        $this->errorCode = $errorCode;
    }
}

class Repository
{
    const ID_RE = '/^[A-Za-z0-9_.:-]{1,64}$/';
    const JSON_FLAGS = 320;   // JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES

    /* ── time helpers ─────────────────────────────────────────────── */
    public static function now()
    {
        $d = new DateTime('now', new DateTimeZone('UTC'));
        return $d->format('Y-m-d H:i:s.v');
    }
    public static function isoToDb($v)
    {
        if ($v === null || $v === '') return null;
        if (!is_string($v)) throw new ApiError(422, 'Invalid date/time value');
        try { $d = new DateTime($v); } catch (Exception $e) { throw new ApiError(422, 'Invalid date/time value'); }
        $d->setTimezone(new DateTimeZone('UTC'));
        return $d->format('Y-m-d H:i:s.v');
    }
    public static function dbToIso($v)
    {
        if ($v === null) return null;
        return substr($v, 0, 10) . 'T' . substr($v, 11, 12) . 'Z';
    }

    public static function spec($coll)
    {
        $all = Schema::all();
        if (!is_string($coll) || !isset($all[$coll])) throw new ApiError(404, 'Unknown collection');
        return $all[$coll];
    }

    public static function newId($prefix)
    {
        return $prefix . '_' . base_convert((string)(int)(microtime(true) * 1000), 10, 36) . bin2hex(random_bytes(4));
    }

    /* ── value coercion ───────────────────────────────────────────── */
    private static function toDb($prop, $def, $v)
    {
        $type = $def[1];
        $flags = isset($def[2]) ? $def[2] : array();
        if ($v === null) $out = null;
        elseif ($type === 's' || $type === 'fk') {
            if (is_int($v) || is_float($v)) $v = (string)$v;
            if (!is_string($v)) throw new ApiError(422, "Field '$prop' must be text");
            if ($type === 'fk') {
                $out = ($v === '') ? null : $v;
                if ($out !== null && !preg_match(self::ID_RE, $out)) throw new ApiError(422, "Field '$prop' is not a valid id");
            } else {
                if (isset($flags['max']) && mb_strlen($v, 'UTF-8') > $flags['max']) throw new ApiError(422, "Field '$prop' is too long (max " . $flags['max'] . ' characters)');
                $out = $v;
            }
        } elseif ($type === 'i') {
            if ($v === '') $out = null;
            elseif (is_numeric($v)) $out = (int)round((float)$v);
            else throw new ApiError(422, "Field '$prop' must be a number");
        } elseif ($type === 'd') {
            if ($v === '') $out = null;
            elseif (is_numeric($v)) $out = number_format((float)$v, 3, '.', '');
            else throw new ApiError(422, "Field '$prop' must be a number");
        } elseif ($type === 'b') {
            if ($v === '') $out = null;
            elseif (is_bool($v)) $out = $v ? 1 : 0;
            elseif ($v === 0 || $v === 1 || $v === '0' || $v === '1') $out = (int)$v;
            else throw new ApiError(422, "Field '$prop' must be true or false");
        } elseif ($type === 'date') {
            if ($v === '') $out = null;
            elseif (is_string($v) && preg_match('/^\d{4}-\d{2}-\d{2}$/', $v)) $out = $v;
            else throw new ApiError(422, "Field '$prop' must be a date (YYYY-MM-DD)");
        } elseif ($type === 'dt') {
            $out = self::isoToDb($v);
        } else {
            throw new ApiError(500, 'Bad schema type');
        }
        if (!empty($flags['req']) && ($out === null || $out === '')) throw new ApiError(422, "Field '$prop' is required");
        return $out;
    }

    private static function fromDb($type, $v)
    {
        if ($v === null) return null;
        switch ($type) {
            case 'i': return (int)$v;
            case 'd': return (float)$v;
            case 'b': return (bool)(int)$v;
            case 'dt': return self::dbToIso($v);
            default: return (string)$v;
        }
    }

    /* ── row <-> record ───────────────────────────────────────────── */
    public static function decode($coll, $row, $withHash = false)
    {
        $spec = self::spec($coll);
        $out = new stdClass();
        $out->id = $row['id'];
        $data = json_decode($row['data']);
        if (is_object($data)) foreach ($data as $k => $v) $out->$k = $v;
        foreach ($spec['cols'] as $prop => $def) $out->$prop = self::fromDb($def[1], $row[$def[0]]);
        $out->createdAt = self::dbToIso($row['created_at']);
        $out->updatedAt = self::dbToIso($row['updated_at']);
        // Workflow simplification: records saved under the earlier workflow are presented under the new stage / status names.
        // The stored value is only replaced when the record is next saved, and the original is kept in legacyStage / legacyStatus.
        if ($coll === 'batches' && isset($out->stage) && isset(Rules::LEGACY_STAGES[$out->stage])) {
            if (!isset($out->legacyStage)) $out->legacyStage = $out->stage;
            $out->stage = Rules::LEGACY_STAGES[$out->stage];
        }
        if ($coll === 'orders' && isset($out->status) && isset(Rules::LEGACY_ORDER_STATUS[$out->status])) {
            if (!isset($out->legacyStatus)) $out->legacyStatus = $out->status;
            $out->status = Rules::LEGACY_ORDER_STATUS[$out->status];
        }
        if ($coll === 'users' && $withHash) $out->passHash = $row['password_hash'];
        return $out;
    }

    /** An enquiry belongs to a company or to a lead. Older data / clients that do not say which get it derived. */
    public static function deriveCustomerType($rec)
    {
        if (empty($rec->customerType)) {
            if (!empty($rec->companyId)) $rec->customerType = 'company';
            elseif (!empty($rec->leadId)) $rec->customerType = 'lead';
        }
        return $rec;
    }

    /** Split a record into column values and the residual JSON document. */
    private static function encode($coll, $rec)
    {
        $spec = self::spec($coll);
        if ($coll === 'enquiries') self::deriveCustomerType($rec);
        $vars = get_object_vars($rec);
        unset($vars['id'], $vars['createdAt'], $vars['updatedAt'], $vars['passHash'], $vars['password']);
        $cols = array();
        foreach ($spec['cols'] as $prop => $def) {
            $cols[$def[0]] = self::toDb($prop, $def, array_key_exists($prop, $vars) ? $vars[$prop] : null);
            unset($vars[$prop]);
        }
        $rest = new stdClass();
        foreach ($vars as $k => $v) $rest->$k = $v;
        $json = json_encode($rest, self::JSON_FLAGS);
        if ($json === false) throw new ApiError(422, 'Record contains data that cannot be stored');
        if (strlen($json) > 4 * 1024 * 1024) throw new ApiError(413, 'Record is too large');
        return array($cols, $json);
    }

    public static function toObject($v)
    {
        if (!is_object($v)) throw new ApiError(400, 'A JSON object is required');
        return $v;
    }

    private static function checkId($id)
    {
        if (!is_string($id) || !preg_match(self::ID_RE, $id)) throw new ApiError(400, 'Invalid id');
        return $id;
    }

    /* ── errors ───────────────────────────────────────────────────── */
    public static function translate(PDOException $e)
    {
        $driver = isset($e->errorInfo[1]) ? (int)$e->errorInfo[1] : 0;
        $msg = isset($e->errorInfo[2]) ? $e->errorInfo[2] : '';
        if ($driver === 1062) {
            $what = 'value';
            if (preg_match("/for key '(?:[^'.]+\.)?([^']+)'/", $msg, $m)) $what = preg_replace(array('/^uq_[a-z_]+?_(no|code|username)$/', '/^uq_/'), array('$1', ''), $m[1]);
            if ($what === 'PRIMARY') return new ApiError(409, 'A record with this id already exists', 'DUPLICATE');
            return new ApiError(409, 'A record with the same ' . $what . ' already exists', 'DUPLICATE');
        }
        if ($driver === 1451) return new ApiError(409, 'This record is still referenced by other records and cannot be removed.', 'IN_USE');
        if ($driver === 1452) return new ApiError(409, 'A linked record does not exist (it may have been deleted).', 'BAD_REFERENCE');
        if (in_array($driver, array(1406, 1264, 1265, 1292), true)) return new ApiError(422, 'A value is too long or not valid for its field.');
        if ($driver === 1048) return new ApiError(422, 'A required field is missing.');
        if ($driver === 1153 || $driver === 2006) return new ApiError(413, 'The request is too large for the database.');
        return null;
    }

    private static function run($fn)
    {
        try { return call_user_func($fn); }
        catch (PDOException $e) {
            $t = self::translate($e);
            if ($t) throw $t;
            error_log('ISTA SQL error ' . (isset($e->errorInfo[1]) ? $e->errorInfo[1] : $e->getCode()) . ': ' . (isset($e->errorInfo[2]) ? substr($e->errorInfo[2], 0, 300) : ''));
            throw $e;
        }
    }

    /* ── reads ────────────────────────────────────────────────────── */
    public static function listAll($coll, $limit = null)
    {
        $spec = self::spec($coll);
        $t = $spec['table'];
        if ($limit) {
            $sql = "SELECT * FROM (SELECT * FROM `$t` ORDER BY seq DESC LIMIT " . (int)$limit . ") x ORDER BY seq ASC";
        } else {
            $sql = "SELECT * FROM `$t` ORDER BY seq ASC";
        }
        $out = array();
        foreach (Database::q($sql)->fetchAll() as $row) $out[] = self::decode($coll, $row);
        return $out;
    }

    public static function get($coll, $id)
    {
        $spec = self::spec($coll);
        self::checkId($id);
        $row = Database::q('SELECT * FROM `' . $spec['table'] . '` WHERE id = ?', array($id))->fetch();
        return $row ? self::decode($coll, $row) : null;
    }

    public static function snapshot($activityLimit = 5000)
    {
        $out = new stdClass();
        foreach (Schema::order() as $c) $out->$c = self::listAll($c, $c === 'activity' ? $activityLimit : null);
        return $out;
    }

    /* ── writes ───────────────────────────────────────────────────── */
    private static function userGuards($rec, $isNew)
    {
        $roles = Auth::roles();
        if (!isset($rec->role) || !isset($roles[$rec->role])) throw new ApiError(422, 'Unknown role');
        if ($isNew && empty($roles[$rec->role]['active'])) throw new ApiError(422, 'That role is switched off. Choose an active role.', 'ROLE_INACTIVE');
        if ($isNew) {
            $rec->username = strtolower(trim((string)(isset($rec->username) ? $rec->username : '')));
            if (!preg_match('/^[a-z0-9._-]{2,30}$/', $rec->username)) throw new ApiError(422, 'Username must be 2-30 letters, digits, . _ -');
        }
    }

    private static function lastAdminGuard($id, $newRole, $newActive)
    {
        if ($newRole === 'admin' && $newActive !== false) return;
        $n = (int)Database::q("SELECT COUNT(*) FROM users WHERE role = 'admin' AND (active IS NULL OR active = 1) AND id <> ?", array($id))->fetchColumn();
        if ($n < 1) throw new ApiError(409, 'Keep at least one active admin.', 'LAST_ADMIN');
    }

    public static function create($coll, $rec, $minPassword = 8, $guard = null)
    {
        if ($guard) {
            // run the business-rule guard and the insert in one transaction (the guard may lock the parent row)
            return Database::transaction(function () use ($coll, $rec, $minPassword, $guard) {
                $r = self::toObject($rec);
                call_user_func($guard, $r);
                return Repository::create($coll, $r, $minPassword, null);
            });
        }
        $rec = self::toObject($rec);
        $spec = self::spec($coll);
        $id = isset($rec->id) && $rec->id !== '' ? self::checkId($rec->id) : self::newId($coll === 'activity' ? 'act' : substr($spec['table'], 0, 3));
        $now = self::now();
        $created = isset($rec->createdAt) && $rec->createdAt ? self::isoToDb($rec->createdAt) : $now;

        $extraCols = array();
        if ($coll === 'users') {
            self::userGuards($rec, true);
            $pw = isset($rec->password) ? $rec->password : '';
            if (!is_string($pw) || strlen($pw) < $minPassword) throw new ApiError(422, 'Password must be at least ' . $minPassword . ' characters');
            $extraCols['password_hash'] = password_hash($pw, PASSWORD_DEFAULT);
        }
        list($cols, $json) = self::encode($coll, $rec);
        $cols = array_merge(array('id' => $id), $cols, $extraCols, array('data' => $json, 'created_at' => $created, 'updated_at' => $now));
        self::run(function () use ($spec, $cols) {
            $names = array_keys($cols);
            $sql = 'INSERT INTO `' . $spec['table'] . '` (`' . implode('`,`', $names) . '`) VALUES (' . implode(',', array_fill(0, count($names), '?')) . ')';
            Database::q($sql, array_values($cols));
        });
        if ($coll === 'users') PasswordVault::store($id, $pw);
        return self::get($coll, $id);
    }

    /** Merge $patch into the stored record. Returns array(newRecord, previousRecord). */
    public static function update($coll, $id, $patch, $guard = null)
    {
        $patch = self::toObject($patch);
        $spec = self::spec($coll);
        self::checkId($id);
        return self::run(function () use ($coll, $spec, $id, $patch, $guard) {
            return Database::transaction(function () use ($coll, $spec, $id, $patch, $guard) {
                $row = Database::q('SELECT * FROM `' . $spec['table'] . '` WHERE id = ? FOR UPDATE', array($id))->fetch();
                if (!$row) throw new ApiError(404, 'Record not found: ' . $coll . '/' . $id);
                $prev = self::decode($coll, $row);
                $cur = self::decode($coll, $row);
                $extra = array();
                foreach ($patch as $k => $v) {
                    if ($k === 'id' || $k === 'updatedAt' || $k === 'passHash') continue;
                    if ($coll === 'users' && ($k === 'username' || $k === 'password')) continue;
                    $cur->$k = $v;
                }
                if ($guard) call_user_func($guard, $prev, $cur);
                if ($coll === 'users') {
                    self::userGuards($cur, false);
                    if ($prev->role === 'admin' && ($cur->role !== 'admin' || $cur->active === false)) self::lastAdminGuard($id, $cur->role, $cur->active);
                    if (isset($patch->password) && $patch->password !== '' && $patch->password !== null) {
                        if (!is_string($patch->password) || strlen($patch->password) < 8) throw new ApiError(422, 'Password must be at least 8 characters');
                        $extra['password_hash'] = password_hash($patch->password, PASSWORD_DEFAULT);
                    }
                }
                list($cols, $json) = self::encode($coll, $cur);
                $created = isset($patch->createdAt) && $patch->createdAt ? self::isoToDb($patch->createdAt) : $row['created_at'];
                $set = array_merge($cols, $extra, array('data' => $json, 'created_at' => $created, 'updated_at' => self::now()));
                $assign = array();
                foreach (array_keys($set) as $c) $assign[] = "`$c` = ?";
                $vals = array_values($set);
                $vals[] = $id;
                Database::q('UPDATE `' . $spec['table'] . '` SET ' . implode(', ', $assign) . ' WHERE id = ?', $vals);
                if (isset($extra['password_hash'])) PasswordVault::store($id, $patch->password);
                return array(self::get($coll, $id), $prev);
            });
        });
    }

    /**
     * Insert-or-replace a whole record, keeping its own createdAt / updatedAt.
     * Used to undo a failed multi-step change and by restore / import.
     */
    public static function put($coll, $rec, $passwordHash = null)
    {
        $rec = self::toObject($rec);
        $spec = self::spec($coll);
        $id = self::checkId(isset($rec->id) ? $rec->id : null);
        list($cols, $json) = self::encode($coll, $rec);
        $now = self::now();
        $created = isset($rec->createdAt) && $rec->createdAt ? self::isoToDb($rec->createdAt) : $now;
        $updated = isset($rec->updatedAt) && $rec->updatedAt ? self::isoToDb($rec->updatedAt) : $now;
        $all = array_merge(array('id' => $id), $cols, array('data' => $json, 'created_at' => $created, 'updated_at' => $updated));
        if ($coll === 'users') {
            if ($passwordHash === null) {
                $existing = Database::q('SELECT password_hash FROM users WHERE id = ?', array($id))->fetchColumn();
                if ($existing === false) throw new ApiError(422, 'Cannot restore a user without a password hash');
                $passwordHash = $existing;
            }
            $all['password_hash'] = $passwordHash;
        }
        self::run(function () use ($spec, $all) {
            $names = array_keys($all);
            $upd = array();
            foreach ($names as $n) if ($n !== 'id' && $n !== 'created_at') $upd[] = "`$n` = VALUES(`$n`)";
            $sql = 'INSERT INTO `' . $spec['table'] . '` (`' . implode('`,`', $names) . '`) VALUES (' . implode(',', array_fill(0, count($names), '?')) . ') ON DUPLICATE KEY UPDATE ' . implode(', ', $upd);
            Database::q($sql, array_values($all));
        });
        return self::get($coll, $id);
    }

    public static function remove($coll, $id)
    {
        $spec = self::spec($coll);
        self::checkId($id);
        return self::run(function () use ($coll, $spec, $id) {
            return Database::transaction(function () use ($coll, $spec, $id) {
                $row = Database::q('SELECT * FROM `' . $spec['table'] . '` WHERE id = ? FOR UPDATE', array($id))->fetch();
                if (!$row) return null;
                $prev = self::decode($coll, $row);
                if ($coll === 'users' && $prev->role === 'admin') self::lastAdminGuard($id, null, false);
                Database::q('DELETE FROM `' . $spec['table'] . '` WHERE id = ?', array($id));
                if ($coll === 'users') PasswordVault::remove($id);
                return $prev;
            });
        });
    }

    /* ── counters ─────────────────────────────────────────────────── */
    /** Atomic next sequence number for a key such as "enquiry:2026-27" (race-free across concurrent users). */
    public static function nextNumber($key)
    {
        if (!is_string($key) || !preg_match('/^[A-Za-z]{2,30}(:\d{4}-\d{2})?$/', $key)) throw new ApiError(400, 'Invalid counter key');
        $pdo = Database::pdo();
        self::run(function () use ($key) {
            Database::q('INSERT INTO counters (counter_key, last_value, updated_at) VALUES (?, LAST_INSERT_ID(1), ?) ON DUPLICATE KEY UPDATE last_value = LAST_INSERT_ID(last_value + 1), updated_at = VALUES(updated_at)', array($key, self::now()));
        });
        return (int)$pdo->lastInsertId();
    }

    public static function counters()
    {
        $o = new stdClass();
        foreach (Database::q('SELECT counter_key, last_value FROM counters')->fetchAll() as $r) { $k = $r['counter_key']; $o->$k = (int)$r['last_value']; }
        return $o;
    }

    /* ── JSON documents (settings, flags) ─────────────────────────── */
    private static function docKey($name)
    {
        if (!is_string($name) || !preg_match('/^[A-Za-z0-9._-]{1,100}$/', $name)) throw new ApiError(400, 'Invalid document name');
        return $name;
    }
    public static function getDoc($name)
    {
        $v = Database::q('SELECT value FROM app_documents WHERE doc_key = ?', array(self::docKey($name)))->fetchColumn();
        return $v === false ? null : json_decode($v);
    }
    public static function setDoc($name, $value)
    {
        $json = json_encode($value, self::JSON_FLAGS);
        if ($json === false) throw new ApiError(422, 'Document contains data that cannot be stored');
        if (strlen($json) > 1024 * 1024) throw new ApiError(413, 'Document is too large');
        Database::q('INSERT INTO app_documents (doc_key, value, updated_at) VALUES (?, ?, ?) ON DUPLICATE KEY UPDATE value = VALUES(value), updated_at = VALUES(updated_at)', array(self::docKey($name), $json, self::now()));
        return $value;
    }
    public static function flags()
    {
        $o = new stdClass();
        foreach (Database::q("SELECT doc_key, value FROM app_documents WHERE doc_key LIKE 'flag.%'")->fetchAll() as $r) {
            $k = substr($r['doc_key'], 5);
            $o->$k = json_decode($r['value']);
        }
        return $o;
    }
}
