<?php
/**
 * PDO connection to MySQL / MariaDB, configured from environment variables only:
 *
 *   DATABASE_URL   mysql://user:password@host:3306/dbname   (optional; overrides the DB_* parts it contains)
 *   DB_HOST DB_PORT DB_NAME DB_USER DB_PASSWORD
 *   DB_SSL_CA      path to a CA bundle for TLS to managed databases (optional)
 *   DB_PERSISTENT  1 = reuse connections between requests (acts as a per-worker pool). Default: on in production.
 *   DB_TIMEOUT     connect timeout in seconds (default 5)
 *
 * Credentials never leave this class: error messages are sanitised before they are logged or returned.
 */
class DbUnavailable extends Exception {}

class Database
{
    private static $pdo = null;

    public static function config()
    {
        $c = array(
            'host' => Env::get('DB_HOST', '127.0.0.1'),
            'port' => (int)Env::get('DB_PORT', 3306),
            'name' => Env::get('DB_NAME', ''),
            'user' => Env::get('DB_USER', ''),
            'pass' => Env::get('DB_PASSWORD', ''),
        );
        $url = Env::get('DATABASE_URL');
        if ($url) {
            $p = parse_url($url);
            if ($p === false || empty($p['host'])) {
                throw new DbUnavailable('DATABASE_URL is not a valid URL');
            }
            if (isset($p['scheme']) && !in_array(strtolower($p['scheme']), array('mysql', 'mariadb'), true)) {
                throw new DbUnavailable('DATABASE_URL must use the mysql:// scheme');
            }
            $c['host'] = $p['host'];
            if (!empty($p['port'])) $c['port'] = (int)$p['port'];
            if (!empty($p['path']) && trim($p['path'], '/') !== '') $c['name'] = rawurldecode(trim($p['path'], '/'));
            if (isset($p['user'])) $c['user'] = rawurldecode($p['user']);
            if (isset($p['pass'])) $c['pass'] = rawurldecode($p['pass']);
        }
        if ($c['name'] === '' || $c['user'] === '') {
            throw new DbUnavailable('Database is not configured (set DATABASE_URL or DB_NAME / DB_USER / DB_PASSWORD)');
        }
        return $c;
    }

    public static function pdo()
    {
        if (self::$pdo !== null) return self::$pdo;
        self::$pdo = self::connect(self::config());
        return self::$pdo;
    }

    /** Open a connection for the given config array (also used by the migrator with its own privileged account). */
    public static function connect($c, $persistent = null)
    {
        $dsn = 'mysql:host=' . $c['host'] . ';port=' . $c['port'] . ';dbname=' . $c['name'] . ';charset=utf8mb4';
        $opts = array(
            PDO::ATTR_ERRMODE            => PDO::ERRMODE_EXCEPTION,
            PDO::ATTR_DEFAULT_FETCH_MODE => PDO::FETCH_ASSOC,
            PDO::ATTR_EMULATE_PREPARES   => false,          // real prepared statements: values are never spliced into SQL
            PDO::ATTR_PERSISTENT         => $persistent === null ? Env::bool('DB_PERSISTENT', APP_ENV === 'production') : $persistent,
            PDO::ATTR_TIMEOUT            => (int)Env::get('DB_TIMEOUT', 5),
            PDO::MYSQL_ATTR_INIT_COMMAND => "SET time_zone = '+00:00', sql_mode = 'STRICT_ALL_TABLES,NO_ZERO_DATE,NO_ZERO_IN_DATE,ERROR_FOR_DIVISION_BY_ZERO,NO_ENGINE_SUBSTITUTION'",
        );
        $ca = Env::get('DB_SSL_CA');
        if ($ca) $opts[PDO::MYSQL_ATTR_SSL_CA] = $ca;
        try {
            $pdo = new PDO($dsn, $c['user'], $c['pass'], $opts);
        } catch (PDOException $e) {
            // The raw message can contain host / user names. Log only the driver code.
            error_log('ISTA database connection failed (code ' . $e->getCode() . ')');
            throw new DbUnavailable('Database connection failed');
        }
        return $pdo;
    }

    public static function reset() { self::$pdo = null; }

    /** Run $fn inside a transaction; commit on success, roll back and rethrow on any error. */
    public static function transaction($fn)
    {
        $pdo = self::pdo();
        if ($pdo->inTransaction()) return call_user_func($fn, $pdo);   // already inside one: join it
        $pdo->beginTransaction();
        try {
            $r = call_user_func($fn, $pdo);
            $pdo->commit();
            return $r;
        } catch (Exception $e) {
            if ($pdo->inTransaction()) $pdo->rollBack();
            throw $e;
        } catch (Throwable $e) {
            if ($pdo->inTransaction()) $pdo->rollBack();
            throw $e;
        }
    }

    public static function q($sql, $params = array())
    {
        $st = self::pdo()->prepare($sql);
        $st->execute($params);
        return $st;
    }
}
