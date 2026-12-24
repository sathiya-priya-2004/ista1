<?php
/**
 * Backup export, and the data importer used by BOTH:
 *   - Settings -> Backup & restore -> Restore (admin, in the app), and
 *   - bin/import-local-data.php (one-off migration of the old browser data).
 *
 * The file format is the one the old "Download backup" button produced:
 *   { app:'ista-crm', version:1, exportedAt, collections:{ users:[...], ... }, docs:{ settings:{}, counters:{} }, files:[...] }
 *
 * Safety rules (see report returned by import()):
 *   - Runs in ONE transaction: any failure rolls everything back and leaves existing data untouched.
 *   - Ids are preserved. Record ids that appear twice keep the LAST occurrence.
 *   - A reference (companyId, ownerId, ...) to a record that is not in the file is set to NULL and reported.
 *   - A unique human number (lead_no, order_no, username ...) that is already taken gets a "-DUP<n>" suffix and is reported.
 *   - Missing required text values are replaced by a placeholder and reported; timestamps default to now.
 *   - Mode 'replace' empties the business tables first; mode 'merge' keeps what is there and upserts by id.
 */
class Importer
{
    public static function export($withHashes = true)
    {
        $out = array('app' => 'ista-crm', 'version' => 1, 'exportedAt' => gmdate('Y-m-d\TH:i:s') . '.000Z', 'collections' => new stdClass(), 'docs' => new stdClass());
        $cols = new stdClass();
        foreach (Schema::order() as $c) {
            $rows = array();
            $spec = Schema::all();
            foreach (Database::q('SELECT * FROM `' . $spec[$c]['table'] . '` ORDER BY seq')->fetchAll() as $row) $rows[] = Repository::decode($c, $row, $withHashes);
            $cols->$c = $rows;
        }
        $out['collections'] = $cols;
        $docs = new stdClass();
        $docs->settings = Repository::getDoc('settings');
        $docs->counters = Repository::counters();
        $out['docs'] = $docs;
        return $out;
    }

    /** Empty the business tables. $keepMasters keeps users, sources, units, categories, spec fields, products (and settings). */
    public static function wipe($keepMasters, $manageFk = true)
    {
        $pdo = Database::pdo();
        if ($manageFk) $pdo->exec('SET FOREIGN_KEY_CHECKS = 0');
        try {
            $spec = Schema::all();
            foreach (array_reverse(Schema::order()) as $c) {
                if ($keepMasters && in_array($c, Schema::masters(), true)) continue;
                $pdo->exec('DELETE FROM `' . $spec[$c]['table'] . '`');
            }
            $pdo->exec('DELETE FROM counters');
            if (!$keepMasters) $pdo->exec("DELETE FROM app_documents WHERE doc_key = 'settings' OR doc_key LIKE 'flag.%'");
        } finally {
            if ($manageFk) $pdo->exec('SET FOREIGN_KEY_CHECKS = 1');
        }
    }

    private static function uniqueColumns()
    {
        // property => collection-specific unique column (username, *_no, code)
        return array('users' => 'username', 'companies' => 'code', 'leads' => 'leadNo', 'enquiries' => 'enqNo', 'quotations' => 'quoteNo',
            'orders' => 'orderNo', 'batches' => 'batchNo', 'dispatches' => 'dspNo');
    }

