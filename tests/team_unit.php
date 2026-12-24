<?php
/**
 * Time-range maths of the Team Calling page (no database access, nothing is written).
 *   php tests/team_unit.php
 * The current time is an explicit argument of TeamStats::ranges(), so every boundary is tested with a fixed clock.
 */
if (PHP_SAPI !== 'cli') { http_response_code(404); exit; }
require_once __DIR__ . '/../includes/bootstrap.php';
require_once __DIR__ . '/../includes/TeamStats.php';
date_default_timezone_set('Asia/Kolkata');   // the app's APP_TIMEZONE default
$pass = 0; $fail = 0;
function ok($c, $m) { global $pass, $fail; if ($c) { $pass++; echo "  ok   $m\n"; } else { $fail++; echo "  FAIL $m\n"; } }
function at($s) { return strtotime($s . ' Asia/Kolkata'); }

$r = TeamStats::ranges('2026-11-18', at('2026-11-18 10:20:00'));
ok($r['day'] === array('2026-11-17T18:30:00', '2026-11-18T18:30:00'), 'day = midnight to midnight in Asia/Kolkata (UTC 18:30 to 18:30): ' . json_encode($r['day']));
ok($r['hour'] === array('2026-11-18T04:30:00', '2026-11-18T05:30:00') && $r['labels']['hour'] === '10:00–11:00', 'current hour at 10:20 is 10:00–11:00 local');
ok($r['prevHour'] === array('2026-11-18T03:30:00', '2026-11-18T04:30:00') && $r['labels']['prevHour'] === '09:00–10:00', 'previous hour at 10:20 is 09:00–10:00 local');
ok($r['isToday'] === true && $r['hourKey'] === '2026-11-18 10', 'isToday and hour key');

$r = TeamStats::ranges('2026-11-18', at('2026-11-18 00:20:00'));
ok($r['prevHour'] === array('2026-11-17T17:30:00', '2026-11-17T18:30:00') && $r['labels']['prevHour'] === '23:00–00:00', 'at 00:20 the previous hour is 23:00–00:00 of the day before (before the day start)');
ok($r['prevHour'][0] < $r['day'][0], 'so the previous hour lies outside today\'s day range (the query widens its scan for it)');

$r = TeamStats::ranges('2026-11-18', at('2026-11-18 10:00:00'));
ok($r['hour'][0] === '2026-11-18T04:30:00', 'exactly 10:00:00 belongs to the 10:00 hour');
$r = TeamStats::ranges('2026-11-18', at('2026-11-18 09:59:59'));
ok($r['hour'][0] === '2026-11-18T03:30:00' && $r['hour'][1] === '2026-11-18T04:30:00', '09:59:59 still belongs to the 09:00 hour');
$r = TeamStats::ranges('2026-11-18', at('2026-11-18 23:59:59'));
ok($r['hour'][1] === '2026-11-18T18:30:00' && $r['hour'][1] === $r['day'][1], 'the 23:00 hour ends exactly where the day ends (end is exclusive)');

$r = TeamStats::ranges('2026-11-10', at('2026-11-18 10:20:00'));
ok($r['isToday'] === false && $r['day'] === array('2026-11-09T18:30:00', '2026-11-10T18:30:00'), 'a past date is not today and has its own midnight-to-midnight range');
// text comparison with callAt values (with or without milliseconds): start inclusive, end exclusive
$in = function ($v, $rg) { return $v >= $rg[0] && $v < $rg[1]; };
ok($in('2026-11-17T18:30:00.000Z', $r['day']) === false && $in('2026-11-09T18:30:00.000Z', $r['day']) && $in('2026-11-09T18:30:00Z', $r['day']) && $in('2026-11-10T18:29:59.999Z', $r['day']) && !$in('2026-11-10T18:30:00.000Z', $r['day']), 'callAt strings with and without milliseconds compare correctly at the day edges');

foreach (array('2026-02-30', '2026-13-01', 'abc', '2026-1-1', '', '2026-11-18 10:00') as $bad) {
    try { TeamStats::ranges($bad, time()); ok(false, "date '$bad' rejected"); } catch (ApiError $e) { ok($e->status === 422, "date '$bad' rejected (422)"); }
}
try { TeamStats::employeeCalls('x; DROP TABLE users', '2026-11-18', time()); ok(false, 'bad employee id rejected'); } catch (ApiError $e) { ok($e->status === 422, 'a malformed employee id is rejected before any query (422)'); }

echo "\n$pass passed, $fail failed\n";
exit($fail ? 1 : 0);
