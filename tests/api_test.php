<?php
/**
 * API integration tests — run against a TEST database, never production.
 *
 *   1. point the environment at a throw-away database (DB_NAME=ista_test ...), run  php bin/migrate.php  and  php bin/seed.php
 *   2. start the app:  php -S 127.0.0.1:8099 -t .
 *   3. php tests/api_test.php http://127.0.0.1:8099
 *
 * It signs in as the seeded users (admin/admin123, priya/sales123, ravi/prod123, md/view123), writes test rows
 * with an "apitest_" prefix and removes what it created. The backup round-trip at the end re-imports the database
 * it just exported (same content), so only run it where that is acceptable.
 */
if (PHP_SAPI !== 'cli') { http_response_code(404); exit; }
$base = rtrim(isset($argv[1]) ? $argv[1] : 'http://127.0.0.1:8099', '/');
if (getenv('APP_ENV') === 'production') { fwrite(STDERR, "Refusing to run with APP_ENV=production\n"); exit(2); }

require_once __DIR__ . '/../includes/bootstrap.php';
$pass = 0; $fail = 0;
function ok($cond, $msg) { global $pass, $fail; if ($cond) { $pass++; echo "  ok   $msg\n"; } else { $fail++; echo "  FAIL $msg\n"; } }

class Client {
    public $jar; public $csrf = ''; public $base;
    function __construct($base) { $this->base = $base; $this->jar = tempnam(sys_get_temp_dir(), 'jar'); }
    function req($method, $path, $body = null, $opts = array()) {
        $ch = curl_init($this->base . $path);
        $h = array('Accept: application/json');
        if (!isset($opts['nocsrf'])) $h[] = 'X-CSRF-Token: ' . $this->csrf;
        curl_setopt_array($ch, array(CURLOPT_RETURNTRANSFER => true, CURLOPT_COOKIEJAR => $this->jar, CURLOPT_COOKIEFILE => $this->jar, CURLOPT_CUSTOMREQUEST => $method, CURLOPT_HEADER => true));
        if ($body !== null) {
            if (is_array($body) && isset($opts['multipart'])) { curl_setopt($ch, CURLOPT_POSTFIELDS, $body); }
            else { $h[] = 'Content-Type: application/json'; curl_setopt($ch, CURLOPT_POSTFIELDS, json_encode($body)); }
        }
        curl_setopt($ch, CURLOPT_HTTPHEADER, $h);
        $raw = curl_exec($ch);
        $status = curl_getinfo($ch, CURLINFO_HTTP_CODE);
        $hs = curl_getinfo($ch, CURLINFO_HEADER_SIZE);
        curl_close($ch);
        $head = substr($raw, 0, $hs); $text = substr($raw, $hs);
        $json = json_decode($text, true);
        return array('status' => $status, 'json' => $json, 'body' => $text, 'head' => $head);
    }
    function page() { // load a page so the server issues a session + csrf token (as the browser does)
        $r = $this->req('GET', '/login.php');
        if (preg_match('/csrf: "([^"]+)"/', $r['body'], $m)) $this->csrf = $m[1];
        return $r;
    }
    function login($u, $p) {
        $r = $this->req('POST', '/api/auth.php', array('action' => 'login', 'username' => $u, 'password' => $p));
        if ($r['status'] === 200) $this->csrf = $r['json']['csrf'];
        return $r;
    }
    function data($action, $params = array()) { return $this->req('GET', '/api/data.php?' . http_build_query(array_merge(array('action' => $action), $params))); }
    function post($action, $body) { return $this->req('POST', '/api/data.php', array_merge(array('action' => $action), $body)); }
}

$uid = 'apitest_' . substr(md5(uniqid('', true)), 0, 8);

echo "== authentication ==\n";
$c = new Client($base); $c->page();
$r = $c->req('GET', '/api/auth.php');
ok($r['status'] === 200 && $r['json']['needsSetup'] === false, 'status endpoint reachable and database is seeded');
ok($c->data('list', array('c' => 'leads'))['status'] === 401, 'data API refuses an anonymous request (401)');
$r = $c->req('POST', '/api/auth.php', array('action' => 'login', 'username' => 'admin', 'password' => 'admin123'), array('nocsrf' => 1));
ok($r['status'] === 403, 'POST without CSRF token is refused (403)');
$r = $c->login('admin', 'wrong-password');
ok($r['status'] === 401 && $r['json']['code'] === 'BAD_CREDENTIALS', 'wrong password -> 401');
$r = $c->login('admin', 'admin123');
ok($r['status'] === 200 && $r['json']['user']['role'] === 'admin' && !isset($r['json']['user']['passHash']), 'admin signs in; no password hash in the response');
ok(stripos($r['head'], 'HttpOnly') !== false, 'session cookie is HttpOnly');

echo "== users are never exposed with secrets ==\n";
$r = $c->data('list', array('c' => 'users'));
$u0 = $r['json']['data'][0];
ok($r['status'] === 200 && count($r['json']['data']) >= 1 && !isset($u0['passHash']) && !isset($u0['password']) && !isset($u0['password_hash']), 'users list has no hash fields');
ok(strpos($r['body'], '$2y$') === false, 'no bcrypt hash anywhere in the users response');
$r = $c->data('snapshot');
ok($r['status'] === 200 && isset($r['json']['data']['companies']) && strpos($r['body'], '$2y$') === false, 'snapshot returns all collections without hashes');

