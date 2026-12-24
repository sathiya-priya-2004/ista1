<?php
/**
 * Mobile numbers already in the CRM, for the customer import. It looks at EVERY customer and hotel, whoever they are
 * assigned to, and only ever answers "taken or not": no name, record or owner leaves this class. Nothing is written.
 */
class PhoneCheck
{
    /** Same rule as U.normPhone() in assets/js/core/util.js: digits only, last 10. */
    public static function norm($s)
    {
        $d = preg_replace('/\D/', '', is_scalar($s) ? (string)$s : '');
        return strlen($d) > 10 ? substr($d, -10) : $d;
    }

    /** Which of these numbers belong to an existing customer or hotel (their own numbers or a contact person's). */
    public static function taken(array $numbers)
    {
        $want = array();
        foreach ($numbers as $n) {
            $k = self::norm($n);
            if ($k !== '') $want[$k] = false;
        }
        if (!$want) return array();
        $mark = function ($list) use (&$want) {
            if (!is_array($list)) return;
            foreach ($list as $p) {
                $k = PhoneCheck::norm(is_object($p) ? (isset($p->number) ? $p->number : '') : $p);
                if ($k !== '' && isset($want[$k])) $want[$k] = true;
            }
        };
        foreach (array('leads', 'companies') as $table) {
            $st = Database::q("SELECT data FROM `$table`");
            while (($json = $st->fetchColumn()) !== false) {
                $r = json_decode((string)$json);
                if (!is_object($r)) continue;
                if (isset($r->phones)) $mark($r->phones);
                if (isset($r->contacts) && is_array($r->contacts)) foreach ($r->contacts as $c) if (is_object($c) && isset($c->phones)) $mark($c->phones);
            }
        }
        return array_map('strval', array_keys(array_filter($want)));
    }

    /** Refuse an imported customer whose Mobile number is already in the CRM. */
    public static function requireFree($rec)
    {
        $mobiles = array();
        foreach (isset($rec->phones) && is_array($rec->phones) ? $rec->phones : array() as $p) {
            if (is_object($p) && isset($p->number, $p->label) && $p->label === 'Mobile') $mobiles[] = $p->number;
        }
        if (self::taken($mobiles)) throw new ApiError(409, 'Mobile number already exists.', 'PHONE_TAKEN');
    }

    /** One imported row at a time: the check and the save of two imports cannot overlap. */
    public static function oneAtATime($fn)
    {
        $name = 'ista_import_phone:' . substr(md5((string)Database::q('SELECT DATABASE()')->fetchColumn()), 0, 12);
        if ((int)Database::q('SELECT GET_LOCK(?, 15)', array($name))->fetchColumn() !== 1) throw new ApiError(503, 'Another import is saving. Please try again in a moment.', 'BUSY');
        try {
            return call_user_func($fn);
        } finally {
            Database::q('SELECT RELEASE_LOCK(?)', array($name));
        }
    }
}