    /**
     * @param object $data  decoded backup (json_decode without assoc)
     * @param string $mode  'replace' | 'merge'
     * @return array report
     */
    public static function import($data, $mode = 'replace')
    {
        if (!is_object($data) || !isset($data->app) || $data->app !== 'ista-crm' || !isset($data->collections) || !is_object($data->collections)) {
            throw new ApiError(422, 'Not an ISTA backup file.');
        }
        $report = array('mode' => $mode, 'imported' => array(), 'warnings' => array());
        $warn = function ($m) use (&$report) { if (count($report['warnings']) < 500) $report['warnings'][] = $m; };
        $spec = Schema::all();
        $uniq = self::uniqueColumns();
        $roles = Auth::roles();

        // 1. normalise: de-duplicate ids, index them
        $recs = array();
        $ids = array();
        foreach (Schema::order() as $c) {
            $recs[$c] = array();
            $ids[$c] = array();
            $list = isset($data->collections->$c) && is_array($data->collections->$c) ? $data->collections->$c : array();
            foreach ($list as $i => $r) {
                if (!is_object($r) || !isset($r->id) || !is_string($r->id) || !preg_match(Repository::ID_RE, $r->id)) { $warn("$c #$i skipped: missing or invalid id"); continue; }
                if (isset($ids[$c][$r->id])) { $warn("$c {$r->id}: duplicate id in file, last copy kept"); $recs[$c][$ids[$c][$r->id]] = $r; continue; }
                $ids[$c][$r->id] = count($recs[$c]);
                $recs[$c][] = $r;
            }
        }
        // in merge mode, parents that already exist in the database are valid reference targets too
        if ($mode === 'merge') {
            foreach (Schema::order() as $c) {
                foreach (Database::q('SELECT id FROM `' . $spec[$c]['table'] . '`')->fetchAll(PDO::FETCH_COLUMN) as $id) if (!isset($ids[$c][$id])) $ids[$c][$id] = -1;
            }
        }

        $pdo = Database::pdo();
        $pdo->exec('SET FOREIGN_KEY_CHECKS = 0');
        try {
            Database::transaction(function () use ($mode, &$recs, &$ids, $spec, $uniq, $roles, $warn, &$report, $data) {
                if ($mode === 'replace') self::wipe(false, false);
                $now = Repository::now();
                foreach (Schema::order() as $c) {
                    $taken = array();
                    $stored = array();   // id => number already in the database (merge mode)
                    if ($mode === 'merge' && isset($uniq[$c])) {
                        $col = $spec[$c]['cols'][$uniq[$c]][0];
                        foreach (Database::q("SELECT id, `$col` v FROM `" . $spec[$c]['table'] . '`')->fetchAll() as $r) { $taken[strtolower($r['v'])] = $r['id']; $stored[$r['id']] = $r['v']; }
                    }
                    $n = 0;
                    foreach ($recs[$c] as $r) {
                        // references to records that are not present -> NULL
                        foreach ($spec[$c]['cols'] as $prop => $def) {
                            if ($def[1] === 'fk' && isset($r->$prop) && $r->$prop !== '' && $r->$prop !== null) {
                                $ref = $def[2]['ref'];
                                if (!isset($ids[$ref][$r->$prop])) { $warn("$c {$r->id}: $prop '{$r->$prop}' not found, cleared"); $r->$prop = null; }
                            }
                            // values that do not fit the column type are reported and cleared instead of failing the whole import
                            if (isset($r->$prop) && ($def[1] === 'date') && is_string($r->$prop) && $r->$prop !== '' && !preg_match('/^\d{4}-\d{2}-\d{2}$/', $r->$prop)) {
                                if (preg_match('/^(\d{4}-\d{2}-\d{2})[T ]/', $r->$prop, $m)) { $warn("$c {$r->id}: $prop '{$r->$prop}' shortened to the date " . $m[1]); $r->$prop = $m[1]; }
                                else { $warn("$c {$r->id}: $prop '{$r->$prop}' is not a date, cleared"); $r->$prop = null; }
                            }
                            if (isset($r->$prop) && $def[1] === 'dt' && is_string($r->$prop) && $r->$prop !== '') {
                                try { new DateTime($r->$prop); } catch (Exception $e) { $warn("$c {$r->id}: $prop '{$r->$prop}' is not a date/time, cleared"); $r->$prop = null; }
                            }
                            if (isset($r->$prop) && $def[1] === 's' && is_string($r->$prop) && isset($def[2]['max']) && mb_strlen($r->$prop, 'UTF-8') > $def[2]['max']) {
                                $warn("$c {$r->id}: $prop truncated to {$def[2]['max']} characters");
                                $r->$prop = mb_substr($r->$prop, 0, $def[2]['max'], 'UTF-8');
                            }
                            if (!empty($def[2]['req']) && (!isset($r->$prop) || $r->$prop === '' || $r->$prop === null)) {
                                $r->$prop = '(missing ' . $prop . ' ' . substr($r->id, -6) . ')';
                                $warn("$c {$r->id}: required '$prop' was empty, placeholder used");
                            }
                        }
                        // unique human numbers / usernames
                        if (isset($uniq[$c])) {
                            $p = $uniq[$c];
                            if ($c === 'users') $r->$p = strtolower(trim((string)$r->$p));
                            $v = (string)$r->$p;
                            $k = strtolower($v);
                            if (isset($taken[$k]) && $taken[$k] !== $r->id && isset($stored[$r->id])) {
                                // re-running an import: this record was already stored (possibly renamed earlier) - keep its number
                                $v = $stored[$r->id];
                                $r->$p = $v;
                                $k = strtolower($v);
                            } elseif (isset($taken[$k]) && $taken[$k] !== $r->id) {
                                $i = 2;
                                while (isset($taken[strtolower($v . '-DUP' . $i)])) $i++;
                                $warn("$c {$r->id}: $p '$v' already used by another record, renamed to '$v-DUP$i'");
                                $v .= '-DUP' . $i;
                                $r->$p = $v;
                                $k = strtolower($v);
                            }
                            $taken[$k] = $r->id;
                        }
                        $hash = null;
                        if ($c === 'users') {
                            if (!isset($r->role) || !isset($roles[$r->role])) { $warn("users {$r->id}: unknown role '" . (isset($r->role) ? $r->role : '') . "', set to viewer"); $r->role = 'viewer'; }
                            $ph = isset($r->passHash) ? (string)$r->passHash : '';
                            if (preg_match('/^(sha256:)?[0-9a-f]{64}$/i', $ph)) $hash = 'sha256:' . strtolower(preg_replace('/^sha256:/i', '', $ph));       // old browser SHA-256 -> upgraded to bcrypt at first sign-in
                            elseif ($ph !== '' && preg_match('/^\$(2y|argon2id?)\$/', $ph)) $hash = $ph;
                            else {
                                $warn("users {$r->id} ({$r->username}): no usable password hash, account deactivated (an admin must reset the password)");
                                $hash = password_hash(bin2hex(random_bytes(16)), PASSWORD_DEFAULT);
                                $r->active = false;
                            }
                        }
                        if (!isset($r->createdAt) || !$r->createdAt) $r->createdAt = Repository::dbToIso($now);
                        if (!isset($r->updatedAt) || !$r->updatedAt) $r->updatedAt = $r->createdAt;
                        Repository::put($c, $r, $hash);
                        $n++;
                    }
                    $report['imported'][$c] = $n;
                }
                // document counters (never lowered, so numbers are not reused) and settings
                if (isset($data->docs) && is_object($data->docs)) {
                    if (isset($data->docs->counters) && is_object($data->docs->counters)) {
                        foreach ($data->docs->counters as $k => $v) {
                            if (!preg_match('/^[A-Za-z]{2,30}(:\d{4}-\d{2})?$/', $k) || !is_numeric($v)) { $warn("counter '$k' skipped"); continue; }
                            Database::q('INSERT INTO counters (counter_key, last_value, updated_at) VALUES (?, ?, ?) ON DUPLICATE KEY UPDATE last_value = GREATEST(last_value, VALUES(last_value)), updated_at = VALUES(updated_at)', array($k, (int)$v, $now));
                        }
                    }
                    if (isset($data->docs->settings) && is_object($data->docs->settings)) Repository::setDoc('settings', $data->docs->settings);
                }
            });
        } finally {
            $pdo->exec('SET FOREIGN_KEY_CHECKS = 1');
        }
        // After the transaction, verify the foreign keys really hold.
        $report['integrity'] = self::checkIntegrity();
        return $report;
    }

    /** Count rows whose foreign key points at nothing (should always be zero). */
    public static function checkIntegrity()
    {
        $bad = array();
        $spec = Schema::all();
        foreach ($spec as $c => $s) {
            foreach ($s['cols'] as $prop => $def) {
                if ($def[1] !== 'fk') continue;
                $pt = $spec[$def[2]['ref']]['table'];
                $n = (int)Database::q('SELECT COUNT(*) FROM `' . $s['table'] . '` t LEFT JOIN `' . $pt . '` p ON p.id = t.`' . $def[0] . '` WHERE t.`' . $def[0] . '` IS NOT NULL AND p.id IS NULL')->fetchColumn();
                if ($n) $bad[$c . '.' . $prop] = $n;
            }
        }
        return $bad;
    }
}
