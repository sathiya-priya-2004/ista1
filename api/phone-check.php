<?php
/**
 * Read-only mobile-number availability check for the customer import.
 *   POST {numbers:[...]}  ->  {taken:[...]}     the numbers (digits, last 10) that already exist anywhere in the CRM
 * Only for users who may import customers. POST, so the CSRF token is required and numbers never appear in a URL.
 *
 * TEMPORARY DIAGNOSTIC: if something fails, the reason is echoed back (only to a signed-in user who may import).
 * Put back the original phone-check.php once the cause is found.
 */
require_once __DIR__ . '/../includes/bootstrap.php';

api_run(function () {
    Auth::requireUser();
    Auth::requirePerm(array('leads.import'));
    if ($_SERVER['REQUEST_METHOD'] !== 'POST') throw new ApiError(405, 'Use POST.');
    try {
        $b = api_body(262144);
        if (!isset($b->numbers) || !is_array($b->numbers)) throw new ApiError(400, 'Send the numbers to check.');
        if (count($b->numbers) > 4000) throw new ApiError(413, 'Too many numbers in one request.');
        return array('taken' => PhoneCheck::taken($b->numbers));
    } catch (ApiError $e) {
        throw $e;
    } catch (Exception $e) {
        diag_fail($e);
    } catch (Throwable $e) {
        diag_fail($e);
    }
});

function diag_fail($e)
{
    http_response_code(500);
    echo json_encode(array(
        'error' => 'DIAG: ' . get_class($e) . ' | ' . $e->getMessage() . ' | ' . basename($e->getFile()) . ':' . $e->getLine() . ' | PHP ' . PHP_VERSION,
        'code'  => 'DIAG',
    ));
    exit;
}
