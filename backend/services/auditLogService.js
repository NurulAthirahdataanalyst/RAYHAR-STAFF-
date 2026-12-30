/**
 * Shared immutable audit logging service for System Activity (audit_logs table).
 * Used by both backend/routes/multiCompanyRoutes.js and backend/server.js.
 */

function decodeHeaderValue(val) {
  if (!val) return null;
  try {
    return decodeURIComponent(String(val));
  } catch {
    return String(val);
  }
}

/**
 * Resolve the company_id associated with a target user_id.
 * Preference order:
 *   1. Active default company_user_roles record
 *   2. Any active company_user_roles record
 *   3. Branch's company_id from profiles.branch -> branches.company_id
 *   4. fallbackCompanyId (or 1)
 */
async function resolveCompanyIdForUser(pgPool, userId, fallbackCompanyId = null) {
  const fallback = Number.isFinite(Number(fallbackCompanyId)) && Number(fallbackCompanyId) > 0
    ? Number(fallbackCompanyId)
    : 1;

  if (!pgPool || !userId) return fallback;

  try {
    const curRes = await pgPool.query(
      `SELECT company_id
       FROM company_user_roles
       WHERE user_id = $1 AND company_id IS NOT NULL
       ORDER BY (status = 'active') DESC, is_default DESC, updated_at DESC NULLS LAST, id DESC
       LIMIT 1`,
      [String(userId)]
    );
    if (curRes.rows && curRes.rows.length > 0 && curRes.rows[0].company_id) {
      return Number(curRes.rows[0].company_id);
    }

    const branchRes = await pgPool.query(
      `SELECT b.company_id
       FROM profiles p
       JOIN branches b ON UPPER(TRIM(b.code)) = UPPER(TRIM(p.branch))
       WHERE p.user_id = $1 AND b.company_id IS NOT NULL
       LIMIT 1`,
      [String(userId)]
    );
    if (branchRes.rows && branchRes.rows.length > 0 && branchRes.rows[0].company_id) {
      return Number(branchRes.rows[0].company_id);
    }
  } catch (err) {
    console.warn('resolveCompanyIdForUser warning:', err.message);
  }

  return fallback;
}

/**
 * Write an immutable audit entry into audit_logs.
 * Non-blocking on failure (logs a warning and never throws).
 *
 * @param {import('pg').Pool} pgPool
 * @param {import('express').Request} req
 * @param {Object} opts
 * @param {string} opts.category
 * @param {string} opts.description
 * @param {any} [opts.oldValues]
 * @param {any} [opts.newValues]
 * @param {number|null} [opts.companyId]
 * @param {{ id?: string, name?: string, role?: string } | null} [opts.operator]
 */
async function logAudit(pgPool, req, {
  category,
  description,
  oldValues = null,
  newValues = null,
  companyId = null,
  operator = null,
} = {}) {
  if (!pgPool || !category || !description) return;

  try {
    const headers = req?.headers || {};
    const body = req?.body || {};
    const user = req?.user || {};

    const rawOpName = decodeHeaderValue(headers['x-operator-name']);
    const rawOpRole = decodeHeaderValue(headers['x-operator-role']);
    const rawOpId = headers['x-operator-id'] || headers['x-user-id'] || null;

    const operatorId = String(
      operator?.id ||
      user.user_id ||
      user.userId ||
      user.id ||
      rawOpId ||
      body.operatorId ||
      body.approver_id ||
      'system'
    );
    const operatorName = String(
      operator?.name ||
      user.full_name ||
      user.name ||
      rawOpName ||
      body.operatorName ||
      body.approver_name ||
      body.approvedBy ||
      'HR Admin'
    );
    const operatorRole = String(
      operator?.role ||
      user.role ||
      rawOpRole ||
      body.operatorRole ||
      body.approver_role ||
      body.changer_role ||
      'hr_admin'
    );

    const ip = headers['x-forwarded-for'] || req?.socket?.remoteAddress || '127.0.0.1';
    const ua = headers['user-agent'] || '';

    const normalizedCompanyId =
      companyId !== null && companyId !== undefined && Number.isFinite(Number(companyId)) && Number(companyId) > 0
        ? Number(companyId)
        : null;

    await pgPool.query(
      `INSERT INTO audit_logs (
        operator_id, operator_name, operator_role, company_id,
        action_category, action_description, old_values, new_values,
        ip_address, user_agent
      )
      VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10);`,
      [
        operatorId,
        operatorName,
        operatorRole,
        normalizedCompanyId,
        String(category),
        String(description),
        oldValues ? JSON.stringify(oldValues) : null,
        newValues ? JSON.stringify(newValues) : null,
        String(ip),
        String(ua),
      ]
    );
  } catch (err) {
    console.warn('Audit log write error:', err.message);
  }
}

