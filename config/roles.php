<?php
/**
 * Role -> permission map. Single source of truth: enforced server-side by includes/Auth.php on every API call
 * and sent to the browser (window.APP.roles) only to shape menus and buttons.
 * Grant syntax: '*' everything · 'mod.*' every action of a module · '*.view' view of every module · 'mod.action'.
 */
return array(
    'admin' => array('label' => 'Admin', 'color' => 'bad', 'desc' => 'Full access, users, settings, overrides', 'perms' => array('*')),
    'sales' => array('label' => 'Sales / Customer Executive', 'color' => 'open', 'desc' => 'Customers, companies, enquiries, calls, quotations',
        'perms' => array('dashboard.view', 'leads.*', 'companies.*', 'enquiries.*', 'calls.*', 'quotations.*', 'orders.view', 'orders.create', 'orders.edit', 'orders.status', 'production.view', 'production.edit', 'dispatch.view', 'reports.view', 'reports.export', 'products.view')),
    'production' => array('label' => 'Production Manager', 'color' => 'warn', 'desc' => 'Production stages, design, packing, QC',
        'perms' => array('dashboard.view', 'companies.view', 'enquiries.view', 'orders.view', 'orders.status', 'production.*', 'dispatch.view', 'products.view', 'reports.view', 'reports.export', 'records.all')),
    'dispatch' => array('label' => 'Dispatch / Logistics', 'color' => 'info', 'desc' => 'Dispatch, LR copies, delivery, feedback',
        'perms' => array('dashboard.view', 'companies.view', 'orders.view', 'production.view', 'dispatch.*', 'reports.view', 'reports.export', 'records.all')),
    'viewer' => array('label' => 'Management / Viewer', 'color' => 'navy', 'desc' => 'Read-only dashboards and reports',
        'perms' => array('*.view', 'reports.export', 'records.all')),
);
