<?php
/**
 * Account-owner based data visibility.
 *
 * A customer (lead) or hotel (company) has one Account Owner (owner_id). Everything that belongs to that customer — enquiries, quotations,
 * orders, production batches, delivery records, calls, follow-ups and their files — is visible to that owner only. Users with the
 * `records.all` permission (Admin, and the read-only Management viewer) see everything. The user's role (Sales / Production / Dispatch …) does
 * NOT decide whose data is visible; it only decides which actions and modules are allowed (config/roles.php).
 *
 * A record with no owner is visible to those who see everything only, until an admin assigns one.
 * Changing the owner of a customer / hotel moves all of its records at once, because they are always looked up through the customer.
 */
class Visibility
{
    /** collections whose rows belong to a customer / hotel (companyId / leadId) */
    private static $related = array('enquiries', 'quotations', 'orders', 'batches', 'dispatches', 'calls', 'followUps');
    private static $tables = array('enquiries' => 'enquiries', 'quotations' => 'quotations', 'orders' => 'orders', 'batches' => 'batches', 'dispatches' => 'dispatches', 'calls' => 'calls', 'followUps' => 'follow_ups',
        'companies' => 'companies', 'leads' => 'leads');
    private static $cache = null;

    public static function seesAll()
    {
        return Auth::can('records.all');
    }
    public static function me()
    {
        $u = Auth::user();
        return $u ? $u->id : null;
    }
    public static function reset() { self::$cache = null; self::$actCache = array(); }

    /* ── activity log ──────────────────────────────────────────────
     * 1. Everyone sees their own actions.
     * 2. Account and settings entries (anything about users or settings) need the `activity.view` permission.
     * 3. Every other entry is about a record: users with `records.all` see it, others only when its hotel / customer is
     *    assigned to them. An entry that cannot be traced to a hotel (deleted record, product, import…) is not shown to them.
     * So an Admin (both permissions) sees everything. Entries are only filtered on the way out; nothing is changed. */
    private static $accountEntities = array('user', 'settings');
    private static $entityTables = array('enquiry' => 'enquiries', 'quotation' => 'quotations', 'order' => 'orders', 'production' => 'batches', 'batch' => 'batches', 'dispatch' => 'dispatches', 'call' => 'calls', 'followUp' => 'follow_ups');
    private static $actCache = array();

    private static function seesWholeLog() { return self::seesAll() && Auth::can('activity.view'); }

    /** array(companyId, leadId) of the record an entry is about, or null */
    private static function entryRecord($entity, $id)
    {
        if (!isset(self::$entityTables[$entity])) return null;
        $t = self::$entityTables[$entity];
        if (!isset(self::$actCache[$t])) {
            self::$actCache[$t] = array();
            foreach (Database::q('SELECT id, company_id, lead_id FROM `' . $t . '`')->fetchAll() as $r) self::$actCache[$t][$r['id']] = array($r['company_id'], $r['lead_id']);
        }
        return isset(self::$actCache[$t][$id]) ? self::$actCache[$t][$id] : null;
    }

    /** is the hotel / customer an entry is about assigned to this user? */
    private static function entryAssignedTo($rec, $me)
    {
        $o = self::owners();
        $entity = (string)self::prop($rec, 'entity'); $id = (string)self::prop($rec, 'entityId');
        $cust = (string)self::prop($rec, 'companyId');   // holds the hotel id, or the customer (lead) id before conversion
        if ($cust !== '' && array_key_exists($cust, $o['companies'])) return $o['companies'][$cust] === $me;
        if ($cust !== '' && array_key_exists($cust, $o['leads'])) return self::customerOwner(null, $cust) === $me;
        if ($entity === 'company') return array_key_exists($id, $o['companies']) && $o['companies'][$id] === $me;
        if ($entity === 'lead') return array_key_exists($id, $o['leads']) && self::customerOwner(null, $id) === $me;
        $r = self::entryRecord($entity, $id);
        return $r !== null && ($r[0] || $r[1]) && self::customerOwner($r[0], $r[1]) === $me;
    }

    public static function activityVisible($rec)
    {
        $me = self::me(); if (!$me) return false;
        if (self::seesWholeLog() || self::prop($rec, 'userId') === $me) return true;
        if (in_array(self::prop($rec, 'entity'), self::$accountEntities, true)) return Auth::can('activity.view');
        return self::seesAll() || self::entryAssignedTo($rec, $me);
    }