/**
 * Helper SQL snippet to resolve company_id for a given user_id expression.
 */
function companyIdSubquery(userIdExpr) {
  return `COALESCE(
    (SELECT cur.company_id
     FROM company_user_roles cur
     WHERE cur.user_id = ${userIdExpr} AND cur.company_id IS NOT NULL
     ORDER BY (cur.status = 'active') DESC, cur.is_default DESC, cur.updated_at DESC NULLS LAST, cur.id DESC
     LIMIT 1),
    (SELECT b.company_id
     FROM profiles p_b
     JOIN branches b ON UPPER(TRIM(b.code)) = UPPER(TRIM(p_b.branch))
     WHERE p_b.user_id = ${userIdExpr} AND b.company_id IS NOT NULL
     LIMIT 1),
    1
  )`;
}

/**
 * One-time idempotent backfill of historical Approval & Personnel records into audit_logs.
 * Uses unique column `source_ref` with `ON CONFLICT (source_ref) DO NOTHING` so re-running
 * across restarts or deploys is completely safe and never duplicates rows.
 */
async function backfillHistoricalAuditLogs(pgPool) {
  if (!pgPool) return;

  try {
    await pgPool.query(`ALTER TABLE audit_logs ADD COLUMN IF NOT EXISTS source_ref VARCHAR(255);`);
    await pgPool.query(`
      CREATE UNIQUE INDEX IF NOT EXISTS idx_audit_logs_source_ref
      ON audit_logs (source_ref)
      WHERE source_ref IS NOT NULL;
    `);
  } catch (err) {
    console.warn('audit_logs source_ref setup warning:', err.message);
    return;
  }

  const runBatch = async (label, sql) => {
    try {
      const res = await pgPool.query(sql);
      if (res && res.rowCount > 0) {
        console.log(`✓ Backfilled ${res.rowCount} historical audit log(s): ${label}`);
      }
    } catch (err) {
      console.warn(`Audit backfill (${label}) skipped:`, err.message);
    }
  };

  // 1. Historical leave_approvals rows
  await runBatch(
    'leave_approvals',
    `INSERT INTO audit_logs (
       operator_id, operator_name, operator_role, company_id,
       action_category, action_description, old_values, new_values,
       ip_address, user_agent, created_at, source_ref
     )
     SELECT
       COALESCE(NULLIF(la.approver_id, ''), 'system'),
       COALESCE(ap.full_name, NULLIF(la.approver_id, ''), 'Approver'),
       COALESCE(NULLIF(la.approver_role, ''), ap.role, 'approver'),
       ${companyIdSubquery('lr.user_id')},
       CASE
         WHEN LOWER(COALESCE(la.status, '')) = 'rejected' THEN 'APPROVAL_LEAVE_REJECTED'
         WHEN LOWER(COALESCE(la.status, '')) = 'approved' AND LOWER(COALESCE(lr.status, '')) = 'approved' THEN 'APPROVAL_LEAVE_APPROVED'
         ELSE 'APPROVAL_LEAVE_STEP'
       END,
       CONCAT(
         CASE
           WHEN LOWER(COALESCE(la.status, '')) = 'rejected' THEN 'Rejected '
           WHEN LOWER(COALESCE(la.status, '')) = 'approved' AND LOWER(COALESCE(lr.status, '')) = 'approved' THEN 'Approved '
           ELSE 'Approved step for '
         END,
         COALESCE(lr.leave_type, 'Leave'),
         ' (', COALESCE(lr.days::text, '0'), 'd, ',
         TO_CHAR(lr.start_date, 'YYYY-MM-DD'),
         CASE WHEN lr.end_date IS NOT NULL AND lr.end_date <> lr.start_date THEN CONCAT(' to ', TO_CHAR(lr.end_date, 'YYYY-MM-DD')) ELSE '' END,
         ') for ',
         COALESCE(emp.full_name, lr.user_id), ' (', lr.user_id, ') — Status: ', COALESCE(la.status, lr.status),
         CASE WHEN COALESCE(TRIM(la.remarks), '') <> '' THEN CONCAT(' — Remarks: ', TRIM(la.remarks)) ELSE '' END
       ),
       NULL,
       jsonb_build_object(
         'leave_id', lr.leave_id,
         'employee_id', lr.user_id,
         'employee_name', COALESCE(emp.full_name, lr.user_id),
         'leave_type', lr.leave_type,
         'days', lr.days,
         'start_date', TO_CHAR(lr.start_date, 'YYYY-MM-DD'),
         'end_date', TO_CHAR(lr.end_date, 'YYYY-MM-DD'),
         'status', la.status,
         'approver_role', la.approver_role,
         'remarks', la.remarks
       ),
       'backfill',
       'historical-sync',
       COALESCE(la.created_at, lr.created_at, CURRENT_TIMESTAMP),
       'leave_approval:' || la.id::text
     FROM leave_approvals la
     JOIN leave_requests lr ON lr.leave_id = la.leave_id
     LEFT JOIN profiles emp ON emp.user_id = lr.user_id
     LEFT JOIN profiles ap ON ap.user_id = la.approver_id
     ON CONFLICT (source_ref) WHERE source_ref IS NOT NULL DO NOTHING;`
  );

  // 2. Finalized leave_requests without any leave_approvals rows
  await runBatch(
    'leave_requests_final',
    `INSERT INTO audit_logs (
       operator_id, operator_name, operator_role, company_id,
       action_category, action_description, old_values, new_values,
       ip_address, user_agent, created_at, source_ref
     )
     SELECT
       COALESCE(NULLIF(lr.approver_id, ''), 'HR'),
       COALESCE(ap.full_name, NULLIF(lr.approver_id, ''), 'HR Admin'),
       COALESCE(ap.role, 'hr_admin'),
       ${companyIdSubquery('lr.user_id')},
       CASE
         WHEN LOWER(COALESCE(lr.status, '')) = 'rejected' THEN 'APPROVAL_LEAVE_REJECTED'
         ELSE 'APPROVAL_LEAVE_APPROVED'
       END,
       CONCAT(
         CASE WHEN LOWER(COALESCE(lr.status, '')) = 'rejected' THEN 'Rejected ' ELSE 'Approved ' END,
         COALESCE(lr.leave_type, 'Leave'),
         ' (', COALESCE(lr.days::text, '0'), 'd, ',
         TO_CHAR(lr.start_date, 'YYYY-MM-DD'),
         CASE WHEN lr.end_date IS NOT NULL AND lr.end_date <> lr.start_date THEN CONCAT(' to ', TO_CHAR(lr.end_date, 'YYYY-MM-DD')) ELSE '' END,
         ') for ',
         COALESCE(emp.full_name, lr.user_id), ' (', lr.user_id, ') — Status: ', lr.status,
         CASE WHEN COALESCE(TRIM(lr.approver_note), '') <> '' THEN CONCAT(' — Remarks: ', TRIM(lr.approver_note)) ELSE '' END
       ),
       NULL,
       jsonb_build_object(
         'leave_id', lr.leave_id,
         'employee_id', lr.user_id,
         'employee_name', COALESCE(emp.full_name, lr.user_id),
         'leave_type', lr.leave_type,
         'days', lr.days,
         'start_date', TO_CHAR(lr.start_date, 'YYYY-MM-DD'),
         'end_date', TO_CHAR(lr.end_date, 'YYYY-MM-DD'),
         'status', lr.status,
         'remarks', lr.approver_note
       ),
       'backfill',
       'historical-sync',
       COALESCE(lr.created_at, CURRENT_TIMESTAMP),
       'leave_request_final:' || lr.leave_id::text
     FROM leave_requests lr
     LEFT JOIN profiles emp ON emp.user_id = lr.user_id
     LEFT JOIN profiles ap ON ap.user_id = lr.approver_id
     WHERE lr.status IN ('Approved', 'Rejected')
       AND NOT EXISTS (SELECT 1 FROM leave_approvals la WHERE la.leave_id = lr.leave_id)
     ON CONFLICT (source_ref) WHERE source_ref IS NOT NULL DO NOTHING;`
  );

  // 3. Historical attendance_audit_logs (Approved / Rejected / Overridden)
  await runBatch(
    'attendance_audit_logs',
    `INSERT INTO audit_logs (
       operator_id, operator_name, operator_role, company_id,
       action_category, action_description, old_values, new_values,
       ip_address, user_agent, created_at, source_ref
     )
     SELECT
       COALESCE(NULLIF(aal.actor_id, ''), 'HR'),
       COALESCE(NULLIF(aal.actor_name, ''), ap.full_name, 'HR Admin'),
       COALESCE(ap.role, 'hr_admin'),
       COALESCE(aal.company_id, ${companyIdSubquery('aal.employee_id')}),
       CASE
         WHEN LOWER(COALESCE(aal.action, '')) LIKE '%reject%' THEN 'APPROVAL_ATTENDANCE_REJECTED'
         WHEN LOWER(COALESCE(aal.action, '')) LIKE '%overrid%' THEN 'APPROVAL_ATTENDANCE_OVERRIDE'
         ELSE 'APPROVAL_ATTENDANCE_APPROVED'
       END,
       CONCAT(
         aal.action, ' (#', aal.attendance_id::text, ') for ',
         COALESCE(emp.full_name, aal.employee_id), ' (', aal.employee_id, ')',
         CASE WHEN COALESCE(TRIM(aal.remarks), '') <> '' THEN CONCAT(' — Remarks: ', TRIM(aal.remarks)) ELSE '' END
       ),
       NULL,
       jsonb_build_object(
         'attendance_id', aal.attendance_id,
         'employee_id', aal.employee_id,
         'employee_name', COALESCE(emp.full_name, aal.employee_id),
         'action', aal.action,
         'remarks', aal.remarks
       ),
       'backfill',
       'historical-sync',
       COALESCE(aal.created_at, CURRENT_TIMESTAMP),
       'attendance_audit:' || aal.id::text
     FROM attendance_audit_logs aal
     LEFT JOIN profiles emp ON emp.user_id = aal.employee_id
     LEFT JOIN profiles ap ON ap.user_id = aal.actor_id
     WHERE LOWER(COALESCE(aal.action, '')) IN ('attendance approved', 'attendance rejected', 'attendance overridden')
     ON CONFLICT (source_ref) WHERE source_ref IS NOT NULL DO NOTHING;`
  );

  // 4. Historical outstation_assignments
  await runBatch(
    'outstation_assignments',
    `INSERT INTO audit_logs (
       operator_id, operator_name, operator_role, company_id,
       action_category, action_description, old_values, new_values,
       ip_address, user_agent, created_at, source_ref
     )
     SELECT
       COALESCE(NULLIF(oa.assigned_by, ''), 'HR'),
       COALESCE(NULLIF(oa.assigned_by_name, ''), ap.full_name, 'HR Admin'),
       COALESCE(NULLIF(oa.assigned_by_role, ''), ap.role, 'hr_admin'),
       ${companyIdSubquery('oa.user_id')},
       CASE
         WHEN LOWER(COALESCE(oa.status, '')) = 'cancelled' THEN 'APPROVAL_OUTSTATION_CANCEL'
         ELSE 'APPROVAL_OUTSTATION_ASSIGN'
       END,
       CONCAT(
         CASE WHEN LOWER(COALESCE(oa.status, '')) = 'cancelled' THEN 'Cancelled outstation to ' ELSE 'Assigned outstation to ' END,
         COALESCE(oa.destination, 'Outstation'),
         ' (', TO_CHAR(oa.start_date, 'YYYY-MM-DD'),
         CASE WHEN oa.end_date IS NOT NULL AND oa.end_date <> oa.start_date THEN CONCAT(' to ', TO_CHAR(oa.end_date, 'YYYY-MM-DD')) ELSE '' END,
         ') for ', COALESCE(oa.full_name, oa.user_id), ' (', oa.user_id, ')',
         CASE WHEN COALESCE(TRIM(oa.purpose), '') <> '' THEN CONCAT(' — Purpose: ', TRIM(oa.purpose)) ELSE '' END
       ),
       NULL,
       jsonb_build_object(
         'id', oa.id,
         'employee_id', oa.user_id,
         'employee_name', COALESCE(oa.full_name, oa.user_id),
         'destination', oa.destination,
         'start_date', TO_CHAR(oa.start_date, 'YYYY-MM-DD'),
         'end_date', TO_CHAR(oa.end_date, 'YYYY-MM-DD'),
         'status', oa.status,
         'purpose', oa.purpose
       ),
       'backfill',
       'historical-sync',
       COALESCE(oa.created_at, CURRENT_TIMESTAMP),
       'outstation:' || oa.id::text
     FROM outstation_assignments oa
     LEFT JOIN profiles ap ON ap.user_id = oa.assigned_by
     ON CONFLICT (source_ref) WHERE source_ref IS NOT NULL DO NOTHING;`
  );

  // 5. Historical staff creations from profiles
  await runBatch(
    'profiles_create',
    `INSERT INTO audit_logs (
       operator_id, operator_name, operator_role, company_id,
       action_category, action_description, old_values, new_values,
       ip_address, user_agent, created_at, source_ref
     )
     SELECT
       'HR',
       'HR Admin',
       'hr_admin',
       ${companyIdSubquery('p.user_id')},
       'PERSONNEL_CREATE',
       CONCAT(
         'Created new staff ', COALESCE(p.full_name, p.user_id), ' (', p.user_id, ') — Role: ',
         COALESCE(p.role, 'Employee'),
         CASE WHEN COALESCE(TRIM(p.branch), '') <> '' THEN CONCAT(', Branch: ', p.branch) ELSE '' END,
         CASE WHEN COALESCE(TRIM(p.department), '') <> '' THEN CONCAT(', Dept: ', p.department) ELSE '' END
       ),
       NULL,
       jsonb_build_object(
         'user_id', p.user_id,
         'full_name', p.full_name,
         'email', p.email,
         'role', p.role,
         'branch', p.branch,
         'department', p.department,
         'status', p.status,
         'join_date', TO_CHAR(p.join_date, 'YYYY-MM-DD')
       ),
       'backfill',
       'historical-sync',
       COALESCE(p.created_at, p.join_date::timestamptz, CURRENT_TIMESTAMP),
       'profile_create:' || p.user_id
     FROM profiles p
     WHERE p.user_id IS NOT NULL
     ON CONFLICT (source_ref) WHERE source_ref IS NOT NULL DO NOTHING;`
  );

  // 6. Historical staff status / delete / role changes from activity_logs
  await runBatch(
    'activity_logs_personnel',
    `INSERT INTO audit_logs (
       operator_id, operator_name, operator_role, company_id,
       action_category, action_description, old_values, new_values,
       ip_address, user_agent, created_at, source_ref
     )
     SELECT
       'HR',
       COALESCE(NULLIF(al.actor, ''), 'HR Admin'),
       'hr_admin',
       ${companyIdSubquery('al.user_id')},
       CASE
         WHEN LOWER(COALESCE(al.context, '')) LIKE '%deleted%' THEN 'PERSONNEL_DELETE'
         WHEN LOWER(COALESCE(al.action, '')) LIKE '%role%' THEN 'PERSONNEL_ROLE_CHANGE'
         ELSE 'PERSONNEL_STATUS_CHANGE'
       END,
       CONCAT(
         CASE
           WHEN LOWER(COALESCE(al.context, '')) LIKE '%deleted%' THEN CONCAT('Deleted staff ', COALESCE(al.target, al.user_id))
           WHEN LOWER(COALESCE(al.action, '')) LIKE '%role%' THEN CONCAT('Updated role for ', COALESCE(al.target, al.user_id))
           ELSE CONCAT('Changed staff status for ', COALESCE(al.target, al.user_id))
         END,
         CASE WHEN COALESCE(al.user_id, '') <> '' THEN CONCAT(' (', al.user_id, ')') ELSE '' END,
         CASE WHEN COALESCE(TRIM(al.context), '') <> '' THEN CONCAT(' — ', TRIM(al.context)) ELSE '' END
       ),
       NULL,
       jsonb_build_object(
         'user_id', al.user_id,
         'target', al.target,
         'action', al.action,
         'context', al.context
       ),
       'backfill',
       'historical-sync',
       COALESCE(al.created_at, CURRENT_TIMESTAMP),
       'activity_log:' || al.id::text
     FROM activity_logs al
     WHERE LOWER(COALESCE(al.action, '')) IN ('inactivated staff', 'changed staff status', 'role change')
     ON CONFLICT (source_ref) WHERE source_ref IS NOT NULL DO NOTHING;`
  );

  // 7. Historical HOD transfers from hod_history
  await runBatch(
    'hod_history',
    `INSERT INTO audit_logs (
       operator_id, operator_name, operator_role, company_id,
       action_category, action_description, old_values, new_values,
       ip_address, user_agent, created_at, source_ref
     )
     SELECT
       COALESCE(NULLIF(hh.changed_by_id, ''), 'HR'),
       COALESCE(op.full_name, NULLIF(hh.changed_by_id, ''), 'HR Admin'),
       COALESCE(op.role, 'hr_admin'),
       ${companyIdSubquery('hh.new_hod_id')},
       'PERSONNEL_HOD_TRANSFER',
       CONCAT(
         'Transferred Head of Department for ', hh.department,
         ' from ', COALESCE(prev_p.full_name, hh.previous_hod_id, 'None'),
         ' to ', COALESCE(new_p.full_name, hh.new_hod_id), ' (', hh.new_hod_id, ')'
       ),
       CASE WHEN hh.previous_hod_id IS NOT NULL THEN jsonb_build_object('hod_user_id', hh.previous_hod_id, 'hod_name', COALESCE(prev_p.full_name, hh.previous_hod_id)) ELSE NULL END,
       jsonb_build_object('department', hh.department, 'hod_user_id', hh.new_hod_id, 'hod_name', COALESCE(new_p.full_name, hh.new_hod_id)),
       'backfill',
       'historical-sync',
       COALESCE(hh.changed_at, CURRENT_TIMESTAMP),
       'hod_history:' || hh.id::text
     FROM hod_history hh
     LEFT JOIN profiles op ON op.user_id = hh.changed_by_id
     LEFT JOIN profiles prev_p ON prev_p.user_id = hh.previous_hod_id
     LEFT JOIN profiles new_p ON new_p.user_id = hh.new_hod_id
     ON CONFLICT (source_ref) WHERE source_ref IS NOT NULL DO NOTHING;`
  );

  // 8. Historical leave balance adjustments
  await runBatch(
    'leave_balance_adjustments',
    `INSERT INTO audit_logs (
       operator_id, operator_name, operator_role, company_id,
       action_category, action_description, old_values, new_values,
       ip_address, user_agent, created_at, source_ref
     )
     SELECT
       COALESCE(NULLIF(lba.approved_by, ''), 'HR'),
       COALESCE(NULLIF(lba.approved_by, ''), 'HR Admin'),
       'hr_admin',
       ${companyIdSubquery('lba.employee_id')},
       'PERSONNEL_ENTITLEMENT_ADJUST',
       CONCAT(
         'Adjusted ', lba.leave_type, ' by ',
         CASE WHEN lba.adjustment_days > 0 THEN CONCAT('+', lba.adjustment_days::text) ELSE lba.adjustment_days::text END,
         ' day(s) for ', COALESCE(emp.full_name, lba.employee_id), ' (', lba.employee_id, ')',
         CASE WHEN COALESCE(TRIM(lba.reason), '') <> '' THEN CONCAT(' — Reason: ', TRIM(lba.reason)) ELSE '' END
       ),
       NULL,
       jsonb_build_object(
         'user_id', lba.employee_id,
         'full_name', COALESCE(emp.full_name, lba.employee_id),
         'leave_type', lba.leave_type,
         'adjustment_days', lba.adjustment_days,
         'reason', lba.reason
       ),
       'backfill',
       'historical-sync',
       COALESCE(lba.created_at, CURRENT_TIMESTAMP),
       'leave_adj:' || lba.id::text
     FROM leave_balance_adjustments lba
     LEFT JOIN profiles emp ON emp.user_id = lba.employee_id
     ON CONFLICT (source_ref) WHERE source_ref IS NOT NULL DO NOTHING;`
  );
}

module.exports = {
  logAudit,
  resolveCompanyIdForUser,
  backfillHistoricalAuditLogs,
};
