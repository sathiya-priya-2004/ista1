<?php
/**
 * Read-only call statistics for the Admin "Team Calling" page.
 *
 * Everything here is based on the call's own time (data.callAt, an ISO-8601 UTC string such as 2026-11-17T07:52:00.000Z),
 * NOT the record's created_at, so back-dated and future-dated calls count on the day they say they happened.
 * The callAt range is part of the WHERE of every query: calls are filtered first, aggregated afterwards.
 * callAt has no index, so a query reads every call row once (~3 microseconds per row); no schema change is made.
 *
 * The connected / unsuccessful grouping is NOT decided here: counts are returned per outcome and the browser groups them
 * with Svc.isConnected() (assets/js/core/services.js), the one place that owns that list.
 *
 * Duration is whatever the caller typed in (data.durationSec). These are CRM entries, not phone-system records.
 */
class TeamStats
{
    /**
     * Time ranges for one calendar day plus the current / previous clock hour, in the application's timezone (APP_TIMEZONE).
     * $now is passed in (never read from the request), which keeps the maths testable without any production override.
     * Bounds are returned as UTC "YYYY-MM-DDTHH:MM:SS" prefixes: they compare correctly (as text) with callAt values with
     * or without milliseconds, and the end of each range is exclusive.
     */
    public static function ranges($date, $now)
    {
        $tz = new DateTimeZone(date_default_timezone_get());
        $d = DateTime::createFromFormat('!Y-m-d', (string)$date, $tz);
        $errs = DateTime::getLastErrors();
        if (!$d || ($errs && ($errs['warning_count'] || $errs['error_count'])) || $d->format('Y-m-d') !== $date) throw new ApiError(422, 'Pick a valid date.', 'BAD_DATE');
        $dayStart = clone $d; $dayEnd = clone $d; $dayEnd->modify('+1 day');
        $n = new DateTime('@' . (int)$now); $n->setTimezone($tz);
        $hourStart = clone $n; $hourStart->setTime((int)$n->format('H'), 0, 0);
        $hourEnd = clone $hourStart; $hourEnd->modify('+1 hour');
        $prevStart = clone $hourStart; $prevStart->modify('-1 hour');
        $iso = function ($dt) { return gmdate('Y-m-d\TH:i:s', $dt->getTimestamp()); };
        return array(
            'timezone' => $tz->getName(),
            'date' => $date,
            'isToday' => $date === $n->format('Y-m-d'),
            'hourKey' => $n->format('Y-m-d H'),   // changes when the clock hour changes in the app timezone (the page re-reads then)
            'day' => array($iso($dayStart), $iso($dayEnd)),
            'hour' => array($iso($hourStart), $iso($hourEnd)),
            'prevHour' => array($iso($prevStart), $iso($hourStart)),
            'labels' => array(
                'hour' => $hourStart->format('H:i') . '–' . $hourEnd->format('H:i'),
                'prevHour' => $prevStart->format('H:i') . '–' . $hourStart->format('H:i'),
            ),
        );
    }

    /** The people the page lists: active, non-admin users whose role may log calls (so employees with zero calls still show). */
    public static function employees()
    {
        $out = array();
        foreach (Database::q('SELECT * FROM users ORDER BY name')->fetchAll() as $row) {
            $u = Repository::decode('users', $row);
            if ($u->active === false || $u->role === 'admin' || !Auth::roleCan($u->role, 'calls.create')) continue;
            $out[] = array('id' => $u->id, 'name' => $u->name, 'role' => $u->role);
        }
        return $out;
    }