echo "== CRUD + constraints ==\n";
$bill = array(array('id' => 'ad1', 'kind' => 'billing', 'label' => 'HO', 'line1' => '1 Road', 'city' => 'Coimbatore', 'state' => 'Tamil Nadu', 'pincode' => '641001', 'country' => 'India'));
$co = $uid . '_co';
// hotels are only created by converting a customer: every company create below names a source customer
$srcLead = $uid . '_srcl';
$srcBilling = array('line1' => '1 Road', 'line2' => '', 'city' => 'Coimbatore', 'state' => 'Tamil Nadu', 'pincode' => '641001', 'country' => 'India');
$r = $c->post('create', array('c' => 'leads', 'record' => array('id' => $srcLead, 'leadNo' => $uid . 'L', 'companyName' => 'API Source Customer', 'email' => 'src@example.com', 'phones' => array(array('label' => 'Mobile', 'number' => '9876500001')), 'companyType' => 'Hospital', 'billing' => array('line1' => '1 Road', 'line2' => '', 'city' => 'Coimbatore', 'state' => 'Tamil Nadu', 'pincode' => '641001', 'country' => 'India'))));
ok($r['status'] === 200, 'CREATE customer (source of the hotel)');
$r = $c->post('create', array('c' => 'companies', 'record' => array('id' => $co . 'z', 'code' => $uid . 'z', 'name' => 'Direct Hotel', 'type' => 'Hospital', 'addresses' => $bill)));
ok($r['status'] === 403 && $r['json']['code'] === 'HOTEL_VIA_CONVERT', 'a hotel cannot be created directly (403)');
$r = $c->post('create', array('c' => 'companies', 'record' => array('id' => $co, 'convertedFromId' => $srcLead, 'code' => $uid, 'name' => 'API Test Co', 'type' => 'Hospital', 'status' => 'Active',
    'phones' => array(array('label' => 'Office', 'number' => '9876543210')), 'contacts' => array(), 'addresses' => $bill, 'tags' => array('a'), 'extra' => new stdClass())));
