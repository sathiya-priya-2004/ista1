<?php
/**
 * ISTA CRM — app-wide constants and environment.
 *
 * All data lives in MySQL / MariaDB. Connection settings come ONLY from environment
 * variables (or a .env file kept outside version control) — see .env.example and
 * includes/Database.php. Nothing secret is stored in this file.
 *
 * PHP 7.0+ compatible syntax (no arrow functions, no match, no typed props).
 */
require_once __DIR__ . '/../includes/Env.php';
Env::load(dirname(__DIR__) . '/.env');

define('APP_NAME',    'ISTA');
define('APP_TAGLINE', 'Textile CRM & Manufacturing');
define('APP_VERSION', '1.1.0');
define('FY_LABEL',    'FY 2026–27');
define('CURRENCY',    '₹');

// 'production' hides errors, forces secure session cookies behind HTTPS and disables web first-run setup
define('APP_ENV',     strtolower(Env::get('APP_ENV', 'development')));
define('APP_DEBUG',   APP_ENV !== 'production' && Env::bool('APP_DEBUG', false));

date_default_timezone_set(Env::get('APP_TIMEZONE', 'Asia/Kolkata'));

ini_set('display_errors', APP_DEBUG ? '1' : '0');
ini_set('log_errors', '1');
error_reporting(E_ALL);