    /** One scan of the calls table: per owner and outcome, the day's calls, the manually logged seconds, the last call time, and the two hour counts. */
    public static function overview($date, $now)
    {
        $r = self::ranges($date, $now);
        $emps = self::employees();
        $ids = array(); foreach ($emps as $e) $ids[$e['id']] = true;

        $from = $r['day'][0];
        if ($r['isToday'] && $r['prevHour'][0] < $from) $from = $r['prevHour'][0];   // the previous hour may be late yesterday
        $to = $r['day'][1];
        $inD = 'cat >= ? AND cat < ?';
        $sql = "SELECT owner_id, outcome, SUM($inD) AS c, SUM(IF($inD, dur, 0)) AS dur, MAX(IF($inD, cat, NULL)) AS last_at, SUM(cat >= ? AND cat < ?) AS cur, SUM(cat >= ? AND cat < ?) AS prev
                FROM (SELECT owner_id, outcome, JSON_VALUE(data, '\$.callAt') AS cat, COALESCE(CAST(JSON_VALUE(data, '\$.durationSec') AS UNSIGNED), 0) AS dur FROM calls) t
                WHERE cat >= ? AND cat < ? GROUP BY owner_id, outcome";
        $p = array($r['day'][0], $r['day'][1], $r['day'][0], $r['day'][1], $r['day'][0], $r['day'][1], $r['hour'][0], $r['hour'][1], $r['prevHour'][0], $r['prevHour'][1], $from, $to);
        $rows = array();
        $mk = function () { return array('calls' => 0, 'durationSec' => 0, 'lastCallAt' => null, 'byOutcome' => new stdClass()); };
        $per = array(); foreach ($emps as $e) $per[$e['id']] = $mk();
        $other = $mk(); $hourNow = 0; $hourPrev = 0;
        foreach (Database::q($sql, $p)->fetchAll() as $row) {
            $hourNow += (int)$row['cur']; $hourPrev += (int)$row['prev'];
            $c = (int)$row['c']; if ($c === 0) continue;
            $oid = $row['owner_id'];
            $t = ($oid !== null && isset($ids[$oid])) ? $per[$oid] : $other;
            $t['calls'] += $c; $t['durationSec'] += (int)$row['dur'];
            if ($row['last_at'] && ($t['lastCallAt'] === null || $row['last_at'] > $t['lastCallAt'])) $t['lastCallAt'] = $row['last_at'];
            $oc = (string)$row['outcome']; $t['byOutcome']->$oc = (isset($t['byOutcome']->$oc) ? $t['byOutcome']->$oc : 0) + $c;
            if ($oid !== null && isset($ids[$oid])) $per[$oid] = $t; else $other = $t;
        }
        foreach ($emps as $e) $rows[] = array_merge($e, $per[$e['id']]);
        return array(
            'ranges' => array('timezone' => $r['timezone'], 'date' => $r['date'], 'isToday' => $r['isToday'], 'hourKey' => $r['hourKey'], 'hour' => $r['labels']['hour'], 'prevHour' => $r['labels']['prevHour']),
            'employees' => $rows,
            'other' => $other,   // calls by admins, deactivated users or nobody: kept so the cards always add up
            'hourCalls' => $r['isToday'] ? $hourNow : null,
            'prevHourCalls' => $r['isToday'] ? $hourPrev : null,
            'serverNow' => gmdate('Y-m-d\TH:i:s\Z', (int)$now),
            'token' => self::token(),
        );
    }

    /** Cheap change detector for the 8-second poll: the newest call row's sequence number (index read, no scan). Edits and deletes are picked up by the 60 s refresh. */
    public static function token()
    {
        return (string)(int)Database::q('SELECT MAX(seq) FROM calls')->fetchColumn();
    }

    /** One employee's calls for one day (newest first), with the customer's name. */
    public static function employeeCalls($userId, $date, $now)
    {
        if (!is_string($userId) || !preg_match('/^[A-Za-z0-9_\-]{1,64}$/', $userId)) throw new ApiError(422, 'Pick a valid employee.', 'BAD_EMPLOYEE');
        $emp = null; foreach (self::employees() as $e) if ($e['id'] === $userId) $emp = $e;
        if (!$emp) throw new ApiError(404, 'Employee not found.', 'NOT_FOUND');
        $r = self::ranges($date, $now);
        $sql = "SELECT c.id, c.outcome, c.company_id, c.lead_id, c.data, co.name AS co_name, l.company_name AS lead_name
                FROM calls c LEFT JOIN companies co ON co.id = c.company_id LEFT JOIN leads l ON l.id = c.lead_id
                WHERE c.owner_id = ? AND JSON_VALUE(c.data, '\$.callAt') >= ? AND JSON_VALUE(c.data, '\$.callAt') < ?
                ORDER BY JSON_VALUE(c.data, '\$.callAt') DESC";
        $calls = array();
        foreach (Database::q($sql, array($userId, $r['day'][0], $r['day'][1]))->fetchAll() as $row) {
            $d = json_decode($row['data']); if (!is_object($d)) $d = new stdClass();
            $g = function ($k) use ($d) { return isset($d->$k) && $d->$k !== '' ? $d->$k : null; };
            $calls[] = array(
                'id' => $row['id'], 'callAt' => $g('callAt'), 'outcome' => $row['outcome'],
                'customer' => $row['company_id'] ? $row['co_name'] : $row['lead_name'],
                'customerId' => $row['company_id'] ? $row['company_id'] : $row['lead_id'], 'customerType' => $row['company_id'] ? 'company' : 'lead',
                'durationSec' => $g('durationSec'), 'interest' => $g('interest'), 'customerResponse' => $g('customerResponse'), 'responseNote' => $g('responseNote'),
                'notes' => $g('notes'), 'remarks' => $g('remarks'), 'nextFollowUp' => $g('nextFollowUp'), 'nextFollowUpTime' => $g('nextFollowUpTime'),
            );
        }
        return array(
            'employee' => $emp,
            'ranges' => array('timezone' => $r['timezone'], 'date' => $r['date'], 'isToday' => $r['isToday'], 'hourKey' => $r['hourKey']),
            'calls' => $calls, 'serverNow' => gmdate('Y-m-d\TH:i:s\Z', (int)$now), 'token' => self::token(),
        );
    }
}