ok($r['status'] === 200 && $r['json']['data']['id'] === $co && isset($r['json']['data']['createdAt']), 'CREATE company');
ok($r['json']['data']['phones'][0]['number'] === '9876543210' && $r['json']['data']['extra'] === array() , 'nested arrays survive (stored as JSON)');
$raw = $c->data('get', array('c' => 'companies', 'id' => $co));
ok(strpos($raw['body'], '"extra":{}') !== false, 'empty object stays {} (not turned into [])');
ok(preg_match('/"createdAt":"\d{4}-\d\d-\d\dT[\d:.]+Z"/', $raw['body']) === 1, 'timestamps come back as ISO-8601 Z strings');
$r = $c->post('update', array('c' => 'companies', 'id' => $co, 'patch' => array('name' => 'API Test Co 2', 'notes' => 'hello', 'pipeline' => null)));
ok($r['status'] === 200 && $r['json']['data']['name'] === 'API Test Co 2' && $r['json']['previous']['name'] === 'API Test Co' && $r['json']['data']['notes'] === 'hello', 'UPDATE merges the patch and returns previous');
ok($r['json']['data']['phones'][0]['number'] === '9876543210', 'update keeps untouched JSON fields');
$r = $c->post('create', array('c' => 'companies', 'record' => array('id' => $co . 'b', 'convertedFromId' => $srcLead, 'code' => $uid, 'name' => 'Dup code', 'type' => 'Hospital', 'addresses' => $bill)));
ok($r['status'] === 409 && $r['json']['code'] === 'DUPLICATE', 'unique company code is enforced (409)');
$r = $c->post('create', array('c' => 'companies', 'record' => array('id' => $co, 'convertedFromId' => $srcLead, 'code' => $uid . 'x', 'name' => 'Dup id', 'type' => 'Hospital', 'addresses' => $bill)));
ok($r['status'] === 409, 'duplicate id refused (409)');
$r = $c->post('create', array('c' => 'companies', 'record' => array('id' => $co . 'c', 'convertedFromId' => $srcLead, 'code' => $uid . 'c')));
ok($r['status'] === 422, 'missing required field -> 422');
$r = $c->post('create', array('c' => 'companies', 'record' => array('id' => "x'; DROP TABLE users;--", 'convertedFromId' => $srcLead, 'code' => $uid . 'd', 'name' => 'inj', 'type' => 'Hospital', 'addresses' => $bill)));
ok($r['status'] === 400, 'malformed id rejected before reaching SQL');
$inj = "Robert'); DROP TABLE companies;-- ";
$r = $c->post('update', array('c' => 'companies', 'id' => $co, 'patch' => array('name' => $inj)));
ok($r['status'] === 200 && $r['json']['data']['name'] === $inj, 'SQL metacharacters are stored as plain text (prepared statements)');
$r = $c->data('get', array('c' => 'nope; DROP TABLE x', 'id' => 'a'));
ok($r['status'] === 404, 'unknown collection name rejected');
$ld = $uid . '_ld';
$mand = array('id' => $uid . '_m1', 'leadNo' => $uid . 'm1', 'companyName' => 'Mandatory test', 'billing' => $srcBilling);
$r = $c->post('create', array('c' => 'leads', 'record' => array_merge($mand, array('id' => $uid . '_m0', 'leadNo' => $uid . 'm0', 'phones' => array(array('label' => 'Mobile', 'number' => '9876500005'))))));
ok($r['status'] === 200 || $r['status'] === 201, 'customer without email accepted (email is optional)');
$r = $c->post('create', array('c' => 'leads', 'record' => array_merge($mand, array('email' => 'bad@', 'phones' => array(array('label' => 'Mobile', 'number' => '9876500005'))))));
ok($r['status'] === 422, 'customer with invalid email refused');
$r = $c->post('create', array('c' => 'leads', 'record' => array_merge($mand, array('email' => 'm@example.com', 'phones' => array()))));
ok($r['status'] === 422 && $r['json']['code'] === 'PHONE_REQUIRED', 'customer without a phone refused (PHONE_REQUIRED)');
$ord = array('id' => $uid . '_o1', 'orderNo' => $uid . 'o1', 'companyId' => $co, 'items' => array(array('qty' => 1)), 'billingAddress' => array('line1' => 'x'), 'totals' => array('total' => 1000));
$r = $c->post('create', array('c' => 'orders', 'record' => $ord));
ok($r['status'] === 422 && $r['json']['code'] === 'GST_REQUIRED', 'order without GST % refused (GST_REQUIRED)');
$r = $c->post('create', array('c' => 'orders', 'record' => array_merge($ord, array('gstPct' => 12))));
ok($r['status'] === 422 && $r['json']['code'] === 'BAD_GST', 'order with the removed 12% GST refused');
$r = $c->post('create', array('c' => 'orders', 'record' => array_merge($ord, array('gstPct' => 18, 'advancePaid' => -5))));
ok($r['status'] === 422 && $r['json']['code'] === 'BAD_ADVANCE', 'negative advance refused');
$r = $c->post('create', array('c' => 'orders', 'record' => array_merge($ord, array('gstPct' => 18, 'advancePaid' => 1000.5))));
ok($r['status'] === 422 && $r['json']['code'] === 'BAD_ADVANCE', 'advance above the order value refused');
$r = $c->post('create', array('c' => 'dispatches', 'record' => array('id' => $uid . '_dx', 'dspNo' => $uid . 'dx', 'qty' => 1)));
ok($r['status'] === 409 && $r['json']['code'] === 'DISPATCH_DISABLED', 'new dispatch records are refused (DISPATCH_DISABLED)');
$r = $c->post('remove', array('c' => 'dispatches', 'id' => $uid . '_dx'));
ok($r['status'] === 409 && $r['json']['code'] === 'DISPATCH_DISABLED', 'dispatch records cannot be deleted');
$r = $c->post('put', array('c' => 'dispatches', 'record' => array('id' => $uid . '_dx')));
ok($r['status'] === 409 && $r['json']['code'] === 'DISPATCH_DISABLED', 'dispatch records cannot be re-created via put either');
$r = $c->post('create', array('c' => 'leads', 'record' => array_merge($mand, array('email' => 'm@example.com', 'phones' => array(array('label' => '', 'number' => '9876500005'))))));
ok($r['status'] === 422, 'phone without a type refused');
$r = $c->post('create', array('c' => 'leads', 'record' => array_merge($mand, array('email' => 'm@example.com', 'phones' => array(array('label' => 'Mobile', 'number' => '123'))))));
ok($r['status'] === 422, 'invalid phone refused');
$okCt = array('id' => 'ctq1', 'name' => 'Asha', 'designation' => 'GM', 'department' => 'Ops', 'email' => 'asha@example.com', 'phones' => array(array('label' => 'Office', 'number' => '9876500006')));
$mk = function ($ct) use ($mand) { return array_merge($mand, array('id' => $mand['id'] . 'c', 'leadNo' => $mand['leadNo'] . 'c', 'email' => 'm@example.com', 'phones' => array(array('label' => 'Mobile', 'number' => '9876500005')), 'contacts' => array($ct))); };
foreach (array('designation', 'department', 'email') as $k) {
    $r = $c->post('create', array('c' => 'leads', 'record' => array_merge($mk(array_merge($okCt, array($k => ''))), array('id' => $mand['id'] . $k, 'leadNo' => $mand['leadNo'] . $k[2]))));
    ok($r['status'] === 200, "contact person without $k accepted (optional)");
}
$r = $c->post('create', array('c' => 'leads', 'record' => $mk(array_merge($okCt, array('phones' => array())))));
ok($r['status'] === 422 && $r['json']['code'] === 'PHONE_REQUIRED', 'contact person without a phone refused');
$r = $c->post('create', array('c' => 'leads', 'record' => $mk(array_merge($okCt, array('email' => 'nope')))));
ok($r['status'] === 422, 'contact person with bad email refused');
$r = $c->post('create', array('c' => 'leads', 'record' => $mk($okCt)));
ok($r['status'] === 200, 'complete contact person accepted');
$c->post('delete', array('c' => 'leads', 'id' => $mand['id'] . 'c'));
$r = $c->post('create', array('c' => 'leads', 'record' => array('id' => $ld, 'leadNo' => $uid, 'companyName' => 'Lead X', 'billing' => $srcBilling, 'companyId' => $co, 'status' => 'New', 'email' => 'x@example.com', 'phones' => array(array('label' => 'Mobile', 'number' => '9876500002')))));
ok($r['status'] === 200 && $r['json']['data']['companyId'] === $co, 'CREATE lead linked to the company');
$r = $c->post('create', array('c' => 'leads', 'record' => array('id' => $ld . '2', 'leadNo' => $uid . '2', 'companyName' => 'Bad link', 'email' => 'b@example.com', 'phones' => array(array('label' => 'Mobile', 'number' => '9876500003')), 'billing' => $srcBilling, 'companyId' => 'does_not_exist')));
ok($r['status'] === 409 && $r['json']['code'] === 'BAD_REFERENCE', 'foreign key to a missing company is refused');
$r = $c->post('remove', array('c' => 'companies', 'id' => $co));
ok($r['status'] === 409 && $r['json']['code'] === 'IN_USE', 'cannot delete a company that still has leads (RESTRICT)');
$r = $c->post('update', array('c' => 'leads', 'id' => $ld, 'patch' => array('companyId' => '')));
ok($r['status'] === 200 && $r['json']['data']['companyId'] === null, "'' reference becomes NULL");
$r = $c->post('remove', array('c' => 'leads', 'id' => $ld));
ok($r['status'] === 200 && $r['json']['previous']['id'] === $ld, 'DELETE lead returns the removed record');
$r = $c->data('get', array('c' => 'leads', 'id' => $ld));
ok($r['status'] === 200 && $r['json']['data'] === null, 'deleted record is gone (get -> null)');
$r = $c->post('update', array('c' => 'leads', 'id' => 'nope', 'patch' => array('x' => 1)));
ok($r['status'] === 404, 'update of a missing record -> 404');
// put = exact restore (what a failed multi-step change uses to roll back)
$prev = $c->data('get', array('c' => 'companies', 'id' => $co))['json']['data'];
$c->post('update', array('c' => 'companies', 'id' => $co, 'patch' => array('name' => 'changed', 'notes' => 'changed')));
$r = $c->post('put', array('c' => 'companies', 'record' => $prev));
$now = $c->data('get', array('c' => 'companies', 'id' => $co))['json']['data'];
ok($r['status'] === 200 && $now['name'] === $prev['name'] && $now['notes'] === $prev['notes'] && $now['createdAt'] === $prev['createdAt'], 'PUT restores a record exactly (rollback primitive)');

