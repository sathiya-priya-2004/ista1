<?php
/**
 * Environment access. Real environment variables (Apache SetEnv, php-fpm env[], Docker, CI)
 * always win; a .env file is only a convenience for local development / simple cPanel installs.
 */
class Env
{
    private static $file = array();

    public static function load($path)
    {
        if (!is_file($path) || !is_readable($path)) return;
        foreach (file($path, FILE_IGNORE_NEW_LINES | FILE_SKIP_EMPTY_LINES) as $line) {
            $line = trim($line);
            if ($line === '' || $line[0] === '#' || strpos($line, '=') === false) continue;
            list($k, $v) = explode('=', $line, 2);
            $k = trim($k);
            $v = trim($v);
            if (strlen($v) >= 2 && ($v[0] === '"' || $v[0] === "'") && substr($v, -1) === $v[0]) {
                $v = substr($v, 1, -1);
            } elseif (($p = strpos($v, ' #')) !== false) {
                $v = rtrim(substr($v, 0, $p));
            }
            if ($k !== '') self::$file[$k] = $v;
        }
    }

    public static function get($key, $default = null)
    {
        $v = getenv($key);
        if ($v === false && isset($_SERVER[$key]) && is_string($_SERVER[$key])) $v = $_SERVER[$key];
        if ($v === false && isset($_ENV[$key])) $v = $_ENV[$key];
        if ($v === false && isset(self::$file[$key])) $v = self::$file[$key];
        return ($v === false || $v === '') ? $default : $v;
    }

    public static function bool($key, $default = false)
    {
        $v = self::get($key, null);
        if ($v === null) return $default;
        return in_array(strtolower((string)$v), array('1', 'true', 'yes', 'on'), true);
    }
}
