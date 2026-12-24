<?php
/**
 * Shared start-up for pages (via includes/header.php), API endpoints and CLI scripts.
 */
define('ISTA_ROOT', dirname(__DIR__));
require_once ISTA_ROOT . '/config/config.php';
require_once __DIR__ . '/Database.php';
require_once __DIR__ . '/Schema.php';
require_once __DIR__ . '/Repository.php';
require_once __DIR__ . '/Auth.php';
require_once __DIR__ . '/PasswordVault.php';
require_once __DIR__ . '/PhoneCheck.php';
require_once __DIR__ . '/Visibility.php';
require_once __DIR__ . '/Rules.php';
require_once __DIR__ . '/FileStore.php';
require_once __DIR__ . '/Importer.php';
require_once __DIR__ . '/Seeder.php';
require_once __DIR__ . '/Migrator.php';

/** Wrap an API endpoint: JSON in/out, consistent errors, no stack traces or SQL in responses. */
function api_run($fn, $opts = array())
{
    header('Content-Type: application/json; charset=utf-8');
    header('Cache-Control: no-store');
    header('X-Content-Type-Options: nosniff');
    try {
        $write = isset($_SERVER['REQUEST_METHOD']) && $_SERVER['REQUEST_METHOD'] !== 'GET' && $_SERVER['REQUEST_METHOD'] !== 'HEAD';
        if ($write) Auth::checkCsrf();
        $out = call_user_func($fn);
        echo json_encode($out, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES | JSON_PARTIAL_OUTPUT_ON_ERROR);
    } catch (ApiError $e) {
        http_response_code($e->status);
        echo json_encode(array('error' => $e->getMessage(), 'code' => $e->errorCode));
    } catch (DbUnavailable $e) {
        http_response_code(503);
        echo json_encode(array('error' => 'The database is temporarily unavailable. Please try again in a moment.', 'code' => 'DB_UNAVAILABLE'));
    } catch (Exception $e) {
        api_unexpected($e);
    } catch (Throwable $e) {
        api_unexpected($e);
    }
}

function api_unexpected($e)
{
    error_log('ISTA unexpected error: ' . get_class($e) . ' at ' . basename($e->getFile()) . ':' . $e->getLine() . ' ' . ($e instanceof PDOException ? '' : $e->getMessage()));
    http_response_code(500);
    echo json_encode(array('error' => 'Something went wrong on the server.', 'code' => 'SERVER_ERROR'));
}

/** Decoded JSON request body (objects, not arrays) */
function api_body($maxBytes = 2097152)
{
    $raw = file_get_contents('php://input', false, null, 0, $maxBytes + 1);
    if ($raw === false || $raw === '') return new stdClass();
    if (strlen($raw) > $maxBytes) throw new ApiError(413, 'Request is too large.');
    $b = json_decode($raw);
    if (!is_object($b)) throw new ApiError(400, 'Invalid JSON body.');
    return $b;
}

function api_str($v, $name)
{
    if (!is_string($v) || $v === '') throw new ApiError(400, "Missing '$name'");
    return $v;
}