echo "== document counters ==\n";
$a = $c->post('next', array('key' => 'batch:2099-00'))['json']['data'];
$b = $c->post('next', array('key' => 'batch:2099-00'))['json']['data'];
ok($a === 1 && $b === 2, 'counter starts at 1 and increments');
// 25 parallel requests must all get different numbers
$mh = curl_multi_init(); $hs = array();
for ($i = 0; $i < 25; $i++) {
    $ch = curl_init($base . '/api/data.php');
    curl_setopt_array($ch, array(CURLOPT_RETURNTRANSFER => true, CURLOPT_COOKIEFILE => $c->jar, CURLOPT_POST => true,
        CURLOPT_HTTPHEADER => array('Content-Type: application/json', 'X-CSRF-Token: ' . $c->csrf), CURLOPT_POSTFIELDS => json_encode(array('action' => 'next', 'key' => 'batch:2099-00'))));
    curl_multi_add_handle($mh, $ch); $hs[] = $ch;
}
do { curl_multi_exec($mh, $run); curl_multi_select($mh); } while ($run > 0);
$nums = array();
foreach ($hs as $ch) { $j = json_decode(curl_multi_getcontent($ch), true); $nums[] = isset($j['data']) ? $j['data'] : null; }
ok(count(array_unique($nums)) === 25 && !in_array(null, $nums, true), '25 concurrent requests received 25 distinct numbers (' . min($nums) . '..' . max($nums) . ')');
$r = $c->post('next', array('key' => "a'; --"));
ok($r['status'] === 400, 'invalid counter key rejected');

echo "== audit log ==\n";
$r = $c->post('create', array('c' => 'activity', 'record' => array('id' => $uid . '_act', 'entity' => 'test', 'action' => 'x', 'summary' => 'hello', 'userName' => 'Somebody Else', 'userId' => 'spoofed')));
ok($r['status'] === 200 && $r['json']['data']['userName'] === 'Admin' && $r['json']['data']['userId'] !== 'spoofed', 'activity user is taken from the session, not the request');
ok($c->post('update', array('c' => 'activity', 'id' => $uid . '_act', 'patch' => array('summary' => 'edited')))['status'] === 403, 'audit log cannot be edited');
ok($c->post('remove', array('c' => 'activity', 'id' => $uid . '_act'))['status'] === 403, 'audit log cannot be deleted');

echo "== settings & flags ==\n";
$r = $c->post('save_doc', array('name' => 'settings', 'value' => array('company' => array('name' => 'ISTA Test'), 'salesSeeOwnOnly' => true)));
ok($r['status'] === 200, 'admin saves settings');
$r = $c->data('doc', array('name' => 'settings'));
ok($r['json']['data']['company']['name'] === 'ISTA Test', 'settings read back');
$c->post('save_doc', array('name' => 'flag.migr.apitest', 'value' => array('a' => 1)));
ok($c->data('doc', array('name' => 'flag.migr.apitest'))['json']['data']['a'] === 1, 'flag round-trips');
ok($c->post('save_doc', array('name' => 'users', 'value' => 1))['status'] === 403, 'arbitrary document names are refused');

echo "== roles are enforced server-side ==\n";
$md = new Client($base); $md->page(); $md->login('md', 'view123');
$r = $md->post('create', array('c' => 'companies', 'record' => array('id' => $uid . '_v', 'code' => $uid . 'v', 'name' => 'viewer co')));
ok($r['status'] === 403, 'viewer (read-only) cannot create');
ok($md->data('list', array('c' => 'companies'))['status'] === 200, 'viewer can read');
$pr = new Client($base); $pr->page(); $pr->login('ravi', 'prod123');
ok($pr->post('create', array('c' => 'leads', 'record' => array('id' => $uid . '_pl', 'leadNo' => $uid . 'pl', 'companyName' => 'x')))['status'] === 403, 'production user cannot create leads');
ok($pr->post('save_doc', array('name' => 'settings', 'value' => array()))['status'] === 403, 'production user cannot change settings');
ok($pr->req('GET', '/api/system.php?action=export')['status'] === 403, 'production user cannot export a backup');
$sa = new Client($base); $sa->page(); $sa->login('priya', 'sales123');
$r = $sa->post('create', array('c' => 'leads', 'record' => array('id' => $uid . '_sl', 'leadNo' => $uid . 'sl', 'companyName' => 'sales lead', 'email' => 's@example.com', 'phones' => array(array('label' => 'Mobile', 'number' => '9876500004')), 'billing' => $srcBilling)));
ok($r['status'] === 200, 'sales user can create leads');
$sa->post('remove', array('c' => 'leads', 'id' => $uid . '_sl'));
ok($sa->post('create', array('c' => 'users', 'record' => array('id' => $uid . '_u', 'username' => 'zz', 'name' => 'z', 'role' => 'admin', 'password' => 'abcdefgh')))['status'] === 403, 'sales user cannot create users');

