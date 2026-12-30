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

module.exports = {
  logAudit,
  resolveCompanyIdForUser,
};
