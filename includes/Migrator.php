<?php
/**
 * Forward-only SQL migrations from database/migrations/NNN_name.sql, tracked in the schema_migrations table.
 * Safe to run repeatedly: only files that have not been applied are executed. A GET_LOCK prevents two deploys
 * from migrating at once. Applied files are checksummed; editing one afterwards is reported (never silently re-run).
 *
 * Runs with DB_MIGRATE_USER / DB_MIGRATE_PASSWORD if set (a schema-owner account), otherwise the app account.
 */
class Migrator
{
    public static function dir() { return dirname(__DIR__) . '/database/migrations'; }

    public static function connection()
    {
        $c = Database::config();
        if (Env::get('DB_MIGRATE_USER')) { $c['user'] = Env::get('DB_MIGRATE_USER'); $c['pass'] = Env::get('DB_MIGRATE_PASSWORD', ''); }
        return Database::connect($c, false);
    }

    public static function files()
    {
        $f = glob(self::dir() . '/*.sql');
        sort($f);
        return $f;
    }

    private static function statements($sql)
    {
        $lines = array();
        foreach (preg_split('/\r?\n/', $sql) as $l) { if (preg_match('/^\s*--/', $l)) continue; $lines[] = $l; }
        $out = array();
        foreach (preg_split('/;[ \t]*(?:\r?\n|$)/', implode("\n", $lines)) as $s) { $s = trim($s); if ($s !== '') $out[] = $s; }
        return $out;
    }

    /** @return array list of strings describing what happened */
    public static function run($log = null)
    {
        $say = $log ? $log : function ($m) {};
        $pdo = self::connection();
        $pdo->exec("CREATE TABLE IF NOT EXISTS schema_migrations (version VARCHAR(100) CHARACTER SET ascii NOT NULL PRIMARY KEY, checksum CHAR(64) CHARACTER SET ascii NOT NULL, applied_at DATETIME NOT NULL) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4");
        if (!(int)$pdo->query("SELECT GET_LOCK('ista_migrate', 30)")->fetchColumn()) throw new RuntimeException('Another migration is running.');
        $done = array();
        try {
            $applied = array();
            foreach ($pdo->query('SELECT version, checksum FROM schema_migrations')->fetchAll() as $r) $applied[$r['version']] = $r['checksum'];
            foreach (self::files() as $file) {
                $ver = basename($file, '.sql');
                $sql = file_get_contents($file);
                $sum = hash('sha256', $sql);
                if (isset($applied[$ver])) {
                    if ($applied[$ver] !== $sum) $say("WARNING  $ver was changed after it was applied. Add a NEW migration instead of editing old ones.");
                    else $say("skip     $ver (already applied)");
                    continue;
                }
                $say("apply    $ver");
                foreach (self::statements($sql) as $st) $pdo->exec($st);   // MySQL DDL auto-commits, so no wrapping transaction
                $ins = $pdo->prepare('INSERT INTO schema_migrations (version, checksum, applied_at) VALUES (?, ?, UTC_TIMESTAMP())');
                $ins->execute(array($ver, $sum));
                $done[] = $ver;
            }
        } finally {
            $pdo->query("SELECT RELEASE_LOCK('ista_migrate')");
        }
        return $done;
    }
}