echo "== user management ==\n";
$r = $c->post('create', array('c' => 'users', 'record' => array('id' => $uid . '_usr', 'username' => strtolower($uid), 'name' => 'Temp User', 'role' => 'sales', 'password' => 'TempPass123', 'active' => true, 'mustChangePassword' => true)));
ok($r['status'] === 200 && !isset($r['json']['data']['passHash']) && !isset($r['json']['data']['password']), 'admin creates a user (password hashed server-side)');
$t = new Client($base); $t->page();
ok($t->login(strtolower($uid), 'TempPass123')['status'] === 200, 'the new user can sign in');
$r = $t->req('POST', '/api/auth.php', array('action' => 'password', 'current' => 'nope', 'next' => 'NewPassw0rd!'));
ok($r['status'] === 422 && $r['json']['code'] === 'BAD_PASSWORD', 'password change needs the right current password');
$r = $t->req('POST', '/api/auth.php', array('action' => 'password', 'current' => 'TempPass123', 'next' => 'short'));
ok($r['status'] === 422, 'new password must be at least 8 characters');
$r = $t->req('POST', '/api/auth.php', array('action' => 'password', 'current' => 'TempPass123', 'next' => 'NewPassw0rd!'));
ok($r['status'] === 200, 'password change works');
$t2 = new Client($base); $t2->page();
ok($t2->login(strtolower($uid), 'TempPass123')['status'] === 401 && $t2->login(strtolower($uid), 'NewPassw0rd!')['status'] === 200, 'old password stops working, new one works');
$c->post('update', array('c' => 'users', 'id' => $uid . '_usr', 'patch' => array('active' => false)));
$t3 = new Client($base); $t3->page();
$r = $t3->login(strtolower($uid), 'NewPassw0rd!');
ok($r['status'] === 403 && $r['json']['code'] === 'DEACTIVATED', 'a deactivated user cannot sign in');
ok($t2->data('list', array('c' => 'leads'))['status'] === 401, 'an existing session of a deactivated user stops working immediately');
$admins = array_values(array_filter($c->data('list', array('c' => 'users'))['json']['data'], function ($u) { return $u['role'] === 'admin' && $u['active'] !== false; }));
$r = $c->post('update', array('c' => 'users', 'id' => $admins[0]['id'], 'patch' => array('role' => 'sales')));
ok(count($admins) !== 1 || $r['status'] === 409, 'the last active admin cannot be demoted');
$c->post('remove', array('c' => 'users', 'id' => $uid . '_usr'));

echo "== sign-in throttling ==\n";
$th = new Client($base); $th->page();
$codes = array();
for ($i = 0; $i < 10; $i++) $codes[] = $th->login('priya', 'bad' . $i)['status'];
ok(in_array(429, $codes, true), 'repeated failures lead to 429 (codes: ' . implode(',', $codes) . ')');
$r = $th->login('priya', 'sales123');
ok($r['status'] === 429, 'even the right password is refused while throttled');

Database::q('DELETE FROM login_attempts');

echo "== attachments ==\n";
$png = base64_decode('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==');
$tmp = tempnam(sys_get_temp_dir(), 'png'); file_put_contents($tmp, $png);
$r = $c->req('POST', '/api/files.php', array('action' => 'add', 'ownerType' => 'enquiry', 'ownerId' => $uid . '_e', 'accept' => 'image', 'file' => new CURLFile($tmp, 'image/png', 'pic.png')), array('multipart' => 1));
ok($r['status'] === 200 && $r['json']['data']['type'] === 'image/png' && $r['json']['data']['size'] === strlen($png), 'upload a PNG');
$fid = $r['json']['data']['id'];
$r = $c->req('GET', '/api/files.php?action=view&id=' . $fid);
ok($r['status'] === 200 && $r['body'] === $png && stripos($r['head'], 'image/png') !== false && stripos($r['head'], 'nosniff') !== false, 'file streams back unchanged with the right type');
ok($c->req('GET', '/api/files.php?action=list&ownerType=enquiry&ownerId=' . $uid . '_e')['json']['data'][0]['id'] === $fid, 'list by owner');
$anon = new Client($base);
ok($anon->req('GET', '/api/files.php?action=view&id=' . $fid)['status'] === 401, 'files need a signed-in user');
file_put_contents($tmp, "<?php echo 'x';");
$r = $c->req('POST', '/api/files.php', array('action' => 'add', 'ownerType' => 'enquiry', 'ownerId' => $uid . '_e', 'accept' => 'image', 'file' => new CURLFile($tmp, 'image/png', 'evil.png')), array('multipart' => 1));
ok($r['status'] === 422, 'a script renamed to .png is rejected (checked by content)');
file_put_contents($tmp, "%PDF-1.4\n%x");
$r = $c->req('POST', '/api/files.php', array('action' => 'add', 'ownerType' => 'enquiry', 'ownerId' => $uid . '_e', 'accept' => 'image', 'file' => new CURLFile($tmp, 'application/pdf', 'a.pdf')), array('multipart' => 1));
ok($r['status'] === 422, 'a PDF is refused where only images are allowed');
$r = $c->req('POST', '/api/files.php', array('action' => 'update', 'id' => $fid, 'patch' => array('caption' => 'my caption', 'ownerId' => $uid . '_e2')));
ok($r['status'] === 200 && $r['json']['data']['caption'] === 'my caption' && $r['json']['data']['ownerId'] === $uid . '_e2', 'caption / owner update');
ok($md->req('POST', '/api/files.php', array('action' => 'remove', 'id' => $fid))['status'] === 403, 'viewer cannot delete files');
$r = $c->req('POST', '/api/files.php', array('action' => 'remove', 'id' => $fid));
ok($r['status'] === 200 && $c->req('GET', '/api/files.php?action=view&id=' . $fid)['status'] === 404, 'delete removes the file');
@unlink($tmp);

