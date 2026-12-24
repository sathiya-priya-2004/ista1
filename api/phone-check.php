<?php
/**
 * Read-only mobile-number availability check for the customer import.
 *   POST {numbers:[...]}  ->  {taken:[...]}     the numbers (digits, last 10) that already exist anywhere in the CRM
 * Only for users who may import customers. POST, so the CSRF token is required and numbers never appear in a URL.
 */
require_once __DIR__ . '/../includes/bootstrap.php';

api_run(function () {
    Auth::requireUser();
    Auth::requirePerm(array('leads.import'));
    if ($_SERVER['REQUEST_METHOD'] !== 'POST') throw new ApiError(405, 'Use POST.');
    $b = api_body(262144);
    if (!isset($b->numbers) || !is_array($b->numbers)) throw new ApiError(400, 'Send the numbers to check.');
    if (count($b->numbers) > 4000) throw new ApiError(413, 'Too many numbers in one request.');
    return array('taken' => PhoneCheck::taken($b->numbers));
});