    /** id => owner id for hotels and customers (loaded once per request) */
    private static function owners()
    {
        if (self::$cache === null) {
            $c = array('companies' => array(), 'leads' => array(), 'leadCompany' => array());
            foreach (Database::q('SELECT id, owner_id FROM companies')->fetchAll() as $r) $c['companies'][$r['id']] = $r['owner_id'];
            foreach (Database::q('SELECT id, owner_id, company_id FROM leads')->fetchAll() as $r) { $c['leads'][$r['id']] = $r['owner_id']; if ($r['company_id']) $c['leadCompany'][$r['id']] = $r['company_id']; }
            self::$cache = $c;
        }
        return self::$cache;
    }
    /** the Account Owner of the customer a record belongs to (null = nobody) */
    public static function customerOwner($companyId, $leadId)
    {
        $o = self::owners();
        if ($companyId) return isset($o['companies'][$companyId]) ? $o['companies'][$companyId] : null;
        if ($leadId) {
            if (isset($o['leadCompany'][$leadId]) && isset($o['companies'][$o['leadCompany'][$leadId]])) return $o['companies'][$o['leadCompany'][$leadId]];
            return isset($o['leads'][$leadId]) ? $o['leads'][$leadId] : null;
        }
        return null;
    }
    private static function prop($rec, $k) { return is_object($rec) ? (isset($rec->$k) ? $rec->$k : null) : (isset($rec[$k]) ? $rec[$k] : null); }

    /** may the signed-in user see this record? (decoded record object) */
    public static function visible($coll, $rec)
    {
        if ($coll === 'activity') return self::activityVisible($rec);
        if (self::seesAll()) return true;
        $me = self::me(); if (!$me) return false;
        if ($coll === 'companies') return self::prop($rec, 'ownerId') === $me;
        if ($coll === 'leads') {
            $owner = self::customerOwner(self::prop($rec, 'companyId'), null);
            return ($owner !== null ? $owner : self::prop($rec, 'ownerId')) === $me;
        }
        if (!in_array($coll, self::$related, true)) return true;
        $co = self::prop($rec, 'companyId'); $le = self::prop($rec, 'leadId');
        if (!$co && !$le) return false;
        return self::customerOwner($co, $le) === $me;
    }
    public static function filter($coll, $rows)
    {
        if ($coll === 'activity') {
            if (self::seesWholeLog()) return $rows;
        } else {
            if (self::seesAll()) return $rows;
            if ($coll !== 'companies' && $coll !== 'leads' && !in_array($coll, self::$related, true)) return $rows;
        }
        $out = array();
        foreach ($rows as $r) if (self::visible($coll, $r)) $out[] = $r;
        return $out;
    }
    public static function filterSnapshot($snap)
    {
        if (isset($snap->activity)) $snap->activity = self::filter('activity', $snap->activity);   // also applies to records.all roles
        if (self::seesAll()) return $snap;
        foreach (array_merge(array('companies', 'leads'), self::$related) as $c) if (isset($snap->$c)) $snap->$c = self::filter($c, $snap->$c);
        return $snap;
    }
    /** throws 403 unless the user may see (and so change) the record */
    public static function requireVisible($coll, $rec)
    {
        if ($rec !== null && !self::visible($coll, $rec)) throw new ApiError(403, 'This record belongs to another account owner.', 'NOT_YOUR_CUSTOMER');
    }

    /** a file belongs to an enquiry / quotation / order / batch …; allowed when that record's customer is the user's (files that belong to nothing, e.g. product images, are open) */
    public static function fileVisible($row)
    {
        if (self::seesAll()) return true;
        $map = array('enquiry' => 'enquiries', 'enquiryItem' => null, 'quotation' => 'quotations', 'order' => 'orders', 'batch' => 'batches', 'packing' => 'batches', 'logistics' => 'batches', 'design' => 'batches', 'qc' => 'batches',
            'dispatch' => 'dispatches', 'company' => 'companies', 'lead' => 'leads');
        $pairs = array(array($row['parent_type'], $row['parent_id']), array($row['owner_type'], $row['owner_id']));
        foreach ($pairs as $p) {
            $t = $p[0]; $id = $p[1];
            if (!$t || !$id || !isset($map[$t]) || $map[$t] === null) continue;
            $coll = $map[$t];
            $r = Repository::get($coll, $id);
            if (!$r) continue;
            return self::visible($coll, $r);
        }
        return true;
    }
    public static function fileVisibleFor($ownerType, $ownerId, $parentType, $parentId)
    {
        return self::fileVisible(array('owner_type' => $ownerType, 'owner_id' => $ownerId, 'parent_type' => $parentType, 'parent_id' => $parentId));
    }
}