echo "== backup / restore round trip ==\n";
$before = $c->data('snapshot')['json']['data'];
$exp = $c->req('GET', '/api/system.php?action=export');
ok($exp['status'] === 200 && $exp['json']['app'] === 'ista-crm' && count($exp['json']['collections']['users']) >= 1, 'export produces the backup format');
ok(isset($exp['json']['collections']['users'][0]['passHash']) && $exp['json']['collections']['users'][0]['passHash'] !== '', 'admin backup carries password hashes so logins survive a restore');
$r = $c->req('POST', '/api/system.php', array('action' => 'import', 'mode' => 'replace', 'backup' => $exp['json']));
ok($r['status'] === 200 && $r['json']['data']['integrity'] === array(), 'import (replace) succeeds with no integrity problems');
$after = $c->data('snapshot')['json']['data'];
$same = true;
foreach ($before as $coll => $rows) { if ($coll === 'activity') continue; if (json_encode($rows) !== json_encode($after[$coll])) { $same = false; echo "     differs: $coll\n"; foreach ($rows as $i => $r) { if (json_encode($r) !== json_encode($after[$coll][$i])) { echo '     A ' . (function($a,$b){$x=json_encode($a);$y=json_encode($b);$i=0;while($i<strlen($x)&&$x[$i]===$y[$i])$i++;return substr($x,max(0,$i-80),200);})($r,$after[$coll][$i]) . "\n     B " . substr(json_encode($after[$coll][$i]), 0, 500) . "\n"; break; } } } }
ok($same, 'every collection is identical after the round trip');
ok($c->login('admin', 'admin123')['status'] === 200, 'logins still work after a restore');
// import problems are repaired and reported, never fatal
$bad = $exp['json'];
$bad['collections']['leads'][] = array('id' => $uid . '_bl', 'leadNo' => 'DUPLICATE-1', 'companyName' => 'Orphan lead', 'companyId' => 'ghost', 'sourceId' => 'ghost2', 'phones' => array());
$bad['collections']['leads'][] = array('id' => $uid . '_bl2', 'leadNo' => 'DUPLICATE-1', 'companyName' => 'Dup number');
$r = $c->req('POST', '/api/system.php', array('action' => 'import', 'mode' => 'merge', 'backup' => $bad));
$w = $r['status'] === 200 ? implode(' | ', $r['json']['data']['warnings']) : '';
ok($r['status'] === 200 && strpos($w, "companyId 'ghost' not found") !== false && strpos($w, 'DUPLICATE-1-DUP2') !== false, 'merge import clears dangling links and renames duplicate numbers, with a report');
$c->post('remove', array('c' => 'leads', 'id' => $uid . '_bl')); $c->post('remove', array('c' => 'leads', 'id' => $uid . '_bl2'));
$r = $c->req('POST', '/api/system.php', array('action' => 'import', 'mode' => 'replace', 'backup' => array('app' => 'something-else', 'collections' => new stdClass())));
ok($r['status'] === 422, 'a file that is not an ISTA backup is refused');
$after2 = $c->data('snapshot')['json']['data'];
ok(count($after2['users']) === count($before['users']), 'a refused import changed nothing');

echo "== legacy (browser) password hashes ==\n";
$legacy = hash('sha256', 'ista|legacyuser|OldPass123');
$bk = array('app' => 'ista-crm', 'version' => 1, 'collections' => array('users' => array(array('id' => $uid . '_lg', 'name' => 'Legacy', 'username' => 'legacyuser', 'role' => 'viewer', 'passHash' => $legacy, 'active' => true))));
$r = $c->req('POST', '/api/system.php', array('action' => 'import', 'mode' => 'merge', 'backup' => $bk));
ok($r['status'] === 200, 'import a user with an old SHA-256 hash');
$lg = new Client($base); $lg->page();
ok($lg->login('legacyuser', 'OldPass123')['status'] === 200, 'the old password still works once');
$h = Database::q('SELECT password_hash FROM users WHERE id = ?', array($uid . '_lg'))->fetchColumn();
ok(strpos($h, '$2y$') === 0, 'and the stored hash was upgraded to bcrypt');
$c->post('remove', array('c' => 'users', 'id' => $uid . '_lg'));

echo "== account owner visibility (server side) ==\n";
$ua = $uid . '_ua'; $ub = $uid . '_ub';
foreach (array(array($ua, 'owna'), array($ub, 'ownb')) as $uu) {
    $r = $c->post('create', array('c' => 'users', 'record' => array('id' => $uu[0], 'username' => $uid . $uu[1], 'name' => 'Owner ' . $uu[1], 'role' => 'sales', 'password' => 'OwnerPass123', 'active' => true, 'mustChangePassword' => false)));
    ok($r['status'] === 200, 'test employee ' . $uu[1] . ' created');
}
$A = new Client($base); $A->page(); $A->login($uid . 'owna', 'OwnerPass123');
$B = new Client($base); $B->page(); $B->login($uid . 'ownb', 'OwnerPass123');
$tpl = $c->data('get', array('c' => 'leads', 'id' => $srcLead))['json']['data'];
$mkLead = function ($id, $owner) use ($tpl) { $x = $tpl; $x['id'] = $id; $x['leadNo'] = $id; $x['companyName'] = 'Own ' . $id; $x['ownerId'] = $owner; $x['status'] = 'New'; $x['companyId'] = null; unset($x['createdAt'], $x['updatedAt'], $x['seq']); return $x; };
$l1 = $uid . '_o1'; $l2 = $uid . '_o2'; $l3 = $uid . '_o3';
$r1 = $c->post('create', array('c' => 'leads', 'record' => $mkLead($l1, $ua)));
$r2 = $c->post('create', array('c' => 'leads', 'record' => $mkLead($l2, $ub)));
$r3 = $c->post('create', array('c' => 'leads', 'record' => $mkLead($l3, $ua)));
ok($r1['status'] === 200 && $r2['status'] === 200 && $r3['status'] === 200, 'admin creates customers and assigns an Account Owner (A, B, A)');
$ids = function ($cl, $coll) { $o = array(); foreach ($cl->data('list', array('c' => $coll))['json']['data'] as $x) $o[] = $x['id']; return $o; };
$la = $ids($A, 'leads'); $lb = $ids($B, 'leads'); $lad = $ids($c, 'leads');
ok(in_array($l1, $la) && in_array($l3, $la) && !in_array($l2, $la), 'employee A lists only the customers assigned to A');
ok(in_array($l2, $lb) && !in_array($l1, $lb) && !in_array($l3, $lb), 'employee B lists only the customers assigned to B');
ok(in_array($l1, $lad) && in_array($l2, $lad) && in_array($l3, $lad), 'admin sees all customers');
ok($A->data('get', array('c' => 'leads', 'id' => $l2))['json']['data'] === null, 'A cannot open B\'s customer by id (URL / API guessing)');
$snap = $A->data('snapshot')['json']['data'];
$sn = array(); foreach ($snap['leads'] as $x) $sn[] = $x['id'];
ok(in_array($l1, $sn) && !in_array($l2, $sn), 'the snapshot used by the dashboard is filtered too');
$r = $A->post('update', array('c' => 'leads', 'id' => $l2, 'patch' => array('notes' => 'hack')));
ok($r['status'] === 403 && $r['json']['code'] === 'NOT_YOUR_CUSTOMER', 'A cannot edit B\'s customer');
$r = $A->post('remove', array('c' => 'leads', 'id' => $l2));
ok($r['status'] === 403, 'A cannot delete B\'s customer');
$r = $A->post('update', array('c' => 'leads', 'id' => $l1, 'patch' => array('ownerId' => $ub)));
ok($r['status'] === 403 && $r['json']['code'] === 'OWNER_ADMIN_ONLY', 'an employee cannot hand their customer to someone else (only admin assigns owners)');
$l4 = $uid . '_o4';
$r = $A->post('create', array('c' => 'leads', 'record' => $mkLead($l4, $ub)));
ok($r['status'] === 200 && $r['json']['data']['ownerId'] === $ua, 'a customer an employee adds is always assigned to that employee');
// related records follow the customer
$call = array('id' => $uid . '_oc1', 'leadId' => $l1, 'outcome' => 'Connected', 'callAt' => gmdate('Y-m-d\TH:i:s\Z'), 'pipeline' => 'Current', 'ownerId' => $ua);
$r = $c->post('create', array('c' => 'calls', 'record' => $call));
ok($r['status'] === 200, 'a call is logged on A\'s customer');
ok(in_array($uid . '_oc1', $ids($A, 'calls')) && !in_array($uid . '_oc1', $ids($B, 'calls')), 'the call is visible to A only');
$r = $B->post('update', array('c' => 'calls', 'id' => $uid . '_oc1', 'patch' => array('notes' => 'x')));
ok($r['status'] === 403, 'B cannot change A\'s customer\'s call');
// ownership transfer
$r = $c->post('update', array('c' => 'leads', 'id' => $l1, 'patch' => array('ownerId' => $ub)));
ok($r['status'] === 200, 'admin transfers customer 1 from A to B');
ok(in_array($l1, $ids($B, 'leads')) && !in_array($l1, $ids($A, 'leads')), 'the customer moves to B and disappears from A');
ok(in_array($uid . '_oc1', $ids($B, 'calls')) && !in_array($uid . '_oc1', $ids($A, 'calls')), 'its history (calls) follows to B and leaves A — nothing deleted');
$kept = $c->data('get', array('c' => 'calls', 'id' => $uid . '_oc1'))['json']['data'];
ok($kept && $kept['ownerId'] === $ua, 'the call keeps its original author (history is preserved)');
// customers without an owner are admin-only
$l5 = $uid . '_o5';
$c->post('create', array('c' => 'leads', 'record' => $mkLead($l5, null)));
ok(!in_array($l5, $ids($A, 'leads')) && !in_array($l5, $ids($B, 'leads')) && in_array($l5, $ids($c, 'leads')), 'a customer with no Account Owner is visible to the admin only, until assigned');
foreach (array($l1, $l2, $l3, $l4, $l5) as $x) $c->post('remove', array('c' => 'leads', 'id' => $x));
Database::q('DELETE FROM calls WHERE id = ?', array($uid . '_oc1'));
foreach (array($ua, $ub) as $x) $c->post('remove', array('c' => 'users', 'id' => $x));

echo "== roles: add / rename / permissions / status / delete (database table) ==\n";
$rolesTable = true; try { Database::q('SELECT 1 FROM roles LIMIT 1'); } catch (Exception $e) { $rolesTable = false; }
ok($rolesTable, 'the roles table exists (run php bin/migrate.php)');
$nRoles = (int)Database::q('SELECT COUNT(*) FROM roles')->fetchColumn();
ok($nRoles >= 5 && (int)Database::q("SELECT COUNT(*) FROM roles WHERE id IN ('admin','sales','production','dispatch','viewer')")->fetchColumn() === 5, 'the five existing roles were migrated into the table with their ids');
$r = $c->req('POST', '/api/roles.php', array('action' => 'save', 'label' => 'Quality Checker ' . $uid, 'desc' => 'Views production only', 'perms' => array('production.view', 'orders.view')));
ok($r['status'] === 200 && strpos($r['json']['data']['key'], 'r_') === 0, 'admin adds a role (saved in the database)');
$rk = $r['json']['data']['key'];
ok((int)Database::q('SELECT COUNT(*) FROM roles WHERE id = ?', array($rk))->fetchColumn() === 1, 'the role row exists in the roles table');
$r = $c->req('POST', '/api/roles.php', array('action' => 'save', 'label' => strtoupper('Quality Checker ' . $uid), 'perms' => array()));
ok($r['status'] === 409 && $r['json']['code'] === 'ROLE_EXISTS', 'a role name can only be used once (any letter case)');
$r = $c->req('POST', '/api/roles.php', array('action' => 'save', 'label' => 'Bad perm', 'perms' => array('nope.nothing')));
ok($r['status'] === 422, 'an unknown permission is refused');
$r = $c->post('create', array('c' => 'users', 'record' => array('id' => $uid . '_rq', 'username' => $uid . 'rq', 'name' => 'Role Tester', 'role' => $rk, 'password' => 'RolePass1234', 'active' => true, 'mustChangePassword' => false)));
ok($r['status'] === 200, 'a user can be given the new role');
$Q = new Client($base); $Q->page(); $Q->login($uid . 'rq', 'RolePass1234');
$r = $Q->post('create', array('c' => 'leads', 'record' => array('id' => $uid . '_rql', 'leadNo' => 'x', 'companyName' => 'x')));
ok($r['status'] === 403, 'the new role only has the permissions it was given (cannot create customers)');
$r = $Q->req('POST', '/api/roles.php', array('action' => 'save', 'label' => 'Sneaky', 'perms' => array('settings.users')));
ok($r['status'] === 403, 'only an admin can manage roles');
// edit: rename + give a permission; the user keeps the role and gains the permission at once
$r = $c->req('POST', '/api/roles.php', array('action' => 'save', 'key' => $rk, 'label' => 'QC Lead ' . $uid, 'desc' => 'Renamed', 'perms' => array('production.view', 'orders.view', 'leads.create', 'leads.view'), 'active' => true));
ok($r['status'] === 200, 'admin renames the role and changes its permissions');
ok(Database::q('SELECT role FROM users WHERE id = ?', array($uid . '_rq'))->fetchColumn() === $rk && Database::q('SELECT name FROM roles WHERE id = ?', array($rk))->fetchColumn() === 'QC Lead ' . $uid, 'the user keeps the role (linked by id) and sees the new name');
$r = $Q->post('create', array('c' => 'leads', 'record' => array('id' => $uid . '_rql', 'leadNo' => 'x', 'companyName' => 'x')));
ok($r['status'] !== 403, 'the new permission works immediately (no longer forbidden)');
$Q->post('remove', array('c' => 'leads', 'id' => $uid . '_rql'));
// rename a built-in role
$old = Database::q("SELECT name FROM roles WHERE id = 'dispatch'")->fetchColumn();
$r = $c->req('POST', '/api/roles.php', array('action' => 'save', 'key' => 'dispatch', 'label' => 'Logistics Team', 'desc' => 'Renamed', 'perms' => array('dashboard.view', 'dispatch.view')));
ok($r['status'] === 200 && Database::q("SELECT COUNT(*) FROM users WHERE role = 'dispatch'")->fetchColumn() >= 0, 'an existing role can be renamed');
Database::q("UPDATE roles SET name = ?, permissions = ? WHERE id = 'dispatch'", array($old, json_encode(array('dashboard.view', 'companies.view', 'orders.view', 'production.view', 'dispatch.*', 'reports.view', 'reports.export', 'records.all'))));
Auth::resetRoles();
// admin protection
$r = $c->req('POST', '/api/roles.php', array('action' => 'remove', 'key' => 'admin'));
ok($r['status'] === 403, 'the Admin role cannot be deleted');
$r = $c->req('POST', '/api/roles.php', array('action' => 'save', 'key' => 'admin', 'label' => 'Admin', 'perms' => array(), 'active' => false));
ok($r['status'] === 200 && Database::q("SELECT active FROM roles WHERE id = 'admin'")->fetchColumn() == 1 && strpos(Database::q("SELECT permissions FROM roles WHERE id = 'admin'")->fetchColumn(), '*') !== false, 'the Admin role cannot be switched off or lose its full access');
// in use
$r = $c->req('POST', '/api/roles.php', array('action' => 'remove', 'key' => $rk));
ok($r['status'] === 409 && $r['json']['code'] === 'ROLE_IN_USE', 'a role that users have cannot be deleted (reassign them first)');
ok((int)Database::q('SELECT COUNT(*) FROM users WHERE id = ?', array($uid . '_rq'))->fetchColumn() === 1, 'and no user account is deleted by that attempt');
// inactive roles cannot be given to new users
$c->req('POST', '/api/roles.php', array('action' => 'save', 'key' => $rk, 'label' => 'QC Lead ' . $uid, 'perms' => array('dashboard.view'), 'active' => false));
$r = $c->post('create', array('c' => 'users', 'record' => array('id' => $uid . '_rq3', 'username' => $uid . 'rq3', 'name' => 'x', 'role' => $rk, 'password' => 'RolePass1234', 'active' => true)));
ok($r['status'] === 422 && $r['json']['code'] === 'ROLE_INACTIVE', 'an inactive role cannot be given to a new user');
$c->post('remove', array('c' => 'users', 'id' => $uid . '_rq'));
$r = $c->req('POST', '/api/roles.php', array('action' => 'remove', 'key' => $rk));
ok($r['status'] === 200 && (int)Database::q('SELECT COUNT(*) FROM roles WHERE id = ?', array($rk))->fetchColumn() === 0, 'once no user has it, the role is deleted from the table');
$r = $c->post('create', array('c' => 'users', 'record' => array('id' => $uid . '_rq2', 'username' => $uid . 'rq2', 'name' => 'x', 'role' => $rk, 'password' => 'RolePass1234', 'active' => true)));
ok($r['status'] === 422, 'a deleted role can no longer be given to a user');

echo "== cleanup ==\n";
$c->post('remove', array('c' => 'companies', 'id' => $co));
$c->post('remove', array('c' => 'leads', 'id' => $srcLead));
Database::q("DELETE FROM counters WHERE counter_key LIKE '%:2099-00'");
Database::q("DELETE FROM app_documents WHERE doc_key = 'flag.migr.apitest'");
Database::q('DELETE FROM login_attempts');
ok($c->data('get', array('c' => 'companies', 'id' => $co))['json']['data'] === null, 'test company removed');

echo "\n$pass passed, $fail failed\n";
exit($fail ? 1 : 0);
