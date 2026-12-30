const path = require("path");
const dotenv = require("dotenv");
dotenv.config({ path: path.resolve(__dirname, ".env") });
dotenv.config({ path: path.resolve(__dirname, "../.env") });

const express = require("express");
const { Pool } = require("pg");
const cors = require("cors");
const multer = require("multer");
const fs = require("fs");
const crypto = require("crypto");
const { sendNotificationEmail } = require("./mailer");
const { calculateExpectedWorkingDays } = require("./workingDaysHelper");
const { resolveAnalyticsPeriod, summarizeLeavesForYear } = require("./employeeAnalyticsHelper");
const { startOfMonth, endOfMonth, startOfYear, endOfYear, format, isBefore } = require("date-fns");
const emailService = require("./emailService");
const helmet = require("helmet");
const escapeHtml = require("escape-html");
const rateLimit = require("express-rate-limit");
const { isValidEmailAddress } = require("./utils/emailValidator");
const {
  MAX_UPLOAD_FILE_SIZE,
  getSafeUploadExtension,
  createSafeFileFilter,
  validateUploadedFile,
  validateDiscussionFile,
} = require("./utils/fileSecurity");
const {
  normalizeDeptValue,
  classifyRoleCategory,
  findApproverForStep,
  resolveEffectiveWorkflowForApplicant,
  findStepIndexForStatus,
  canApproverActOnPendingLeave,
} = require("./utils/leaveWorkflowResolver");
const attendanceVerificationService = require("./services/attendanceVerificationService");
const {
  isAnnualOrEmergencyLeave,
  isReplacementLeave,
  resolveLeaveDaySession,
  formatDigestLeaveType,
  formatWorkingHoursDuration,
  sendNewLeaveRequestTelegramNotification,
  sendLeaveMcAttachmentTelegramNotification,
  sendLeaveStatusUpdateTelegramNotification,
  sendReplacementLeaveValidationTelegramNotification,
  sendHalfDayAttendanceTelegramNotification,
  sendStaffOnLeaveTodayTelegramNotification,
  unpinTelegramMessage,
  unpinStaleStaffOnLeaveFromChat,
} = require("./services/telegramService");

const isString = (value) =>
  typeof value === "string";

const safeString = (value) =>
  typeof value === "string"
    ? value.trim()
    : "";

const safeLower = (value) =>
  safeString(value).toLowerCase();

/**
 * Assure Leader company scoping.
 * Reads role / userId directly from the request (query, body, headers, req.user)
 * so route handlers never reference undeclared `role` / `userId` variables
 * (which previously threw ReferenceError and broke /api/branches -> clock-in).
 * Never throws: on any failure it returns the current company id unchanged.
 */
async function resolveAssureCompanyId(req, currentCompanyId) {
  try {
    const role = safeLower(
      req?.query?.role || req?.body?.role || req?.headers?.['x-user-role'] || req?.user?.role
    );
    if (!role || !role.includes('assure')) return currentCompanyId;
    const userId = safeString(
      req?.query?.userId || req?.query?.user_id || req?.body?.userId || req?.body?.user_id ||
      req?.headers?.['x-user-id'] || req?.user?.userId || req?.user?.id
    );
    if (!userId) return currentCompanyId;
    const [rows] = await pool.query(
      "SELECT company_id FROM company_user_roles WHERE user_id = ? AND status = 'active' ORDER BY is_default DESC LIMIT 1",
      [userId]
    );
    return rows?.[0]?.company_id || currentCompanyId;
  } catch (err) {
    console.error('resolveAssureCompanyId warning:', err.message);
    return currentCompanyId;
  }
}

const safeArraySplit = (value) =>
  typeof value === "string"
    ? value.split(",").map(v => v.trim()).filter(Boolean)
    : [];

const uploadLimiter = rateLimit({
  windowMs: 15 * 60 * 1000, // 15 minutes
  max: 50,
  message: { success: false, error: "Too many upload requests" }
});

const passwordResetLimiter = rateLimit({
  windowMs: 15 * 60 * 1000, // 15 minutes
  max: 5,
  message: { success: false, error: "Too many password reset requests" }
});

const jwtSecret = process.env.JWT_SECRET;
console.log('ðŸ” JWT_SECRET loaded?', !!jwtSecret);
if (!jwtSecret) {
  console.warn("WARNING: JWT_SECRET is not defined. Set JWT_SECRET in your backend environment variables.");
}

const app = express();
app.use(helmet({
  crossOriginResourcePolicy: { policy: "cross-origin" }
}));
app.set('trust proxy', false); // Disable IP spoofing via X-Forwarded-For unless behind a trusted proxy

const malaysiaHolidays = [
  // 2024
  { date: "2024-01-01", name: "New Year's Day" },
  { date: "2024-02-10", name: "Chinese New Year" },
  { date: "2024-02-11", name: "Chinese New Year" },
  { date: "2024-03-28", name: "Nuzul Al-Quran" },
  { date: "2024-04-10", name: "Hari Raya Aidilfitri" },
  { date: "2024-04-11", name: "Hari Raya Aidilfitri" },
  { date: "2024-05-01", name: "Labour Day" },
  { date: "2024-05-22", name: "Wesak Day" },
  { date: "2024-06-03", name: "Agong's Birthday" },
  { date: "2024-06-17", name: "Hari Raya Haji" },
  { date: "2024-07-07", name: "Awal Muharram" },
  { date: "2024-08-31", name: "Merdeka Day" },
  { date: "2024-09-16", name: "Malaysia Day" },
  { date: "2024-12-25", name: "Christmas Day" },
  
  // 2025
  { date: "2025-01-01", name: "New Year's Day" },
  { date: "2025-01-29", name: "Chinese New Year" },
  { date: "2025-01-30", name: "Chinese New Year" },
  { date: "2025-03-17", name: "Nuzul Al-Quran" },
  { date: "2025-03-31", name: "Hari Raya Aidilfitri" },
  { date: "2025-04-01", name: "Hari Raya Aidilfitri" },
  { date: "2025-05-01", name: "Labour Day" },
  { date: "2025-05-12", name: "Wesak Day" },
  { date: "2025-06-02", name: "Agong's Birthday" },
  { date: "2025-06-06", name: "Hari Raya Haji" },
  { date: "2025-06-27", name: "Awal Muharram" },
  { date: "2025-08-31", name: "Merdeka Day" },
  { date: "2025-09-16", name: "Malaysia Day" },
  { date: "2025-12-25", name: "Christmas Day" },
  
  // 2026
  { date: "2026-01-01", name: "New Year's Day" },
  { date: "2026-02-17", name: "Chinese New Year" },
  { date: "2026-02-18", name: "Chinese New Year" },
  { date: "2026-03-06", name: "Nuzul Al-Quran" },
  { date: "2026-03-20", name: "Hari Raya Aidilfitri" },
  { date: "2026-03-21", name: "Hari Raya Aidilfitri" },
  { date: "2026-05-01", name: "Labour Day" },
  { date: "2026-05-24", name: "Wesak Day" },
  { date: "2026-05-27", name: "Hari Raya Haji" },
  { date: "2026-06-01", name: "Agong's Birthday" },
  { date: "2026-06-16", name: "Awal Muharram" },
  { date: "2026-08-31", name: "Merdeka Day" },
  { date: "2026-09-16", name: "Malaysia Day" },
  { date: "2026-12-25", name: "Christmas Day" }
];

// Global Settings Memory
let settingsCache = {
  lateThreshold: "09:00 AM",
  leaveRequests: "Pending",
  overtime: "Disabled",
  companyCode: "RAYHAR2024"
};

const settingsFile = path.join(__dirname, 'settings.json');

// Load settings on startup
try {
  if (fs.existsSync(settingsFile)) {
    const data = fs.readFileSync(settingsFile, 'utf8');
    settingsCache = { ...settingsCache, ...JSON.parse(data) };
  }
} catch (e) {
  console.error('Error loading settings:', e);
}

function saveSettings(newSettings) {
  settingsCache = { ...settingsCache, ...newSettings };
  try {
    fs.writeFileSync(settingsFile, JSON.stringify(settingsCache, null, 2));
  } catch (e) {
    console.error('Error saving settings locally:', e);
  }
}

async function saveSettingsToDB(newSettings) {
  settingsCache = { ...settingsCache, ...newSettings };
  saveSettings(newSettings); // keep local copy as fallback
  
  if (newSettings.lateThreshold) {
    try {
      await pool.query(
        "INSERT INTO system_settings (setting_key, setting_value) VALUES (?, ?) ON CONFLICT (setting_key) DO UPDATE SET setting_value = EXCLUDED.setting_value",
        ['lateThreshold', newSettings.lateThreshold]
      );
    } catch (e) {
      console.error('Error saving settings to DB:', e);
    }
  }
}

function getSettings() {
  return settingsCache;
}

// Company Attendance Settings Cache, Policy History & User-Company Mapping
const companyAttendanceSettingsCache = new Map();
let attendancePolicyHistoryList = [];
const userCompanyMap = new Map();

async function refreshCompanyAttendanceSettings() {
  if (!pgPool) return;
  try {
    const res = await pgPool.query(`
      SELECT s.*, 
        COALESCE(
          (SELECT MIN(wsd.start_time) 
           FROM work_schedules ws 
           JOIN work_schedule_days wsd ON ws.id = wsd.schedule_id 
           WHERE ws.company_id = s.company_id AND ws.status = 'active' AND wsd.is_working_day = true AND wsd.start_time IS NOT NULL),
          '08:30:00'
        ) as start_time
      FROM attendance_settings s
    `);
    
    // Also fetch day-specific start times for active schedules per company
    const dayRes = await pgPool.query(`
      SELECT ws.company_id, wsd.day_of_week, wsd.start_time 
      FROM work_schedules ws 
      JOIN work_schedule_days wsd ON ws.id = wsd.schedule_id 
      WHERE ws.status = 'active' AND wsd.is_working_day = true AND wsd.start_time IS NOT NULL
      ORDER BY ws.id ASC
    `);
    const companyDaysMap = new Map();
    for (const d of dayRes.rows) {
      const cid = Number(d.company_id);
      if (!companyDaysMap.has(cid)) companyDaysMap.set(cid, {});
      companyDaysMap.get(cid)[d.day_of_week] = String(d.start_time).slice(0, 5);
    }

    for (const row of res.rows) {
      const startTime = String(row.start_time || '08:30:00').slice(0, 5); // "08:30"
      const [sh, sm] = startTime.split(':').map(Number);
      const startMins = (isNaN(sh) ? 8 : sh) * 60 + (isNaN(sm) ? 30 : sm);
      const grace = Math.max(0, Number(row.late_threshold_minutes) || 0);
      const cutoffMins = startMins + grace;
      const cutoffH = Math.floor(cutoffMins / 60) % 24;
      const cutoffM = cutoffMins % 60;
      const cutoffTimeStr = `${String(cutoffH).padStart(2, '0')}:${String(cutoffM).padStart(2, '0')}:00`;
      
      const period = cutoffH >= 12 ? 'PM' : 'AM';
      let dispH = cutoffH % 12;
      if (dispH === 0) dispH = 12;
      const dispStr = `${String(dispH).padStart(2, '0')}:${String(cutoffM).padStart(2, '0')} ${period}`;
      
      companyAttendanceSettingsCache.set(Number(row.company_id), {
        ...row,
        start_time: startTime,
        start_mins: startMins,
        cutoff_time: cutoffTimeStr,
        cutoff_mins: cutoffMins,
        display_cutoff: dispStr,
        day_start_times: companyDaysMap.get(Number(row.company_id)) || {}
      });

      if (Number(row.company_id) === 1) {
        settingsCache.lateThreshold = dispStr;
      }
    }

    const histRes = await pgPool.query(`
      SELECT * FROM attendance_policy_history 
      ORDER BY effective_date DESC, id DESC
    `);
    attendancePolicyHistoryList = histRes.rows || [];

    const userRolesRes = await pgPool.query(`
      SELECT user_id, company_id FROM company_user_roles WHERE status = 'active'
    `);
    userCompanyMap.clear();
    for (const r of userRolesRes.rows) {
      userCompanyMap.set(r.user_id, Number(r.company_id));
    }

    // Normalize legacy 'Current Company Only' / 'Parent Group Access' scopes in roles table
    await pgPool.query(`
      UPDATE roles SET scope_type = 'Own Data Only'
      WHERE (LOWER(name) LIKE '%employee%' OR LOWER(name) LIKE '%staff%' OR LOWER(name) LIKE '%consultant%' OR role_type = 'Employee Role')
        AND (scope_type IS NULL OR scope_type = 'Current Company Only');
      UPDATE roles SET scope_type = 'Branch Data Only'
      WHERE (LOWER(name) LIKE '%branch leader%' OR LOWER(name) LIKE '%branch officer%')
        AND (scope_type IS NULL OR scope_type = 'Current Company Only');
      UPDATE roles SET scope_type = 'Company Staff Data'
      WHERE LOWER(name) = 'head of department'
        AND (scope_type IS NULL OR scope_type = 'Current Company Only');
      UPDATE roles SET scope_type = 'Parent Group Data'
      WHERE scope_type = 'Parent Group Access';
    `).catch(() => {});
  } catch (err) {
    console.warn('refreshCompanyAttendanceSettings warning:', err.message);
  }
}
global.refreshCompanyAttendanceSettings = refreshCompanyAttendanceSettings;

function getEmployeeCompanyId(userId) {
  if (!userId) return 1;
  return userCompanyMap.get(userId) || 1;
}

async function loadLeaveWorkflowContext(companyIdsInput = []) {
  const uniqueIds = Array.from(
    new Set(
      (companyIdsInput || [])
        .map((id) => parseInt(id, 10))
        .filter((id) => !isNaN(id) && id > 0)
    )
  );
  if (!uniqueIds.includes(1)) uniqueIds.push(1);

  const [wfRes, rolesRes, deptRes, staffRes] = await Promise.all([
    pgPool.query(
      `SELECT aw.*, r.name AS role_name, r.copied_from_role_name, r.role_type, r.scope_type
       FROM approval_workflow aw
       LEFT JOIN roles r ON aw.approver_role_id = r.id
       WHERE aw.company_id = ANY($1::int[]) AND aw.module = 'leave'
       ORDER BY aw.company_id ASC, aw.step_order ASC`,
      [uniqueIds]
    ),
    pgPool.query(
      `SELECT id, name, company_id, role_type, scope_type, copied_from_role_name, COALESCE(approval_company_ids, '[]'::jsonb) AS approval_company_ids
       FROM roles
       WHERE company_id = ANY($1::int[])
          OR company_id IS NULL
          OR scope_type IN ('Parent Group Access', 'Parent Group Data')
          OR (approval_company_ids IS NOT NULL AND jsonb_array_length(approval_company_ids) > 0)`,
      [uniqueIds]
    ),
    pgPool.query(
      `SELECT id, name, company_id
       FROM departments
       WHERE company_id = ANY($1::int[]) OR company_id IS NULL`,
      [uniqueIds]
    ),
    pgPool.query(
      `SELECT p.user_id, p.full_name, p.email, p.branch, p.department, p.status,
              COALESCE(cur.company_id, b.company_id, 1)::int AS company_id,
              COALESCE(cur.role_id, p.role_id, ur.role_id) AS role_id,
              COALESCE(r.name, ur.role, p.role, 'Employee') AS role_name,
              COALESCE(ur.role, p.role, '') AS role,
              r.copied_from_role_name,
              r.role_type,
              r.scope_type,
              COALESCE(r.approval_company_ids, '[]'::jsonb) AS approval_company_ids
       FROM profiles p
       LEFT JOIN LATERAL (
         SELECT cur1.company_id, cur1.role_id
         FROM company_user_roles cur1
         WHERE cur1.user_id = p.user_id AND cur1.status = 'active'
         ORDER BY cur1.company_id DESC, cur1.is_default DESC
         LIMIT 1
       ) cur ON TRUE
       LEFT JOIN LATERAL (
         SELECT b1.company_id
         FROM branches b1
         WHERE UPPER(b1.code) = UPPER(p.branch)
         ORDER BY CASE WHEN cur.company_id IS NOT NULL AND b1.company_id = cur.company_id THEN 0 WHEN b1.company_id = 1 THEN 1 ELSE 2 END, b1.id ASC
         LIMIT 1
       ) b ON TRUE
       LEFT JOIN LATERAL (
         SELECT ur1.role, ur1.role_id
         FROM user_role ur1
         WHERE ur1.user_id = p.user_id
         ORDER BY ur1.id DESC
         LIMIT 1
       ) ur ON TRUE
       LEFT JOIN roles r ON r.id = COALESCE(cur.role_id, p.role_id, ur.role_id)
       WHERE p.status = 'Active'`
    ),
  ]);

  return {
    wfRows: wfRes.rows || [],
    roles: rolesRes.rows || [],
    departments: deptRes.rows || [],
    activeStaff: staffRes.rows || [],
  };
}

function buildCompanyWorkflowResolution(ctx, companyId, applicant) {
  const cId = parseInt(companyId, 10) || 1;
  const companyWfRows = ctx.wfRows.filter((w) => Number(w.company_id) === cId);
  const companyRoles = ctx.roles.filter(
    (r) =>
      Number(r.company_id) === cId ||
      (cId === 1 && !r.company_id) ||
      r.scope_type === "Parent Group Access" ||
      r.scope_type === "Parent Group Data" ||
      normalizeApprovalCompanyIds(r.approval_company_ids).includes(cId)
  );
  const companyDepts = ctx.departments.filter(
    (d) => Number(d.company_id) === cId || (cId === 1 && !d.company_id)
  );
  const eligibleStaff = ctx.activeStaff.filter(
    (s) =>
      Number(s.company_id) === cId ||
      s.scope_type === "Parent Group Access" ||
      s.scope_type === "Parent Group Data" ||
      normalizeApprovalCompanyIds(s.approval_company_ids).includes(cId)
  );

  return resolveEffectiveWorkflowForApplicant({
    companyId: cId,
    wfRows: companyWfRows,
    companyRoles,
    companyDepartments: companyDepts,
    activeStaff: eligibleStaff,
    applicant,
  });
}

async function resolveApproverCategoryFromDb(approverId, fallbackRole, preferredCompanyId = null) {
  try {
    if (approverId) {
      const compIdNum =
        preferredCompanyId !== null &&
        preferredCompanyId !== undefined &&
        !isNaN(parseInt(preferredCompanyId, 10))
          ? parseInt(preferredCompanyId, 10)
          : null;
      const [rows] = compIdNum
        ? await pool.query(
            `SELECT COALESCE(r.name, ur.role, p.role, '') AS role_name,
                    r.copied_from_role_name, r.role_type, r.scope_type
             FROM profiles p
             LEFT JOIN LATERAL (
               SELECT cur1.role_id FROM company_user_roles cur1
               WHERE cur1.user_id = p.user_id AND cur1.status = 'active'
               ORDER BY (CASE WHEN cur1.company_id = ? THEN 0 ELSE 1 END), cur1.is_default DESC, cur1.company_id DESC
               LIMIT 1
             ) cur ON TRUE
             LEFT JOIN LATERAL (
               SELECT ur1.role, ur1.role_id FROM user_role ur1
               WHERE ur1.user_id = p.user_id ORDER BY ur1.id DESC LIMIT 1
             ) ur ON TRUE
             LEFT JOIN roles r ON r.id = COALESCE(cur.role_id, p.role_id, ur.role_id)
             WHERE p.user_id = ? LIMIT 1`,
            [compIdNum, approverId]
          )
        : await pool.query(
            `SELECT COALESCE(r.name, ur.role, p.role, '') AS role_name,
                    r.copied_from_role_name, r.role_type, r.scope_type
             FROM profiles p
             LEFT JOIN LATERAL (
               SELECT cur1.role_id FROM company_user_roles cur1
               WHERE cur1.user_id = p.user_id AND cur1.status = 'active'
               ORDER BY cur1.is_default DESC, cur1.company_id DESC LIMIT 1
             ) cur ON TRUE
             LEFT JOIN LATERAL (
               SELECT ur1.role, ur1.role_id FROM user_role ur1
               WHERE ur1.user_id = p.user_id ORDER BY ur1.id DESC LIMIT 1
             ) ur ON TRUE
             LEFT JOIN roles r ON r.id = COALESCE(cur.role_id, p.role_id, ur.role_id)
             WHERE p.user_id = ? LIMIT 1`,
            [approverId]
          );
      if (rows && rows.length > 0) {
        const row = rows[0];
        const cat = classifyRoleCategory(
          row.role_name || fallbackRole,
          row.copied_from_role_name,
          row.role_type,
          row.scope_type
        );
        if (cat && cat !== "other") return cat;
      }
    }
  } catch (err) {
    console.warn("resolveApproverCategoryFromDb warning:", err.message);
  }
  return classifyRoleCategory(fallbackRole, null, null, null);
}

function formatRealRoleDisplayLabel(rawRole, fallbackRole = "") {
  const cleaned = String(rawRole || "").trim();
  if (!cleaned) {
    return fallbackRole ? formatLeaveStageRoleLabel(fallbackRole) : "";
  }
  const lower = cleaned.toLowerCase();
  const isLegacyCode =
    cleaned.includes("_") ||
    ["hr", "md", "hod", "admin", "superadmin", "staff", "user", "employee"].includes(lower);
  if (isLegacyCode) {
    return formatLeaveStageRoleLabel(cleaned);
  }
  return cleaned;
}

async function resolveApproverDisplayInfo(approverId, fallbackRole = "", preferredCompanyId = null) {
  let approverName = "";
  let approverRole = "";

  try {
    if (approverId) {
      const parsedCompId =
        preferredCompanyId !== null &&
        preferredCompanyId !== undefined &&
        !isNaN(parseInt(preferredCompanyId, 10))
          ? parseInt(preferredCompanyId, 10)
          : null;
      const result = await pgPool.query(
        `SELECT p.full_name,
                COALESCE(
                  r_cur.name,
                  r_p.name,
                  r_ur.name,
                  NULLIF(TRIM(ur.role), ''),
                  NULLIF(TRIM(p.role), '')
                ) AS real_role_name
         FROM profiles p
         LEFT JOIN LATERAL (
           SELECT cur1.role_id
           FROM company_user_roles cur1
           WHERE cur1.user_id = p.user_id AND cur1.status = 'active'
           ORDER BY
             CASE WHEN $1::int IS NOT NULL AND cur1.company_id = $1::int THEN 0 ELSE 1 END,
             cur1.company_id DESC,
             cur1.is_default DESC
           LIMIT 1
         ) cur ON TRUE
         LEFT JOIN roles r_cur ON r_cur.id = cur.role_id
         LEFT JOIN roles r_p ON r_p.id = p.role_id
         LEFT JOIN LATERAL (
           SELECT ur1.role, ur1.role_id
           FROM user_role ur1
           WHERE ur1.user_id = p.user_id
           ORDER BY ur1.id DESC
           LIMIT 1
         ) ur ON TRUE
         LEFT JOIN roles r_ur ON r_ur.id = ur.role_id
         WHERE p.user_id = $2
         LIMIT 1`,
        [parsedCompId, approverId]
      );
      const rows = result?.rows || [];
      if (rows.length > 0) {
        approverName = String(rows[0].full_name || "").trim() || approverId;
        approverRole = formatRealRoleDisplayLabel(rows[0].real_role_name, fallbackRole);
      } else {
        approverName = approverId;
      }
    }
  } catch (err) {
    console.warn("resolveApproverDisplayInfo warning:", err.message);
    if (approverId && !approverName) approverName = approverId;
  }

  if (!approverRole) {
    approverRole = formatLeaveStageRoleLabel(fallbackRole);
  }

  return { approverName, approverRole };
}

global.loadLeaveWorkflowContext = loadLeaveWorkflowContext;
global.buildCompanyWorkflowResolution = buildCompanyWorkflowResolution;
global.findStepIndexForStatus = findStepIndexForStatus;

function getLateCutoffForCompanyAndDate(companyId = null, targetDateStr = null) {
  const cid = (companyId && !isNaN(parseInt(companyId, 10))) ? parseInt(companyId, 10) : 1;
  const currConf = companyAttendanceSettingsCache.get(cid) || companyAttendanceSettingsCache.get(1);

  // If a targetDate is specified, check policy history for historical consistency following date adjusted
  if (targetDateStr && attendancePolicyHistoryList.length > 0) {
    const cleanDate = typeof targetDateStr === 'string' ? targetDateStr.slice(0, 10) : (targetDateStr instanceof Date ? targetDateStr.toISOString().split('T')[0] : '');
    if (cleanDate) {
      const matchingHist = attendancePolicyHistoryList.find(h => {
        const effDateStr = h.effective_date instanceof Date ? h.effective_date.toISOString().split('T')[0] : String(h.effective_date).slice(0, 10);
        return Number(h.company_id) === cid && effDateStr <= cleanDate;
      });

      if (matchingHist) {
        const cutoffTime = String(matchingHist.cutoff_time).slice(0, 8);
        const [ch, cm] = cutoffTime.split(':').map(Number);
        const cutoffMins = (isNaN(ch) ? 9 : ch) * 60 + (isNaN(cm) ? 0 : cm);

        const startTime = matchingHist.start_time ? String(matchingHist.start_time).slice(0, 5) : (currConf?.start_time || '08:30');
        const [sh, sm] = startTime.split(':').map(Number);
        const startMins = (isNaN(sh) ? 8 : sh) * 60 + (isNaN(sm) ? 30 : sm);

        return {
          cutoffTime,
          cutoffMins,
          startMins,
          graceMins: matchingHist.late_threshold_minutes,
          source: 'history'
        };
      }
    }
  }

  // Current fallback from attendance_settings
  if (currConf) {
    let effectiveStartMins = currConf.start_mins;
    let effectiveStartTime = currConf.start_time;

    if (targetDateStr && currConf.day_start_times) {
      const cleanDate = typeof targetDateStr === 'string' ? targetDateStr.slice(0, 10) : (targetDateStr instanceof Date ? targetDateStr.toISOString().split('T')[0] : '');
      if (cleanDate && cleanDate.length === 10) {
        const dayNames = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
        const parts = cleanDate.split('-').map(Number);
        if (parts.length === 3) {
          const dObj = new Date(Date.UTC(parts[0], parts[1] - 1, parts[2]));
          const dow = dayNames[dObj.getUTCDay()];
          const specificStartTime = currConf.day_start_times[dow];
          if (specificStartTime) {
            const [sh, sm] = specificStartTime.split(':').map(Number);
            effectiveStartMins = (isNaN(sh) ? 8 : sh) * 60 + (isNaN(sm) ? 30 : sm);
            effectiveStartTime = specificStartTime;
          }
        }
      }
    }

    const grace = Math.max(0, Number(currConf.late_threshold_minutes) || 0);
    const cutoffMins = effectiveStartMins + grace;
    const cutoffH = Math.floor(cutoffMins / 60) % 24;
    const cutoffM = cutoffMins % 60;
    const cutoffTime = `${String(cutoffH).padStart(2, '0')}:${String(cutoffM).padStart(2, '0')}:00`;

    return {
      cutoffTime,
      cutoffMins,
      startMins: effectiveStartMins,
      graceMins: currConf.late_threshold_minutes,
      source: 'current'
    };
  }

  // Standard fallback: 8:30 start + 30 min grace = 09:00:00
  return {
    cutoffTime: '09:00:00',
    cutoffMins: 540,
    startMins: 510,
    graceMins: 30,
    source: 'fallback'
  };
}

function getLateThresholdTime(companyId = null, targetDateStr = null) {
  return getLateCutoffForCompanyAndDate(companyId, targetDateStr).cutoffTime;
}

function isAttendanceLate(clockInDateOrIso, companyId = null, targetDateStr = null) {
  if (!clockInDateOrIso) return { isLate: false, lateMinutes: 0, status: "Absent", cutoffTime: "09:00:00" };

  const clockInDate = new Date(clockInDateOrIso);
  if (isNaN(clockInDate.getTime())) return { isLate: false, lateMinutes: 0, status: "Absent", cutoffTime: "09:00:00" };

  // Convert to MYT (+8 hours)
  const mytDate = new Date(clockInDate.getTime() + 8 * 60 * 60 * 1000);
  const hour = mytDate.getUTCHours();
  const min = mytDate.getUTCMinutes();
  const clockInMins = hour * 60 + min;

  const dateStr = targetDateStr || mytDate.toISOString().split('T')[0];
  const { cutoffMins, startMins, cutoffTime } = getLateCutoffForCompanyAndDate(companyId, dateStr);

  const isLate = clockInMins >= cutoffMins;
  const lateMinutes = isLate ? Math.max(1, clockInMins - startMins) : 0;
  const status = isLate ? "Present (Late)" : "Present (On Time)";

  return { isLate, lateMinutes, status, cutoffTime, clockInMins, cutoffMins };
}

/**
 * Formats rest duration in minutes into human-readable text:
 * - < 60 minutes  -> "0 minutes", "1 minute", "57 minutes"
 * - >= 60 minutes -> "1 hour", "1 hour 12 minutes", "2 hours", "2 hours 15 minutes"
 */
function formatRestDuration(totalMins) {
  if (totalMins === null || totalMins === undefined || !Number.isFinite(Number(totalMins))) {
    return "--";
  }
  const safeMins = Math.max(0, Math.round(Number(totalMins)));
  if (safeMins < 60) {
    return `${safeMins} ${safeMins === 1 ? "minute" : "minutes"}`;
  }
  const hours = Math.floor(safeMins / 60);
  const mins = safeMins % 60;
  const hourLabel = `${hours} ${hours === 1 ? "hour" : "hours"}`;
  if (mins === 0) return hourLabel;
  const minLabel = `${mins} ${mins === 1 ? "minute" : "minutes"}`;
  return `${hourLabel} ${minLabel}`;
}

/**
 * Calculates daily rest minutes from an employee's clock sessions on a single date.
 * - Chronologically orders all valid confirmed sessions.
 * - Sums positive (Next Clock In - Previous Clock Out) gaps in minutes.
 * - Single-session days or trailing Clock Out without a subsequent Clock In yield 0 minutes.
 * - Never returns a negative value.
 */
function calculateDailyRestMinsFromClocks(clocks) {
  const MYT_OFFSET_MS = 8 * 60 * 60 * 1000;
  const UNCONFIRMED_STATUSES = new Set(['Rejected', 'Expired', 'Pending Verification']);
  const valid = (Array.isArray(clocks) ? clocks : [])
    .filter((c) => c && c.clock_in && !UNCONFIRMED_STATUSES.has(String(c.verification_status || 'Approved')))
    .sort((a, b) => new Date(a.clock_in).getTime() - new Date(b.clock_in).getTime());

  if (valid.length <= 1) return 0;

  const toMytMins = (val) => {
    const d = new Date(val);
    if (isNaN(d.getTime())) return null;
    const myt = new Date(d.getTime() + MYT_OFFSET_MS);
    return myt.getUTCHours() * 60 + myt.getUTCMinutes();
  };

  let totalRestMins = 0;
  for (let i = 0; i < valid.length - 1; i++) {
    if (valid[i].clock_out && valid[i + 1].clock_in) {
      const outD = new Date(valid[i].clock_out);
      const inD = new Date(valid[i + 1].clock_in);
      if (!isNaN(outD.getTime()) && !isNaN(inD.getTime())) {
        const gap = Math.floor((inD.getTime() - outD.getTime()) / 60000);
        if (gap > 0) totalRestMins += gap;
        continue;
      }
      const outM = toMytMins(valid[i].clock_out);
      const inM = toMytMins(valid[i + 1].clock_in);
      if (outM !== null && inM !== null) {
        const gap = inM - outM;
        if (gap > 0) totalRestMins += gap;
      }
    }
  }
  return Math.max(0, totalRestMins);
}

async function getBranchZoneMap(companyId = null) {
  const [rows] = companyId
    ? await pool.query('SELECT code, operating_zone, company_id FROM branches WHERE company_id = ?', [companyId])
    : await pool.query('SELECT code, operating_zone, company_id FROM branches ORDER BY CASE WHEN company_id = 1 THEN 1 ELSE 0 END ASC, company_id DESC');
  const map = new Map();
  let company1HasHq = false;
  for (const r of rows) {
    if (!r.code) continue;
    if (r.code === 'HQ' && Number(r.company_id) === 1) {
      company1HasHq = true;
    }
    map.set(r.code, r.operating_zone || 'ZONE_B');
  }
  if ((!companyId || Number(companyId) === 1) && !company1HasHq) {
    map.set('HQ', 'ZONE_A');
  }
  return map;
}

function checkIsWeekend(zone, dateObj) {
  const day = dateObj.getDay(); // 0=Sun, 1=Mon, ..., 5=Fri, 6=Sat
  const dateNum = dateObj.getDate();
  const isFirstWeek = dateNum <= 7;
  
  if (zone === 'ZONE_A') {
    // ZONE A: Friday and 1st Saturday off
    return day === 5 || (day === 6 && isFirstWeek);
  } else {
    // ZONE B: Sunday and 1st Saturday off
    return day === 0 || (day === 6 && isFirstWeek);
  }
}

function toDateStr(d) {
  if (!d) return null;
  if (typeof d === 'string') return d.slice(0, 10);
  if (d instanceof Date) {
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, '0');
    const day = String(d.getDate()).padStart(2, '0');
    return `${y}-${m}-${day}`;
  }
  return String(d).slice(0, 10);
}

function getEmpCreatedDateStr(createdAt) {
  if (!createdAt) return null;
  try {
    const timeMs = new Date(createdAt).getTime();
    if (isNaN(timeMs)) return null;
    const d = new Date(timeMs + 8 * 60 * 60 * 1000);
    const yyyy = d.getUTCFullYear();
    const mm = String(d.getUTCMonth() + 1).padStart(2, '0');
    const dd = String(d.getUTCDate()).padStart(2, '0');
    return `${yyyy}-${mm}-${dd}`;
  } catch (e) {
    return null;
  }
}

function getCutiGantiDates(reason, fallbackTarikh) {
  const safeReason = safeString(reason);
  const safeFallbackTarikh = safeString(fallbackTarikh);
  if (!safeReason && !safeFallbackTarikh) return null;
  let dates = [];
  if (safeReason) {
    const match = safeReason.match(/\[CUTI_GANTI_DATA:([\s\S]*?)\]\]/);
    if (match) {
      try {
        const rawJson = safeReason.substring(safeReason.indexOf('[CUTI_GANTI_DATA:') + 17, safeReason.lastIndexOf(']]') + 1);
        const rows = JSON.parse(rawJson);
        if (Array.isArray(rows)) {
          dates = rows.map(r => r.tarikhCuti || r.tarikh || r.cutiDate || r.date).filter(Boolean);
        }
      } catch (e) {}
    }
  }
  if (dates.length === 0 && safeFallbackTarikh) {
    dates = [safeFallbackTarikh.substring(0, 10)];
  }
  return dates.length > 0 ? dates.map(d => String(d).substring(0, 10)) : null;
}

function isEmployeeOnLeaveOnDate(leaveRow, targetDateStr) {
  if (!leaveRow || !targetDateStr) return false;
  const target = toDateStr(targetDateStr);
  const isRepLeave = leaveRow.leave_type && (
    leaveRow.leave_type.toUpperCase().includes('REPLACEMENT') || 
    leaveRow.leave_type.toUpperCase().includes('GANTI')
  );

  if (isRepLeave) {
    const cgDates = getCutiGantiDates(leaveRow.reason, leaveRow.cuti_ganti_tarikh);
    if (cgDates && cgDates.length > 0) {
      return cgDates.includes(target);
    }
    const s = toDateStr(leaveRow.start_date);
    const e = toDateStr(leaveRow.end_date);
    return target === s || target === e;
  }

  const s = toDateStr(leaveRow.start_date);
  const e = toDateStr(leaveRow.end_date);
  if (!s || !e) return false;
  return target >= s && target <= e;
}

function getWorkHoursForZone(zone, dateObj) {
  const day = dateObj.getDay();
  const dateNum = dateObj.getDate();
  const isFirstWeek = dateNum <= 7;
  
  if (zone === 'ZONE_A') {
    // Sat-Wed: 8.30am - 5.30pm
    // Thu: 8.30am - 1.00pm (except first week Thu: 8.30am - 5.30pm)
    // Fri: Off, 1st Sat: Off
    if (day === 5 || (day === 6 && isFirstWeek)) return { off: true };
    if (day === 4 && !isFirstWeek) {
      return { start: '08:30:00', end: '13:00:00', halfDay: true };
    }
    return { start: '08:30:00', end: '17:30:00', halfDay: false };
  } else {
    // ZONE B
    // Mon-Fri: 8.30am - 5.30pm
    // Sat: 8.30am - 1.00pm (except 1st week Sat: Off)
    // Sun: Off
    if (day === 0 || (day === 6 && isFirstWeek)) return { off: true };
    if (day === 6 && !isFirstWeek) {
      return { start: '08:30:00', end: '13:00:00', halfDay: true };
    }
    return { start: '08:30:00', end: '17:30:00', halfDay: false };
  }
}


// Global Helper to compute employee status uniformly (Outstation > Company Leave > On Leave > Present > Absent)
function computeEmployeeTodayStatus(employee, lateThresholdOverride = null) {
  if (employee.company_leave_match) return "Company Leave";
  if (employee.is_outstation) return "Outstation";
  if (employee.is_on_leave) return "On Leave";
  
  if (employee.today_clock_in) {
    if (employee.today_clock_out) return "Clocked Out";
    
    if (lateThresholdOverride) {
      const checkInTime = new Date(employee.today_clock_in).getTime();
      const startOfDay = new Date(employee.today_clock_in).setHours(0, 0, 0, 0);
      const hours = (checkInTime - startOfDay) / (1000 * 60 * 60);
      const parts = lateThresholdOverride.split(':');
      const threshold = parseInt(parts[0], 10) + parseInt(parts[1], 10) / 60;
      return hours > threshold ? "Present (Late)" : "Present (On Time)";
    }

    const cid = employee.company_id || employee.companyId || (employee.user_id ? getEmployeeCompanyId(employee.user_id) : 1);
    const { status } = isAttendanceLate(employee.today_clock_in, cid);
    return status;
  }
  
  if (employee.is_rest_day) return "Rest Day";

  return "Absent";
}


const allowedOrigins = [
  "https://rayharstaffportal.vercel.app",
  "http://localhost:5173",
  "http://localhost:3000"
];

app.use(cors({
  origin: function (origin, callback) {
    if (!origin) return callback(null, true);

    const isAllowed =
      allowedOrigins.includes(origin) ||
      origin.endsWith(".vercel.app");

    if (isAllowed) {
      return callback(null, true);
    }

    return callback(new Error("CORS blocked: Not allowed origin"));
  },
  credentials: true
}));

// Validate Content-Encoding & compressed body limits before body-parser (mitigates CVE-2026-111181)
const ALLOWED_CONTENT_ENCODINGS = new Set(["identity", "gzip", "deflate", "br"]);
app.use((req, res, next) => {
  const rawEncoding = req.headers["content-encoding"];
  if (rawEncoding !== undefined) {
    if (typeof rawEncoding !== "string") {
      return res.status(415).json({
        success: false,
        error: "Unsupported or malformed Content-Encoding header",
      });
    }
    const normalizedEncoding = rawEncoding.trim().toLowerCase();
    if (!ALLOWED_CONTENT_ENCODINGS.has(normalizedEncoding)) {
      return res.status(415).json({
        success: false,
        error: "Unsupported Content-Encoding",
      });
    }
  }
  next();
});

app.use(express.json({ limit: '2mb' }));
app.use(express.urlencoded({ extended: true, limit: '2mb' }));

app.get("/api/settings", (req, res) => {
  const cid = req.companyId || req.query.company_id || req.query.companyId || 1;
  const companyConf = companyAttendanceSettingsCache.get(Number(cid)) || companyAttendanceSettingsCache.get(1);
  const settings = {
    ...getSettings(),
    lateThreshold: companyConf?.display_cutoff || getSettings().lateThreshold || "09:00 AM",
    gracePeriodMinutes: companyConf?.late_threshold_minutes ?? 30,
    startTime: companyConf?.start_time || "08:30"
  };
  res.json({ success: true, settings });
});
app.post("/api/settings", async (req, res) => {
  const current = getSettings();
  const safeLateThreshold = safeString(req.body?.lateThreshold);
  if (safeLateThreshold) current.lateThreshold = safeLateThreshold;
  await saveSettingsToDB(current);

  // SSE broadcast for settings change
  const operatorName = safeString(req.body?.operatorName) || "System";
  const operatorRole = safeString(req.body?.operatorRole) || "admin";
  broadcastPresenceUpdate({
    type: "config-change",
    timestamp: new Date().toISOString(),
    operatorName,
    operatorRole,
    action: `System Configuration updated (Late Arrivals Grace Period to ${current.lateThreshold})`
  });

  res.json({ success: true, settings: current });
});

// Ensure uploads and uploads/temp folders exist
const uploadsDir = path.join(__dirname, "uploads");
const tempDir = path.join(uploadsDir, "temp");
if (!fs.existsSync(uploadsDir)) {
  fs.mkdirSync(uploadsDir);
}
if (!fs.existsSync(tempDir)) {
  fs.mkdirSync(tempDir, { recursive: true });
}

// Multer Config (saves temporarily to uploads/temp)
const storage = multer.diskStorage({
  destination: function (req, file, cb) {
    cb(null, tempDir);
  },
  filename: function (req, file, cb) {
    const safeExt = getSafeUploadExtension(file.originalname);
    cb(null, crypto.randomBytes(16).toString("hex") + safeExt);
  }
});
const upload = multer({
  storage: storage,
  limits: {
    fileSize: MAX_UPLOAD_FILE_SIZE,
    files: 1,
  },
  fileFilter: createSafeFileFilter(),
});

// ===============================
// RBAC MIDDLEWARE & HELPERS
// ===============================

// Helper to resolve user permissions by userId, email, or role
async function getUserPermissions(userIdOrEmail, rawRole) {
  try {
    let permissions = [];
    if (userIdOrEmail) {
      const [rows] = await pool.query(
        `SELECT DISTINCT p.permission_key 
         FROM permissions p
         JOIN role_permissions rp ON rp.permission_id = p.id
         JOIN profiles prof ON (prof.role_id = rp.role_id OR rp.role_id IN (SELECT cur.role_id FROM company_user_roles cur WHERE cur.user_id = prof.user_id AND cur.status = 'active'))
         WHERE prof.user_id = ? OR prof.email = ?`,
        [userIdOrEmail, userIdOrEmail]
      );
      if (rows && rows.length > 0) {
        return rows.map(r => r.permission_key);
      }
    }

    if (rawRole) {
      const cleanRole = rawRole.trim().toLowerCase();
      const [rows] = await pool.query(
        `SELECT DISTINCT p.permission_key 
         FROM permissions p
         JOIN role_permissions rp ON rp.permission_id = p.id
         JOIN roles r ON r.id = rp.role_id
         WHERE LOWER(r.name) = LOWER(?) 
            OR LOWER(REPLACE(r.name, ' ', '_')) = LOWER(?)
            OR (r.is_system_role = TRUE AND (
              (? IN ('hr_admin', 'admin', 'hr') AND r.name = 'HR Admin') OR
              (? IN ('managing_director', 'md') AND r.name = 'Managing Director') OR
              (? IN ('operation_manager', 'finance_manager') AND r.name = 'Operation Manager') OR
              (? IN ('branch_leader') AND r.name = 'Branch Leader') OR
              (? IN ('head_of_department', 'hod') AND r.name = 'Head of Department') OR
              (? IN ('employee') AND r.name = 'Employee')
            ))`,
        [cleanRole, cleanRole, cleanRole, cleanRole, cleanRole, cleanRole, cleanRole, cleanRole]
      );
      if (rows && rows.length > 0) {
        return rows.map(r => r.permission_key);
      }
    }

    // Default fallback to Employee role permissions
    const [fallback] = await pool.query(
      `SELECT DISTINCT p.permission_key, COALESCE(rp.access_level, 'edit') AS access_level
       FROM permissions p
       JOIN role_permissions rp ON rp.permission_id = p.id
       JOIN roles r ON r.id = rp.role_id
       WHERE r.name = 'Employee'`
    );
    return fallback ? fallback.map(r => r.permission_key) : [];
  } catch (err) {
    console.error("Error in getUserPermissions helper:", err);
    return [];
  }
}

async function getUserPermissionsWithLevels(userIdOrEmail, rawRole) {
  const result = { keys: [], levels: {} };
  try {
    let rows = [];
    if (userIdOrEmail) {
      const [res] = await pool.query(
        `SELECT DISTINCT p.permission_key, COALESCE(rp.access_level, 'edit') AS access_level
         FROM permissions p
         JOIN role_permissions rp ON rp.permission_id = p.id
         JOIN profiles prof ON (prof.role_id = rp.role_id OR rp.role_id IN (SELECT cur.role_id FROM company_user_roles cur WHERE cur.user_id = prof.user_id AND cur.status = 'active'))
         WHERE prof.user_id = ? OR prof.email = ?`,
        [userIdOrEmail, userIdOrEmail]
      );
      if (res && res.length > 0) rows = res;
    }

    if (rows.length === 0 && rawRole) {
      const cleanRole = rawRole.trim().toLowerCase();
      const [res] = await pool.query(
        `SELECT DISTINCT p.permission_key, COALESCE(rp.access_level, 'edit') AS access_level
         FROM permissions p
         JOIN role_permissions rp ON rp.permission_id = p.id
         JOIN roles r ON r.id = rp.role_id
         WHERE LOWER(r.name) = LOWER(?) 
            OR LOWER(REPLACE(r.name, ' ', '_')) = LOWER(?)
            OR (r.is_system_role = TRUE AND (
              (? IN ('hr_admin', 'admin', 'hr') AND r.name = 'HR Admin') OR
              (? IN ('managing_director', 'md') AND r.name = 'Managing Director') OR
              (? IN ('operation_manager', 'finance_manager') AND r.name = 'Operation Manager') OR
              (? IN ('branch_leader') AND r.name = 'Branch Leader') OR
              (? IN ('head_of_department', 'hod') AND r.name = 'Head of Department') OR
              (? IN ('employee') AND r.name = 'Employee')
            ))`,
        [cleanRole, cleanRole, cleanRole, cleanRole, cleanRole, cleanRole, cleanRole, cleanRole]
      );
      if (res && res.length > 0) rows = res;
    }

    if (rows.length === 0) {
      const [fallback] = await pool.query(
        `SELECT DISTINCT p.permission_key, COALESCE(rp.access_level, 'edit') AS access_level
         FROM permissions p
         JOIN role_permissions rp ON rp.permission_id = p.id
         JOIN roles r ON r.id = rp.role_id
         WHERE r.name = 'Employee'`
      );
      if (fallback && fallback.length > 0) rows = fallback;
    }

    for (const r of rows) {
      result.keys.push(r.permission_key);
      result.levels[r.permission_key] = r.access_level || 'edit';
    }
    return result;
  } catch (err) {
    console.error("Error in getUserPermissionsWithLevels:", err);
    return result;
  }
}

// Middleware: requirePermission
function requirePermission(permissionKey) {
  return async (req, res, next) => {
    try {
      const tokenHeader = req.headers.authorization;
      let tokenPayload = null;
      if (tokenHeader && tokenHeader.startsWith("Bearer ") && jwtSecret) {
        try {
          const rawToken = tokenHeader.split(" ")[1];
          tokenPayload = jwt.verify(rawToken, jwtSecret);
        } catch (e) {}
      }

      const userId = safeString(
        tokenPayload?.id ||
        req.user?.userId ||
        req.user?.id ||
        req.headers['x-user-id'] ||
        req.query.userId ||
        req.body?.userId
      );

      const rawRole = safeString(
        tokenPayload?.role ||
        req.user?.role ||
        req.headers['x-user-role'] ||
        req.query.role ||
        req.body?.role
      );

      // Superuser bypass for HR Admin
      const normRole = rawRole.toLowerCase();
      if (normRole === 'hr_admin' || normRole === 'hr admin' || normRole === 'admin') {
        req.userPermissions = ['*'];
        return next();
      }

      if (!userId && !rawRole) {
        return res.status(403).json({
          success: false,
          error: `Forbidden: Missing authentication credentials for permission '${permissionKey}'`,
          requiredPermission: permissionKey
        });
      }

      const permissions = await getUserPermissions(userId, rawRole);
      if (permissions.includes(permissionKey) || permissions.includes('*')) {
        req.userPermissions = permissions;
        return next();
      }

      return res.status(403).json({
        success: false,
        error: `Forbidden: You lack the required permission '${permissionKey}'`,
        requiredPermission: permissionKey
      });
    } catch (err) {
      console.error("requirePermission middleware error:", err);
      return res.status(500).json({ success: false, error: "Authorization error" });
    }
  };
}

// ===============================
// PERMISSIONS API
// ===============================

app.get("/api/permissions", async (req, res) => {
  try {
    const result = await pgPool.query(
      "SELECT id, module, permission_key, display_name FROM permissions ORDER BY module ASC, CASE WHEN permission_key = 'analytics.employee' THEN 0 ELSE id END ASC"
    );
    const grouped = {};
    for (const p of result.rows) {
      if (!grouped[p.module]) {
        grouped[p.module] = [];
      }
      grouped[p.module].push(p);
    }
    res.json({
      success: true,
      permissions: result.rows,
      grouped
    });
  } catch (err) {
    console.error("Error fetching permissions:", err);
    res.status(500).json({ success: false, error: "Database error fetching permissions" });
  }
});

// ===============================
// ROLES API (RBAC)
// ===============================

let roleColumnsEnsured = false;
let roleColumnsEnsurePromise = null;
function normalizeApprovalCompanyIds(raw) {
  if (!raw) return [];
  let arr = raw;
  if (typeof raw === "string") {
    try {
      arr = JSON.parse(raw);
    } catch (_) {
      arr = raw.split(",");
    }
  }
  if (!Array.isArray(arr)) return [];
  return Array.from(
    new Set(
      arr
        .map((v) => parseInt(v, 10))
        .filter((n) => Number.isFinite(n) && n > 0)
    )
  );
}

async function ensureRoleCopyColumns() {
  if (roleColumnsEnsured) return;
  if (roleColumnsEnsurePromise) return roleColumnsEnsurePromise;
  roleColumnsEnsurePromise = (async () => {
    try {
      const statements = [
        `ALTER TABLE roles ADD COLUMN IF NOT EXISTS role_type VARCHAR(100) DEFAULT 'Operational Role'`,
        `ALTER TABLE roles ADD COLUMN IF NOT EXISTS copied_from_company_id INT`,
        `ALTER TABLE roles ADD COLUMN IF NOT EXISTS copied_from_role_id VARCHAR(100)`,
        `ALTER TABLE roles ADD COLUMN IF NOT EXISTS copied_from_role_name VARCHAR(150)`,
        `ALTER TABLE roles ADD COLUMN IF NOT EXISTS attendance_exempt BOOLEAN DEFAULT FALSE`,
        `ALTER TABLE roles ADD COLUMN IF NOT EXISTS approval_company_ids JSONB DEFAULT '[]'::jsonb`,
        `ALTER TABLE profiles ADD COLUMN IF NOT EXISTS attendance_exempt BOOLEAN DEFAULT FALSE`,
      ];
      for (const sql of statements) {
        await pgPool.query(sql);
      }
      roleColumnsEnsured = true;
      console.log("✅ Auto-migration for roles/profiles (attendance_exempt, approval_company_ids) completed.");
    } catch (e) {
      console.warn("ensureRoleCopyColumns warning:", e.message);
    } finally {
      roleColumnsEnsurePromise = null;
    }
  })();
  return roleColumnsEnsurePromise;
}

function getAttendanceTrackedProfileSql(alias = "p") {
  const a = alias ? `${alias}.` : "profiles.";
  return `AND COALESCE(${a}attendance_exempt, FALSE) = FALSE AND NOT EXISTS (
    SELECT 1 FROM roles r_ex
    WHERE COALESCE(r_ex.attendance_exempt, FALSE) = TRUE
      AND (
        r_ex.id = ${a}role_id
        OR r_ex.id IN (
          SELECT cur_ex.role_id FROM company_user_roles cur_ex
          WHERE cur_ex.user_id = ${a}user_id AND cur_ex.status = 'active' AND cur_ex.role_id IS NOT NULL
        )
        OR LOWER(TRIM(r_ex.name)) = LOWER(TRIM(COALESCE(${a}role, '')))
      )
  )`;
}

// GET /api/roles — List all roles with user count and permission keys
app.get("/api/roles", async (req, res) => {
  try {
    await ensureRoleCopyColumns();
    const rawCompanyId = req.query.company_id || req.query.companyId || req.companyId;
    let companyId = rawCompanyId ? parseInt(rawCompanyId, 10) : null;

    companyId = await resolveAssureCompanyId(req, companyId);
    let whereFilter = "";
    if (companyId === 2) {
      whereFilter = "WHERE (r.company_id = 2 OR LOWER(r.name) LIKE '%ray rent%')";
    } else if (companyId === 1) {
      whereFilter = "WHERE (r.company_id = 1 OR r.company_id IS NULL) AND LOWER(r.name) NOT LIKE '%ray rent%'";
    } else if (companyId && companyId > 2) {
      whereFilter = `WHERE r.company_id = ${companyId}`;
    }

    const result = await pgPool.query(`
      SELECT 
        r.*,
        COALESCE(r.is_system_role, FALSE) AS is_system_role,
        COALESCE(r.status, 'Active') AS status,
        (SELECT COUNT(DISTINCT p.user_id)::int FROM profiles p WHERE (p.role_id = r.id OR LOWER(p.role) = LOWER(r.name) OR LOWER(REPLACE(p.role, '_', ' ')) = LOWER(r.name)) AND LOWER(TRIM(COALESCE(p.status, 'active'))) = 'active' AND p.email NOT LIKE '%_deleted_%' AND p.user_id NOT LIKE '%_deleted_%') AS total_users,
        COUNT(DISTINCT rp.permission_id)::int AS permission_count,
        COALESCE(
          json_agg(
            json_build_object(
              'id', perm.id,
              'permission_key', perm.permission_key,
              'module', perm.module,
              'display_name', perm.display_name,
              'access_level', COALESCE(rp.access_level, 'edit')
            ) ORDER BY perm.module ASC, perm.id ASC
          ) FILTER (WHERE perm.id IS NOT NULL),
          '[]'::json
        ) AS permissions,
        COALESCE(
          json_object_agg(
            perm.permission_key, COALESCE(rp.access_level, 'edit')
          ) FILTER (WHERE perm.permission_key IS NOT NULL),
          '{}'::json
        ) AS permission_levels,
        COALESCE(
          array_agg(perm.permission_key ORDER BY perm.permission_key ASC) FILTER (WHERE perm.permission_key IS NOT NULL),
          '{}'::varchar[]
        ) AS permission_keys
      FROM roles r
            LEFT JOIN role_permissions rp ON rp.role_id = r.id
      LEFT JOIN permissions perm ON perm.id = rp.permission_id
      ${whereFilter}
      GROUP BY r.id
      ORDER BY r.is_system_role DESC, r.created_at ASC, r.name ASC
    `);

    res.json({ success: true, roles: result.rows });
  } catch (err) {
    console.error("Error fetching roles:", err);
    res.status(500).json({ success: false, error: "Database error fetching roles" });
  }
});

// GET /api/roles/:id — Get details of a single role
app.get("/api/roles/:id", async (req, res) => {
  const id = safeString(req.params.id);
  try {
    await ensureRoleCopyColumns();
    const result = await pgPool.query(`
      SELECT 
        r.*,
        COALESCE(r.is_system_role, FALSE) AS is_system_role,
        COALESCE(r.status, 'Active') AS status,
        COUNT(DISTINCT p.user_id)::int AS total_users,
        COALESCE(
          json_agg(
            json_build_object(
              'id', perm.id,
              'permission_key', perm.permission_key,
              'module', perm.module,
              'display_name', perm.display_name,
              'access_level', COALESCE(rp.access_level, 'edit')
            ) ORDER BY perm.module ASC, perm.id ASC
          ) FILTER (WHERE perm.id IS NOT NULL),
          '[]'::json
        ) AS permissions,
        COALESCE(
          json_object_agg(
            perm.permission_key, COALESCE(rp.access_level, 'edit')
          ) FILTER (WHERE perm.permission_key IS NOT NULL),
          '{}'::json
        ) AS permission_levels,
        COALESCE(
          array_agg(perm.permission_key ORDER BY perm.permission_key ASC) FILTER (WHERE perm.permission_key IS NOT NULL),
          '{}'::varchar[]
        ) AS permission_keys
      FROM roles r
      LEFT JOIN profiles p ON (p.role_id = r.id OR LOWER(p.role) = LOWER(r.name) OR LOWER(REPLACE(p.role, '_', ' ')) = LOWER(r.name)) AND LOWER(TRIM(COALESCE(p.status, 'active'))) = 'active' AND p.email NOT LIKE '%_deleted_%' AND p.user_id NOT LIKE '%_deleted_%'
      LEFT JOIN role_permissions rp ON rp.role_id = r.id
      LEFT JOIN permissions perm ON perm.id = rp.permission_id
      WHERE r.id = $1
      GROUP BY r.id
    `, [id]);

    if (result.rows.length === 0) {
      return res.status(404).json({ success: false, error: "Role not found" });
    }

    res.json({ success: true, role: result.rows[0] });
  } catch (err) {
    console.error("Error fetching role by id:", err);
    res.status(500).json({ success: false, error: "Database error fetching role" });
  }
});

// POST /api/roles — Create a new custom role with permissions
app.post("/api/roles", async (req, res) => {
  await ensureRoleCopyColumns();
  const name = safeString(req.body?.name);
  const description = safeString(req.body?.description);
  const status = safeString(req.body?.status) || "Active";
  const role_type = safeString(req.body?.role_type) || "Operational Role";
  const scope_type = safeString(req.body?.scope_type) || "Own Data Only";
  const company_id = parseInt(req.body?.company_id || req.companyId || req.query?.company_id || 1, 10) || 1;
  const copied_from_company_id = req.body?.copied_from_company_id ? parseInt(req.body.copied_from_company_id, 10) : null;
  const copied_from_role_id = safeString(req.body?.copied_from_role_id) || null;
  const copied_from_role_name = safeString(req.body?.copied_from_role_name) || null;
  const attendance_exempt = Boolean(req.body?.attendance_exempt);
  const approval_company_ids = normalizeApprovalCompanyIds(req.body?.approval_company_ids);
  const permissions = Array.isArray(req.body?.permissions) ? req.body.permissions : [];

  if (!name) {
    return res.status(400).json({ success: false, error: "Role name is required" });
  }

  const client = await pgPool.connect();
  try {
    await client.query("BEGIN");

    // Check duplicate name within same company
    const existing = await client.query(
      "SELECT id FROM roles WHERE LOWER(TRIM(name)) = LOWER(TRIM($1)) AND COALESCE(company_id, 1) = COALESCE($2, 1)",
      [name, company_id]
    );
    if (existing.rows.length > 0) {
      await client.query("ROLLBACK");
      return res.status(400).json({ success: false, error: `Role '${name}' already exists` });
    }

    // Insert custom role
    const insertRoleRes = await client.query(
      `INSERT INTO roles (name, description, is_system_role, status, role_type, scope_type, company_id, copied_from_company_id, copied_from_role_id, copied_from_role_name, attendance_exempt, approval_company_ids, created_at, updated_at)
       VALUES ($1, $2, FALSE, $3, $4, $5, $6, $7, $8, $9, $10, $11::jsonb, NOW(), NOW())
       RETURNING *`,
      [name, description || null, status, role_type, scope_type, company_id, copied_from_company_id, copied_from_role_id, copied_from_role_name, attendance_exempt, JSON.stringify(approval_company_ids)]
    );
    const newRole = insertRoleRes.rows[0];

    // Assign permissions
    if (permissions.length > 0) {
      const permLevels = req.body?.permission_levels || {};
      const permMap = new Map();
      for (const item of permissions) {
        if (typeof item === 'string') {
          if (item.includes(':')) {
            const [k, lvl] = item.split(':');
            permMap.set(k.trim(), lvl.trim().toLowerCase() === 'view' ? 'view' : 'edit');
          } else {
            permMap.set(item.trim(), permLevels[item.trim()] === 'view' ? 'view' : 'edit');
          }
        } else if (item && typeof item === 'object') {
          const k = item.permission_key || item.key;
          const lvl = item.access_level || item.level || permLevels[k] || 'edit';
          if (k) permMap.set(String(k).trim(), String(lvl).toLowerCase() === 'view' ? 'view' : 'edit');
        }
      }

      for (const [permKey, accessLevel] of permMap.entries()) {
        const permRes = await client.query(
          `SELECT id FROM permissions WHERE permission_key = $1`,
          [permKey]
        );
        if (permRes.rows.length > 0) {
          await client.query(
            `INSERT INTO role_permissions (role_id, permission_id, access_level) 
             VALUES ($1, $2, $3) 
             ON CONFLICT (role_id, permission_id) 
             DO UPDATE SET access_level = EXCLUDED.access_level`,
            [newRole.id, permRes.rows[0].id, accessLevel]
          );
        }
      }
    }

    await client.query("COMMIT");
    res.status(201).json({ success: true, role: newRole, message: "Custom role created successfully" });
  } catch (err) {
    await client.query("ROLLBACK");
    console.error("Error creating custom role:", err);
    if (err.code === '23505') {
      return res.status(400).json({ success: false, error: "Role name already exists" });
    }
    res.status(500).json({ success: false, error: "Database error creating role" });
  } finally {
    client.release();
  }
});

// PUT /api/roles/:id — Edit a role
app.put("/api/roles/:id", async (req, res) => {
  await ensureRoleCopyColumns();
  const id = safeString(req.params.id);
  const name = safeString(req.body?.name || req.body?.role_name);
  const description = safeString(req.body?.description);
  const status = safeString(req.body?.status);
  const role_type = safeString(req.body?.role_type);
  const scope_type = safeString(req.body?.scope_type);
  const copied_from_company_id = req.body?.copied_from_company_id !== undefined && req.body?.copied_from_company_id !== null
    ? parseInt(req.body.copied_from_company_id, 10)
    : null;
  const copied_from_role_id = safeString(req.body?.copied_from_role_id) || null;
  const copied_from_role_name = safeString(req.body?.copied_from_role_name) || null;
  const hasAttendanceExempt = Object.prototype.hasOwnProperty.call(req.body || {}, "attendance_exempt");
  const attendance_exempt = hasAttendanceExempt ? Boolean(req.body.attendance_exempt) : null;
  const hasApprovalCompanyIds = Object.prototype.hasOwnProperty.call(req.body || {}, "approval_company_ids");
  const approval_company_ids = hasApprovalCompanyIds ? normalizeApprovalCompanyIds(req.body.approval_company_ids) : null;
  const permissions = Array.isArray(req.body?.permissions) ? req.body.permissions : null;

  if (!name) {
    return res.status(400).json({ success: false, error: "Role name is required" });
  }

  const client = await pgPool.connect();
  try {
    await client.query("BEGIN");

    // Fetch existing role
    const existing = await client.query("SELECT * FROM roles WHERE id = $1", [id]);
    if (existing.rows.length === 0) {
      await client.query("ROLLBACK");
      return res.status(404).json({ success: false, error: "Role not found" });
    }
    const currentRole = existing.rows[0];

    // Protect system roles from renaming or modifying is_system_role
    if (currentRole.is_system_role) {
      if (name.toLowerCase().trim() !== currentRole.name.toLowerCase().trim()) {
        await client.query("ROLLBACK");
        return res.status(400).json({
          success: false,
          error: "System roles are protected and cannot be renamed."
        });
      }
    } else {
      // Check duplicate name on another role within the same company
      const nameCheck = await client.query(
        "SELECT id FROM roles WHERE LOWER(TRIM(name)) = LOWER(TRIM($1)) AND COALESCE(company_id, 1) = COALESCE($2, 1) AND id != $3",
        [name, currentRole.company_id || 1, id]
      );
      if (nameCheck.rows.length > 0) {
        await client.query("ROLLBACK");
        return res.status(400).json({ success: false, error: `Role name '${name}' is already taken` });
      }
    }

    // Update role metadata
    const updateRes = await client.query(
      `UPDATE roles 
       SET name = $1,
           description = $2,
           status = COALESCE($3, status),
           scope_type = COALESCE($5, scope_type),
           role_type = COALESCE($6, role_type),
           copied_from_company_id = COALESCE($7, copied_from_company_id),
           copied_from_role_id = COALESCE($8, copied_from_role_id),
           copied_from_role_name = COALESCE($9, copied_from_role_name),
           attendance_exempt = COALESCE($10, attendance_exempt),
           approval_company_ids = COALESCE($11::jsonb, approval_company_ids),
           updated_at = NOW() 
       WHERE id = $4 
       RETURNING *`,
      [
        currentRole.is_system_role ? currentRole.name : name,
        description,
        status || currentRole.status,
        id,
        scope_type || null,
        role_type || null,
        copied_from_company_id,
        copied_from_role_id,
        copied_from_role_name,
        attendance_exempt,
        approval_company_ids !== null ? JSON.stringify(approval_company_ids) : null
      ]
    );

    // Update permissions if provided and not a system role (system roles have immutable templates)
    if (permissions !== null && !currentRole.is_system_role) {
      await client.query("DELETE FROM role_permissions WHERE role_id = $1", [id]);

      if (permissions.length > 0) {
        const permLevels = req.body?.permission_levels || {};
        const permMap = new Map();
        for (const item of permissions) {
          if (typeof item === 'string') {
            if (item.includes(':')) {
              const [k, lvl] = item.split(':');
              permMap.set(k.trim(), lvl.trim().toLowerCase() === 'view' ? 'view' : 'edit');
            } else {
              permMap.set(item.trim(), permLevels[item.trim()] === 'view' ? 'view' : 'edit');
            }
          } else if (item && typeof item === 'object') {
            const k = item.permission_key || item.key;
            const lvl = item.access_level || item.level || permLevels[k] || 'edit';
            if (k) permMap.set(String(k).trim(), String(lvl).toLowerCase() === 'view' ? 'view' : 'edit');
          }
        }

        for (const [permKey, accessLevel] of permMap.entries()) {
          const permRes = await client.query(
            `SELECT id FROM permissions WHERE permission_key = $1`,
            [permKey]
          );
          if (permRes.rows.length > 0) {
            await client.query(
              `INSERT INTO role_permissions (role_id, permission_id, access_level) 
               VALUES ($1, $2, $3) 
               ON CONFLICT (role_id, permission_id) 
               DO UPDATE SET access_level = EXCLUDED.access_level`,
              [id, permRes.rows[0].id, accessLevel]
            );
          }
        }
      }
    }

    await client.query("COMMIT");
    res.json({ success: true, role: updateRes.rows[0], message: "Role updated successfully" });
  } catch (err) {
    await client.query("ROLLBACK");
    console.error("Error updating role:", err);
    res.status(500).json({ success: false, error: "Database error updating role" });
  } finally {
    client.release();
  }
});

// POST /api/roles/:id/duplicate — Duplicate an existing role
app.post("/api/roles/:id/duplicate", async (req, res) => {
  const id = safeString(req.params.id);
  const customName = safeString(req.body?.name);
  const customDesc = safeString(req.body?.description);

  const client = await pgPool.connect();
  try {
    await client.query("BEGIN");

    const sourceRes = await client.query("SELECT * FROM roles WHERE id = $1", [id]);
    if (sourceRes.rows.length === 0) {
      await client.query("ROLLBACK");
      return res.status(404).json({ success: false, error: "Source role not found" });
    }
    const sourceRole = sourceRes.rows[0];

    // Determine unique duplicate name
    let targetName = customName || `${sourceRole.name} (Copy)`;
    let counter = 1;
    while (true) {
      const check = await client.query("SELECT id FROM roles WHERE LOWER(TRIM(name)) = LOWER(TRIM($1))", [targetName]);
      if (check.rows.length === 0) break;
      counter++;
      targetName = customName ? `${customName} (${counter})` : `${sourceRole.name} (Copy ${counter})`;
    }

    const desc = customDesc || sourceRole.description || `Duplicated from ${sourceRole.name}`;

    // Insert new custom role
    const insertRes = await client.query(
      `INSERT INTO roles (name, description, is_system_role, status, created_at, updated_at)
       VALUES ($1, $2, FALSE, 'Active', NOW(), NOW())
       RETURNING *`,
      [targetName, desc]
    );
    const newRole = insertRes.rows[0];

    // Copy permissions
    await client.query(
      `INSERT INTO role_permissions (role_id, permission_id)
       SELECT $1, permission_id FROM role_permissions WHERE role_id = $2
       ON CONFLICT DO NOTHING`,
      [newRole.id, id]
    );

    await client.query("COMMIT");
    res.status(201).json({
      success: true,
      role: newRole,
      message: `Role duplicated successfully as '${targetName}'`
    });
  } catch (err) {
    await client.query("ROLLBACK");
    console.error("Error duplicating role:", err);
    res.status(500).json({ success: false, error: "Database error duplicating role" });
  } finally {
    client.release();
  }
});

// PATCH /api/roles/:id/status — Toggle or set status (Active / Inactive)
app.patch("/api/roles/:id/status", async (req, res) => {
  const id = safeString(req.params.id);
  const requestedStatus = safeString(req.body?.status);

  try {
    const roleRes = await pgPool.query("SELECT * FROM roles WHERE id = $1", [id]);
    if (roleRes.rows.length === 0) {
      return res.status(404).json({ success: false, error: "Role not found" });
    }
    const role = roleRes.rows[0];

    if (role.is_system_role) {
      return res.status(400).json({ success: false, error: "System roles must remain Active." });
    }

    const nextStatus = requestedStatus || (role.status === "Active" ? "Inactive" : "Active");

    const updateRes = await pgPool.query(
      "UPDATE roles SET status = $1, updated_at = NOW() WHERE id = $2 RETURNING *",
      [nextStatus, id]
    );

    res.json({ success: true, role: updateRes.rows[0], message: `Role status set to ${nextStatus}` });
  } catch (err) {
    console.error("Error toggling role status:", err);
    res.status(500).json({ success: false, error: "Database error updating role status" });
  }
});

// DELETE /api/roles/:id — Delete custom role (only if 0 users assigned)
app.delete("/api/roles/:id", async (req, res) => {
  const id = safeString(req.params.id);

  try {
    const roleRes = await pgPool.query("SELECT * FROM roles WHERE id = $1", [id]);
    if (roleRes.rows.length === 0) {
      return res.status(404).json({ success: false, error: "Role not found" });
    }
    const role = roleRes.rows[0];

    // Rule 1: Prevent deleting system roles
    if (role.is_system_role) {
      return res.status(400).json({
        success: false,
        error: "System Roles are permanent system templates and cannot be deleted."
      });
    }

    // Rule 2: Prevent deleting roles assigned to active users
    const userCountRes = await pgPool.query(
      `SELECT COUNT(*)::int AS count FROM profiles 
       WHERE (role_id = $1 
          OR LOWER(role) = LOWER($2) 
          OR LOWER(REPLACE(role, '_', ' ')) = LOWER($2))
         AND status != 'Deleted'`,
      [id, role.name]
    );
    const activeCurRes = await pgPool.query(
      "SELECT COUNT(*)::int AS count FROM company_user_roles WHERE role_id = $1 AND status = 'active'",
      [id]
    );
    const assignedUsers = Math.max(userCountRes.rows[0]?.count || 0, activeCurRes.rows[0]?.count || 0);

    if (assignedUsers > 0) {
      return res.status(400).json({
        success: false,
        error: `Cannot delete role '${role.name}' because ${assignedUsers} employee(s) are currently assigned to it. Please reassign them to another role first.`,
        assignedUsers
      });
    }

    // Safe to delete: clean up child references first to prevent foreign key constraint violations
    await pgPool.query("UPDATE user_role SET role = 'Employee', role_id = NULL WHERE role_id = $1 OR LOWER(role) = LOWER($2)", [id, role.name]);
    await pgPool.query("UPDATE profiles SET role = 'Employee', role_id = NULL WHERE role_id = $1", [id]);
    await pgPool.query("UPDATE company_user_roles SET role_id = NULL, updated_at = CURRENT_TIMESTAMP WHERE role_id = $1", [id]);
    await pgPool.query("DELETE FROM role_permissions WHERE role_id = $1", [id]);
    await pgPool.query("DELETE FROM approval_workflow WHERE approver_role_id = $1", [id]);
    await pgPool.query("DELETE FROM roles WHERE id = $1", [id]);

    res.json({ success: true, message: `Role '${role.name}' deleted successfully.` });
  } catch (err) {
    console.error("Error deleting role:", err);
    res.status(500).json({ success: false, error: err.message || "Database error deleting role" });
  }
});

// GET /api/roles/:id/users — List employees assigned to this role
app.get("/api/roles/:id/users", async (req, res) => {
  const id = safeString(req.params.id);
  try {
    const roleRes = await pgPool.query("SELECT * FROM roles WHERE id = $1", [id]);
    if (roleRes.rows.length === 0) {
      return res.status(404).json({ success: false, error: "Role not found" });
    }
    const role = roleRes.rows[0];

    const usersRes = await pgPool.query(
      `SELECT DISTINCT p.user_id, p.full_name, p.email, p.branch, p.department, p.status, p.role
       FROM profiles p
       LEFT JOIN user_role ur ON ur.user_id = p.user_id
       LEFT JOIN company_user_roles cur ON cur.user_id = p.user_id AND cur.status = 'active'
       WHERE (p.role_id = $1 
          OR ur.role_id = $1
          OR LOWER(COALESCE(p.role, '')) = LOWER($2) 
          OR LOWER(REPLACE(COALESCE(p.role, ''), '_', ' ')) = LOWER($2)
          OR LOWER(COALESCE(ur.role, '')) = LOWER($2)
          OR LOWER(REPLACE(COALESCE(ur.role, ''), '_', ' ')) = LOWER($2)
          OR cur.role_id = $1)
          AND LOWER(TRIM(COALESCE(p.status, 'active'))) = 'active'
          AND p.email NOT LIKE '%_deleted_%'
          AND p.user_id NOT LIKE '%_deleted_%'
       ORDER BY p.full_name ASC`,
      [id, role.name]
    );

    res.json({
      success: true,
      role: { id: role.id, name: role.name, is_system_role: role.is_system_role },
      users: usersRes.rows
    });
  } catch (err) {
    console.error("Error fetching role users:", err);
    res.status(500).json({ success: false, error: "Database error fetching role users" });
  }
});

// Supabase Cloud Storage Helper Functions for Medical Certificate Backup
function getSupabaseConfig() {
  const envUrl = process.env.VITE_SUPABASE_URL || process.env.SUPABASE_URL;
  const supabaseUrl = (envUrl && !envUrl.includes("lhgfzerdekwxppzjngyg"))
    ? envUrl
    : "https://xvpebtompjcjfvuzeumo.supabase.co";

  const envKey = process.env.VITE_SUPABASE_ANON_KEY || process.env.SUPABASE_ANON_KEY || process.env.SUPABASE_KEY;
  const supabaseKey = (envKey && !envKey.includes("lhgfzerdekwxppzjngyg"))
    ? envKey
    : "sb_publishable_DobBRciIF_Ux15lEhPpOEQ_qvm2LMHf";

  return { supabaseUrl, supabaseKey };
}

async function ensureSupabaseBucketExists() {
  const { supabaseUrl, supabaseKey } = getSupabaseConfig();
  const https = require("https");

  if (!supabaseUrl || !supabaseKey) {
    console.log("âš ï¸ Supabase credentials not found. Cloud storage backup is disabled.");
    return;
  }

  try {
    const data = JSON.stringify({
      id: "mc-attachments",
      name: "mc-attachments",
      public: true,
      file_size_limit: 52428800,
      allowed_mime_types: null
    });

    const urlObj = new URL(`${supabaseUrl}/storage/v1/bucket`);
    const options = {
      hostname: urlObj.hostname,
      port: 443,
      path: urlObj.pathname,
      method: "POST",
      headers: {
        "apikey": supabaseKey,
        "Authorization": `Bearer ${supabaseKey}`,
        "Content-Type": "application/json",
        "Content-Length": data.length,
      }
    };

    const req = https.request(options, (res) => {
      let body = "";
      res.on("data", (chunk) => body += chunk);
      res.on("end", () => {
        if (res.statusCode === 200 || res.statusCode === 201) {
          console.log("â˜ï¸ Successfully checked/created 'mc-attachments' bucket in Supabase Storage!");
        } else {
          // Status 409 means bucket already exists, which is perfect and expected
          if (res.statusCode !== 409) {
            console.log(`â„¹ï¸ Supabase Bucket status: ${res.statusCode}.`);
          }
        }
      });
    });

    req.on("error", (err) => {
      console.error("âŒ Error checking/creating Supabase Bucket:", err);
    });

    req.write(data);
    req.end();
  } catch (err) {
    console.error("âŒ Failed to verify Supabase Storage bucket:", err);
  }
}

async function uploadToSupabaseStorage(filePath, filename, mimeType) {
  const { supabaseUrl, supabaseKey } = getSupabaseConfig();
  const https = require("https");

  if (!supabaseUrl || !supabaseKey) return;

  try {
    const fileContent = fs.readFileSync(filePath);
    const encodedFilename = filename.split('/').map(segment => encodeURIComponent(segment)).join('/');
    const urlObj = new URL(`${supabaseUrl}/storage/v1/object/mc-attachments/${encodedFilename}`);
    
    const options = {
      hostname: urlObj.hostname,
      port: 443,
      path: urlObj.pathname,
      method: "POST",
      headers: {
        "apikey": supabaseKey,
        "Authorization": `Bearer ${supabaseKey}`,
        "Content-Type": mimeType,
        "Content-Length": fileContent.length,
        "x-upsert": "true",
      }
    };

    const req = https.request(options, (res) => {
      let body = "";
      res.on("data", (chunk) => body += chunk);
      res.on("end", () => {
        if (res.statusCode === 200 || res.statusCode === 201) {
          console.log(`â˜ï¸ Successfully backed up ${filename} to Supabase Storage!`);
        } else {
          console.error(`âŒ Supabase Storage upload failed with status ${res.statusCode}:`, body);
        }
      });
    });

    req.on("error", (err) => {
      console.error("âŒ Error uploading to Supabase Storage:", err);
    });

    req.write(fileContent);
    req.end();
  } catch (err) {
    console.error("âŒ Failed to upload to Supabase Storage:", err);
  }
}

async function uploadToSupabaseStorageAsync(filePath, filename, mimeType) {
  const { supabaseUrl, supabaseKey } = getSupabaseConfig();
  const https = require("https");

  if (!supabaseUrl || !supabaseKey) return false;

  try {
    const fileContent = fs.readFileSync(filePath);
    const encodedFilename = filename.split('/').map(segment => encodeURIComponent(segment)).join('/');
    const urlObj = new URL(`${supabaseUrl}/storage/v1/object/mc-attachments/${encodedFilename}`);

    const options = {
      hostname: urlObj.hostname,
      port: 443,
      path: urlObj.pathname,
      method: "POST",
      headers: {
        "apikey": supabaseKey,
        "Authorization": `Bearer ${supabaseKey}`,
        "Content-Type": mimeType,
        "Content-Length": fileContent.length,
        "x-upsert": "true",
      }
    };

    return await new Promise((resolve) => {
      const req = https.request(options, (res) => {
        let body = "";
        res.on("data", (chunk) => body += chunk);
        res.on("end", () => {
          if (res.statusCode === 200 || res.statusCode === 201) {
            console.log(`Successfully backed up ${filename} to Supabase Storage!`);
            resolve(true);
          } else {
            console.error(`Supabase Storage upload failed with status ${res.statusCode}:`, body);
            resolve(false);
          }
        });
      });

      req.setTimeout(10000, () => {
        console.error(`Supabase Storage upload timed out for ${filename}`);
        req.destroy();
        resolve(false);
      });

      req.on("error", (err) => {
        console.error("Error uploading to Supabase Storage:", err);
        resolve(false);
      });

      req.write(fileContent);
      req.end();
    });
  } catch (err) {
    console.error("Failed to upload to Supabase Storage:", err);
    return false;
  }
}

async function saveAndBackupAttendancePhoto(photoData, userId, punchType = 'in') {
  const photoUrl = attendanceVerificationService.saveProofPhotoFromDataUrl(photoData, userId, punchType);
  const filename = path.basename(photoUrl);
  const fullPath = path.join(attendanceVerificationService.PROOF_UPLOAD_DIR, filename);
  const ext = path.extname(filename).toLowerCase();
  const mimeType = ext === '.png' ? 'image/png' : ext === '.webp' ? 'image/webp' : 'image/jpeg';
  await uploadToSupabaseStorageAsync(fullPath, `attendance_proofs/${filename}`, mimeType);
  return photoUrl;
}

function formatApproverRole(role, department, branch) {
  if (!role) return "Approver";
  const normalized = role.toLowerCase().trim();
  if ((normalized.includes("head") && normalized.includes("department")) || normalized === "hod") {
    return `Head Of Department (${department || "N/A"})`;
  }
  if (normalized.includes("branch") && normalized.includes("leader")) {
    return `Branch Leader (${branch || "N/A"})`;
  }
  if (normalized.includes("operation") || normalized.includes("finance")) {
    return "Operation Manager";
  }
  if (normalized.includes("managing") || normalized === "md") {
    return "Managing Director";
  }
  return role.split('_').map(word => word.charAt(0).toUpperCase() + word.slice(1)).join(' ');
}

async function generateAndSaveLeaveFormPDF(leaveId) {
  const PDFDocument = require("pdfkit");

  try {
    const [rows] = await pool.query(
      `SELECT lr.*, p.full_name, p.branch, p.department,
        (
          SELECT json_agg(
            json_build_object(
              'id', la.id,
              'approver_id', la.approver_id,
              'approver_role', la.approver_role,
              'created_at', la.created_at,
              'approver_name', COALESCE(p2.full_name, la.approver_id),
              'approver_department', p2.department,
              'approver_branch', p2.branch
            ) ORDER BY la.created_at ASC
          )
          FROM leave_approvals la
          LEFT JOIN profiles p2 ON p2.user_id = la.approver_id
          WHERE la.leave_id = lr.leave_id
        ) as approval_history,
        COALESCE(lr.phone, p.phone, '') AS applicant_phone,
        b_comp.branch_name AS branch_name
       FROM leave_requests lr 
       JOIN profiles p ON p.user_id = lr.user_id
       LEFT JOIN LATERAL (
         SELECT b1.company_id, b1.name AS branch_name
         FROM branches b1
         WHERE UPPER(TRIM(b1.code)) = UPPER(TRIM(p.branch))
         ORDER BY CASE
           WHEN EXISTS (
             SELECT 1 FROM company_user_roles cur_b
             WHERE cur_b.user_id = p.user_id AND cur_b.status = 'active' AND cur_b.company_id = b1.company_id
           ) THEN 0
           WHEN b1.company_id = 1 THEN 1
           ELSE 2
         END, b1.company_id DESC, b1.id ASC
         LIMIT 1
       ) b_comp ON TRUE
       WHERE lr.leave_id = ?`,
      [leaveId]
    );

    if (rows.length === 0) {
      console.error(`❌ Leave request ${leaveId} not found for PDF generation.`);
      return;
    }

    const leave = rows[0];
    const employeeName = leave.full_name || leave.user_id;
    const employeeBranch = leave.branch || "HQ";
    const applicantPhone = leave.applicant_phone || leave.phone || "N/A";
    const appliedAt = leave.created_at || new Date().toISOString();
    
    const submitDate = appliedAt instanceof Date 
      ? appliedAt.toISOString().slice(0, 10) 
      : String(appliedAt).slice(0, 10);
      
    const leaveTypeName = leave.leave_type.toLowerCase().replace(/[^a-z0-9]/g, "-").replace(/-+/g, "-");
    const safeName = employeeName.toUpperCase().replace(/[^A-Z0-9]/g, "_");
    const filename = `${safeName}-${submitDate}-${leaveTypeName}-form.pdf`;

    const cleanFolder = `${employeeName} (${employeeBranch})`
      .replace(/\.{2,}/g, "")
      .replace(/[^a-zA-Z0-9_\- ]/g, "_")
      .trim();
    let folderName = path.basename(cleanFolder).trim();
    if (!folderName || folderName === "." || folderName === ".." || !/^[a-zA-Z0-9_\- ]+$/.test(folderName)) {
      folderName = "general";
    }
    const uploadsRoot = path.resolve(__dirname, "uploads");
    const userUploadsDir = path.resolve(uploadsRoot, folderName);

    if (!userUploadsDir.startsWith(uploadsRoot + path.sep)) {
      throw new Error("Invalid destination directory");
    }

    if (!fs.existsSync(userUploadsDir)) {
      fs.mkdirSync(userUploadsDir, { recursive: true });
    }

    const safePdfFilename = path.basename(filename);
    const filePath = path.resolve(userUploadsDir, safePdfFilename);
    if (!filePath.startsWith(userUploadsDir + path.sep)) {
      throw new Error("Invalid destination file path");
    }

    await new Promise((resolve, reject) => {
      const doc = new PDFDocument({ size: "A4", margin: 51 });
      const writeStream = fs.createWriteStream(filePath);
      doc.pipe(writeStream);

      const pageLeft = 51;
      const pageRight = 544.28;
      const contentWidth = pageRight - pageLeft;

      const formatShortDate = (d) => {
        if (!d) return "-";
        const dt = d instanceof Date ? d : new Date(d);
        if (Number.isNaN(dt.getTime())) return String(d).slice(0, 10);
        return dt.toLocaleDateString("en-GB", { day: "2-digit", month: "short", year: "numeric" });
      };

      const formatDaysVal = (val) => {
        const num = Number(val);
        return Number.isFinite(num) ? `${num.toFixed(1)} Days` : "-";
      };

      const fb = (() => {
        const c = String(employeeBranch || "HQ").toUpperCase().trim();
        const toProperCase = (str) => {
          const trimmed = String(str || "").trim();
          if (!trimmed) return "";
          if (["HQ", "JB", "KL"].includes(trimmed.toUpperCase())) return trimmed.toUpperCase();
          return trimmed
            .split(/\s+/)
            .map((word) => {
              const upper = word.toUpperCase();
              if (["HQ", "KL", "JB"].includes(upper)) return upper;
              if (upper === "SDN" || upper === "SDN.") return "Sdn";
              if (upper === "BHD" || upper === "BHD.") return "Bhd";
              return word.charAt(0).toUpperCase() + word.slice(1).toLowerCase();
            })
            .join(" ");
        };
        const dbName = String(leave.branch_name || "").trim();
        if (dbName) {
          const cleanName = toProperCase(dbName);
          if (cleanName.toUpperCase().startsWith(`${c} -`) || cleanName.toUpperCase() === c) {
            return cleanName;
          }
          return `${c} - ${cleanName}`;
        }
        const map = {
          HQ: "Rayhar HQ", AOR: "Alor Setar", BTP: "Batu Pahat", BTM: "Bertam", CNH: "Cheneh",
          DGN: "Dungun", IPH: "Ipoh", JHB: "Johor Bahru", JB: "Johor Bahru",
          KBG: "Kubang Kerian", KBR: "Kota Bharu", KKS: "Kuala Kangsar", KMM: "Kemaman",
          KTG: "Kuala Terengganu", TGG: "Kuala Terengganu", MJG: "Manjung", MLK: "Melaka",
          MZM: "Muadzam Shah", RMP: "Rompin", SNS: "Seremban", SPJ: "Sungai Petani",
          TWU: "Tawau", JTH: "Jertih", RAYRENT: "Rayhar Rent"
        };
        return map[c] ? `${c} - ${map[c]}` : c;
      })();

      // Header
      doc.fontSize(24).font("Helvetica-Bold").fillColor("#000000")
        .text("RAYHAR GROUP", pageLeft, 51, { width: contentWidth, align: "center", characterSpacing: 0.7 });
      doc.fontSize(16).font("Helvetica-Bold").fillColor("#000000")
        .text("PERMOHONAN CUTI KAKITANGAN", pageLeft, 83, { width: contentWidth, align: "center", characterSpacing: 0.3 });

      // Header Divider
      doc.moveTo(pageLeft, 114).lineTo(pageRight, 114).strokeColor("#000000").lineWidth(2).stroke();

      const leftX = pageLeft;
      const leftColonX = leftX + 85;
      const leftValX = leftColonX + 11;
      const leftValW = 152;

      const rightX = 312;
      const rightColonX = rightX + 74;
      const rightValX = rightColonX + 11;
      const rightValW = pageRight - rightValX;

      const drawKvRow = (y, lLabel, lVal, rLabel, rVal) => {
        doc.fontSize(10.5).font("Helvetica").fillColor("#111111");
        doc.text(lLabel, leftX, y, { width: 83 });
        doc.text(":", leftColonX, y);
        doc.text(lVal, leftValX, y, { width: leftValW });
        const leftH = doc.heightOfString(lVal, { width: leftValW });

        doc.text(rLabel, rightX, y, { width: 72 });
        doc.text(":", rightColonX, y);
        doc.text(rVal, rightValX, y, { width: rightValW });
        const rightH = doc.heightOfString(rVal, { width: rightValW });

        return y + Math.max(leftH, rightH, 15) + 10;
      };

      // Section 1: Maklumat Kakitangan
      let curY = 138;
      doc.fontSize(12).font("Helvetica-Bold").fillColor("#000000")
        .text("MAKLUMAT KAKITANGAN", leftX, curY, { characterSpacing: 0.25 });
      curY += 26;

      const cleanReasonText = (leave.reason || "-").split("[CUTI_GANTI_DATA:")[0].trim() || "-";
      const displayStatus = leave.status ? String(leave.status).trim() : "Pending";

      curY = drawKvRow(curY, "Nama Penuh", employeeName || "-", "Cawangan", fb);
      curY = drawKvRow(curY, "No. Telefon", applicantPhone || "-", "Jenis Cuti", leave.leave_type || "-");
      curY = drawKvRow(curY, "Sebab / Tujuan", cleanReasonText, "Status", displayStatus);

      // Leave Duration Strip (Plain White Background)
      curY += 24;
      const colW = contentWidth / 4;
      const durationLabels = ["Dari", "Hingga", "Bilangan Hari", "Baki Layak"];
      const balanceText =
        leave.balance !== undefined && leave.balance !== null && leave.balance !== ""
          ? formatDaysVal(leave.balance)
          : "-";
      const durationValues = [
        formatShortDate(leave.start_date),
        formatShortDate(leave.end_date),
        formatDaysVal(leave.days),
        balanceText
      ];

      durationLabels.forEach((lbl, idx) => {
        doc.fontSize(10.5).font("Helvetica").fillColor("#111111")
          .text(lbl, pageLeft + idx * colW, curY, { width: colW, align: "center" });
      });
      curY += 20;
      durationValues.forEach((val, idx) => {
        doc.fontSize(11).font("Helvetica").fillColor("#111111")
          .text(val, pageLeft + idx * colW, curY, { width: colW, align: "center" });
      });

      // Section 2: Maklumat Waris (Kecemasan)
      curY += 40;
      doc.fontSize(12).font("Helvetica-Bold").fillColor("#000000")
        .text("MAKLUMAT WARIS (KECEMASAN)", leftX, curY, { characterSpacing: 0.25 });
      curY += 26;

      curY = drawKvRow(curY, "Nama", leave.waris_nama || "-", "Hubungan", leave.waris_hubungan || "-");
      curY = drawKvRow(curY, "No. Telefon", leave.waris_phone || "-", "Alamat", leave.waris_alamat || "-");

      // Section 3: Kelulusan
      curY += 32;
      doc.fontSize(12).font("Helvetica-Bold").fillColor("#000000")
        .text("KELULUSAN", leftX, curY, { characterSpacing: 0.25 });
      curY += 22;

      const sigCols = [
        { x: pageLeft, w: 155, action: "Diluluskan / Tidak Diluluskan", role: "Pengarah Urusan / Pengarah" },
        { x: pageLeft + 169, w: 174, action: "Dicadangkan / Diluluskan Oleh :", role: "Pengurus Haji & Umrah / Kewangan" },
        { x: pageLeft + 357, w: 136, action: "Dicadangkan Oleh :", role: "Pegawai Cawangan" }
      ];

      sigCols.forEach((c) => {
        doc.fontSize(10).font("Helvetica").fillColor("#111111")
          .text(c.action, c.x, curY, { width: c.w });
      });

      const sigLineY = curY + 96;
      sigCols.forEach((c) => {
        doc.moveTo(c.x, sigLineY).lineTo(c.x + c.w, sigLineY)
          .strokeColor("#000000").lineWidth(1.2).stroke();
        doc.fontSize(10).font("Helvetica").fillColor("#111111")
          .text(c.role, c.x, sigLineY + 7, { width: c.w });
        doc.fontSize(9).font("Helvetica").fillColor("#444444")
          .text("Tarikh:", c.x, sigLineY + 41, { width: c.w });
      });

      // Footer Disclaimer
      const footerLineY = 770;
      doc.moveTo(pageLeft, footerLineY).lineTo(pageRight, footerLineY)
        .strokeColor("#d1d5db").lineWidth(1).stroke();
      doc.fontSize(8.5).font("Helvetica-Oblique").fillColor("#222222")
        .text(
          "Borang ini sah digunakan sebagai bukti rasmi cuti kakitangan setelah mendapat kelulusan pihak pengurusan.",
          pageLeft,
          footerLineY + 11,
          { width: contentWidth, align: "center" }
        );

      doc.end();
      writeStream.on("finish", resolve);
      writeStream.on("error", reject);
    });

    console.log(`ðŸ“„ Generated PDF successfully locally: ${filePath}`);

    // Backup to Supabase Storage
    const supabaseStoragePath = `${folderName}/${filename}`;
    await uploadToSupabaseStorage(filePath, supabaseStoragePath, "application/pdf");
  } catch (err) {
    console.error("âŒ Error generating leave form PDF:", err);
  }
}

// Call bucket check on startup
ensureSupabaseBucketExists();

// Serve uploads statically
app.use('/uploads', express.static(path.join(__dirname, 'uploads')));

// Fallback redirection for files wiped by Render ephemeral restart (supports nested folders)
app.get(/^\/uploads\/(.+)$/, (req, res) => {
  const fileSubpath = safeString(req.params[0]);
  if (!fileSubpath || fileSubpath.includes('..')) return res.status(400).send('Invalid path');
  const { supabaseUrl } = getSupabaseConfig();
  if (supabaseUrl && fileSubpath) {
    const encodedSubpath = fileSubpath.split('/').map(segment => encodeURIComponent(segment)).join('/');
    const publicUrl = `${supabaseUrl}/storage/v1/object/public/mc-attachments/${encodedSubpath}`;
    console.log(`â†ªï¸ File ${fileSubpath} not found locally. Redirecting to Supabase fallback: ${publicUrl}`);
    return res.redirect(publicUrl);
  }
  res.status(404).send('File not found');
});

// ===============================
// DATABASE CONNECTION (PRODUCTION SAFE)
// ===============================

const { getDbSslConfig } = require('./utils/dbSsl');
const connectionString = process.env.DATABASE_URL;

const dbConfig = {
  host: process.env.DB_HOST || process.env.MYSQLHOST,
  user: process.env.DB_USER || process.env.MYSQLUSER,
  password: process.env.DB_PASSWORD || process.env.MYSQLPASSWORD,
  database: process.env.DB_NAME || process.env.MYSQLDATABASE,
  port: Number(process.env.DB_PORT || process.env.MYSQLPORT || 5432),
  ssl: getDbSslConfig()
};

if (!connectionString && (!dbConfig.host || !dbConfig.user || !dbConfig.database)) {
  throw new Error("Missing DB environment variables (DATABASE_URL or split vars)");
}

// PostgreSQL wrapper pool to mimic mysql2/promise interface
const pgPool = connectionString ? new Pool({
  connectionString,
  ssl: getDbSslConfig(),
  max: 10
}) : new Pool(dbConfig);

// Ensure role & profile attendance_exempt columns exist now that pgPool is initialized
ensureRoleCopyColumns().catch(e => console.warn('Initial ensureRoleCopyColumns error:', e.message));

// Initialize company attendance settings cache & user company roles
if (typeof refreshCompanyAttendanceSettings === 'function') {
  refreshCompanyAttendanceSettings().catch(e => console.warn('Initial refreshCompanyAttendanceSettings error:', e.message));
}

// Global Workspace / Multi-Company Context Middleware
app.use(async (req, res, next) => {
  if (!roleColumnsEnsured) {
    await ensureRoleCopyColumns();
  }
  const rawCompanyId = req.query.company_id || req.query.companyId || req.headers['x-company-id'];
  if (rawCompanyId) {
    const parsed = parseInt(rawCompanyId, 10);
    if (!isNaN(parsed) && parsed > 0) {
      req.companyId = parsed;
    }
  }
  next();
});

// ===============================
// SECURITY (CWE-89): COMPANY SCOPE FILTER
// ===============================
// The company filter is appended to many SQL strings. To guarantee that no request-derived
// value can ever reach the SQL text, the company ID is NEVER written into the SQL. Instead:
//   1. getCompanyUserSqlFilterById() emits a constant placeholder token
//      (e.g. "__COMPANY_ID_PARAM_0__") whose number is a server-assigned slot index.
//   2. bindCompanyIdParams() (called by the pool wrappers below, right before execution)
//      swaps each token for a real PostgreSQL bind placeholder ($n) and appends the company ID
//      to the bound parameter list.
// Call sites keep using the filter exactly as before; no positional params need to change.
// Column expressions must be plain (optionally table-qualified) identifiers and are validated.
const SAFE_SQL_COLUMN_RE = /^[A-Za-z_][A-Za-z0-9_]*(\.[A-Za-z_][A-Za-z0-9_]*)?$/;
const SAFE_SQL_TIME_RE = /^([01]\d|2[0-3]):[0-5]\d(:[0-5]\d)?$/;
const COMPANY_ID_TOKEN_PREFIX = "__COMPANY_ID_PARAM_";
const COMPANY_ID_TOKEN_RE = /__COMPANY_ID_PARAM_(\d+)__/g;
const MAX_COMPANY_ID_PARAM_SLOTS = 100000;
const companyIdParamSlots = [];               // slot index -> validated company id (number)
const companyIdParamSlotByValue = new Map();  // validated company id -> slot index

function toSafeSqlColumn(columnExpr) {
  const col = String(columnExpr ?? "");
  if (!SAFE_SQL_COLUMN_RE.test(col)) {
    throw new Error(`Unsafe SQL column expression rejected: ${col}`);
  }
  return col;
}

// Returns a strictly formatted HH:MM[:SS] string that is safe to embed in SQL; falls back to 09:00:00.
function toSafeSqlTime(timeStr, fallback = "09:00:00") {
  const t = String(timeStr ?? "").trim();
  return SAFE_SQL_TIME_RE.test(t) ? t : fallback;
}

function toSafeCompanyId(companyId) {
  if (companyId === null || companyId === undefined || companyId === "") return null;
  const parsed = parseInt(String(companyId), 10);
  if (Number.isNaN(parsed) || parsed === 0) return null;
  // Out-of-range IDs can never match a real company: force a "match nothing" filter.
  if (!Number.isSafeInteger(parsed)) return -1;
  return parsed;
}

// Map a validated company id to a constant, server-generated SQL token.
function companyIdParamToken(cid) {
  let slot = companyIdParamSlotByValue.get(cid);
  if (slot === undefined) {
    if (companyIdParamSlots.length >= MAX_COMPANY_ID_PARAM_SLOTS) return null;
    slot = companyIdParamSlots.length;
    companyIdParamSlots.push(cid);
    companyIdParamSlotByValue.set(cid, slot);
  }
  return `${COMPANY_ID_TOKEN_PREFIX}${slot}__`;
}

// Replace company-id tokens with real bind placeholders ($n) and append the bound values.
// Must run AFTER "?" -> "$n" conversion so the new placeholders are numbered last.
function bindCompanyIdParams(sql, params) {
  const baseParams = Array.isArray(params) ? params : [];
  if (typeof sql !== "string" || !sql.includes(COMPANY_ID_TOKEN_PREFIX)) {
    return { sql, params: baseParams };
  }
  const outParams = [...baseParams];
  const placeholderBySlot = new Map();
  const outSql = sql.replace(COMPANY_ID_TOKEN_RE, (_match, slotStr) => {
    const slot = Number(slotStr);
    if (!placeholderBySlot.has(slot)) {
      const cid = companyIdParamSlots[slot];
      if (!Number.isSafeInteger(cid)) {
        throw new Error(`Unknown company filter token slot: ${slot}`);
      }
      outParams.push(String(cid));
      placeholderBySlot.set(slot, `$${outParams.length}`);
    }
    return placeholderBySlot.get(slot);
  });
  return { sql: outSql, params: outParams };
}

function getCompanyUserSqlFilterById(companyId, columnExpr = "user_id") {
  const col = toSafeSqlColumn(columnExpr);
  const cid = toSafeCompanyId(companyId);
  if (cid === null) return "";
  // Negative / out-of-range IDs can never match a company; keep the "match nothing" behaviour.
  if (cid < 0) return " AND 1=0";
  const token = companyIdParamToken(cid);
  if (token === null) {
    // Slot table exhausted (only possible under abuse): fail closed rather than widen access.
    return " AND 1=0";
  }
  return ` AND (
    ${col} IN (
      SELECT cur_s.user_id
      FROM company_user_roles cur_s
      WHERE cur_s.company_id = ${token} AND cur_s.status = 'active'
    )
    OR (
      ${col} NOT IN (
        SELECT cur_a.user_id
        FROM company_user_roles cur_a
        WHERE cur_a.status = 'active' AND cur_a.user_id IS NOT NULL
      )
      AND ${col} IN (
        SELECT p_fb.user_id
        FROM profiles p_fb
        WHERE COALESCE(
          (
            SELECT cur_i.company_id
            FROM company_user_roles cur_i
            WHERE cur_i.user_id = p_fb.user_id
            ORDER BY cur_i.is_default DESC, cur_i.updated_at DESC NULLS LAST, cur_i.id DESC
            LIMIT 1
          ),
          (
            SELECT b_s.company_id
            FROM branches b_s
            WHERE UPPER(TRIM(b_s.code)) = UPPER(TRIM(p_fb.branch)) AND b_s.company_id IS NOT NULL
            LIMIT 1
          ),
          CASE WHEN UPPER(TRIM(COALESCE(p_fb.branch, ''))) LIKE 'RV%' THEN 3 WHEN UPPER(TRIM(COALESCE(p_fb.branch, ''))) = 'RAYRENT' THEN 2 ELSE 1 END
        ) = (${token})::int
      )
    )
  )`;
}

function getCompanyUserSqlFilter(req, columnExpr = "user_id") {
  const raw = req?.companyId || req?.query?.company_id || req?.query?.companyId;
  return getCompanyUserSqlFilterById(raw, columnExpr);
}

function getEffectiveCompanyIdSql(profileAlias = "p") {
  const p = toSafeSqlColumn(profileAlias);
  return `COALESCE(
    (SELECT cur_ls.company_id FROM company_user_roles cur_ls WHERE cur_ls.user_id = ${p}.user_id AND cur_ls.status = 'active' ORDER BY cur_ls.company_id DESC, cur_ls.is_default DESC LIMIT 1),
    (SELECT b_ls.company_id FROM branches b_ls WHERE UPPER(b_ls.code) = UPPER(${p}.branch) LIMIT 1),
    CASE WHEN UPPER(${p}.branch) LIKE 'RV%' THEN 3 WHEN UPPER(${p}.branch) = 'RAYRENT' THEN 2 ELSE 1 END
  )`;
}

function buildDynamicTenureEntitlementSubquery(p, yr, leaveTypeSql, defaultTiersJson) {
  const serviceYearsSql = `(CASE
    WHEN ${p}.join_date::date > MAKE_DATE((${yr})::int, 1, 1) THEN 0
    ELSE EXTRACT(YEAR FROM AGE(MAKE_DATE((${yr})::int, 1, 1), ${p}.join_date::date))
  END)`;
  return `(
    SELECT (tier->>'days')::numeric
    FROM leave_settings ls_t,
         LATERAL jsonb_array_elements(
           CASE
             WHEN ls_t.tenure_tiers IS NOT NULL AND jsonb_typeof(ls_t.tenure_tiers) = 'array' AND jsonb_array_length(ls_t.tenure_tiers) > 0
             THEN ls_t.tenure_tiers
             ELSE '${defaultTiersJson}'::jsonb
           END
         ) AS tier
    WHERE ls_t.company_id = ${getEffectiveCompanyIdSql(p)}
      AND ls_t.leave_type = '${leaveTypeSql}'
      AND COALESCE(ls_t.tenure_policy_enabled, TRUE) = TRUE
      AND (${yr})::int >= COALESCE(ls_t.tenure_policy_effective_year, 2027)
      AND ${serviceYearsSql} >= COALESCE((tier->>'min_years')::numeric, 0)
      AND (
        NULLIF(tier->>'max_years', '') IS NULL
        OR ${serviceYearsSql} < (tier->>'max_years')::numeric
      )
    ORDER BY COALESCE((tier->>'min_years')::numeric, 0) DESC
    LIMIT 1
  )`;
}

function getEffectiveAnnualEntitlementSql(profileAlias = "p", targetYearSql = "EXTRACT(YEAR FROM CURRENT_DATE)::int") {
  const p = toSafeSqlColumn(profileAlias);
  const yr = String(targetYearSql || "EXTRACT(YEAR FROM CURRENT_DATE)::int");
  const dynamicAnnualTenure = buildDynamicTenureEntitlementSubquery(
    p,
    yr,
    "Annual Leave",
    '[{"min_years":0,"max_years":2,"days":8},{"min_years":2,"max_years":5,"days":12},{"min_years":5,"max_years":null,"days":16}]'
  );
  return `(CASE
    WHEN COALESCE(${p}.custom_leave_allocation, FALSE) = TRUE AND ${p}.annual_leave_entitlement IS NOT NULL
    THEN ${p}.annual_leave_entitlement
    WHEN ${p}.join_date IS NOT NULL AND ${dynamicAnnualTenure} IS NOT NULL THEN ${dynamicAnnualTenure}
    ELSE COALESCE(
      (SELECT ls_a.default_entitlement_days FROM leave_settings ls_a WHERE ls_a.company_id = ${getEffectiveCompanyIdSql(p)} AND ls_a.leave_type = 'Annual Leave' LIMIT 1),
      ${p}.annual_leave_entitlement,
      14
    )
  END)::float`;
}

function getEffectiveMedicalEntitlementSql(profileAlias = "p", targetYearSql = "EXTRACT(YEAR FROM CURRENT_DATE)::int") {
  const p = toSafeSqlColumn(profileAlias);
  const yr = String(targetYearSql || "EXTRACT(YEAR FROM CURRENT_DATE)::int");
  const dynamicMedicalTenure = buildDynamicTenureEntitlementSubquery(
    p,
    yr,
    "Sick Leave",
    '[{"min_years":0,"max_years":2,"days":14},{"min_years":2,"max_years":5,"days":18},{"min_years":5,"max_years":null,"days":22}]'
  );
  return `(CASE
    WHEN COALESCE(${p}.custom_leave_allocation, FALSE) = TRUE AND ${p}.medical_leave_entitlement IS NOT NULL
    THEN ${p}.medical_leave_entitlement
    WHEN ${p}.join_date IS NOT NULL AND ${dynamicMedicalTenure} IS NOT NULL THEN ${dynamicMedicalTenure}
    ELSE COALESCE(
      (SELECT ls_m.default_entitlement_days FROM leave_settings ls_m WHERE ls_m.company_id = ${getEffectiveCompanyIdSql(p)} AND ls_m.leave_type = 'Sick Leave' LIMIT 1),
      ${p}.medical_leave_entitlement,
      14
    )
  END)::float`;
}

async function getCompanyLeaveEntitlements(companyId) {
  const cid = parseInt(companyId, 10) || 1;
  let annual = 14;
  let medical = 14;
  let replacement = 0;
  let unpaid = 30;
  try {
    const [rows] = await pool.query(
      "SELECT leave_type, default_entitlement_days FROM leave_settings WHERE company_id = ?",
      [cid]
    );
    if (Array.isArray(rows)) {
      const aRow = rows.find((r) => r.leave_type === "Annual Leave");
      const sRow = rows.find((r) => r.leave_type === "Sick Leave");
      const rRow = rows.find((r) => r.leave_type === "Replacement Leave");
      const uRow = rows.find((r) => r.leave_type === "Unpaid Leave");
      if (aRow && aRow.default_entitlement_days !== null && aRow.default_entitlement_days !== undefined) {
        annual = Math.round(parseFloat(aRow.default_entitlement_days) * 10) / 10;
      }
      if (sRow && sRow.default_entitlement_days !== null && sRow.default_entitlement_days !== undefined) {
        medical = Math.round(parseFloat(sRow.default_entitlement_days) * 10) / 10;
      }
      if (rRow && rRow.default_entitlement_days !== null && rRow.default_entitlement_days !== undefined) {
        replacement = Math.round(parseFloat(rRow.default_entitlement_days) * 10) / 10;
      }
      if (uRow && uRow.default_entitlement_days !== null && uRow.default_entitlement_days !== undefined) {
        unpaid = Math.round(parseFloat(uRow.default_entitlement_days) * 10) / 10;
      }
    }
  } catch (e) {
    console.warn("Could not read company leave_settings:", e.message);
  }
  return { annual, medical, replacement, unpaid };
}

// Helper: Resolve effective Authorization Scope for a user
// Scopes: 'Own Data Only' | 'Branch Data Only' | 'Company Staff Data' | 'Parent Group Data'
async function resolveUserScope(req, userId, requesterRole) {
  let rawHeaderScope = "";
  try {
    if (req?.headers?.['x-user-scope']) rawHeaderScope = decodeURIComponent(String(req.headers['x-user-scope']));
  } catch (_) {}
  let rawScope = safeString(req?.query?.scope_type || req?.query?.scopeType || req?.body?.scope_type || req?.body?.scopeType || rawHeaderScope);
  const effectiveUid = safeString(userId || req?.headers?.['x-operator-id'] || req?.headers?.['x-user-id']);
  const reqCompId = parseInt(req?.companyId || req?.query?.company_id || req?.query?.companyId || "", 10);

  if (!rawScope && effectiveUid) {
    try {
      // 1. Check company_user_roles (multi-company role assignment)
      const [curRows] = Number.isFinite(reqCompId)
        ? await pool.query(
            `SELECT r.scope_type 
             FROM company_user_roles cur 
             JOIN roles r ON r.id = cur.role_id 
             WHERE cur.user_id = ? AND cur.status = 'active' 
             ORDER BY (CASE WHEN cur.company_id = ? THEN 0 ELSE 1 END), cur.is_default DESC LIMIT 1`,
            [effectiveUid, reqCompId]
          )
        : await pool.query(
            `SELECT r.scope_type 
             FROM company_user_roles cur 
             JOIN roles r ON r.id = cur.role_id 
             WHERE cur.user_id = ? AND cur.status = 'active' 
             ORDER BY cur.is_default DESC, cur.company_id DESC LIMIT 1`,
            [effectiveUid]
          );
      if (curRows[0]?.scope_type) {
        rawScope = curRows[0].scope_type;
      }

      // 2. Check profiles and roles
      if (!rawScope) {
        const [pRows] = await pool.query(
          `SELECT r.scope_type 
           FROM profiles p 
           LEFT JOIN roles r ON r.id = p.role_id 
           WHERE p.user_id = ? OR p.email = ? LIMIT 1`,
          [effectiveUid, effectiveUid]
        );
        if (pRows[0]?.scope_type) {
          rawScope = pRows[0].scope_type;
        }
      }

      // 3. Check user_role
      if (!rawScope) {
        const [urRows] = await pool.query(
          `SELECT r.scope_type 
           FROM user_role ur 
           JOIN roles r ON r.id = ur.role_id OR LOWER(r.name) = LOWER(ur.role) OR LOWER(REPLACE(r.name, ' ', '_')) = LOWER(ur.role)
           WHERE ur.user_id = ? LIMIT 1`,
          [effectiveUid]
        );
        if (urRows[0]?.scope_type) {
          rawScope = urRows[0].scope_type;
        }
      }
    } catch (e) {
      console.warn("Error in resolveUserScope:", e.message);
    }
  }

  const r = (requesterRole || "").toLowerCase().trim();
  const s = (rawScope || "").toLowerCase().trim();
  if (s && s !== 'current company only') {
    if (s.includes('own') || s.includes('self')) return 'Own Data Only';
    if (s.includes('department')) return 'Department Data Only';
    if (s.includes('branch')) return 'Branch Data Only';
    if (s.includes('group') || s.includes('parent')) return 'Parent Group Data';
    if (s.includes('company staff')) return 'Company Staff Data';
  }

  if (r === 'employee') return 'Own Data Only';

  if (r.includes('hr_admin') || r.includes('hr admin') || r.includes('admin') || r.includes('managing_director') || r.includes('managing director') || r === 'md') {
    return 'Parent Group Data';
  }
  if (r.includes('branch_leader') || r.includes('branch leader') || r.includes('branch_officer') || r.includes('branch officer')) {
    return 'Branch Data Only';
  }
  if (r.includes('operation_manager') || r.includes('finance_manager') || r.includes('head_of_department') || r.includes('hod') || r.includes('assure')) {
    return 'Company Staff Data';
  }

  return 'Own Data Only';
}

async function resolveRequesterDepartment(req, userId, fallbackDept = "") {
  let headerDept = "";
  try {
    if (req?.headers?.['x-user-department']) headerDept = decodeURIComponent(String(req.headers['x-user-department']));
  } catch (_) {}
  const candidate = safeString(fallbackDept || req?.query?.department || req?.query?.requesterDept || headerDept);
  if (candidate && candidate.toLowerCase() !== 'all') return candidate;

  const effectiveUid = safeString(userId || req?.headers?.['x-operator-id'] || req?.headers?.['x-user-id']);
  if (!effectiveUid) return "";
  try {
    const [rows] = await pool.query(
      `SELECT COALESCE(NULLIF(TRIM(cur.department_id), ''), p.department) AS dept
         FROM profiles p
         LEFT JOIN company_user_roles cur ON cur.user_id = p.user_id AND cur.status = 'active'
        WHERE p.user_id = ? OR p.email = ?
        ORDER BY cur.is_default DESC NULLS LAST
        LIMIT 1`,
      [effectiveUid, effectiveUid]
    );
    return safeString(rows?.[0]?.dept || "");
  } catch (_) {
    return "";
  }
}

function getNormalizedDeptSql(columnExpr = "p.department") {
  const safeCol = toSafeSqlColumn(columnExpr);
  return `(LOWER(TRIM(COALESCE(${safeCol}, ''))) = LOWER(TRIM(?)) OR LOWER(REPLACE(TRIM(COALESCE(${safeCol}, '')), ' department', '')) = LOWER(REPLACE(TRIM(?), ' department', '')))`;
}

// Safety net: if a company filter ever reaches pgPool.query directly (bypassing the wrapper
// below, e.g. from routes/multiCompanyRoutes.js), still bind the company id as a parameter.
{
  const rawPgPoolQuery = pgPool.query.bind(pgPool);
  pgPool.query = function patchedPgPoolQuery(text, params, callback) {
    if (typeof text === "string" && text.includes(COMPANY_ID_TOKEN_PREFIX)) {
      const cb = typeof params === "function" ? params : callback;
      const bound = bindCompanyIdParams(text, typeof params === "function" ? [] : params);
      return cb ? rawPgPoolQuery(bound.sql, bound.params, cb) : rawPgPoolQuery(bound.sql, bound.params);
    }
    return rawPgPoolQuery(text, params, callback);
  };
}

// Mount Multi-Company and IAM Routes
const { createMultiCompanyRouter } = require('./routes/multiCompanyRoutes');
const { logAudit: writeAuditLog, resolveCompanyIdForUser, backfillHistoricalAuditLogs } = require('./services/auditLogService');
app.use('/api', createMultiCompanyRouter(pgPool));

async function recordSystemAudit(req, opts) {
  return writeAuditLog(pgPool, req, opts);
}

// Run one-time idempotent historical audit backfill shortly after startup (non-blocking)
setTimeout(() => {
  backfillHistoricalAuditLogs(pgPool).catch((err) => {
    console.warn('Historical audit backfill warning:', err.message);
  });
}, 3000);

// Helper: replace ? placeholders with $1, $2, ... for PostgreSQL and expand array params for IN (?)
// Then bind any company-scope tokens as real parameters (see bindCompanyIdParams).
function mysqlToPostgres(sql, params) {
  const converted = mysqlPlaceholdersToPostgres(sql, params);
  return bindCompanyIdParams(converted.sql, converted.params);
}

function mysqlPlaceholdersToPostgres(sql, params) {
  if (!params || params.length === 0) return { sql, params: [] };

  // If the query was written directly in PostgreSQL $1, $2 syntax without ? placeholders, preserve params
  if (!sql.includes('?') && /\$\d+/.test(sql)) {
    return { sql, params };
  }

  let flatParams = [];
  let i = 1;
  let paramIdx = 0;

  sql = sql.replace(/\?/g, () => {
    const currentParam = params[paramIdx++];
    if (Array.isArray(currentParam)) {
      if (currentParam.length === 0) {
        flatParams.push(null);
        return `$${i++}`;
      }
      const placeholders = currentParam.map(item => {
        flatParams.push(
          typeof item === 'boolean'
            ? item
            : item instanceof Date
            ? item.toISOString()
            : item === null || item === undefined
            ? null
            : String(item)
        );
        return `$${i++}`;
      });
      return placeholders.join(', ');
    } else {
      flatParams.push(
        typeof currentParam === 'boolean'
          ? currentParam
          : currentParam instanceof Date
          ? currentParam.toISOString()
          : currentParam === null || currentParam === undefined
          ? null
          : String(currentParam)
      );
      return `$${i++}`;
    }
  });

  return { sql, params: flatParams };
}


const pool = {
  pool: pgPool, // for pool.pool.on
  getConnection: async () => {
    const client = await pgPool.connect();
    return {
      query: async (sql, params) => {
        const converted = mysqlToPostgres(sql, params);
        sql = converted.sql;
        params = converted.params;
        // Handle RETURNING for INSERT
        let isInsert = /^\s*INSERT\s+/i.test(sql);
        if (isInsert && !/RETURNING/i.test(sql)) {
          sql = sql.replace(/;\s*$/, "") + " RETURNING *";
        }
        try {
          const res = await client.query(sql, params);
          let resultObj = res.rows || [];
          if (isInsert && res.rows && res.rows.length > 0) {
            const firstRow = res.rows[0];
            const maybeId = firstRow.id || firstRow.leave_id || Object.values(firstRow)[0];
            resultObj = { insertId: maybeId };
          } else if (!Array.isArray(resultObj)) {
            resultObj = [];
          }
          return [resultObj, res.fields];
        } catch(err) {
          throw err;
        }
      },
      release: () => client.release(),
      beginTransaction: () => client.query('BEGIN'),
      commit: () => client.query('COMMIT'),
      rollback: () => client.query('ROLLBACK'),
    };
  },
  query: async (sql, params) => {
    const converted = mysqlToPostgres(sql, params);
    sql = converted.sql;
    params = converted.params;
    // Handle returning insert id automatically if it's an INSERT query without RETURNING
    let isInsert = /^\s*INSERT\s+/i.test(sql);
    if (isInsert && !/RETURNING/i.test(sql)) {
      sql = sql.replace(/;\s*$/, "") + " RETURNING *";
    }
    try {
      const res = await pgPool.query(sql, params);
      let resultObj = res.rows || [];
      if (isInsert && res.rows && res.rows.length > 0) {
        // Find the id or something representing insertId
        const firstRow = res.rows[0];
        const maybeId = firstRow.id || firstRow.leave_id || Object.values(firstRow)[0];
        resultObj = { insertId: maybeId };
      } else if (!Array.isArray(resultObj)) {
        resultObj = [];
      }
      return [resultObj, res.fields]; // returning [rows, fields] like mysql2
    } catch(err) {
      throw err;
    }
  }
};

// Initialize Notification Service
const notificationService = require("./services/notificationService");
notificationService.initNotificationService(pool);

// Set timezone to Malaysia (UTC+8) for PostgreSQL globally
process.env.PGTZ = 'Asia/Kuala_Lumpur';

// Test connection & Migration
(async () => {
  try {
    const connection = await pool.getConnection();
    const [rows] = await connection.query('SELECT NOW() as now');
    console.log('âœ… Connected to PostgreSQL successfully. Server time:', rows[0].now);

    // Auto-migrate personal_notes table
    await connection.query(`
      CREATE TABLE IF NOT EXISTS personal_notes (
        id SERIAL PRIMARY KEY,
        user_id VARCHAR(100) NOT NULL,
        date DATE NOT NULL,
        note_text TEXT NOT NULL,
        type VARCHAR(50) DEFAULT 'note',
        created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
      );
    `);

    // Ensure user_id column is VARCHAR(100) and not UUID (to support employee format IDs like 'E019')
    try {
      // First drop potential foreign key constraints that would block changing column type
      await connection.query("ALTER TABLE personal_notes DROP CONSTRAINT IF EXISTS fk_user");
      await connection.query("ALTER TABLE personal_notes DROP CONSTRAINT IF EXISTS personal_notes_user_id_fkey");
      await connection.query("ALTER TABLE personal_notes ALTER COLUMN user_id TYPE VARCHAR(100)");
      console.log('ðŸš€ Successfully verified/migrated personal_notes.user_id column type to VARCHAR(100).');
    } catch (colErr) {
      console.error('âš ï¸ Personal notes migration warning:', colErr.message);
    }

    // Create an index to make looking up notes by month faster
    await connection.query(`CREATE INDEX IF NOT EXISTS idx_personal_notes_user_date ON personal_notes(user_id, date);`);
    await connection.query(`CREATE INDEX IF NOT EXISTS idx_attendances_user_clock_in ON attendances(user_id, clock_in DESC);`);
    await connection.query(`CREATE INDEX IF NOT EXISTS idx_attendances_clock_in ON attendances(clock_in);`);
    await connection.query(`CREATE INDEX IF NOT EXISTS idx_leave_requests_user_status ON leave_requests(user_id, status);`);
    await connection.query(`CREATE INDEX IF NOT EXISTS idx_leave_requests_status_dates ON leave_requests(status, start_date, end_date);`);
    await connection.query(`CREATE INDEX IF NOT EXISTS idx_outstation_user_status ON outstation_assignments(user_id, status);`);
    await connection.query(`CREATE INDEX IF NOT EXISTS idx_profiles_user_status ON profiles(user_id, status);`);
    await connection.query(`CREATE INDEX IF NOT EXISTS idx_profiles_status_branch ON profiles(status, branch);`);
    await connection.query(`CREATE INDEX IF NOT EXISTS idx_profiles_status_dept ON profiles(status, department);`);
    console.log('âœ… Auto-migration for personal_notes completed.');

    // Auto-migrate system_settings table
    await connection.query(`
      CREATE TABLE IF NOT EXISTS system_settings (
        setting_key VARCHAR(50) PRIMARY KEY,
        setting_value VARCHAR(255)
      );
    `);

    // Auto-migrate branches table
    await connection.query(`
      CREATE TABLE IF NOT EXISTS branches (
        code VARCHAR(50) PRIMARY KEY,
        branch VARCHAR(50) NOT NULL,
        name VARCHAR(255) NOT NULL,
        location VARCHAR(255)
      );
    `);
    console.log('âœ… Auto-migration for branches completed.');

    // Auto-migrate roles and RBAC tables
    await connection.query(`
      CREATE TABLE IF NOT EXISTS roles (
        id UUID DEFAULT gen_random_uuid() PRIMARY KEY,
        name VARCHAR(255) NOT NULL UNIQUE,
        description TEXT,
        is_system_role BOOLEAN DEFAULT FALSE,
        status VARCHAR(50) DEFAULT 'Active',
        created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
        updated_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
      );
    `);
    await connection.query(`ALTER TABLE roles ADD COLUMN IF NOT EXISTS description TEXT;`);
    await connection.query(`ALTER TABLE roles ADD COLUMN IF NOT EXISTS is_system_role BOOLEAN DEFAULT FALSE;`);
    await connection.query(`ALTER TABLE roles ADD COLUMN IF NOT EXISTS status VARCHAR(50) DEFAULT 'Active';`);
    await connection.query(`ALTER TABLE roles ADD COLUMN IF NOT EXISTS updated_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP;`);
    await connection.query(`ALTER TABLE profiles ADD COLUMN IF NOT EXISTS role_id UUID REFERENCES roles(id) ON DELETE SET NULL;`);
    await connection.query(`ALTER TABLE user_role ADD COLUMN IF NOT EXISTS role_id UUID REFERENCES roles(id) ON DELETE SET NULL;`);
    // Ensure roles are scoped per company rather than globally unique
    await connection.query(`ALTER TABLE profiles DROP CONSTRAINT IF EXISTS fk_profiles_role;`);
    await connection.query(`ALTER TABLE user_role DROP CONSTRAINT IF EXISTS fk_user_role_role;`);
    await connection.query(`ALTER TABLE roles DROP CONSTRAINT IF EXISTS roles_name_key;`);
    await connection.query(`ALTER TABLE roles DROP CONSTRAINT IF EXISTS uq_role_name;`);
    await connection.query(`
      CREATE UNIQUE INDEX IF NOT EXISTS uq_roles_name_per_company 
      ON roles (LOWER(TRIM(name)), COALESCE(company_id, 1));
    `);

    await connection.query(`
      CREATE TABLE IF NOT EXISTS permissions (
        id SERIAL PRIMARY KEY,
        module VARCHAR(100) NOT NULL,
        permission_key VARCHAR(100) NOT NULL UNIQUE,
        display_name VARCHAR(255) NOT NULL,
        created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
      );
    `);

    await connection.query(`
      CREATE TABLE IF NOT EXISTS role_permissions (
        role_id UUID NOT NULL REFERENCES roles(id) ON DELETE CASCADE,
        permission_id INTEGER NOT NULL REFERENCES permissions(id) ON DELETE CASCADE,
        created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
        PRIMARY KEY (role_id, permission_id)
      );
    `);

    // Auto-migrate company_leave_calendar table
    await connection.query(`
      CREATE TABLE IF NOT EXISTS company_leave_calendar (
        id SERIAL PRIMARY KEY,
        leave_name VARCHAR(255) NOT NULL,
        leave_type VARCHAR(100),
        start_date DATE NOT NULL,
        end_date DATE NOT NULL,
        applies_to VARCHAR(100) NOT NULL,
        branch_id TEXT,
        department_id TEXT,
        is_paid BOOLEAN DEFAULT TRUE,
        attendance_required BOOLEAN DEFAULT FALSE,
        status VARCHAR(50) DEFAULT 'Active',
        remarks TEXT,
        created_by VARCHAR(100),
        created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
        updated_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
      );
    `);
    await connection.query(`ALTER TABLE company_leave_calendar ALTER COLUMN branch_id TYPE TEXT`);
    await connection.query(`ALTER TABLE company_leave_calendar ALTER COLUMN department_id TYPE TEXT`);
    await connection.query(`ALTER TABLE company_leave_calendar ALTER COLUMN leave_type DROP NOT NULL`).catch(() => {});
    console.log('✅ Auto-migration for company_leave_calendar completed.');

    // Auto-migrate replacement_leave_requests table
    await connection.query(`
      CREATE TABLE IF NOT EXISTS replacement_leave_requests (
        id SERIAL PRIMARY KEY,
        employee_id VARCHAR(100) NOT NULL,
        leave_request_id BIGINT NOT NULL,
        leave_date DATE NOT NULL,
        replacement_date DATE NOT NULL,
        description TEXT NOT NULL,
        required_hours DECIMAL(4,2) DEFAULT 4.00,
        actual_hours DECIMAL(4,2),
        validation_status VARCHAR(50) DEFAULT 'Pending',
        working_hours_formatted VARCHAR(50),
        clock_in_at TIMESTAMP WITH TIME ZONE,
        clock_out_at TIMESTAMP WITH TIME ZONE,
        attendance_status VARCHAR(50),
        validation_notes TEXT,
        telegram_notified_status VARCHAR(50),
        validated_at TIMESTAMP WITH TIME ZONE,
        validated_by VARCHAR(100) DEFAULT 'System',
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
      );
    `);
    await connection.query(`ALTER TABLE replacement_leave_requests ADD COLUMN IF NOT EXISTS working_hours_formatted VARCHAR(50)`).catch(() => {});
    await connection.query(`ALTER TABLE replacement_leave_requests ADD COLUMN IF NOT EXISTS clock_in_at TIMESTAMP WITH TIME ZONE`).catch(() => {});
    await connection.query(`ALTER TABLE replacement_leave_requests ADD COLUMN IF NOT EXISTS clock_out_at TIMESTAMP WITH TIME ZONE`).catch(() => {});
    await connection.query(`ALTER TABLE replacement_leave_requests ADD COLUMN IF NOT EXISTS attendance_status VARCHAR(50)`).catch(() => {});
    await connection.query(`ALTER TABLE replacement_leave_requests ADD COLUMN IF NOT EXISTS validation_notes TEXT`).catch(() => {});
    await connection.query(`ALTER TABLE replacement_leave_requests ADD COLUMN IF NOT EXISTS telegram_notified_status VARCHAR(50)`).catch(() => {});
    await connection.query(`ALTER TABLE replacement_leave_requests ALTER COLUMN validated_at TYPE TIMESTAMP WITH TIME ZONE USING validated_at AT TIME ZONE 'Asia/Kuala_Lumpur'`).catch(() => {});
    await connection.query(`ALTER TABLE replacement_leave_requests ALTER COLUMN required_hours SET DEFAULT 4.00`).catch(() => {});
    // Standardize legacy replacement validation statuses safely
    await connection.query(`UPDATE replacement_leave_requests SET validation_status = 'Passed' WHERE validation_status = 'Validated'`).catch(() => {});
    await connection.query(`UPDATE replacement_leave_requests SET validation_status = 'Awaiting Replacement Date' WHERE validation_status = 'Waiting for Replacement Date'`).catch(() => {});
    console.log('✅ Auto-migration for replacement_leave_requests completed.');

    // Auto-migrate profile identity columns and decimal (0.5-day) leave support
    await connection.query(`ALTER TABLE profiles ADD COLUMN IF NOT EXISTS ic_number VARCHAR(30)`).catch(() => {});
    await connection.query(`ALTER TABLE profiles ALTER COLUMN ic_number TYPE VARCHAR(30)`).catch(() => {});
    await connection.query(`ALTER TABLE profiles ADD COLUMN IF NOT EXISTS phone VARCHAR(50)`).catch(() => {});
    await connection.query(`ALTER TABLE profiles ADD COLUMN IF NOT EXISTS gender VARCHAR(20)`).catch(() => {});
    await connection.query(`ALTER TABLE profiles ADD COLUMN IF NOT EXISTS dob DATE`).catch(() => {});
    await connection.query(`ALTER TABLE profiles ADD COLUMN IF NOT EXISTS join_date DATE`).catch(() => {});
    await connection.query(`ALTER TABLE profiles ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ DEFAULT CURRENT_TIMESTAMP`).catch(() => {});
    await connection.query(`ALTER TABLE profiles ADD COLUMN IF NOT EXISTS custom_leave_allocation BOOLEAN DEFAULT FALSE`).catch(() => {});
    await connection.query(`ALTER TABLE profiles ADD COLUMN IF NOT EXISTS unpaid_leave_entitlement NUMERIC(5,1) DEFAULT 0.0`).catch(() => {});
    await connection.query(`ALTER TABLE profiles ALTER COLUMN unpaid_leave_entitlement SET DEFAULT 0.0`).catch(() => {});
    await connection.query(`ALTER TABLE profiles ALTER COLUMN annual_leave_entitlement TYPE NUMERIC(5,1) USING annual_leave_entitlement::numeric(5,1)`).catch(() => {});
    await connection.query(`ALTER TABLE profiles ALTER COLUMN annual_leave_entitlement SET DEFAULT 14.0`).catch(() => {});
    await connection.query(`ALTER TABLE profiles ALTER COLUMN medical_leave_entitlement TYPE NUMERIC(5,1) USING medical_leave_entitlement::numeric(5,1)`).catch(() => {});
    await connection.query(`ALTER TABLE profiles ALTER COLUMN medical_leave_entitlement SET DEFAULT 14.0`).catch(() => {});
    await connection.query(`ALTER TABLE leave_settings ALTER COLUMN default_entitlement_days TYPE NUMERIC(5,1) USING default_entitlement_days::numeric(5,1)`).catch(() => {});
    await connection.query(`ALTER TABLE leave_settings ALTER COLUMN default_entitlement_days SET DEFAULT 14.0`).catch(() => {});
    await connection.query(`ALTER TABLE leave_settings ADD COLUMN IF NOT EXISTS allow_half_day BOOLEAN DEFAULT TRUE`).catch(() => {});
    await connection.query(`ALTER TABLE leave_settings ADD COLUMN IF NOT EXISTS tenure_policy_enabled BOOLEAN DEFAULT TRUE`).catch(() => {});
    await connection.query(`ALTER TABLE leave_settings ADD COLUMN IF NOT EXISTS tenure_policy_effective_year INTEGER DEFAULT 2027`).catch(() => {});
    await connection.query(`ALTER TABLE leave_settings ADD COLUMN IF NOT EXISTS tenure_tiers JSONB`).catch(() => {});
    await connection.query(`ALTER TABLE leave_requests ALTER COLUMN days TYPE NUMERIC(5,1) USING days::numeric(5,1)`).catch(() => {});
    await connection.query(`ALTER TABLE leave_requests ADD COLUMN IF NOT EXISTS leave_session VARCHAR(30) DEFAULT 'FULL'`).catch(() => {});
    await connection.query(`ALTER TABLE leave_requests ADD COLUMN IF NOT EXISTS start_session VARCHAR(20) DEFAULT 'FULL'`).catch(() => {});
    await connection.query(`ALTER TABLE leave_requests ADD COLUMN IF NOT EXISTS end_session VARCHAR(20) DEFAULT 'FULL'`).catch(() => {});
    await connection.query(`ALTER TABLE leave_balance_adjustments ALTER COLUMN adjustment_days TYPE NUMERIC(5,1) USING adjustment_days::numeric(5,1)`).catch(() => {});
    await connection.query(`ALTER TABLE leave_balance_adjustments ADD COLUMN IF NOT EXISTS year INTEGER`).catch(() => {});
    await connection.query(`UPDATE leave_balance_adjustments SET year = EXTRACT(YEAR FROM COALESCE(created_at, CURRENT_TIMESTAMP))::int WHERE year IS NULL`).catch(() => {});
    await connection.query(`ALTER TABLE leave_balance_adjustments ALTER COLUMN year SET DEFAULT EXTRACT(YEAR FROM CURRENT_TIMESTAMP)::int`).catch(() => {});
    console.log('✅ Auto-migration for decimal leave balances, yearly adjustments & half-day sessions completed.');

    // Auto-migrate telegram_daily_digests table (tracks pinned Staff On Leave Today message per day)
    await connection.query(`
      CREATE TABLE IF NOT EXISTS telegram_daily_digests (
        digest_key VARCHAR(100) PRIMARY KEY,
        digest_date DATE NOT NULL,
        telegram_message_id BIGINT NOT NULL,
        updated_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
      );
    `).catch(() => {});

    // Auto-migrate half_day_attendance_tracking table (tracks working-session compliance for Half Day AM/PM leaves)
    await connection.query(`
      CREATE TABLE IF NOT EXISTS half_day_attendance_tracking (
        id SERIAL PRIMARY KEY,
        leave_id INTEGER NOT NULL,
        user_id VARCHAR(100) NOT NULL,
        leave_date DATE NOT NULL,
        half_day_session VARCHAR(20) NOT NULL,
        tracking_status VARCHAR(40) NOT NULL DEFAULT 'Pending Attendance',
        clock_in_at TIMESTAMPTZ,
        clock_out_at TIMESTAMPTZ,
        rest_cutoff_time VARCHAR(16),
        telegram_message_id BIGINT,
        telegram_incomplete_message_id BIGINT,
        telegram_last_stage VARCHAR(30),
        verified_by VARCHAR(100),
        verified_by_name VARCHAR(255),
        verified_at TIMESTAMPTZ,
        notes TEXT,
        updated_at TIMESTAMPTZ DEFAULT CURRENT_TIMESTAMP,
        UNIQUE (leave_id, leave_date)
      );
    `).catch(() => {});
    await connection.query(`
      CREATE INDEX IF NOT EXISTS idx_half_day_att_user_date
        ON half_day_attendance_tracking (user_id, leave_date);
    `).catch(() => {});

    // Auto-migrate activity_logs table
    await connection.query(`
      CREATE TABLE IF NOT EXISTS activity_logs (
        id SERIAL PRIMARY KEY,
        user_id VARCHAR(100),
        actor VARCHAR(200) NOT NULL,
        action VARCHAR(200) NOT NULL,
        target VARCHAR(200) NOT NULL,
        context TEXT,
        type VARCHAR(50) DEFAULT 'system',
        created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
      );
    `);
    console.log('✅ Auto-migration for activity_logs completed.');

    // Auto-migrate employee_work_assignment table
    await connection.query(`
      CREATE TABLE IF NOT EXISTS employee_work_assignment (
        id SERIAL PRIMARY KEY,
        user_id VARCHAR(100) NOT NULL REFERENCES profiles(user_id) ON DELETE CASCADE,
        location VARCHAR(50) NOT NULL,
        start_date DATE NOT NULL,
        end_date DATE,
        type VARCHAR(50) DEFAULT 'Temporary Assignment',
        status VARCHAR(50) DEFAULT 'Active',
        created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
      );
    `);
    console.log('✅ Auto-migration for employee_work_assignment completed.');
    await connection.query(`
      UPDATE employee_work_assignment 
      SET status = 'Completed' 
      WHERE status = 'Active' 
      AND end_date <= CURRENT_TIMESTAMP
    `);

    // Auto-migrate employee_allowed_locations table
    await connection.query(`
      CREATE TABLE IF NOT EXISTS employee_allowed_locations (
        id SERIAL PRIMARY KEY,
        user_id VARCHAR(100) NOT NULL REFERENCES profiles(user_id) ON DELETE CASCADE,
        allowed_branch VARCHAR(50) NOT NULL,
        type VARCHAR(50) DEFAULT 'Secondary',
        created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
      );
    `);
    console.log('✅ Auto-migration for employee_allowed_locations completed.');

    // Add columns to attendances table
    try {
      await connection.query(`ALTER TABLE attendances ADD COLUMN IF NOT EXISTS location VARCHAR(50)`);
      await connection.query(`ALTER TABLE attendances ADD COLUMN IF NOT EXISTS attendance_type VARCHAR(50) DEFAULT 'Normal'`);
      console.log('✅ Auto-migration for attendances (location, attendance_type columns) completed.');

      // Backfill: update location to permanent branch where location is NULL
      await connection.query(`
        UPDATE attendances a 
        SET location = p.branch
        FROM profiles p
        WHERE a.user_id = p.user_id AND a.location IS NULL
      `);
      console.log('✅ Backfilled location in attendances table.');
    } catch (colErr) {
      console.error('⚠️ Attendances column migration warning:', colErr.message);
    }

    // Add clock-out coordinate columns to attendances table
    try {
      await connection.query(`ALTER TABLE attendances ADD COLUMN IF NOT EXISTS clock_out_latitude DOUBLE PRECISION`);
      await connection.query(`ALTER TABLE attendances ADD COLUMN IF NOT EXISTS clock_out_longitude DOUBLE PRECISION`);
      await connection.query(`ALTER TABLE attendances ADD COLUMN IF NOT EXISTS clock_out_accuracy DOUBLE PRECISION`);
      await connection.query(`ALTER TABLE attendances ADD COLUMN IF NOT EXISTS clock_out_distance_meters INTEGER`);
      console.log('✅ Auto-migration for attendances clock-out coordinate columns completed.');
    } catch (coordErr) {
      console.error('⚠️ Clock-out coordinate column migration warning:', coordErr.message);
    }

    // Auto-migrate subsidiary-only attendance photo verification & retention tables/columns
    try {
      await attendanceVerificationService.ensureAttendanceVerificationSchema(pgPool);
      console.log('✅ Auto-migration for subsidiary attendance verification & audit logs completed.');
    } catch (verifErr) {
      console.error('⚠️ Attendance verification migration warning:', verifErr.message);
    }

    // Add assigned_by column to employee_work_assignment table
    try {
      await connection.query(`ALTER TABLE employee_work_assignment ADD COLUMN IF NOT EXISTS assigned_by VARCHAR(255)`);
      console.log('✅ Auto-migration for employee_work_assignment (assigned_by column) completed.');
    } catch (assignErr) {
      console.error('⚠️ employee_work_assignment column migration warning:', assignErr.message);
    }

    // Auto-migrate leave_discussions & leave_discussion_reads tables
    try {
      await connection.query(`ALTER TABLE profiles ADD COLUMN IF NOT EXISTS avatar_url TEXT;`);
      await connection.query(`
        CREATE TABLE IF NOT EXISTS leave_discussions (
          id SERIAL PRIMARY KEY,
          leave_request_id INTEGER NOT NULL REFERENCES leave_requests(leave_id) ON DELETE CASCADE,
          sender_id VARCHAR(100) NOT NULL,
          sender_role VARCHAR(100) NOT NULL,
          message_type VARCHAR(30) NOT NULL DEFAULT 'comment',
          message TEXT NOT NULL DEFAULT '',
          attachment_url TEXT,
          attachment_name VARCHAR(255),
          attachment_mime VARCHAR(150),
          attachment_size INTEGER,
          created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
          updated_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
        );
      `);
      await connection.query(`CREATE INDEX IF NOT EXISTS idx_leave_discussions_leave_created ON leave_discussions (leave_request_id, created_at ASC);`);
      await connection.query(`CREATE INDEX IF NOT EXISTS idx_leave_discussions_sender ON leave_discussions (sender_id);`);

      await connection.query(`
        CREATE TABLE IF NOT EXISTS leave_discussion_reads (
          leave_request_id INTEGER NOT NULL REFERENCES leave_requests(leave_id) ON DELETE CASCADE,
          user_id VARCHAR(100) NOT NULL,
          last_read_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
          PRIMARY KEY (leave_request_id, user_id)
        );
      `);

      // Idempotent system activity backfill for existing leave requests
      await connection.query(`
        INSERT INTO leave_discussions (leave_request_id, sender_id, sender_role, message_type, message, created_at, updated_at)
        SELECT lr.leave_id, 'system', 'system', 'system', 'Leave request submitted.', lr.created_at, lr.created_at
        FROM leave_requests lr
        WHERE NOT EXISTS (
          SELECT 1 FROM leave_discussions ld
          WHERE ld.leave_request_id = lr.leave_id
            AND ld.message_type = 'system'
            AND ld.message = 'Leave request submitted.'
        )
      `);
      console.log('✅ Auto-migration for leave_discussions & leave_discussion_reads completed.');
    } catch (discMigErr) {
      console.error('⚠️ leave_discussions migration warning:', discMigErr.message);
    }

    try {
      const [roleCountRows] = await connection.query("SELECT COUNT(*) as count FROM roles");
      if (parseInt(roleCountRows[0].count) === 0) {
        console.log("Inserting default roles into database...");
        const defaultRoles = [
          'employee', 'branch_officer', 'branch_leader', 'head_of_department', 
          'operation_manager', 'finance_manager', 'hr_admin', 'managing_director'
        ];
        for (const role of defaultRoles) {
          await connection.query("INSERT INTO roles (name, status) VALUES (?, 'Active')", [role]);
        }
        console.log("âœ… Default roles inserted.");
      }
    } catch (roleSeedErr) {
      console.error("âš ï¸ Failed to seed default roles:", roleSeedErr.message);
    }
    console.log('âœ… Auto-migration for roles completed.');

    // Load settings from db
    try {
       const [settingRows] = await connection.query('SELECT * FROM system_settings');
       for (const row of settingRows) {
          settingsCache[row.setting_key] = row.setting_value;
       }
       console.log('âœ… Settings loaded from DB:', settingsCache);
    } catch (e) {
       console.error('Error loading settings from DB', e);
    }


    // Auto migration: Clean up unused Telegram and reset token columns from profiles table
    try {
      await connection.query("ALTER TABLE profiles DROP COLUMN IF EXISTS telegram_chat_id");
      await connection.query("ALTER TABLE profiles DROP COLUMN IF EXISTS reset_token");
      await connection.query("ALTER TABLE profiles DROP COLUMN IF EXISTS reset_token_expires");
      await connection.query("ALTER TABLE profiles ADD COLUMN IF NOT EXISTS created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP");
      await connection.query("UPDATE profiles SET created_at = CURRENT_TIMESTAMP WHERE created_at IS NULL");
      await connection.query("ALTER TABLE leave_requests ADD COLUMN IF NOT EXISTS phone VARCHAR(50)");
      await connection.query("ALTER TABLE profiles ADD COLUMN IF NOT EXISTS phone VARCHAR(50)");
      await connection.query("ALTER TABLE leave_requests ADD COLUMN IF NOT EXISTS created_by VARCHAR(100)");
      await connection.query("ALTER TABLE leave_requests ADD COLUMN IF NOT EXISTS employee_id VARCHAR(100)");
      await connection.query("ALTER TABLE leave_requests ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ DEFAULT CURRENT_TIMESTAMP");
      await connection.query("ALTER TABLE leave_requests ADD COLUMN IF NOT EXISTS telegram_message_id BIGINT");
      await connection.query("ALTER TABLE leave_requests ADD COLUMN IF NOT EXISTS telegram_notified_status VARCHAR(120)");
      await connection.query("ALTER TABLE leave_requests ADD COLUMN IF NOT EXISTS telegram_status_message_id BIGINT");
      await connection.query("UPDATE leave_requests SET created_by = user_id WHERE created_by IS NULL");
      await connection.query("UPDATE leave_requests SET employee_id = user_id WHERE employee_id IS NULL");
      // Backfill historical records prior to status-sync tracking so boot reconciliation never spams old leaves
      await connection.query(
        "UPDATE leave_requests SET telegram_notified_status = status WHERE telegram_notified_status IS NULL AND created_at < '2026-12-06T08:00:00Z'"
      );
      console.log('🚀 Successfully migrated: Removed telegram_chat_id, reset_token, and ensured leave_requests created_by & employee_id columns.');
    } catch (migErr) {
      console.error('âš ï¸ Migration warning during cleanup of unused columns:', migErr.message);
    }

    // Auto sanitization of database user_role table and profiles status column (fixes trailing carriage returns/newlines/spaces for all roles)
    try {
      await connection.query("UPDATE user_role SET role = TRIM(BOTH FROM REGEXP_REPLACE(role, '[\\r\\n]+', '', 'g'))");
      await connection.query("UPDATE profiles SET status = TRIM(BOTH FROM REGEXP_REPLACE(status, '[\\r\\n]+', '', 'g'))");
      // Auto-demote inactive users from leader/HOD roles to prevent them from staying assigned
      const [empRoleLookup] = await connection.query("SELECT id, name FROM roles WHERE LOWER(TRIM(name)) = 'employee' LIMIT 1");
      const defaultEmpRole = empRoleLookup?.[0]?.name || 'Employee';
      const defaultEmpRoleId = empRoleLookup?.[0]?.id || null;
      await connection.query(
        "UPDATE user_role ur SET role = ?, role_id = COALESCE(?, ur.role_id) FROM profiles p WHERE ur.user_id = p.user_id AND p.status = 'Inactive' AND LOWER(REPLACE(ur.role, ' ', '_')) IN ('branch_leader', 'head_of_department')",
        [defaultEmpRole, defaultEmpRoleId]
      );
      console.log('ðŸš€ Successfully sanitized database and demoted inactive users from leader/HOD roles.');
    } catch (sanErr) {
      console.error('âš ï¸ Database sanitization/demotion warning:', sanErr.message);
    }

    // Auto fix: Re-align any pending leave requests stuck on an Employee role or mismatched HOD (no department)
    try {
      const [brokenPendingRows] = await connection.query(`
        SELECT lr.leave_id, lr.user_id, lr.status, p.branch, p.department,
               COALESCE(
                 (SELECT cur.company_id FROM company_user_roles cur WHERE cur.user_id = lr.user_id AND cur.status = 'active' ORDER BY cur.company_id DESC LIMIT 1),
                 b.company_id,
                 CASE WHEN UPPER(p.branch) LIKE 'RV%' THEN 3 WHEN UPPER(p.branch) = 'RAYRENT' THEN 2 ELSE 1 END
               )::int AS company_id,
               (SELECT COUNT(*)::int FROM leave_approvals la WHERE la.leave_id = lr.leave_id AND la.status = 'Approved') AS approved_count
        FROM leave_requests lr
        JOIN profiles p ON p.user_id = lr.user_id
        LEFT JOIN LATERAL (
          SELECT b1.company_id
          FROM branches b1
          WHERE UPPER(b1.code) = UPPER(p.branch)
          ORDER BY CASE WHEN b1.company_id = 1 THEN 0 ELSE 1 END, b1.id ASC
          LIMIT 1
        ) b ON TRUE
        WHERE lr.status LIKE 'Pending %'
      `);

      if (brokenPendingRows && brokenPendingRows.length > 0) {
        const cIds = brokenPendingRows.map((r) => r.company_id || 1);
        const wfCtx = await loadLeaveWorkflowContext(cIds);
        const staffByUid = new Map(
          (wfCtx.activeStaff || []).map((s) => [String(s.user_id || '').toLowerCase(), s])
        );

        for (const reqRow of brokenPendingRows) {
          const pendingPart = String(reqRow.status || '').replace(/^Pending\s+/i, '').trim();
          const pendingCat = classifyRoleCategory(pendingPart, null, null, null);
          const hasDept = Boolean(normalizeDeptValue(reqRow.department));
          const isBrokenEmployeeStage = pendingCat === 'employee';
          const isNoDeptHodStage =
            Number(reqRow.company_id || 1) !== 1 &&
            !hasDept &&
            (pendingCat === 'head_of_department' || pendingPart.toUpperCase() === 'HOD');

          if (isBrokenEmployeeStage || isNoDeptHodStage) {
            const staffInfo = staffByUid.get(String(reqRow.user_id || '').toLowerCase()) || {};
            const resolved = buildCompanyWorkflowResolution(wfCtx, reqRow.company_id || 1, {
              user_id: reqRow.user_id,
              branch: reqRow.branch,
              department: reqRow.department,
              role: staffInfo.role,
              role_name: staffInfo.role_name,
              copied_from_role_name: staffInfo.copied_from_role_name,
              role_type: staffInfo.role_type,
              scope_type: staffInfo.scope_type,
            });
            const steps = resolved.effectiveSteps || [];
            const idx = Math.min(reqRow.approved_count || 0, Math.max(steps.length - 1, 0));
            const targetStep = steps[idx];
            if (targetStep && targetStep.role_name) {
              const targetStatus = `Pending ${targetStep.role_name}`;
              if (targetStatus !== reqRow.status) {
                await connection.query(
                  'UPDATE leave_requests SET status = ? WHERE leave_id = ?',
                  [targetStatus, reqRow.leave_id]
                );
              }
            }
          }
        }
      }
      console.log('Successfully verified and aligned pending leave request workflows.');
    } catch (rayrentFixErr) {
      console.warn('Leave request workflow alignment note:', rayrentFixErr.message);
    }

    // Align legacy Rayhar Vacation leave requests from hardcoded Pending MD/HOD/Travel Consultant to dynamic workflow (Pending Administrative Assistant)
    try {
      await pgPool.query(`
        UPDATE leave_requests lr
        SET status = 'Pending Administrative Assistant'
        FROM profiles p
        WHERE lr.user_id = p.user_id
          AND (
            UPPER(p.branch) LIKE 'RV%' 
            OR EXISTS (
              SELECT 1 FROM company_user_roles cur 
              WHERE cur.user_id = p.user_id AND cur.company_id = 3 AND cur.status = 'active'
            )
          )
          AND lr.status IN ('Pending MD', 'Pending Managing Director', 'Pending HOD', 'Pending Travel Consultant', 'Pending Travel Consultant Approval')
      `);
      console.log('Successfully aligned Rayhar Vacation leave requests to Pending Administrative Assistant.');
    } catch (rvFixErr) {
      console.warn('Rayhar Vacation leave request alignment note:', rvFixErr.message);
    }

    // Auto-update branch locations to be geographically accurate (Kemaman, Terengganu, Selangor, Johor, Perak, etc.) instead of generic "RAYHAR BRANCH"
    try {
      const correctBranches = [
        { code: "HQ", location: "Kemaman,Terengganu" },
        { code: "KMM", location: "Kemaman,Terengganu" },
        { code: "CNH", location: "Kemaman,Terengganu" },
        { code: "KBG", location: "Hulu Terengganu,Terengganu" },
        { code: "TGG", location: "Kuala Terengganu,Terengganu" },
        { code: "DGN", location: "Dungun,Terengganu" },
        { code: "JTH", location: "Besut,Terengganu" },
        { code: "KBR", location: "Kota Bharu,Kelantan" },
        { code: "RMP", location: "Rompin,Pahang" },
        { code: "MZM", location: "Muadzam Shah,Pahang" },
        { code: "SHA", location: "Shah Alam,Selangor" },
        { code: "BBB", location: "Bandar Baru Bangi,Selangor" },
        { code: "KUL", location: "Kuala Lumpur,Wilayah Persekutuan" },
        { code: "IPH", location: "Ipoh,Perak" },
        { code: "MJG", location: "Manjung,Perak" },
        { code: "KKS", location: "Kuala Kangsar,Perak" },
        { code: "MLK", location: "Melaka,Melaka" },
        { code: "AOR", location: "Alor Setar,Kedah" },
        { code: "BTM", location: "Bertam,Pulau Pinang" },
        { code: "SNS", location: "Seremban,Negeri Sembilan" },
        { code: "BTP", location: "Batu Pahat,Johor" },
        { code: "JB", location: "Johor Bharu,Johor" },
        { code: "TWU", location: "Tawau,Sabah" }
      ];
      for (const b of correctBranches) {
        await connection.query("UPDATE branches SET location = ? WHERE code = ? AND (location IS NULL OR location = 'RAYHAR BRANCH' OR location = '')", [b.location, b.code]);
      }
      console.log('ðŸš€ Successfully updated correct geographical locations for all Rayhar branches in the database.');
    } catch (branchLocErr) {
      console.error('âš ï¸ Database branch location update warning:', branchLocErr.message);
    }

    connection.release();
  } catch (error) {
    console.error('âŒ Error connecting to PostgreSQL:', error.message);
  }
})();


// ===============================
// REAL-TIME PRESENCE FEED (SSE)
// ===============================
let sseClients = [];
let liveStatsClients = [];
let employeeLocationsClients = [];

let _userActivityTableReady = false;
async function ensureUserActivityTable() {
  if (_userActivityTableReady) return;
  try {
    await pool.query(`
      CREATE TABLE IF NOT EXISTS user_activity (
        user_id TEXT PRIMARY KEY,
        last_active_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
        is_signed_out BOOLEAN NOT NULL DEFAULT FALSE,
        updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
      )
    `);
    await pool.query(`
      CREATE INDEX IF NOT EXISTS idx_user_activity_last_active_at
      ON user_activity (last_active_at DESC)
    `);
    _userActivityTableReady = true;
  } catch (e) {
    console.error('ensureUserActivityTable error:', e.message || e);
  }
}

async function getEmployeeLocations(branch, department, role, companyId = null) {
  try {
    await ensureUserActivityTable();
    let params = [];
    let filter = getCompanyUserSqlFilterById(companyId, "p.user_id");

    const normRole = (role || "").toLowerCase().replace(/\s+/g, '_');
    if (normRole === 'branch_leader' || normRole === 'assure_leader') {
      const safeBranch = (branch && branch !== "All") ? branch : "INVALID_BYPASS";
      filter += " AND LOWER(p.branch) = LOWER(?)";
      params.push(safeBranch);
    } else if (normRole === 'head_of_department' || normRole === 'hod') {
      const safeDept = (department && department !== "All") ? department : "INVALID_BYPASS";
      filter += " AND LOWER(p.department) = LOWER(?)";
      params.push(safeDept);
    } else if (['hr_admin', 'hr', 'admin', 'managing_director', 'md', 'operation_manager', 'finance_manager'].includes(normRole)) {
      if (branch && branch !== "All") {
        filter += " AND LOWER(p.branch) = LOWER(?)";
        params.push(branch);
      }
      if (department && department !== "All") {
        filter += " AND LOWER(p.department) = LOWER(?)";
        params.push(department);
      }
    } else if (branch && branch !== "All") {
      filter += " AND LOWER(p.branch) = LOWER(?)";
      params.push(branch);
    }
    const sql = `
      SELECT p.user_id, p.full_name, p.branch, p.department,
             a.clock_in,
             a.clock_out,
             COALESCE(el.recorded_at, a.clock_in) AS last_updated,
             COALESCE(el.latitude, a.clock_in_latitude) AS latitude,
             COALESCE(el.longitude, a.clock_in_longitude) AS longitude,
             COALESCE(el.accuracy, a.clock_in_accuracy) AS accuracy,
             a.distance_meters AS distance,
             CASE WHEN oa.user_id IS NOT NULL THEN 1 ELSE 0 END AS is_outstation,
             ua.last_active_at,
             COALESCE(ua.is_signed_out, FALSE) AS is_signed_out
      FROM profiles p
      INNER JOIN (
        SELECT a1.*
        FROM attendances a1
        JOIN (
          SELECT user_id, MAX(clock_in) AS max_in
          FROM attendances
          WHERE (clock_in AT TIME ZONE 'Asia/Kuala_Lumpur')::date = (CURRENT_TIMESTAMP AT TIME ZONE 'Asia/Kuala_Lumpur')::date
          GROUP BY user_id
        ) m ON a1.user_id = m.user_id AND a1.clock_in = m.max_in
      ) a ON a.user_id = p.user_id
      LEFT JOIN (
        SELECT COALESCE(el1.user_id, el1.employee_id) as user_id, el1.latitude, el1.longitude, el1.accuracy, el1.recorded_at
        FROM employee_location_logs el1
        JOIN (
          SELECT COALESCE(user_id, employee_id) as uid, MAX(id) as max_id 
          FROM employee_location_logs 
          WHERE (recorded_at AT TIME ZONE 'Asia/Kuala_Lumpur')::date = (CURRENT_TIMESTAMP AT TIME ZONE 'Asia/Kuala_Lumpur')::date
          GROUP BY COALESCE(user_id, employee_id)
        ) el2 ON el1.id = el2.max_id
      ) el ON el.user_id = p.user_id
      LEFT JOIN outstation_assignments oa ON oa.user_id = p.user_id 
           AND oa.status != 'Cancelled' 
           AND CURRENT_DATE BETWEEN (oa.start_date AT TIME ZONE 'Asia/Kuala_Lumpur')::date AND (oa.end_date AT TIME ZONE 'Asia/Kuala_Lumpur')::date
      LEFT JOIN user_activity ua ON ua.user_id = p.user_id
      WHERE p.status = 'Active' AND a.clock_in IS NOT NULL ${filter}
      ORDER BY 
        CASE WHEN COALESCE(el.latitude, a.clock_in_latitude) IS NOT NULL THEN 0 ELSE 1 END,
        p.full_name ASC
    `;
    const [rows] = await pool.query(sql, params);
    return rows || [];
  } catch (e) {
    console.error('getEmployeeLocations error', e.message || e);
    return [];
  }
}


async function getEffectiveBranch(userId, dateStr) {
  try {
    const [assignments] = await pool.query(
      `SELECT location, id, working_schedule_override FROM employee_work_assignment 
       WHERE user_id = ? 
         AND status = 'Active' 
         AND ?::date BETWEEN (start_date AT TIME ZONE 'Asia/Kuala_Lumpur')::date AND COALESCE((end_date AT TIME ZONE 'Asia/Kuala_Lumpur')::date, '2099-12-31'::date)
       ORDER BY created_at DESC LIMIT 1`,
      [userId, dateStr]
    );

    if (assignments.length > 0) {
      return {
        branch: assignments[0].location,
        type: "Temporary Assignment",
        assignment_id: assignments[0].id,
        working_schedule_override: assignments[0].working_schedule_override
      };
    }
    
    // Fetch permanent branch
    const [empRows] = await pool.query("SELECT branch FROM profiles WHERE user_id = ?", [userId]);
    const permBranch = empRows.length > 0 ? empRows[0].branch : 'HQ';
    
    return {
      branch: permBranch,
      type: "Permanent Branch",
      assignment_id: null,
      working_schedule_override: false
    };
  } catch (err) {
    console.error("Error in getEffectiveBranch:", err);
    return { branch: 'HQ', type: "Permanent Branch", assignment_id: null, working_schedule_override: false };
  }
}

async function getLiveAttendanceStats(queryDate, role, branch, department, companyId = null, scopeType = null) {
  const dateStr = safeString(queryDate) || new Date().toISOString().split('T')[0];
  try {
    const lateTimeStr = getLateThresholdTime(companyId, dateStr);

    const normRole = safeLower(role).replace(/ /g, "_");
    const normScope = safeLower(scopeType);
    const cleanBranch = safeString(branch);
    const cleanDept = safeString(department);
    const companyFilter = getCompanyUserSqlFilterById(companyId, "p.user_id");
    let filterP = companyFilter;
    let paramsTotal = [];
    if (normScope.includes('department') || normRole === 'head_of_department' || normRole === 'hod') {
      const safeDept = (cleanDept && cleanDept !== "All" && cleanDept !== "all") ? cleanDept : "INVALID_BYPASS";
      filterP = `${companyFilter} AND ${getNormalizedDeptSql("p.department")}`;
      paramsTotal.push(safeDept, safeDept);
    } else if (normScope.includes('branch') || normRole === 'branch_leader' || normRole === 'assure_leader') {
      const safeBranch = (cleanBranch && cleanBranch !== "All" && cleanBranch !== "all") ? cleanBranch : "INVALID_BYPASS";
      filterP = `${companyFilter} AND LOWER(p.branch) = LOWER(?)`;
      paramsTotal.push(safeBranch);
    } else if (['hr_admin', 'hr', 'admin', 'managing_director', 'md', 'operation_manager', 'finance_manager'].includes(normRole) || normScope.includes('company') || normScope.includes('parent')) {
      filterP = companyFilter;
      paramsTotal = [];
    }

    // Total active employees (excluding attendance-exempt approver-only staff)
    const [allProfiles] = await pool.query(
      `SELECT user_id, full_name, branch, department, role FROM profiles p WHERE status = 'Active' AND (created_at IS NULL OR (created_at AT TIME ZONE 'Asia/Kuala_Lumpur')::date <= ?::date) ${getAttendanceTrackedProfileSql("p")} ${filterP}`,
      [dateStr, ...paramsTotal]
    );
    const total = allProfiles.length;

    // Company leaves active today
    const [companyLeaveRows] = await pool.query(
      `SELECT * FROM company_leave_calendar WHERE status = 'Active' AND ?::date BETWEEN DATE(start_date) AND DATE(end_date)`,
      [dateStr]
    );

    // On leave today
    const leaveParams = [dateStr, ...paramsTotal];
    const [leaveRows] = await pool.query(
      `SELECT DISTINCT lr.user_id, lr.leave_type, lr.reason, lr.cuti_ganti_tarikh, lr.start_date, lr.end_date, p.full_name, p.branch, p.department
       FROM leave_requests lr
       JOIN profiles p ON p.user_id = lr.user_id
       WHERE lr.status = 'Approved' AND ? BETWEEN lr.start_date AND lr.end_date
       AND p.status = 'Active' ${filterP}`,
      leaveParams
    );

    const activeLeaveRows = leaveRows.filter(r => isEmployeeOnLeaveOnDate(r, dateStr));
    const onLeaveIds = new Set(activeLeaveRows.map(r => r.user_id));

    // Outstation today
    const outstationParams = [dateStr, ...paramsTotal];
    const [outstationRows] = await pool.query(
      `SELECT DISTINCT o.user_id, o.destination
       FROM outstation_assignments o
       JOIN profiles p ON p.user_id = o.user_id
       WHERE o.status != 'Cancelled' AND ? BETWEEN o.start_date AND o.end_date
       AND p.status = 'Active' ${filterP}`,
      outstationParams
    );
    const outstationMap = new Map();
    for (const r of outstationRows) {
        outstationMap.set(r.user_id, r.destination);
    }

    // All clock-ins today (include verification status so Rejected/Expired/Pending punches never inflate Present/Late counts)
    const clockParams = [dateStr, ...paramsTotal];
    const [clockRows] = await pool.query(
      `SELECT a.user_id, p.full_name, p.branch, p.department, p.role, a.clock_in, a.clock_out,
              a.verification_status, a.clock_in_verification_status, a.clock_out_verification_status
       FROM attendances a
       JOIN profiles p ON p.user_id = a.user_id
       WHERE DATE(a.clock_in) = ?
       AND p.status = 'Active' ${filterP}
       ORDER BY a.clock_in ASC`,
      clockParams
    );

    // Deduplicate by user_id: separate confirmed attendance from Pending Verification and Rejected/Expired
    const clockMap = {};
    const pendingVerifIds = new Set();
    const rejectedOrExpiredIds = new Set();
    for (const row of clockRows) {
      const verifSummary = attendanceVerificationService.resolveVerificationSummary(row, 'Present');
      const vStatus = verifSummary.verificationStatus;
      if (vStatus === 'Rejected' || vStatus === 'Expired') {
        rejectedOrExpiredIds.add(row.user_id);
        continue;
      }
      if (vStatus === 'Pending Verification') {
        pendingVerifIds.add(row.user_id);
        continue;
      }
      if (!clockMap[row.user_id]) {
        clockMap[row.user_id] = { ...row };
      } else if (row.clock_out) {
        // Keep latest clock_out if available
        clockMap[row.user_id].clock_out = row.clock_out;
      }
    }


    const branchZoneMap = await getBranchZoneMap(companyId);
    const dateObj = new Date(dateStr);
    const todayStrKLLive = new Date(Date.now() + 8 * 60 * 60 * 1000).toISOString().split('T')[0];
    const isFutureDate = dateStr > todayStrKLLive;

    // Temp Assignment Mapping for today
    const [activeAssignments] = await pool.query(
      `SELECT user_id, location, working_schedule_override FROM employee_work_assignment 
       WHERE status = 'Active' 
         AND ?::date BETWEEN (start_date AT TIME ZONE 'Asia/Kuala_Lumpur')::date AND COALESCE((end_date AT TIME ZONE 'Asia/Kuala_Lumpur')::date, '2099-12-31'::date)`,
      [dateStr]
    );
    const tempAssignMap = new Map();
    activeAssignments.forEach(a => tempAssignMap.set(a.user_id, a));

    const presentList = [];
    const lateList = [];
    const leaveList = [];
    const companyLeaveList = [];
    const absentList = [];
    const outstationList = [];
    const weekendList = [];

    for (const p of allProfiles) {
      const uid = p.user_id;

      // 1. Check Company Leave first (Highest priority)
      const matchingLeave = companyLeaveRows.find(cl => {
        if (cl.applies_to === 'all') return true;
        if (cl.applies_to === 'branch' && cl.branch_id) {
          return safeArraySplit(cl.branch_id).includes(p.branch);
        }
        if (cl.applies_to === 'department' && cl.department_id) {
          const depts = safeArraySplit(cl.department_id);
          const normEmpDept = safeLower(p.department).replace(/\bdepartment\b/g, '').trim();
          return depts.some(d => {
            const normClDept = d.toLowerCase().replace(/\bdepartment\b/g, '').trim();
            return normEmpDept === normClDept || p.department === d;
          });
        }
        return false;
      });

      if (matchingLeave) {
        companyLeaveList.push({
          user_id: uid,
          full_name: p.full_name,
          branch: p.branch || 'HQ',
          department: p.department || '—',
          clock_in: null,
          clock_out: null,
          status: 'companyLeave',
          leave_name: matchingLeave.leave_name
        });
      }
      // 2. Outstation
      else if (outstationMap.has(uid)) {
        const outstationDest = outstationMap.get(uid);
        let timeInFmt = null;
        let timeOutFmt = null;
        if (clockMap[uid]) {
           const row = clockMap[uid];
           const klTime = new Date(new Date(row.clock_in).getTime() + 8 * 60 * 60 * 1000);
           timeInFmt = klTime.toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit', hour12: true });
           timeOutFmt = row.clock_out ? new Date(new Date(row.clock_out).getTime() + 8 * 60 * 60 * 1000).toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit', hour12: true }) : null;
        }
        outstationList.push({ 
           user_id: uid, 
           full_name: p.full_name, 
           branch: p.branch || 'HQ', 
           department: p.department || '—', 
           clock_in: timeInFmt, 
           clock_out: timeOutFmt, 
           status: 'outstation',
           is_outstation: true, 
           outstation_destination: outstationDest 
        });
      }
      // 3. On Approved Personal Leave
      else if (onLeaveIds.has(uid)) {
        leaveList.push({ user_id: uid, full_name: p.full_name, branch: p.branch || 'HQ', department: p.department || '—', clock_in: null, clock_out: null, status: 'onLeave' });
      }
      // 4. Confirmed Clocked In
      else if (clockMap[uid]) {
        const row = clockMap[uid];
        const empCompanyId = p.company_id || getEmployeeCompanyId(uid) || companyId;
        const { isLate, lateMinutes } = isAttendanceLate(row.clock_in, empCompanyId, dateStr);
        const klTime = new Date(new Date(row.clock_in).getTime() + 8 * 60 * 60 * 1000);
        const timeInFmt = klTime.toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit', hour12: true });
        const timeOutFmt = row.clock_out
          ? new Date(new Date(row.clock_out).getTime() + 8 * 60 * 60 * 1000).toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit', hour12: true })
          : null;

        const emp = { user_id: uid, full_name: p.full_name, branch: p.branch || 'HQ', department: p.department || '—', role: p.role || '', clock_in: timeInFmt, clock_out: timeOutFmt, is_outstation: false };
        if (isLate) lateList.push({ ...emp, status: 'late', late_minutes: lateMinutes });
        else presentList.push({ ...emp, status: 'present', late_minutes: 0 });
      }
      // 4b. Pending Verification (awaiting photo review — not confirmed present and not absent)
      else if (pendingVerifIds.has(uid)) {
        // Intentionally neither present nor absent until HR approves/rejects
      }
      // 4c. Rejected or Expired attendance (explicitly Absent even on a weekend/rest day)
      else if (rejectedOrExpiredIds.has(uid)) {
        absentList.push({ user_id: uid, full_name: p.full_name, branch: p.branch || 'HQ', department: p.department || '—', clock_in: null, clock_out: null, status: 'absent' });
      }
      // 5. Future date -> do not mark as Weekend or Absent
      else if (isFutureDate) {
        // Upcoming date: no weekend or absent status
      }
      // 6. Weekend (zone-aware rest day)
      else if (checkIsWeekend(branchZoneMap.get(p.branch) || 'ZONE_B', dateObj)) {
        weekendList.push({ user_id: uid, full_name: p.full_name, branch: p.branch || 'HQ', department: p.department || '—', clock_in: null, clock_out: null, status: 'weekend' });
      }
      // 7. Absent
      else {
        absentList.push({ user_id: uid, full_name: p.full_name, branch: p.branch || 'HQ', department: p.department || '—', clock_in: null, clock_out: null, status: 'absent' });
      }
    }

    const hasCompanyLeave = companyLeaveList.length > 0;
    const expectedWorking = Math.max(0, total
      - weekendList.length
      - companyLeaveList.length
      - leaveList.length
      - outstationList.length
    );

    return {
      type: 'presence_update',
      timestamp: new Date().toISOString(),
      stats: {
        present: presentList.length + lateList.length,
        late: lateList.length,
        absent: absentList.length,
        onLeave: leaveList.length,
        companyLeave: companyLeaveList.length,
        outstation: outstationList.length,
        weekend: weekendList.length,
        total,
        expectedWorking,
        hasCompanyLeave,
        isFuture: isFutureDate
      },
      employees: [
        ...presentList,
        ...lateList,
        ...leaveList,
        ...companyLeaveList,
        ...outstationList,
        ...weekendList,
        ...absentList
      ]
    };
  } catch (err) {
    console.error('getLiveAttendanceStats error:', err);
    return { type: 'presence_update', timestamp: new Date().toISOString(), stats: { present: 0, late: 0, absent: 0, onLeave: 0, outstation: 0, weekend: 0, total: 0, expectedWorking: 0, hasCompanyLeave: false }, employees: [] };
  }
}

function broadcastPresenceUpdate(payload = { type: 'refresh' }) {
  global.broadcastPresenceUpdate = broadcastPresenceUpdate;
  console.log(`📡 Broadcasting presence update to ${sseClients.length} clients...`);
  sseClients.forEach((client) => {
    client.write(`data: ${JSON.stringify(payload)}\n\n`);
  });
  // Also forward the original payload to employee-locations stream clients (so they receive events)
  if (employeeLocationsClients.length > 0) {
    employeeLocationsClients.forEach((c) => {
      try { (c.res || c).write(`data: ${JSON.stringify(payload)}\n\n`); } catch (e) { /* ignore */ }
    });
  }
  // Also push full employee locations to any registered clients
  if (employeeLocationsClients.length > 0) {
    (async () => {
      try {
        for (const c of employeeLocationsClients) {
          const clientRes = c.res || c;
          const rows = await getEmployeeLocations(c.branch, c.department, c.role, c.companyId);
          const p = { type: 'employee-locations', timestamp: new Date().toISOString(), locations: rows };
          try { clientRes.write(`data: ${JSON.stringify(p)}\n\n`); } catch (e) { /* ignore */ }
        }
      } catch (e) {
        console.error('Error broadcasting employee locations:', e.message || e);
      }
    })();
  }
  // Refresh live stats clients
  if (liveStatsClients.length > 0) {
    const today = new Date().toISOString().split('T')[0];
    liveStatsClients.forEach(c => {
      getLiveAttendanceStats(today, c.role, c.branch, c.department, c.companyId, c.scopeType).then(data => {
        c.res.write(`data: ${JSON.stringify(data)}\n\n`);
      }).catch(console.error);
    });
  }
  // Also notify workforce calendar clients (they will re-fetch themselves)
  if (typeof broadcastWorkforceCalendarUpdate === 'function') {
    try { broadcastWorkforceCalendarUpdate(payload); } catch (e) { /* defined later */ }
  }
}

// ===============================
// ROUTES
// ===============================

app.get("/api/presence/stream", (req, res) => {
  res.setHeader("Content-Type", "text/event-stream");
  res.setHeader("Cache-Control", "no-cache");
  res.setHeader("Connection", "keep-alive");
  res.flushHeaders();

  sseClients.push(res);
  console.log(`ðŸ”Œ SSE Client connected. Total: ${sseClients.length}`);

  req.on("close", () => {
    sseClients = sseClients.filter((c) => c !== res);
    console.log(`ðŸ”Œ SSE Client disconnected. Total: ${sseClients.length}`);
  });
});

// SSE stream that pushes full employee location payloads (avoids refetching)
app.get('/api/employee-locations/stream', async (req, res) => {
  res.setHeader('Content-Type', 'text/event-stream');
  res.setHeader('Cache-Control', 'no-cache');
  res.setHeader('Connection', 'keep-alive');
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.flushHeaders();

  // Send initial heartbeat
  res.write(': connected\n\n');

  // Send initial payload
  const streamBranch = safeString(req.query.branch) || undefined;
  const streamDept = safeString(req.query.department) || undefined;
  const streamRole = safeString(req.query.role) || undefined;
  const streamCompanyId = req.companyId || req.query.company_id || req.query.companyId;
  try {
    const rows = await getEmployeeLocations(streamBranch, streamDept, streamRole, streamCompanyId);
    res.write(`data: ${JSON.stringify({ type: 'employee-locations', timestamp: new Date().toISOString(), locations: rows })}\n\n`);
  } catch (e) {
    console.error('employee-locations stream initial send error', e);
  }

  const client = { res, branch: streamBranch, department: streamDept, role: streamRole, companyId: streamCompanyId };
  employeeLocationsClients.push(client);
  console.log(`📡 Employee-locations SSE client connected. Total: ${employeeLocationsClients.length}`);

  // Periodic snapshot every 30s to keep client in sync
  const interval = setInterval(async () => {
    try {
      const rows = await getEmployeeLocations(streamBranch, streamDept, streamRole, streamCompanyId);
      res.write(`data: ${JSON.stringify({ type: 'employee-locations', timestamp: new Date().toISOString(), locations: rows })}\n\n`);
    } catch (e) {
      console.error('employee-locations periodic error', e);
    }
  }, 30000);

  req.on('close', () => {
    clearInterval(interval);
    employeeLocationsClients = employeeLocationsClients.filter(c => c.res !== res && c !== res);
    console.log(`📡 Employee-locations SSE client disconnected. Total: ${employeeLocationsClients.length}`);
  });
});


// LIVE STATS SSE â€” streams enriched presence data (present/late/absent/on-leave counts + employee list)
app.get("/api/presence/live-stats", async (req, res) => {
  res.setHeader("Content-Type", "text/event-stream");
  res.setHeader("Cache-Control", "no-cache");
  res.setHeader("Connection", "keep-alive");
  res.setHeader("Access-Control-Allow-Origin", "*");
  res.flushHeaders();

  // Send heartbeat comment to keep connection alive
  res.write(": connected\n\n");

  const queryDate = safeString(req.query.date) || new Date().toISOString().split('T')[0];
  const role = safeString(req.query.role);
  const branch = safeString(req.query.branch);
  const department = safeString(req.query.department);
  const scopeType = safeString(req.query.scope_type || req.query.scopeType);
  const companyId = req.companyId || req.query.company_id || req.query.companyId;

  // Send initial snapshot immediately
  try {
    const snapshot = await getLiveAttendanceStats(queryDate, role, branch, department, companyId, scopeType);
    res.write(`data: ${JSON.stringify(snapshot)}\n\n`);
  } catch (e) {
    console.error("live-stats initial send error:", e);
  }

  // Refresh every 30 seconds
  const interval = setInterval(async () => {
    try {
      const data = await getLiveAttendanceStats(queryDate, role, branch, department, companyId, scopeType);
      res.write(`data: ${JSON.stringify(data)}\n\n`);
    } catch (e) {
      console.error("live-stats interval error:", e);
    }
  }, 30000);

  const clientEntry = { res, role, branch, department, companyId, scopeType };
  liveStatsClients.push(clientEntry);
  console.log(`ðŸ“Š Live-stats SSE client connected. Total: ${liveStatsClients.length}`);

  req.on("close", () => {
    clearInterval(interval);
    liveStatsClients = liveStatsClients.filter(c => c !== clientEntry);
    console.log(`ðŸ“Š Live-stats SSE client disconnected. Total: ${liveStatsClients.length}`);
  });
});

// ============================================================
// DYNAMIC METRICS HELPER (Monthly Comparison, HR Alerts, Outstation Analytics)
// ============================================================
function computeOutstationEventMetrics(rows, monthStart, monthEnd) {
  const todayKL = new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kuala_Lumpur' });
  const fmtDate = (d) => {
    if (!d) return '';
    if (d instanceof Date) return d.toLocaleDateString('en-CA', { timeZone: 'Asia/Kuala_Lumpur' });
    return String(d).slice(0, 10);
  };
  const groups = {};
  for (const a of (rows || [])) {
    const rawName = (a.project && a.project.trim() !== '-' && a.project.trim() !== '')
      ? a.project.trim()
      : (a.meeting_title && a.meeting_title.trim() !== '-' && a.meeting_title.trim() !== '')
      ? a.meeting_title.trim()
      : (a.purpose && a.purpose.trim() !== '-' && a.purpose.trim() !== '')
      ? a.purpose.trim()
      : (a.destination ? `Trip to ${a.destination}` : 'General Event');
    const dest = (a.destination || '').trim();
    const sDate = fmtDate(a.start_date);
    const eDate = fmtDate(a.end_date) || sDate;
    const key = `${rawName}:::${dest}:::${sDate}:::${eDate}`;
    if (!groups[key]) {
      groups[key] = { eventName: rawName, destination: dest, startDate: sDate, endDate: eDate, status: 'Upcoming', assignments: [] };
    }
    groups[key].assignments.push(a);
  }

  const allEvents = Object.values(groups).map(g => {
    const s = g.startDate || todayKL;
    const e = g.endDate || todayKL;
    const allCancelled = g.assignments.length > 0 && g.assignments.every(a => a.status === 'Cancelled');
    let status = 'Upcoming';
    if (allCancelled) status = 'Cancelled';
    else if (todayKL > e) status = 'Completed';
    else if (todayKL >= s && todayKL <= e) status = 'Active';
    else status = 'Upcoming';
    return { ...g, status };
  });

  const monthEvents = allEvents.filter(ev => {
    const s = ev.startDate;
    const e = ev.endDate || ev.startDate;
    return (s >= monthStart && s <= monthEnd) || (e >= monthStart && e <= monthEnd) || (s <= monthStart && e >= monthEnd);
  });

  let completed = 0;
  let upcoming = 0;
  let cancelled = 0;
  const routeCounts = {};

  for (const ev of monthEvents) {
    if (ev.status === 'Completed') completed++;
    else if (ev.status === 'Upcoming' || ev.status === 'Active') upcoming++;
    else if (ev.status === 'Cancelled') cancelled++;
    if (ev.status !== 'Cancelled' && ev.destination) {
      routeCounts[ev.destination] = (routeCounts[ev.destination] || 0) + 1;
    }
  }

  const popularRoutes = Object.entries(routeCounts)
    .map(([route, trips]) => ({ route: `KL → ${route}`, trips }))
    .sort((a, b) => b.trips - a.trips)
    .slice(0, 3);

  const upcomingEvents = allEvents
    .filter(ev => ev.status === 'Upcoming')
    .sort((a, b) => a.startDate.localeCompare(b.startDate))
    .map(ev => ev.eventName);

  return { completed, upcoming, cancelled, popularRoutes, upcomingEvents };
}

async function computeDynamicWorkforceMetrics(dateStr, role, branch, department, companyId = null, scopeType = null) {
  const companyFilter = getCompanyUserSqlFilterById(companyId, "p.user_id");
  let profileFilter = companyFilter;
  let pFilterParams = [];
  const normRole = safeLower(role).replace(/ /g, "_");
  const normScope = safeLower(scopeType);
  const cleanBranch = safeString(branch);
  const cleanDept = safeString(department);

  if (normScope.includes('department') || (!normScope && (normRole === 'head_of_department' || normRole === 'hod'))) {
    const safeDept = (cleanDept && cleanDept !== "All" && cleanDept !== "all") ? cleanDept : "INVALID_BYPASS";
    profileFilter = `${companyFilter} AND ${getNormalizedDeptSql("p.department")}`;
    pFilterParams.push(safeDept, safeDept);
  } else if (normScope.includes('branch') || (!normScope && normRole === 'branch_leader')) {
    const safeBranch = (cleanBranch && cleanBranch !== "All" && cleanBranch !== "all") ? cleanBranch : "INVALID_BYPASS";
    profileFilter = `${companyFilter} AND LOWER(p.branch) = LOWER(?)`;
    pFilterParams.push(safeBranch);
  }

  let targetDateObj = (dateStr && dateStr !== "undefined" && dateStr !== "null") ? new Date(dateStr) : new Date();
  if (isNaN(targetDateObj.getTime())) {
    targetDateObj = new Date();
  }
  
  const targetMonth = targetDateObj.getMonth() + 1;
  const targetYear = targetDateObj.getFullYear();
  
  const daysInCurMonth = new Date(targetYear, targetMonth, 0).getDate();
  const curStart = `${targetYear}-${String(targetMonth).padStart(2, '0')}-01`;
  const curEnd = `${targetYear}-${String(targetMonth).padStart(2, '0')}-${String(daysInCurMonth).padStart(2, '0')}`;
  const curWorkingDays = daysInCurMonth;

  const pMonth = targetMonth === 1 ? 12 : targetMonth - 1;
  const pYear = targetMonth === 1 ? targetYear - 1 : targetYear;
  const daysInPrevMonth = new Date(pYear, pMonth, 0).getDate();
  const prevStart = `${pYear}-${String(pMonth).padStart(2, '0')}-01`;
  const prevEnd = `${pYear}-${String(pMonth).padStart(2, '0')}-${String(daysInPrevMonth).padStart(2, '0')}`;
  const prevWorkingDays = daysInPrevMonth;

  const [empRowsCur] = await pool.query(`SELECT COUNT(*) as total FROM profiles p WHERE p.status = 'Active' AND (p.created_at IS NULL OR (p.created_at AT TIME ZONE 'Asia/Kuala_Lumpur')::date <= ?::date) ${profileFilter}`, [curEnd, ...pFilterParams]);
  const totalEmployeesCur = parseInt(empRowsCur[0].total || 0);

  const [empRowsPrev] = await pool.query(`SELECT COUNT(*) as total FROM profiles p WHERE p.status = 'Active' AND (p.created_at IS NULL OR (p.created_at AT TIME ZONE 'Asia/Kuala_Lumpur')::date <= ?::date) ${profileFilter}`, [prevEnd, ...pFilterParams]);
  const totalEmployeesPrev = parseInt(empRowsPrev[0].total || 0);
  const totalEmployees = totalEmployeesCur;

  const lateTimeStr = typeof getLateThresholdTime === 'function' ? getLateThresholdTime() : "09:00:00";
  const attQuery = `
    WITH daily_first_att AS (
      SELECT 
        a.user_id,
        (a.clock_in AT TIME ZONE 'Asia/Kuala_Lumpur')::date as att_date,
        MIN(a.clock_in) as first_clock_in,
        MAX(a.clock_out) as last_clock_out
      FROM attendances a
      JOIN profiles p ON p.user_id = a.user_id
      WHERE (a.clock_in AT TIME ZONE 'Asia/Kuala_Lumpur')::date BETWEEN ?::date AND ?::date AND p.status = 'Active'
        AND COALESCE(a.verification_status, 'Approved') NOT IN ('Rejected', 'Expired', 'Pending Verification') ${profileFilter}
      GROUP BY a.user_id, (a.clock_in AT TIME ZONE 'Asia/Kuala_Lumpur')::date
    )
    SELECT 
      COUNT(*) as total, 
      SUM(CASE WHEN (first_clock_in AT TIME ZONE 'Asia/Kuala_Lumpur')::time > ?::time THEN 1 ELSE 0 END) as lates,
      COALESCE(ROUND(AVG(EXTRACT(EPOCH FROM (last_clock_out - first_clock_in)) / 3600.0) FILTER (WHERE last_clock_out IS NOT NULL AND last_clock_out > first_clock_in AND EXTRACT(EPOCH FROM (last_clock_out - first_clock_in)) / 3600.0 <= 24)::numeric, 1), 0) as avg_hrs,
      COALESCE(ROUND(MAX(EXTRACT(EPOCH FROM (last_clock_out - first_clock_in)) / 3600.0) FILTER (WHERE last_clock_out IS NOT NULL AND last_clock_out > first_clock_in AND EXTRACT(EPOCH FROM (last_clock_out - first_clock_in)) / 3600.0 <= 24)::numeric, 1), 0) as max_hrs
    FROM daily_first_att
  `;
  const [attRowsCur] = await pool.query(attQuery, [curStart, curEnd, ...pFilterParams, lateTimeStr]);
  const [attRowsPrev] = await pool.query(attQuery, [prevStart, prevEnd, ...pFilterParams, lateTimeStr]);

  const leaveQuery = `SELECT COUNT(*) as total FROM leave_requests lr JOIN profiles p ON p.user_id = lr.user_id WHERE lr.status = 'Approved' AND (DATE(lr.start_date) BETWEEN ? AND ? OR DATE(lr.end_date) BETWEEN ? AND ?) AND p.status = 'Active' ${profileFilter}`;
  const [leaveCur] = await pool.query(leaveQuery, [curStart, curEnd, curStart, curEnd, ...pFilterParams]);
  const [leavePrev] = await pool.query(leaveQuery, [prevStart, prevEnd, prevStart, prevEnd, ...pFilterParams]);

  const outQuery = `SELECT COUNT(*) as total, SUM(CASE WHEN o.status = 'Completed' THEN 1 ELSE 0 END) as completed, SUM(CASE WHEN o.status = 'Active' THEN 1 ELSE 0 END) as active, SUM(CASE WHEN o.status = 'Cancelled' THEN 1 ELSE 0 END) as cancelled FROM outstation_assignments o JOIN profiles p ON p.user_id = o.user_id WHERE (DATE(o.start_date) BETWEEN ? AND ? OR DATE(o.end_date) BETWEEN ? AND ?) AND p.status = 'Active' ${profileFilter}`;
  const [outCur] = await pool.query(outQuery, [curStart, curEnd, curStart, curEnd, ...pFilterParams]);
  const [outPrev] = await pool.query(outQuery, [prevStart, prevEnd, prevStart, prevEnd, ...pFilterParams]);

  const curAttRate = totalEmployees > 0 ? ((parseInt(attRowsCur[0].total) / (totalEmployees * curWorkingDays)) * 100).toFixed(1) : 0;
  const prevAttRate = totalEmployees > 0 ? ((parseInt(attRowsPrev[0].total) / (totalEmployees * prevWorkingDays)) * 100).toFixed(1) : 0;
  const attendanceDiff = (curAttRate - prevAttRate).toFixed(1);

  const curAbsences = Math.max(0, (totalEmployees * curWorkingDays) - parseInt(attRowsCur[0].total) - parseInt(leaveCur[0].total) - parseInt(outCur[0].total));
  const prevAbsences = Math.max(0, (totalEmployees * prevWorkingDays) - parseInt(attRowsPrev[0].total) - parseInt(leavePrev[0].total) - parseInt(outPrev[0].total));

  const monthlyComparison = {
    attendance: { current: parseFloat(curAttRate), previous: parseFloat(prevAttRate) },
    lateArrivals: { current: parseInt(attRowsCur[0].lates || 0), previous: parseInt(attRowsPrev[0].lates || 0) },
    absences: { current: curAbsences, previous: prevAbsences },
    leaveRequests: { current: parseInt(leaveCur[0].total || 0), previous: parseInt(leavePrev[0].total || 0) },
    outstation: { current: parseInt(outCur[0].total || 0), previous: parseInt(outPrev[0].total || 0) },
    workingHours: {
      current: parseFloat(attRowsCur[0].avg_hrs || 0),
      previous: parseFloat(attRowsPrev[0].avg_hrs || 0),
      max: parseFloat(attRowsCur[0].max_hrs || 0)
    },
    headcount: { current: totalEmployeesCur, previous: totalEmployeesPrev }
  };

  await autoRejectPendingLeaves();
  const [pendingLeaves] = await pool.query(`SELECT COUNT(*) as total FROM leave_requests lr JOIN profiles p ON p.user_id = lr.user_id WHERE lr.status LIKE 'Pending%' AND p.status = 'Active' ${profileFilter}`, pFilterParams);
  const pendingLeavesCount = parseInt(pendingLeaves[0].total || 0);

  const hrAlerts = [];
  if (curAbsences > 5) hrAlerts.push({ title: `${curAbsences} Absences`, description: 'High absences this month', type: 'critical' });
  if (pendingLeavesCount > 0) hrAlerts.push({ title: `${pendingLeavesCount} Leave Requests`, description: 'Awaiting Approval', type: 'info' });
  if (attendanceDiff > 0) hrAlerts.push({ title: 'Attendance', description: `↑${attendanceDiff}% vs Last Month`, type: 'success' });
  else if (attendanceDiff < 0) hrAlerts.push({ title: 'Attendance', description: `↓${Math.abs(attendanceDiff)}% vs Last Month`, type: 'warning' });
  else hrAlerts.push({ title: 'Attendance', description: `Same as Last Month`, type: 'success' });

  const [routes] = await pool.query(`SELECT o.destination, COUNT(*) as trips FROM outstation_assignments o JOIN profiles p ON p.user_id = o.user_id WHERE (DATE(o.start_date) BETWEEN ? AND ? OR DATE(o.end_date) BETWEEN ? AND ?) AND p.status = 'Active' ${profileFilter} GROUP BY o.destination ORDER BY trips DESC LIMIT 3`, [curStart, curEnd, curStart, curEnd, ...pFilterParams]);

  const _legacyOutstationAnalytics = {
    completed: parseInt(outCur[0].completed || 0),
    upcoming: parseInt(outCur[0].active || 0),
    cancelled: parseInt(outCur[0].cancelled || 0),
    popularRoutes: routes.map(r => ({ route: r.destination || 'Unknown', trips: parseInt(r.trips || 0) }))
  };

  const [allOutstationForAnalytics] = await pool.query(
    `SELECT o.project, o.meeting_title, o.purpose, o.destination, o.start_date, o.end_date, o.status FROM outstation_assignments o JOIN profiles p ON p.user_id = o.user_id WHERE p.status = 'Active' ${profileFilter}`,
    pFilterParams
  );
  const outstationAnalytics = computeOutstationEventMetrics(allOutstationForAnalytics, curStart, curEnd);
  const prevOutstationAnalytics = computeOutstationEventMetrics(allOutstationForAnalytics, prevStart, prevEnd);
  monthlyComparison.outstation = {
    current: outstationAnalytics.completed + outstationAnalytics.upcoming,
    previous: prevOutstationAnalytics.completed + prevOutstationAnalytics.upcoming
  };

  return { monthlyComparison, hrAlerts, outstationAnalytics };
}

// ============================================================
// WORKFORCE LIVE FEED SSE
// Streams: clockInOut (present), late (with minutes), pendingApprovals
// For: hr_admin, managing_director, finance_manager
// ============================================================
let workforceFeedClients = [];

async function getWorkforceLiveFeed(dateStr, role, branch, department, targetMonth, targetYear, companyId = null, scopeType = null) {
  const lateTimeStr = getLateThresholdTime(companyId, dateStr);

  const normRole = safeLower(role).replace(/ /g, "_");
  const normScope = safeLower(scopeType);
  const cleanBranch = safeString(branch);
  const cleanDept = safeString(department);
  const companyFilter = getCompanyUserSqlFilterById(companyId, "p.user_id");
  const companyFilterPlain = getCompanyUserSqlFilterById(companyId, "user_id");
  let filterP = companyFilter;
  let paramsBase = [];
  if (normScope.includes('department') || (!normScope && (normRole === 'head_of_department' || normRole === 'hod'))) {
    const safeDept = (cleanDept && cleanDept !== "All" && cleanDept !== "all") ? cleanDept : "INVALID_BYPASS";
    filterP = `${companyFilter} AND ${getNormalizedDeptSql("p.department")}`;
    paramsBase.push(safeDept, safeDept);
  } else if (normScope.includes('branch') || (!normScope && (normRole === 'branch_leader' || normRole === 'assure_leader'))) {
    const safeBranch = (cleanBranch && cleanBranch !== "All" && cleanBranch !== "all") ? cleanBranch : "INVALID_BYPASS";
    filterP = `${companyFilter} AND LOWER(p.branch) = LOWER(?)`;
    paramsBase.push(safeBranch);
  } else if (['hr_admin', 'hr', 'admin', 'managing_director', 'md', 'operation_manager', 'finance_manager'].includes(normRole) || normScope.includes('company') || normScope.includes('parent')) {
    filterP = companyFilter;
    paramsBase = [];
  }

  // Clock-ins today with role
  const [clockRows] = await pool.query(
    `SELECT a.user_id, p.full_name, p.branch, p.department, p.role, a.clock_in, a.clock_out
     FROM attendances a
     JOIN profiles p ON p.user_id = a.user_id
     WHERE DATE(a.clock_in) = ?
     AND p.status = 'Active' ${filterP}
     ORDER BY a.clock_in ASC`,
    [dateStr, ...paramsBase]
  );

  // On leave today
  const [leaveRows] = await pool.query(
    `SELECT DISTINCT lr.user_id, lr.leave_type, lr.reason, lr.cuti_ganti_tarikh, lr.start_date, lr.end_date FROM leave_requests lr
     JOIN profiles p ON p.user_id = lr.user_id
     WHERE lr.status = 'Approved' AND ? BETWEEN lr.start_date AND lr.end_date
     AND p.status = 'Active' ${filterP}`,
    [dateStr, ...paramsBase]
  );
  const onLeaveIds = new Set(leaveRows.filter(r => isEmployeeOnLeaveOnDate(r, dateStr)).map(r => r.user_id));

  // Deduplicate by user_id (first clock-in per user)
  const clockMap = {};
  for (const row of clockRows) {
    if (!clockMap[row.user_id]) clockMap[row.user_id] = row;
  }

  // Get active company leaves
  const [companyLeaveDays] = await pool.query(
    `SELECT * FROM company_leave_calendar WHERE status = 'Active' AND ?::date BETWEEN DATE(start_date) AND DATE(end_date)`,
    [dateStr]
  );

  // Get active outstation for today
  const [outstationTodayRows] = await pool.query(
    `SELECT user_id, destination FROM outstation_assignments WHERE status != 'Cancelled' AND ?::date BETWEEN DATE(start_date) AND DATE(end_date)`,
    [dateStr]
  );
  const outstationTodayMap = new Map();
  for (const row of outstationTodayRows) {
    outstationTodayMap.set(row.user_id, row.destination);
  }

  // Get all active profiles to determine absentees (excluding attendance-exempt staff)
  const [allProfiles] = await pool.query(
    `SELECT user_id, full_name, branch, department, role FROM profiles p WHERE status = 'Active' ${getAttendanceTrackedProfileSql("p")} ${filterP}`,
    paramsBase
  );

  const [lhStr, lmStr] = lateTimeStr.split(':');
  const lh = parseInt(lhStr), lm = parseInt(lmStr);

  const clockInOut = [];
  const lateList = [];

  for (const [uid, row] of Object.entries(clockMap)) {
    if (onLeaveIds.has(uid)) continue;
    if (outstationTodayMap.has(uid)) continue;
    const empCompanyId = row.company_id || getEmployeeCompanyId(uid) || companyId;
    const { isLate, lateMinutes } = isAttendanceLate(row.clock_in, empCompanyId, dateStr);
    const klTime = new Date(new Date(row.clock_in).getTime() + 8 * 60 * 60 * 1000);
    const timeInFmt = klTime.toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit', hour12: true });
    const timeOutFmt = row.clock_out
      ? new Date(new Date(row.clock_out).getTime() + 8 * 60 * 60 * 1000).toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit', hour12: true })
      : null;

    const initials = (row.full_name || '??').split(' ').map(w => w[0]).join('').substring(0, 2).toUpperCase();
    const emp = {
      user_id: uid,
      full_name: row.full_name,
      initials,
      branch: row.branch || 'HQ',
      department: row.department || '—',
      role: row.role || '',
      clock_in: timeInFmt,
      clock_out: timeOutFmt,
      late_minutes: lateMinutes,
      is_late: isLate
    };
    if (isLate) lateList.push(emp);
    else clockInOut.push(emp);
  }

  const absentList = [];
  for (const p of allProfiles) {
    const isOutstation = outstationTodayMap.has(p.user_id);
    const isOnLeave = onLeaveIds.has(p.user_id);
    const isPresent = !!clockMap[p.user_id];

    const isCompanyLeave = companyLeaveDays.some(cl => {
      if (cl.applies_to === 'all') return true;
      if (cl.applies_to === 'branch' && cl.branch_id) {
        return safeArraySplit(cl.branch_id).includes(p.branch);
      }
      if (cl.applies_to === 'department' && cl.department_id) {
        const depts = safeArraySplit(cl.department_id);
        const normEmpDept = safeLower(p.department).replace(/\bdepartment\b/g, '').trim();
        return depts.some(d => {
          const normClDept = d.toLowerCase().replace(/\bdepartment\b/g, '').trim();
          return normEmpDept === normClDept || p.department === d;
        });
      }
      return false;
    });

    const initials = (p.full_name || '??').split(' ').map(w => w[0]).join('').substring(0, 2).toUpperCase();
    const pushAbsent = (status) => {
      absentList.push({
        user_id: p.user_id,
        full_name: p.full_name,
        initials,
        branch: p.branch || 'HQ',
        department: p.department || '—',
        role: p.role || '',
        status
      });
    };

    if (isOnLeave) {
      pushAbsent('onLeave');
    } else if (isCompanyLeave) {
      pushAbsent('companyLeave');
    } else if (isOutstation) {
      if (!isPresent) pushAbsent('outstation');
    } else if (!isPresent) {
      pushAbsent('absent');
    }
  }

  // Pending approvals — role-filtered (supports all system & custom subsidiary role stages)
  let pendingFilters = ["lr.status LIKE 'Pending%'"];
  if (companyFilter) pendingFilters.push(companyFilter.replace(/^\s*AND\s+/i, ""));
  let pendingParams = [];
  if (!['hr_admin', 'managing_director', 'operation_manager', 'finance_manager', 'assure_leader'].includes(role)) {
    if (branch) { pendingFilters.push("LOWER(p.branch) = LOWER(?)"); pendingParams.push(branch); }
    if (department) { pendingFilters.push("LOWER(p.department) = LOWER(?)"); pendingParams.push(department); }
  }
  const pendingWhere = pendingFilters.length ? `WHERE ${pendingFilters.join(' AND ')}` : '';
  const [pendingRows] = await pool.query(
    `SELECT lr.leave_id, lr.user_id, lr.leave_type, lr.start_date, lr.end_date, lr.days, lr.reason, lr.status,
            p.full_name, p.branch, p.department
     FROM leave_requests lr
     JOIN profiles p ON p.user_id = lr.user_id
     ${pendingWhere}
     ORDER BY lr.created_at DESC
     LIMIT 10`,
    pendingParams
  );

  const pendingApprovals = pendingRows.map(r => {
    let formattedDates = "";
    const isReplacement = (r.leave_type === 'Replacement Leave' || r.leave_type === 'Cuti Ganti');
    
    // Check if reason contains [CUTI_GANTI_DATA:[...]]
    let cutiGantiDates = [];
    if (isReplacement && r.reason && r.reason.includes('[CUTI_GANTI_DATA:')) {
      try {
        const prefix = '[CUTI_GANTI_DATA:';
        const startIdx = r.reason.indexOf(prefix);
        const endIdx = r.reason.lastIndexOf(']');
        const jsonStr = r.reason.substring(startIdx + prefix.length, endIdx);
        const data = JSON.parse(jsonStr);
        if (Array.isArray(data) && data.length > 0) {
          cutiGantiDates = data.map(d => d.tarikhCuti).filter(Boolean);
        }
      } catch (e) {}
    }

    if (isReplacement && cutiGantiDates.length > 0) {
      const formattedList = cutiGantiDates.map(d => {
        const dt = new Date(d);
        return dt.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
      });
      if (formattedList.length === 1) {
        formattedDates = formattedList[0];
      } else if (formattedList.length === 2) {
        formattedDates = `${formattedList[0]} and ${formattedList[1]}`;
      } else {
        formattedDates = `${formattedList.slice(0, -1).join(', ')} and ${formattedList[formattedList.length - 1]}`;
      }
    } else {
      const sDate = new Date(r.start_date);
      const eDate = new Date(r.end_date);
      const sStr = sDate.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
      const eStr = eDate.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });

      if (sStr === eStr) {
        formattedDates = sStr;
      } else if (isReplacement) {
        formattedDates = `${sStr} and ${eStr}`;
      } else {
        formattedDates = `${sStr} - ${eStr}`;
      }
    }

    return {
      id: r.leave_id,
      user_id: r.user_id,
      name: r.full_name,
      initials: (r.full_name || '??').split(' ').map(w => w[0]).join('').substring(0, 2).toUpperCase(),
      leave_type: r.leave_type,
      dates: formattedDates,
      days: `${r.days} day${r.days !== 1 ? 's' : ''}`,
      reason: r.reason || '',
      status: r.status
    };
  });

  // Upcoming Outstation — role-filtered
  let outstationFilters = ["status != 'Cancelled'", "?::date <= DATE(end_date)"];
  if (companyFilterPlain) outstationFilters.push(companyFilterPlain.replace(/^\s*AND\s+/i, ""));
  let outstationParams = [dateStr];
  if (role === 'branch_leader') {
      const safeBranch = (branch && branch !== "All") ? branch : "INVALID_BYPASS";
      branch = safeBranch;
      outstationFilters.push("branch = ?");
      outstationParams.push(branch);
  } else if (role === 'head_of_department') {
      const safeDept = (department && department !== "All") ? department : "INVALID_BYPASS";
      department = safeDept;
      outstationFilters.push("department = ?");
      outstationParams.push(department);
  }
  
  const outstationWhere = outstationFilters.length ? `WHERE ${outstationFilters.join(' AND ')}` : '';
  const [outstationRows] = await pool.query(
    `SELECT id, user_id, full_name, destination, project, start_date, end_date, start_time, end_time, status
     FROM outstation_assignments
     ${outstationWhere}
     ORDER BY start_date ASC`,
    outstationParams
  );

  const outstationGroups = {};
  for (const r of outstationRows) {
    const key = `${r.destination}_${r.start_date}_${r.start_time}`;
    if (!outstationGroups[key]) {
      const formatTime = (t) => {
        if (!t) return null;
        const [h, m] = t.split(':');
        let hr = parseInt(h);
        const ampm = hr >= 12 ? 'PM' : 'AM';
        hr = hr % 12 || 12;
        return `${hr.toString().padStart(2, '0')}:${m} ${ampm}`;
      };
      
      const st = formatTime(r.start_time);
      const et = formatTime(r.end_time);
      const timeStr = st && et ? `${st} - ${et}` : (st ? st : 'All Day');

      outstationGroups[key] = {
        id: r.id,
        title: r.project || r.destination,
        destination: r.destination,
        startDate: r.start_date,
        endDate: r.end_date,
        time: timeStr,
        employees: []
      };
    }
    const initials = (r.full_name || '??').split(' ').map(w => w[0]).join('').substring(0, 2).toUpperCase();
    outstationGroups[key].employees.push({ id: r.user_id, name: r.full_name, initials });
  }

  const activeOutstationList = [];
  const upcomingOutstationList = [];
  const targetDateObj = new Date(dateStr);
  targetDateObj.setHours(0,0,0,0);

  for (const group of Object.values(outstationGroups)) {
    const startObj = new Date(group.startDate);
    startObj.setHours(0,0,0,0);
    if (startObj <= targetDateObj) {
      activeOutstationList.push(group);
    } else {
      upcomingOutstationList.push(group);
    }
  }

  // Outstation Summary (for the month)
  const monthStart = dateStr.substring(0, 8) + '01';
  const nextMonthDate = new Date(monthStart);
  nextMonthDate.setMonth(nextMonthDate.getMonth() + 1);
  const monthEnd = nextMonthDate.toISOString().substring(0, 10);

  let summaryFilters = ["start_date >= ?", "start_date < ?"];
  if (companyFilterPlain) summaryFilters.push(companyFilterPlain.replace(/^\s*AND\s+/i, ""));
  let summaryParams = [monthStart, monthEnd];
  if (role === 'branch_leader') {
      const safeBranch = (branch && branch !== "All") ? branch : "INVALID_BYPASS";
      branch = safeBranch;
      summaryFilters.push("branch = ?");
      summaryParams.push(branch);
  } else if (role === 'head_of_department') {
      const safeDept = (department && department !== "All") ? department : "INVALID_BYPASS";
      department = safeDept;
      summaryFilters.push("department = ?");
      summaryParams.push(department);
  }

  const summaryWhere = `WHERE ${summaryFilters.join(' AND ')}`;
  // GROUP BY trip identity so each row = 1 distinct event, not 1 staff member
  const [summaryRows] = await pool.query(
    `SELECT status, destination, project, start_date, start_time,
            COUNT(*) as staff_count
     FROM outstation_assignments ${summaryWhere}
     GROUP BY status, destination, project, start_date, start_time`,
    summaryParams
  );

  let completedCount = 0;
  let upcomingCount = 0;
  let cancelledCount = 0;
  const routeCounts = {};

  for (const r of summaryRows) {
    // Each row now = 1 distinct trip/event (grouped), not 1 staff member
    if (r.status === 'Completed') completedCount++;
    else if (r.status === 'Upcoming' || r.status === 'Active') upcomingCount++;
    else if (r.status === 'Cancelled') cancelledCount++;

    if (r.status !== 'Cancelled' && r.destination) {
      routeCounts[r.destination] = (routeCounts[r.destination] || 0) + 1;
    }
  }

  const popularRoutes = Object.entries(routeCounts)
    .map(([route, trips]) => ({ route: `KL → ${route}`, trips }))
    .sort((a, b) => b.trips - a.trips)
    .slice(0, 3);

  const sumYear = targetYear || new Date(dateStr).getFullYear();
  const sumMonth = targetMonth || (new Date(dateStr).getMonth() + 1);
  const sumDaysInMonth = new Date(sumYear, sumMonth, 0).getDate();
  const sumMonthStart = `${sumYear}-${String(sumMonth).padStart(2, '0')}-01`;
  const sumMonthEnd = `${sumYear}-${String(sumMonth).padStart(2, '0')}-${String(sumDaysInMonth).padStart(2, '0')}`;
  let allOutFilters = ["1=1"];
  if (companyFilterPlain) allOutFilters.push(companyFilterPlain.replace(/^\s*AND\s+/i, ""));
  let allOutParams = [];
  if (role === 'branch_leader') {
    const safeBranch = (branch && branch !== "All") ? branch : "INVALID_BYPASS";
    allOutFilters.push("branch = ?");
    allOutParams.push(safeBranch);
  } else if (role === 'head_of_department') {
    const safeDept = (department && department !== "All") ? department : "INVALID_BYPASS";
    allOutFilters.push("department = ?");
    allOutParams.push(safeDept);
  }
  const [allOutRowsForSummary] = await pool.query(
    `SELECT project, meeting_title, purpose, destination, start_date, end_date, status FROM outstation_assignments WHERE ${allOutFilters.join(' AND ')}`,
    allOutParams
  );
  const outstationSummary = computeOutstationEventMetrics(allOutRowsForSummary, sumMonthStart, sumMonthEnd);
  const _legacyOutstationSummary = {
    completed: completedCount,
    upcoming: upcomingCount,
    cancelled: cancelledCount,
    popularRoutes
  };


  // Leave Trend — real monthly approved leave counts for 6 months ending at selected month
  const monthNames = ['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];
  const tYear = targetYear || new Date().getFullYear();
  const tMonth = targetMonth || (new Date().getMonth() + 1);

  let leaveTrendFilterClauses = companyFilter ? [companyFilter] : [];
  let leaveTrendFilterParams = [];
  if (role === 'branch_leader' && branch && branch !== 'All') {
    leaveTrendFilterClauses.push('AND LOWER(p.branch) = LOWER(?)');
    leaveTrendFilterParams.push(branch);
  } else if (role === 'head_of_department' && department && department !== 'All') {
    leaveTrendFilterClauses.push('AND LOWER(p.department) = LOWER(?)');
    leaveTrendFilterParams.push(department);
  }
  const leaveTrendRoleFilter = leaveTrendFilterClauses.join(' ');

  const leaveTrend = [];
  for (let i = 5; i >= 0; i--) {
    let m = tMonth - i;
    let y = tYear;
    while (m <= 0) { m += 12; y--; }
    const mStr = m.toString().padStart(2, '0');

      const [leaveMonthRows] = await pool.query(
      `SELECT leave_type, COUNT(*) as cnt
       FROM leave_requests lr
       JOIN profiles p ON p.user_id = lr.user_id
       WHERE 1=1
         AND EXTRACT(YEAR FROM lr.start_date) = ?
         AND EXTRACT(MONTH FROM lr.start_date) = ?
         AND p.status = 'Active'
         ${leaveTrendRoleFilter}
       GROUP BY leave_type`,
      [y, m, ...leaveTrendFilterParams]
    );

    let annual = 0, sick = 0, replacement = 0, unpaid = 0;
    for (const r of leaveMonthRows) {
      const lt = (r.leave_type || '').toLowerCase();
      if (lt.includes('annual') || lt.includes('emergency')) annual += parseInt(r.cnt);
      else if (lt.includes('sick') || lt.includes('medical')) sick += parseInt(r.cnt);
      else if (lt.includes('replacement') || lt.includes('cuti ganti')) replacement += parseInt(r.cnt);
      else if (lt.includes('unpaid')) unpaid += parseInt(r.cnt);
    }
    leaveTrend.push({ month: monthNames[m - 1], Annual: annual, Sick: sick, Replacement: replacement, Unpaid: unpaid });
  }

  // Weekly Attendance Trend
  const [activeProfilesCountRes] = await pool.query(`SELECT COUNT(*) as cnt FROM profiles p WHERE status = 'Active' ${leaveTrendRoleFilter}`, leaveTrendFilterParams);
  const activeCount = parseInt(activeProfilesCountRes[0].cnt || 0);

  const dNames = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
  
  const targetDLive = new Date(dateStr);
  const dayOfWeekLive = targetDLive.getDay();
  const diffToSatLive = dayOfWeekLive === 6 ? 0 : -1 - dayOfWeekLive;
  const weekStartDLive = new Date(targetDLive);
  weekStartDLive.setDate(targetDLive.getDate() + diffToSatLive);
  weekStartDLive.setHours(0,0,0,0);

  const weekEndDLive = new Date(weekStartDLive);
  weekEndDLive.setDate(weekStartDLive.getDate() + 6);
  weekEndDLive.setHours(23,59,59,999);

  const [weeklyAttRows] = await pool.query(
    `SELECT a.user_id, clock_in, 
            CASE WHEN (a.clock_in AT TIME ZONE 'Asia/Kuala_Lumpur')::time > ?::time THEN 1 ELSE 0 END as is_late
     FROM attendances a
     JOIN profiles p ON a.user_id = p.user_id
     WHERE a.clock_in >= ? AND a.clock_in <= ?
       AND p.status = 'Active'
       ${leaveTrendRoleFilter}`,
    [lateTimeStr, weekStartDLive.toISOString(), weekEndDLive.toISOString(), ...leaveTrendFilterParams]
  );
  
  const weekStartStrLive = `${weekStartDLive.getFullYear()}-${String(weekStartDLive.getMonth() + 1).padStart(2, '0')}-${String(weekStartDLive.getDate()).padStart(2, '0')}`;
  const weekEndStrLive = `${weekEndDLive.getFullYear()}-${String(weekEndDLive.getMonth() + 1).padStart(2, '0')}-${String(weekEndDLive.getDate()).padStart(2, '0')}`;

  const [weeklyLeaveRows] = await pool.query(
    `SELECT lr.user_id, lr.status, lr.leave_type, lr.reason, lr.cuti_ganti_tarikh,
            (lr.start_date AT TIME ZONE 'Asia/Kuala_Lumpur')::date as start_date,
            (lr.end_date AT TIME ZONE 'Asia/Kuala_Lumpur')::date as end_date
     FROM leave_requests lr
     JOIN profiles p ON lr.user_id = p.user_id
     WHERE lr.status = 'Approved' 
       AND (lr.start_date AT TIME ZONE 'Asia/Kuala_Lumpur')::date <= ?::date
       AND (lr.end_date AT TIME ZONE 'Asia/Kuala_Lumpur')::date >= ?::date
       AND p.status = 'Active'
       ${leaveTrendRoleFilter}`,
    [weekEndStrLive, weekStartStrLive, ...leaveTrendFilterParams]
  );

  const weeklyMap = {
    'Mon': { present: 0, late: 0, leave: 0, expected: 0, absent: 0, weekend: 0, isFuture: false, dateStr: '' },
    'Tue': { present: 0, late: 0, leave: 0, expected: 0, absent: 0, weekend: 0, isFuture: false, dateStr: '' },
    'Wed': { present: 0, late: 0, leave: 0, expected: 0, absent: 0, weekend: 0, isFuture: false, dateStr: '' },
    'Thu': { present: 0, late: 0, leave: 0, expected: 0, absent: 0, weekend: 0, isFuture: false, dateStr: '' },
    'Fri': { present: 0, late: 0, leave: 0, expected: 0, absent: 0, weekend: 0, isFuture: false, dateStr: '' },
    'Sat': { present: 0, late: 0, leave: 0, expected: 0, absent: 0, weekend: 0, isFuture: false, dateStr: '' },
    'Sun': { present: 0, late: 0, leave: 0, expected: 0, absent: 0, weekend: 0, isFuture: false, dateStr: '' },
  };
  
  const branchZoneMapLive = await getBranchZoneMap();
  const [allProfilesLive] = await pool.query(`SELECT user_id, branch FROM profiles WHERE status = 'Active' ${companyFilterPlain}`);
  
  const nowKLLive = new Date(new Date().toLocaleString("en-US", { timeZone: "Asia/Kuala_Lumpur" }));
  const todayStrKLLive = `${nowKLLive.getFullYear()}-${String(nowKLLive.getMonth() + 1).padStart(2, '0')}-${String(nowKLLive.getDate()).padStart(2, '0')}`;
  const dIterLive = new Date(weekStartDLive);
  
  while (dIterLive <= weekEndDLive) {
    const dayOfWeekNum = dIterLive.getDay();
    const dayName = dNames[dayOfWeekNum];
    const dIterLiveStr = `${dIterLive.getFullYear()}-${String(dIterLive.getMonth() + 1).padStart(2, '0')}-${String(dIterLive.getDate()).padStart(2, '0')}`;
    const isFuture = dIterLiveStr > todayStrKLLive;
    weeklyMap[dayName].dateStr = dIterLiveStr;
    weeklyMap[dayName].isFuture = isFuture;

    if (isFuture) {
      dIterLive.setDate(dIterLive.getDate() + 1);
      continue;
    }
    
    const attSet = new Set();
    const lateSet = new Set();
    weeklyAttRows.forEach(att => {
      const d = new Date(att.clock_in);
      if (d.getDate() === dIterLive.getDate() && d.getMonth() === dIterLive.getMonth() && d.getFullYear() === dIterLive.getFullYear()) {
        attSet.add(att.user_id);
        if (parseInt(att.is_late) === 1) lateSet.add(att.user_id);
      }
    });
    
    const leaveSet = new Set();
    weeklyLeaveRows.forEach(lr => {
      if (lr.status === 'Approved' && isEmployeeOnLeaveOnDate(lr, dIterLiveStr)) {
        leaveSet.add(lr.user_id);
      }
    });

    const outstationSet = new Set();
    activeOutstationList.forEach(o => {
       o.employees.forEach(emp => outstationSet.add(emp.id));
    });
    upcomingOutstationList.forEach(o => {
       const s = new Date(o.startDate); s.setHours(0,0,0,0);
       const e = new Date(o.endDate); e.setHours(23,59,59,999);
       if (dIterLive >= s && dIterLive <= e) {
         o.employees.forEach(emp => outstationSet.add(emp.id));
       }
    });

    allProfilesLive.forEach(p => {
      const userZone = branchZoneMapLive.get(p.branch) || 'ZONE_B';
      const hasClockedIn = attSet.has(p.user_id);
      const hasLeave = leaveSet.has(p.user_id);
      const hasOutstation = outstationSet.has(p.user_id);
      
      let status = '';
      if (hasLeave) {
        status = 'Leave';
      } else if (hasOutstation && !hasClockedIn) {
        status = 'Outstation'; 
      } else {
        const isFirstSaturday = dayOfWeekNum === 6 && dIterLive.getDate() <= 7;
        const isRestDay = (userZone === 'ZONE_A' && (dayOfWeekNum === 5 || isFirstSaturday)) ||
                          (userZone === 'ZONE_B' && (dayOfWeekNum === 0 || isFirstSaturday));
                          
        if (isRestDay) {
          status = hasClockedIn ? 'Present' : 'Weekend';
        } else {
          if (hasClockedIn) status = 'Present';
          else status = 'Absent';
        }
      }
      
      if (status === 'Present') {
        if (lateSet.has(p.user_id)) {
          weeklyMap[dayName].late++;   // Present (Late) — only increments late
        } else {
          weeklyMap[dayName].present++; // Present (On Time) — only increments present
        }
      } else if (status === 'Absent') {
        weeklyMap[dayName].absent++;
      } else if (status === 'Weekend') {
        weeklyMap[dayName].weekend++;
      } else if (status === 'Leave') {
        weeklyMap[dayName].leave++;
      }
    });
    dIterLive.setDate(dIterLive.getDate() + 1);
  }

  const weeklyAttendanceTrend = ['Sat', 'Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri'].map(day => {
    const entry = weeklyMap[day];
    if (entry.isFuture) {
      return {
        name: day,
        dateStr: entry.dateStr,
        present: 0,
        late: 0,
        absent: 0,
        leave: 0,
        weekend: 0,
        isFuture: true,
      };
    }
    return {
      name: day,
      ...entry,
      isFuture: false,
    };
  });

  // Calculate Missing Punches Yesterday
  const [missingPunchYesterdayRows] = await pool.query(
    `SELECT COUNT(DISTINCT a.user_id) as cnt
     FROM attendances a
     JOIN profiles p ON p.user_id = a.user_id
     WHERE (a.clock_in AT TIME ZONE 'Asia/Kuala_Lumpur')::date = ?::date - INTERVAL '1 day'
       AND a.clock_out IS NULL
       AND p.status = 'Active' ${leaveTrendRoleFilter}
       AND NOT EXISTS (
         SELECT 1 FROM leave_requests lr 
         WHERE lr.user_id = a.user_id 
         AND lr.status = 'Approved' 
         AND (?::date - INTERVAL '1 day') BETWEEN lr.start_date AND lr.end_date
       )`,
    [dateStr, ...leaveTrendFilterParams, dateStr]
  );
  const missingPunchYesterday = parseInt(missingPunchYesterdayRows[0]?.cnt || 0);

  return {
    type: 'workforce_feed',
    timestamp: new Date().toISOString(),
    clockInOut,
    lateList,
    absentList,
    pendingApprovals,
    activeOutstationList,
    upcomingOutstationList,
    outstationSummary,
    leaveTrend,
    weeklyAttendanceTrend,
    missingPunchYesterday
  };
}

app.get("/api/workforce/live-feed", async (req, res) => {
  res.setHeader("Content-Type", "text/event-stream");
  res.setHeader("Cache-Control", "no-cache");
  res.setHeader("Connection", "keep-alive");
  res.setHeader("Access-Control-Allow-Origin", "*");
  res.flushHeaders();

  res.write(": connected\n\n");

  const date = safeString(req.query.date);
  const role = safeString(req.query.role);
  const branch = safeString(req.query.branch);
  const department = safeString(req.query.department);
  const scopeType = safeString(req.query.scope_type || req.query.scopeType);
  const month = safeString(req.query.month);
  const year = safeString(req.query.year);
  const targetDate = date || new Date().toISOString().split('T')[0];
  const targetMonth = month ? parseInt(month, 10) : (new Date().getMonth() + 1);
  const targetYear = year ? parseInt(year, 10) : new Date().getFullYear();
  const companyId = req.companyId || req.query.company_id || req.query.companyId;

  // Send initial snapshot
  try {
    const snapshot = await getWorkforceLiveFeed(targetDate, role, branch, department, targetMonth, targetYear, companyId, scopeType);
    res.write(`data: ${JSON.stringify(snapshot)}\n\n`);
  } catch (e) {
    console.error("workforce live-feed initial send error:", e);
  }

  // Refresh every 30 seconds
  const interval = setInterval(async () => {
    try {
      const data = await getWorkforceLiveFeed(targetDate, role, branch, department, targetMonth, targetYear, companyId, scopeType);
      res.write(`data: ${JSON.stringify(data)}\n\n`);
    } catch (e) {
      console.error("workforce live-feed interval error:", e);
    }
  }, 30000);

  const clientEntry = { res, role, branch, department, companyId };
  workforceFeedClients.push(clientEntry);
  console.log(`ðŸ¢ Workforce-feed SSE client connected. Total: ${workforceFeedClients.length}`);

  req.on("close", () => {
    clearInterval(interval);
    workforceFeedClients = workforceFeedClients.filter(c => c !== clientEntry);
    console.log(`ðŸ¢ Workforce-feed SSE client disconnected. Total: ${workforceFeedClients.length}`);
  });
});


app.get("/", (req, res) => {
  res.json({
    success: true,
    message: "Rayhar Employee Portal API is running",
    routes: [
      "/api/health",
      "/api/login",
      "/api/signup",
      "/api/employees",
      "/api/branch-employees",
      "/api/leave-requests",
      "/api/user-details/:identifier",
      "/api/attendance-status?empId=E001",
      "/api/dashboard-stats?userId=E001",
    ],
  });
});

app.get("/api/health", async (req, res) => {
  try {
    const [rows] = await pool.query("SELECT NOW() AS database_time");
    res.json({
      success: true,
      message: "Database connected",
      databaseTime: rows[0].database_time,
    });
  } catch (err) {
    res.status(500).json({
      success: false,
      message: "Database connection failed",
      error: err.message,
    });
  }
});

// SIGN-UP API
app.post(["/api/signup", "/api/employees"], async (req, res) => {
  const full_name = safeString(req.body?.full_name);
  const email = safeString(req.body?.email);
  const password = isString(req.body?.password) ? req.body.password : "";
  const branch = safeString(req.body?.branch) || "HQ";
  const department = safeString(req.body?.department);
  const status = safeString(req.body?.status) || "Active";
  const role = safeString(req.body?.role);
  const incomingRoleId = safeString(req.body?.role_id);
  const operatorName = safeString(req.body?.operatorName);
  const operatorRole = safeString(req.body?.operatorRole);
  const ic_number = safeString(req.body?.ic_number);
  const phone = safeString(req.body?.phone);
  const gender = safeString(req.body?.gender);
  const dob = safeString(req.body?.dob);
  const join_date = safeString(req.body?.join_date);

  if (!full_name || !email || !password) {
    return res.status(400).json({ success: false, error: "Full Name, Email Address, and Password are required" });
  }

  // Allow department for all branches now


  try {
    const connection = await pool.getConnection();

    const [existing] = await connection.query(
      "SELECT user_id, status FROM profiles WHERE email = ? LIMIT 1",
      [email]
    );

    if (existing.length > 0) {
      if (existing[0].status === 'Deleted' || existing[0].status === 'Deleted Staff') {
        // Free up the email by appending a deleted flag
        await connection.query(
          "UPDATE profiles SET email = CONCAT(email, '_deleted_', user_id) WHERE user_id = ?",
          [existing[0].user_id]
        );
      } else {
        connection.release();
        return res.status(409).json({ success: false, error: "Email already registered" });
      }
    }

    // Support custom user_id if provided (e.g. from Add Staff modal) or generate new E00x ID
    const customUserId = safeString(req.body?.user_id) || safeString(req.body?.custom_user_id);
    let userId = customUserId ? customUserId.trim() : "";

    if (userId) {
      const [existingId] = await connection.query(
        "SELECT user_id FROM profiles WHERE LOWER(TRIM(user_id)) = LOWER(TRIM(?)) LIMIT 1",
        [userId]
      );
      if (existingId.length > 0) {
        connection.release();
        return res.status(409).json({ success: false, error: `User ID ${userId} already exists. Please choose a different ID.` });
      }
    } else {
      const [maxRows] = await connection.query(
        "SELECT MAX(CAST(SUBSTRING(user_id, 2) AS INTEGER)) as max_id FROM profiles WHERE user_id LIKE 'E%'"
      );
      const nextIdNum = (maxRows[0].max_id || 0) + 1;
      userId = "E" + String(nextIdNum).padStart(3, "0");
    }

    // Hash password before storing it in the database
    const hashedPassword = await bcrypt.hash(password, 10);

    // Resolve role_id from roles table
    let resolvedRoleId = incomingRoleId || null;
    let resolvedRoleName = role || 'Employee';

    if (incomingRoleId) {
      try {
        const [roleLookupById] = await connection.query(
          "SELECT id, name FROM roles WHERE id = ? LIMIT 1",
          [incomingRoleId]
        );
        if (roleLookupById && roleLookupById.length > 0) {
          resolvedRoleId = roleLookupById[0].id;
          resolvedRoleName = roleLookupById[0].name;
        }
      } catch (e) {
        console.warn("Could not resolve role by role_id:", e);
      }
    } else {
      try {
        const [roleLookup] = await connection.query(
          `SELECT id, name FROM roles 
           WHERE LOWER(TRIM(name)) = LOWER(TRIM(?))
              OR LOWER(REPLACE(name, ' ', '_')) = LOWER(TRIM(?))
              OR (name = 'HR Admin' AND LOWER(?) IN ('hr_admin', 'hr admin', 'admin'))
              OR (name = 'Head of Department' AND LOWER(?) IN ('head_of_department', 'hod'))
              OR (name = 'Operation Manager' AND LOWER(?) IN ('operation_manager', 'finance_manager'))
              OR (name = 'Branch Leader' AND LOWER(?) = 'branch_leader')
              OR (name = 'Employee' AND LOWER(?) = 'employee')
           LIMIT 1`,
          [resolvedRoleName, resolvedRoleName, resolvedRoleName, resolvedRoleName, resolvedRoleName, resolvedRoleName, resolvedRoleName]
        );
        if (roleLookup && roleLookup.length > 0) {
          resolvedRoleId = roleLookup[0].id;
          resolvedRoleName = roleLookup[0].name;
        }
      } catch (e) {
        console.warn("Could not resolve role_id in signup:", e);
      }
    }

    const signupCompanyId = parseInt(req.body?.company_id || req.companyId || req.query?.company_id || 1, 10) || 1;
    const companyLeaveDefaults = await getCompanyLeaveEntitlements(signupCompanyId);

    const parseOptionalLeaveDays = (val) => {
      if (val === null || val === undefined || String(val).trim() === "") return null;
      const num = Number(val);
      return Number.isFinite(num) && num >= 0 ? Math.round(num * 10) / 10 : null;
    };

    const customAnnualDays = parseOptionalLeaveDays(req.body?.annual_leave_days);
    const customMedicalDays = parseOptionalLeaveDays(req.body?.medical_leave_days);
    const customReplacementDays = parseOptionalLeaveDays(req.body?.replacement_leave_days);
    const customUnpaidDays = parseOptionalLeaveDays(req.body?.unpaid_leave_days);
    const hasCustomLeaveAllocation =
      customAnnualDays !== null ||
      customMedicalDays !== null ||
      customReplacementDays !== null ||
      customUnpaidDays !== null;

    const initialAnnualEntitlement = customAnnualDays !== null ? customAnnualDays : companyLeaveDefaults.annual;
    const initialMedicalEntitlement = customMedicalDays !== null ? customMedicalDays : companyLeaveDefaults.medical;
    const initialUnpaidEntitlement = customUnpaidDays !== null ? customUnpaidDays : companyLeaveDefaults.unpaid;

    await connection.query(`ALTER TABLE profiles ADD COLUMN IF NOT EXISTS custom_leave_allocation BOOLEAN DEFAULT FALSE`).catch(() => {});
    await connection.query(`ALTER TABLE profiles ADD COLUMN IF NOT EXISTS unpaid_leave_entitlement NUMERIC(5,1) DEFAULT 0.0`).catch(() => {});
    await connection.query(`ALTER TABLE profiles ALTER COLUMN unpaid_leave_entitlement SET DEFAULT 0.0`).catch(() => {});
    await connection.query(`ALTER TABLE profiles ADD COLUMN IF NOT EXISTS attendance_exempt BOOLEAN DEFAULT FALSE`).catch(() => {});

    const safeDob = dob && /^\d{4}-\d{2}-\d{2}$/.test(dob) ? dob : null;
    const safeJoinDate = join_date && /^\d{4}-\d{2}-\d{2}$/.test(join_date) ? join_date : null;
    const profileAttendanceExempt = Boolean(req.body?.attendance_exempt);

    await connection.query(
      `INSERT INTO profiles (
        user_id, full_name, email, password, branch, department, status, role, role_id,
        ic_number, phone, gender, dob, join_date,
        annual_leave_entitlement, medical_leave_entitlement, unpaid_leave_entitlement, custom_leave_allocation,
        attendance_exempt, created_at
      )
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, CURRENT_TIMESTAMP)`,
      [
        userId,
        full_name,
        email,
        hashedPassword,
        branch,
        department || null,
        status || "Active",
        resolvedRoleName,
        resolvedRoleId,
        ic_number || null,
        phone || null,
        gender || null,
        safeDob,
        safeJoinDate,
        initialAnnualEntitlement,
        initialMedicalEntitlement,
        initialUnpaidEntitlement,
        hasCustomLeaveAllocation,
        profileAttendanceExempt,
      ]
    );

    if (customReplacementDays !== null && customReplacementDays > 0) {
      try {
        await connection.query(
          `INSERT INTO leave_balance_adjustments (employee_id, leave_type, adjustment_days, reason, approved_by)
           VALUES (?, ?, ?, ?, ?)`,
          [userId, "Replacement Leave", customReplacementDays, "Initial Leave Allocation", operatorName || "HR Admin"]
        );
      } catch (repErr) {
        console.warn("Could not insert initial replacement leave allocation:", repErr.message);
      }
    }

    await connection.query(
      "INSERT INTO user_role (user_id, role, department, role_id) VALUES (?, ?, ?, ?)",
      [userId, resolvedRoleName, department || null, resolvedRoleId]
    );

    try {
      await connection.query(
        "INSERT INTO company_user_roles (user_id, company_id, role_id, branch_id, department_id, is_default, status) VALUES (?, ?, ?, ?, ?, TRUE, 'active')",
        [userId, signupCompanyId, resolvedRoleId, branch, department || null]
      );
    } catch (curErr) {
      console.warn("Could not insert company_user_roles in signup:", curErr.message);
    }

    connection.release();

    // Broadcast onboard staff event via SSE
    broadcastPresenceUpdate({
      type: "config-change",
      timestamp: new Date().toISOString(),
      operatorName: operatorName || "System",
      operatorRole: operatorRole || "admin",
      action: `Onboarded new staff: ${full_name} (${role || 'employee'})`
    });

    await recordSystemAudit(req, {
      category: 'PERSONNEL_CREATE',
      description: `Created new staff ${full_name} (${userId}) — Role: ${resolvedRoleName}, Branch: ${branch}${department ? `, Dept: ${department}` : ''}`,
      newValues: {
        user_id: userId,
        full_name,
        email,
        role: resolvedRoleName,
        branch,
        department: department || null,
        status: status || 'Active',
        join_date: safeJoinDate || null,
        company_id: signupCompanyId,
      },
      companyId: signupCompanyId,
    });

    return res.status(201).json({
      success: true,
      message: "User signed up successfully",
      user: {
        user_id: userId,
        full_name,
        email,
        branch,
        department: department,
        ic_number,
        phone,
        gender,
        dob,
        join_date,
        created_at: new Date().toISOString()
      }
    });

  } catch (err) {
    console.error("Error during sign-up:", err.message);
    return res.status(500).json({ success: false, error: err.message });
  }
});

// ===============================
// BRANCH EMPLOYEE STATISTICS
// ===============================
app.get("/api/branch-employees", async (req, res) => {
  const branch = safeString(req.query.branch);

  if (!branch) {
    return res.status(400).json({ success: false, error: "Missing branch" });
  }

  try {
    const [rows] = await pool.query(
      `
      SELECT
        p.user_id,
        p.full_name,
        p.email,
        p.branch,
          p.department,
        p.status,
        COALESCE(ur.role, 'employee') AS role,
        COALESCE(lr.pending_leaves, 0) AS pending_leaves,
        COALESCE(lr.approved_leaves, 0) AS approved_leaves,
        COALESCE(lr.rejected_leaves, 0) AS rejected_leaves,
        COALESCE(lr.total_leave_requests, 0) AS total_leave_requests,
        COALESCE(lr.mc_leaves, 0) AS mc_leaves,
        GREATEST((${getEffectiveAnnualEntitlementSql("p")} + COALESCE(adj.total_adjustment, 0)) - COALESCE(lr.annual_days_used, 0), 0)::float AS annual_leave_balance,
        COALESCE(att.days_present, 0) AS days_present,
        LEAST(100, ROUND((COALESCE(att.days_present, 0)::numeric / NULLIF(EXTRACT(DAY FROM CURRENT_DATE), 0)) * 100)) AS attendance_rate,
        today.clock_in AS today_clock_in,
        today.clock_out AS today_clock_out,
        CASE WHEN COALESCE(leave_today.leave_count, 0) > 0 THEN 1 ELSE 0 END AS is_on_leave,
        CASE WHEN COALESCE(outstation_today.outstation_count, 0) > 0 THEN 1 ELSE 0 END AS is_outstation
      FROM profiles p
      LEFT JOIN LATERAL (
        SELECT ur.role, ur.role_id, ur.department
        FROM user_role ur
        WHERE ur.user_id = p.user_id
        ORDER BY ur.id DESC
        LIMIT 1
      ) ur ON true
      LEFT JOIN LATERAL (
        SELECT r.id, r.name, r.is_system_role, r.scope_type
        FROM roles r
        WHERE r.id = p.role_id
           OR (p.role_id IS NULL AND r.id = ur.role_id)
           OR (p.role_id IS NULL AND ur.role_id IS NULL AND LOWER(TRIM(r.name)) = LOWER(TRIM(REPLACE(ur.role, '_', ' '))))
        ORDER BY 
          CASE 
            WHEN r.id = p.role_id THEN 1
            WHEN r.id = ur.role_id THEN 2
            ELSE 3
          END ASC
        LIMIT 1
      ) r ON true
      LEFT JOIN (
        SELECT employee_id, SUM(adjustment_days) as total_adjustment 
        FROM leave_balance_adjustments 
        WHERE UPPER(leave_type) IN ('ANNUAL LEAVE', 'ANNUAL & EMERGENCY LEAVE', 'ANNUAL/EMERGENCY LEAVE', 'CUTI TAHUNAN')
          AND COALESCE(year, EXTRACT(YEAR FROM COALESCE(created_at, CURRENT_TIMESTAMP))::int) = EXTRACT(YEAR FROM CURRENT_DATE)::int
        GROUP BY employee_id
      ) adj ON adj.employee_id = p.user_id
      LEFT JOIN (
        SELECT
          user_id,
          SUM(CASE WHEN leave_type IN ('Cuti Tahunan', 'Annual/Emergency Leave', 'Cuti Sakit', 'Sick Leave') AND status = 'Approved' THEN days ELSE 0 END) AS annual_days_used,
          SUM(CASE WHEN status LIKE 'Pending%' THEN 1 ELSE 0 END) AS pending_leaves,
          SUM(CASE WHEN status = 'Approved' THEN 1 ELSE 0 END) AS approved_leaves,
          SUM(CASE WHEN status = 'Rejected' THEN 1 ELSE 0 END) AS rejected_leaves,
          SUM(CASE WHEN leave_type IN ('Cuti Sakit', 'Sick Leave') THEN 1 ELSE 0 END) AS mc_leaves,
          COUNT(*) AS total_leave_requests
        FROM leave_requests
        WHERE EXTRACT(YEAR FROM start_date) = EXTRACT(YEAR FROM CURRENT_DATE)
        GROUP BY user_id
      ) lr ON lr.user_id = p.user_id
      LEFT JOIN (
        SELECT
          user_id,
          COUNT(DISTINCT DATE(clock_in)) AS days_present
        FROM attendances
        WHERE EXTRACT(YEAR FROM clock_in) = EXTRACT(YEAR FROM CURRENT_DATE)
        AND EXTRACT(MONTH FROM clock_in) = EXTRACT(MONTH FROM CURRENT_DATE)
        GROUP BY user_id
      ) att ON att.user_id = p.user_id
      LEFT JOIN (
        SELECT 
          user_id,
          MIN(clock_in) AS clock_in,
          MAX(clock_out) AS clock_out
        FROM attendances
        WHERE (clock_in AT TIME ZONE 'Asia/Kuala_Lumpur')::date = (CURRENT_TIMESTAMP AT TIME ZONE 'Asia/Kuala_Lumpur')::date
        GROUP BY user_id
      ) today ON today.user_id = p.user_id
      LEFT JOIN (
        SELECT user_id, COUNT(*) as leave_count
        FROM leave_requests
        WHERE status = 'Approved'
        AND (CURRENT_TIMESTAMP AT TIME ZONE 'Asia/Kuala_Lumpur')::date BETWEEN (start_date AT TIME ZONE 'Asia/Kuala_Lumpur')::date AND (end_date AT TIME ZONE 'Asia/Kuala_Lumpur')::date
        GROUP BY user_id
      ) leave_today ON leave_today.user_id = p.user_id
      LEFT JOIN (
        SELECT user_id, COUNT(*) as outstation_count
        FROM outstation_assignments
        WHERE status != 'Cancelled'
        AND (CURRENT_TIMESTAMP AT TIME ZONE 'Asia/Kuala_Lumpur')::date BETWEEN (start_date AT TIME ZONE 'Asia/Kuala_Lumpur')::date AND (end_date AT TIME ZONE 'Asia/Kuala_Lumpur')::date
        GROUP BY user_id
      ) outstation_today ON outstation_today.user_id = p.user_id
      WHERE LOWER(p.branch) = LOWER(?) AND p.status = 'Active' ${getCompanyUserSqlFilter(req, "p.user_id")}
      ORDER BY 
        CASE 
          WHEN ur.role = 'managing_director' THEN 1
          WHEN ur.role = 'operation_manager' OR ur.role = 'finance_manager' THEN 2
          WHEN ur.role = 'hr_admin' THEN 3
          WHEN ur.role = 'head_of_department' THEN 4
          WHEN ur.role = 'branch_leader' THEN 5
          WHEN ur.role = 'branch_officer' THEN 6
          WHEN ur.role = 'employee' THEN 7
          ELSE 8
        END ASC,
        p.full_name ASC
      `,
      [branch]
    );

    const [companyLeaves] = await pool.query(
      `SELECT * FROM company_leave_calendar WHERE status = 'Active' AND (CURRENT_TIMESTAMP AT TIME ZONE 'Asia/Kuala_Lumpur')::date BETWEEN (start_date AT TIME ZONE 'Asia/Kuala_Lumpur')::date AND (end_date AT TIME ZONE 'Asia/Kuala_Lumpur')::date`
    );

    const branchZoneMap = await getBranchZoneMap();
    const now = new Date();
    const klOffset = 8 * 60;
    const queryDateObj = new Date(now.getTime() + (now.getTimezoneOffset() * 60000) + (klOffset * 60000));

    const employees = rows.map((employee) => {
      const matchingLeave = companyLeaves.find(cl => {
        if (cl.applies_to === 'all') return true;
        if (cl.applies_to === 'branch' && cl.branch_id) {
          return safeArraySplit(cl.branch_id).includes(employee.branch);
        }
        if (cl.applies_to === 'department' && cl.department_id) {
          const depts = safeArraySplit(cl.department_id);
          const normEmpDept = safeLower(employee.department).replace(/\bdepartment\b/g, '').trim();
          return depts.some(d => {
            const normClDept = d.toLowerCase().replace(/\bdepartment\b/g, '').trim();
            return normEmpDept === normClDept || employee.department === d;
          });
        }
        return false;
      });

      employee.company_leave_match = matchingLeave;
      
      const userZone = branchZoneMap.get(employee.branch) || 'ZONE_B';
      employee.is_rest_day = checkIsWeekend(userZone, queryDateObj);
      
      const todayStatus = computeEmployeeTodayStatus(employee);

      return {
        ...employee,
        today_status: todayStatus
      };
    });

    res.json({ success: true, employees });
  } catch (err) {
    console.error("Branch Employees Error:", err);
    res.status(500).json({ success: false, error: err.message });
  }
});

// ===============================
// LEAVE ENTITLEMENT DATA
// ===============================
app.get("/api/leave-entitlements", async (req, res) => {
  const branch = safeString(req.query.branch);
  const department = safeString(req.query.department);
  const search = safeString(req.query.search);
  const leaveType = safeString(req.query.leaveType);
  const year = safeString(req.query.year);
  const status = safeString(req.query.status);

  try {
    const params = [];
    const filters = ["p.status = 'Active'"];
    let effectiveCompanyId = req?.companyId || req?.query?.company_id || req?.query?.companyId;
    effectiveCompanyId = await resolveAssureCompanyId(req, effectiveCompanyId);
    const companyFilter = getCompanyUserSqlFilterById(effectiveCompanyId, "p.user_id");
    if (companyFilter) {
      filters.push(companyFilter.replace(/^\s*AND\s+/i, ""));
    }

    if (branch && branch.toLowerCase() !== "all" && branch.toLowerCase() !== "all branches") {
      filters.push("LOWER(p.branch) = LOWER(?)");
      params.push(branch);
    }

    if (department && department.toLowerCase() !== "all" && department.toLowerCase() !== "all departments") {
      filters.push("LOWER(p.department) = LOWER(?)");
      params.push(department);
    }

    if (search) {
      filters.push("(p.full_name ILIKE ? OR p.user_id ILIKE ?)");
      params.push(`%${search}%`, `%${search}%`);
    }

    if (status) {
      filters.push("(CASE WHEN COALESCE(lr.pending_count, 0) > 0 THEN 'Pending' ELSE 'Active' END) = ?");
      params.push(status);
    }

    const targetYear = parseInt(year, 10) || new Date().getFullYear();
    const whereClause = filters.length ? `WHERE ${filters.join(" AND ")}` : "";

    const [rows] = await pool.query(
      `
      SELECT
        p.user_id,
        p.full_name AS employee,
        p.branch,
        p.department,
        COALESCE(lr.annual_days_used, 0) AS annual_days_used,
        (${getEffectiveAnnualEntitlementSql("p", String(targetYear))} + COALESCE(adj.total_adjustment, 0)) AS total_entitled,
        GREATEST((${getEffectiveAnnualEntitlementSql("p", String(targetYear))} + COALESCE(adj.total_adjustment, 0)) - COALESCE(lr.annual_days_used, 0), 0) AS balance,
        COALESCE(lr.pending_count, 0) AS pending,
        CASE
          WHEN COALESCE(lr.pending_count, 0) > 0 THEN 'Pending'
          ELSE 'Active'
        END AS status,
        'Annual Leave' AS leave_type,
        ?::int AS year_value
      FROM profiles p
      LEFT JOIN (
        SELECT
          user_id,
          SUM(CASE WHEN (leave_type ILIKE '%Annual%' OR leave_type ILIKE '%Emergency%' OR leave_type ILIKE '%Tahunan%' OR leave_type ILIKE '%Kecemasan%') AND status = 'Approved' THEN days ELSE 0 END) AS annual_days_used,
          SUM(CASE WHEN status LIKE 'Pending%' THEN 1 ELSE 0 END) AS pending_count
        FROM leave_requests
        WHERE EXTRACT(YEAR FROM start_date) = ?
        GROUP BY user_id
      ) lr ON lr.user_id = p.user_id
      LEFT JOIN (
          SELECT employee_id, 
                 SUM(CASE WHEN UPPER(leave_type) IN ('ANNUAL LEAVE', 'ANNUAL & EMERGENCY LEAVE', 'ANNUAL/EMERGENCY LEAVE', 'CUTI TAHUNAN') THEN adjustment_days ELSE 0 END) AS total_adjustment,
                 SUM(CASE WHEN UPPER(leave_type) IN ('SICK LEAVE', 'SICK LEAVE (MC)', 'MEDICAL LEAVE', 'CUTI SAKIT') THEN adjustment_days ELSE 0 END) AS medical_adj,
                 SUM(CASE WHEN UPPER(leave_type) IN ('REPLACEMENT LEAVE', 'CUTI GANTI') THEN adjustment_days ELSE 0 END) AS replacement_adj
          FROM leave_balance_adjustments
          WHERE COALESCE(year, EXTRACT(YEAR FROM COALESCE(created_at, CURRENT_TIMESTAMP))::int) = ?
          GROUP BY employee_id
        ) adj ON adj.employee_id = p.user_id
        ${whereClause}
      ORDER BY p.full_name ASC
      `,
      [targetYear, targetYear, targetYear, ...params]
    );

    const entitlements = rows.map((row) => ({
      ...row,
      total_entitled: Number(row.total_entitled || (Number(row.balance || 0) + Number(row.annual_days_used || 0))),
      balance: Number(row.balance || 0),
      pending: Number(row.pending || 0),
      annual_days_used: Number(row.annual_days_used || 0),
      year: Number(row.year_value || new Date().getFullYear())
    }));

    const summary = {
      totalEmployees: entitlements.length,
      carryForwardEligible: entitlements.filter((row) => row.balance > 0).length,
      pendingAdjustments: entitlements.filter((row) => row.status === "Pending").length,
      expiringSoon: entitlements.filter((row) => row.balance <= 4).length
    };

    res.json({ success: true, entitlements, data: entitlements, summary });
  } catch (err) {
    console.error("Leave entitlements error:", err);
    res.status(500).json({ success: false, error: err.message });
  }
});

// ===============================
// LEAVE REQUESTS
// ===============================

// ===============================
// LEAVE ADJUSTMENTS
// ===============================
app.post("/api/profiles/:userId/leave-adjustments", async (req, res) => {
  const userId = safeString(req.params.userId);
  const leaveType = safeString(req.body?.leaveType);
  const adjustmentDays = Number(req.body?.adjustmentDays);
  const reason = safeString(req.body?.reason);
  const approvedBy = safeString(req.body?.approvedBy);
  const rawYear = req.body?.year !== undefined && req.body?.year !== null && req.body?.year !== ""
    ? parseInt(String(req.body.year), 10)
    : new Date().getFullYear();
  const targetYear = Number.isFinite(rawYear) && rawYear >= 2000 && rawYear <= 2100
    ? rawYear
    : new Date().getFullYear();

  if (!userId || !leaveType || !Number.isFinite(adjustmentDays)) {
    return res.status(400).json({ error: "Invalid input format" });
  }
  const roundedAdj = Math.round(adjustmentDays * 10) / 10;

  try {
    // Insert into leave_balance_adjustments scoped to targetYear so past/future years stay independent
    await pool.query(
      `INSERT INTO leave_balance_adjustments (employee_id, leave_type, adjustment_days, reason, approved_by, year)
       VALUES (?, ?, ?, ?, ?, ?)`,
      [userId, leaveType, roundedAdj, reason, approvedBy || 'Admin', targetYear]
    );

    const [adjEmpRows] = await pool.query("SELECT full_name FROM profiles WHERE user_id = ? LIMIT 1", [userId]).catch(() => [[]]);
    const adjEmpName = adjEmpRows?.[0]?.full_name || userId;
    const adjCompId = await resolveCompanyIdForUser(pgPool, userId, req.companyId);
    await recordSystemAudit(req, {
      category: 'PERSONNEL_ENTITLEMENT_ADJUST',
      description: `Adjusted ${leaveType} by ${roundedAdj > 0 ? '+' : ''}${roundedAdj} day(s) for ${adjEmpName} (${userId}) [${targetYear}]${reason ? ` — Reason: ${reason}` : ''}`,
      newValues: {
        user_id: userId,
        full_name: adjEmpName,
        leave_type: leaveType,
        adjustment_days: roundedAdj,
        year: targetYear,
        reason: reason || null,
      },
      companyId: adjCompId,
    });

    res.json({ message: "Leave adjustment applied successfully", year: targetYear });
  } catch (error) {
    console.error("Error applying leave adjustment:", error);
    res.status(500).json({ error: "Internal Server Error" });
  }
});

async function getAnnualLeaveBalanceForUser(userId, targetYear = null) {
  if (!userId) return null;
  try {
    const resolvedYear = parseInt(String(targetYear || ""), 10) || new Date().getFullYear();
    const [profile] = await pool.query(
      `SELECT ${getEffectiveAnnualEntitlementSql("p", String(resolvedYear))} AS annual_leave_entitlement FROM profiles p WHERE p.user_id = ? LIMIT 1`,
      [userId]
    );
    if (!profile.length) return null;

    const baseAnnual = parseFloat(profile[0].annual_leave_entitlement ?? 14);

    const [adjustments] = await pool.query(
      `SELECT leave_type, SUM(adjustment_days) AS total_adj
       FROM leave_balance_adjustments
       WHERE employee_id = ?
         AND COALESCE(year, EXTRACT(YEAR FROM COALESCE(created_at, CURRENT_TIMESTAMP))::int) = ?
       GROUP BY leave_type`,
      [userId, resolvedYear]
    );
    let annualAdj = 0;
    for (const row of adjustments) {
      if (['Annual Leave', 'Annual & Emergency Leave', 'Annual/Emergency Leave', 'Cuti Tahunan'].includes(row.leave_type)) {
        annualAdj += parseFloat(row.total_adj || 0);
      }
    }

    const [usedLeaves] = await pool.query(
      `SELECT leave_type, SUM(days) AS total_used
       FROM leave_requests
       WHERE user_id = ? AND status = 'Approved'
         AND EXTRACT(YEAR FROM start_date) = ?
       GROUP BY leave_type`,
      [userId, resolvedYear]
    );
    let annualUsed = 0;
    for (const row of usedLeaves) {
      if (['Annual Leave', 'Annual & Emergency Leave', 'Annual/Emergency Leave', 'Cuti Tahunan'].includes(row.leave_type)) {
        annualUsed += parseFloat(row.total_used || 0);
      }
    }

    return Math.max(baseAnnual + annualAdj - annualUsed, 0);
  } catch (err) {
    console.warn("getAnnualLeaveBalanceForUser warning:", err.message);
    return null;
  }
}

app.get(["/api/profiles/:userId/leave-balance", "/api/leave-balance/:userId"], async (req, res) => {
  const userId = safeString(req.params.userId);
  const requestedYear = parseInt(String(req.query.year || ""), 10) || new Date().getFullYear();
  try {
    const compFilter = getCompanyUserSqlFilter(req, "p.user_id");
    // 1. Get Base Entitlements
    const [profile] = await pool.query(
      `SELECT ${getEffectiveAnnualEntitlementSql("p", String(requestedYear))} AS annual_leave_entitlement, ${getEffectiveMedicalEntitlementSql("p", String(requestedYear))} AS medical_leave_entitlement FROM profiles p WHERE p.user_id = ? ${compFilter}`,
      [userId]
    );
    if (!profile.length) {
      return res.json({
        success: true,
        year: requestedYear,
        data: {
          annual: { base: 0, adjustment: 0, used: 0, balance: 0 },
          medical: { base: 0, adjustment: 0, used: 0, balance: 0 },
          replacement: { base: 0, adjustment: 0, used: 0, balance: 0 }
        },
        balances: { annual: 0, medical: 0, replacement: 0 }
      });
    }
    
    const baseAnnual = parseFloat(profile[0].annual_leave_entitlement ?? 14);
    const baseMedical = parseFloat(profile[0].medical_leave_entitlement ?? 14);

    // 2. Get Manual Adjustments for target year
    const [adjustments] = await pool.query(`
      SELECT leave_type, SUM(adjustment_days) as total_adj
      FROM leave_balance_adjustments
      WHERE employee_id = ?
        AND COALESCE(year, EXTRACT(YEAR FROM COALESCE(created_at, CURRENT_TIMESTAMP))::int) = ?
      GROUP BY leave_type
    `, [userId, requestedYear]);

    let annualAdj = 0;
    let medicalAdj = 0;
    let replacementAdj = 0;

    for (const row of adjustments) {
      if (['Annual Leave', 'Annual & Emergency Leave', 'Annual/Emergency Leave', 'Cuti Tahunan'].includes(row.leave_type)) {
        annualAdj += parseFloat(row.total_adj);
      } else if (['Sick Leave', 'Medical Leave', 'Cuti Sakit'].includes(row.leave_type)) {
        medicalAdj += parseFloat(row.total_adj);
      } else if (['Replacement Leave', 'Cuti Ganti'].includes(row.leave_type)) {
        replacementAdj += parseFloat(row.total_adj);
      }
    }

    // 3. Get Used Leaves (Approved for target year)
    const [usedLeaves] = await pool.query(`
      SELECT leave_type, SUM(days) as total_used
      FROM leave_requests
      WHERE user_id = ? AND status = 'Approved'
        AND EXTRACT(YEAR FROM start_date) = ?
      GROUP BY leave_type
    `, [userId, requestedYear]);

    let annualUsed = 0;
    let medicalUsed = 0;
    let replacementUsed = 0;

    for (const row of usedLeaves) {
      if (['Annual Leave', 'Annual & Emergency Leave', 'Annual/Emergency Leave', 'Cuti Tahunan'].includes(row.leave_type)) {
        annualUsed += parseFloat(row.total_used);
      } else if (['Sick Leave', 'Medical Leave', 'Cuti Sakit'].includes(row.leave_type)) {
        medicalUsed += parseFloat(row.total_used);
      } else if (['Replacement Leave', 'Cuti Ganti'].includes(row.leave_type)) {
        replacementUsed += parseFloat(row.total_used);
      }
    }

    const annualBal = Math.max(baseAnnual + annualAdj - annualUsed, 0);
    const medicalBal = Math.max(baseMedical + medicalAdj - medicalUsed, 0);
    const replacementBal = Math.max(replacementAdj - replacementUsed, 0);

    res.json({
      success: true,
      data: {
        annual: {
          base: baseAnnual,
          adjustment: annualAdj,
          used: annualUsed,
          balance: annualBal
        },
        medical: {
          base: baseMedical,
          adjustment: medicalAdj,
          used: medicalUsed,
          balance: medicalBal
        },
        replacement: {
          base: 0,
          adjustment: replacementAdj,
          used: replacementUsed,
          balance: replacementBal
        }
      },
      balances: {
        annual: annualBal,
        medical: medicalBal,
        replacement: replacementBal
      }
    });

  } catch (error) {
    console.error("Error fetching leave balance:", error);
    res.status(500).json({ error: "Internal Server Error" });
  }
});// --- Replacement Leaves ---
app.get("/api/replacement-leaves", async (req, res) => {
  try {
    const compFilter = getCompanyUserSqlFilter(req, "p.user_id");
    const [rows] = await pool.query(`
      SELECT r.*, p.full_name as employee_name 
      FROM replacement_leave_requests r
      JOIN profiles p ON p.user_id = r.employee_id
      WHERE 1=1 ${compFilter}
      ORDER BY r.leave_date DESC
    `);
    res.json({ success: true, data: rows });
  } catch (error) {
    console.error("Error fetching replacement leaves:", error);
    res.status(500).json({ success: false, error: "Database error" });
  }
});

// Run this job daily at 00:05 MYT or when explicitly requested
app.post("/api/replacement-leaves/validate", async (req, res) => {
  try {
    const summary = await validateReplacementLeaves();
    await recordSystemAudit(req, {
      category: 'APPROVAL_REPLACEMENT_LEAVE',
      description: `Validated replacement leaves: ${summary.processed} processed (${summary.passed} passed, ${summary.failed} failed)`,
      newValues: summary,
      companyId: req.companyId || 1,
    });
    res.json({
      success: true,
      message: "Validation triggered successfully",
      processed_count: summary.processed,
      validated_count: summary.passed,
      passed_count: summary.passed,
      failed_count: summary.failed,
    });
  } catch (error) {
    console.error(error);
    res.status(500).json({ success: false, error: "Validation failed" });
  }
});

async function resolveCompanyNameForEmployee(userId) {
  try {
    const [compRows] = await pool.query(
      `SELECT c.company_name
       FROM profiles p
       LEFT JOIN LATERAL (
         SELECT b1.company_id
         FROM branches b1
         WHERE UPPER(b1.code) = UPPER(p.branch)
         ORDER BY CASE WHEN b1.company_id = 1 THEN 0 ELSE 1 END, b1.id ASC
         LIMIT 1
       ) b ON TRUE
       LEFT JOIN companies c ON c.id = (
         CASE WHEN UPPER(COALESCE(p.branch, '')) LIKE 'RV%' THEN 3
              ELSE COALESCE(
                (SELECT cur.company_id FROM company_user_roles cur WHERE cur.user_id = p.user_id AND cur.status = 'active' ORDER BY cur.company_id DESC LIMIT 1),
                b.company_id,
                CASE WHEN UPPER(COALESCE(p.branch, '')) = 'RAYRENT' THEN 2 ELSE 1 END
              )
         END
       )
       WHERE p.user_id = ?
       LIMIT 1`,
      [userId]
    );
    return compRows?.[0]?.company_name || "";
  } catch (_err) {
    return "";
  }
}

async function fetchReplacementMetaForLeave(leaveId, fallbackLeaveData = null) {
  try {
    const [repRows] = await pool.query(
      `SELECT replacement_date, validation_status
       FROM replacement_leave_requests
       WHERE leave_request_id = ?
       ORDER BY replacement_date ASC`,
      [leaveId]
    );
    if (repRows && repRows.length > 0) {
      const replacement_dates = repRows
        .map((r) => toDateStr(r.replacement_date))
        .filter(Boolean);
      const statuses = repRows.map((r) => String(r.validation_status || "").trim());
      const lowerSet = new Set(statuses.map((s) => s.toLowerCase()));
      let replacement_validation_status = statuses[0] || "Pending";
      if (lowerSet.has("failed")) {
        replacement_validation_status = "Failed";
      } else if (
        statuses.length > 0 &&
        statuses.every((s) => ["passed", "validated"].includes(s.toLowerCase()))
      ) {
        replacement_validation_status = "Passed";
      } else if (
        statuses.length > 0 &&
        statuses.every((s) => ["cancelled", "canceled"].includes(s.toLowerCase()))
      ) {
        replacement_validation_status = "Cancelled";
      } else if (
        lowerSet.has("awaiting replacement date") ||
        lowerSet.has("waiting for replacement date") ||
        lowerSet.has("pending")
      ) {
        replacement_validation_status = "Pending";
      }
      return { replacement_dates, replacement_validation_status };
    }
  } catch (err) {
    console.warn("Could not fetch replacement leave metadata:", err.message);
  }
  const fallbackStatus = String(fallbackLeaveData?.status || "").trim().toLowerCase();
  return {
    replacement_dates: [],
    replacement_validation_status:
      fallbackStatus === "rejected" || fallbackStatus === "cancelled" ? "Cancelled" : "Pending",
  };
}

/**
 * Independently evaluates a single replacement_leave_requests row against Malaysia-time attendance.
 * Never mutates leave_requests.status (Approval Status remains independent of Replacement Validation).
 */
async function evaluateAndNotifyReplacementLeave(repRow, { allowFailWithoutClockOut = false } = {}) {
  if (!repRow || !repRow.id) return { skipped: true };

  let parentLeave = null;
  if (repRow.leave_request_id) {
    const [lrRows] = await pool.query(
      `SELECT lr.leave_id, lr.status, lr.telegram_message_id, p.full_name, p.branch, p.department
       FROM leave_requests lr
       JOIN profiles p ON p.user_id = lr.user_id
       WHERE lr.leave_id = ?
       LIMIT 1`,
      [repRow.leave_request_id]
    );
    parentLeave = lrRows?.[0] || null;
    const parentStatusLower = String(parentLeave?.status || "").trim().toLowerCase();
    if (parentStatusLower === "rejected" || parentStatusLower === "cancelled" || parentStatusLower === "canceled") {
      await pool.query(
        `UPDATE replacement_leave_requests SET validation_status = 'Cancelled' WHERE id = ?`,
        [repRow.id]
      );
      return { skipped: true, reason: "parent_leave_not_active" };
    }
  }

  let empProfile = parentLeave;
  if (!empProfile) {
    const [pRows] = await pool.query(
      `SELECT full_name, branch, department FROM profiles WHERE user_id = ? LIMIT 1`,
      [repRow.employee_id]
    );
    empProfile = pRows?.[0] || {};
  }

  const repDateStr = toDateStr(repRow.replacement_date);
  if (!repDateStr) return { skipped: true };

  const [attRows] = await pool.query(
    `SELECT clock_in, clock_out
     FROM attendances
     WHERE user_id = ?
       AND (clock_in AT TIME ZONE 'Asia/Kuala_Lumpur')::date = ?::date
     ORDER BY clock_in ASC`,
    [repRow.employee_id, repDateStr]
  );

  const completedRows = (attRows || []).filter((a) => a.clock_in && a.clock_out);
  if (completedRows.length === 0 && !allowFailWithoutClockOut) {
    return { skipped: true, reason: "awaiting_clock_out" };
  }

  const earliestClockIn = attRows && attRows.length > 0 ? attRows[0].clock_in : null;
  let latestClockOut = null;
  let totalMs = 0;
  for (const row of completedRows) {
    const ciMs = new Date(row.clock_in).getTime();
    const coMs = new Date(row.clock_out).getTime();
    if (Number.isFinite(ciMs) && Number.isFinite(coMs) && coMs > ciMs) {
      totalMs += coMs - ciMs;
    }
    if (!latestClockOut || new Date(row.clock_out) > new Date(latestClockOut)) {
      latestClockOut = row.clock_out;
    }
  }

  const rawHours = totalMs / (1000 * 60 * 60);
  const actualHours = Number(rawHours.toFixed(2));
  const workingHoursFormatted = formatWorkingHoursDuration(rawHours);
  const reqNum = Number(repRow.required_hours);
  const requiredHours = Number.isFinite(reqNum) && reqNum > 0 ? reqNum : 4;
  const reqDisplayNum = Number.isInteger(requiredHours)
    ? String(requiredHours)
    : String(Number(requiredHours.toFixed(2)));

  let attendanceStatus = "Absent";
  if (completedRows.length > 0) {
    attendanceStatus = "Present";
  } else if (attRows && attRows.length > 0) {
    attendanceStatus = "Clocked In (No Clock Out)";
  }

  const isPassed = rawHours >= requiredHours;
  const nextValidationStatus = isPassed ? "Passed" : "Failed";
  let validationNotes = null;
  if (!isPassed) {
    if (attendanceStatus === "Absent") {
      validationNotes = `Staff did not clock in on the Replacement Date (minimum ${reqDisplayNum} working hours required for Replacement Leave).`;
    } else if (attendanceStatus === "Clocked In (No Clock Out)") {
      validationNotes = `Staff clocked in without clocking out on the Replacement Date (minimum ${reqDisplayNum} working hours required for Replacement Leave).`;
    } else {
      validationNotes = `Staff did not fulfill the minimum ${reqDisplayNum} working hours required for Replacement Leave.`;
    }
  }

  await pool.query(
    `UPDATE replacement_leave_requests
     SET validation_status = ?,
         actual_hours = ?,
         working_hours_formatted = ?,
         clock_in_at = ?,
         clock_out_at = ?,
         attendance_status = ?,
         validation_notes = ?,
         validated_at = CURRENT_TIMESTAMP
     WHERE id = ?`,
    [
      nextValidationStatus,
      actualHours,
      workingHoursFormatted,
      earliestClockIn,
      latestClockOut,
      attendanceStatus,
      validationNotes,
      repRow.id,
    ]
  );

  // Send Telegram compliance notification if outcome changed or hasn't been sent yet
  const prevNotified = String(repRow.telegram_notified_status || "").trim().toLowerCase();
  if (prevNotified !== nextValidationStatus.toLowerCase()) {
    try {
      const companyName = await resolveCompanyNameForEmployee(repRow.employee_id);
      const tgRes = await sendReplacementLeaveValidationTelegramNotification(
        {
          employee_id: repRow.employee_id,
          full_name: empProfile?.full_name || repRow.employee_id,
          company_name: companyName,
          branch: empProfile?.branch || "",
          department: empProfile?.department || "",
          replacement_date: repDateStr,
          attendance_status: attendanceStatus,
          clock_in_at: earliestClockIn,
          clock_out_at: latestClockOut,
          actual_hours: actualHours,
          working_hours_formatted: workingHoursFormatted,
          required_hours: requiredHours,
          validation_status: nextValidationStatus,
          validation_notes: validationNotes,
          telegram_message_id: parentLeave?.telegram_message_id || null,
        },
        { replyToMessageId: parentLeave?.telegram_message_id || null }
      );
      if (tgRes && !tgRes.skipped) {
        await pool.query(
          `UPDATE replacement_leave_requests SET telegram_notified_status = ? WHERE id = ?`,
          [nextValidationStatus, repRow.id]
        ).catch(() => {});
      }
    } catch (tgErr) {
      console.error(
        "Failed to send Replacement Leave validation Telegram alert:",
        tgErr?.response?.data || tgErr.message
      );
    }
  }

  return {
    id: repRow.id,
    validation_status: nextValidationStatus,
    actual_hours: actualHours,
    working_hours_formatted: workingHoursFormatted,
  };
}

async function validateReplacementLeaves() {
  console.log("Running end-of-day replacement leave validation (MYT)...");
  // Only evaluate past replacement dates (< today MYT) so staff are never falsely failed mid-day
  const [rows] = await pool.query(
    `SELECT *
     FROM replacement_leave_requests
     WHERE validation_status IN ('Pending', 'Awaiting Replacement Date', 'Waiting for Replacement Date')
       AND replacement_date < (CURRENT_TIMESTAMP AT TIME ZONE 'Asia/Kuala_Lumpur')::date`
  );

  let processed = 0;
  let passed = 0;
  let failed = 0;

  for (const r of rows) {
    try {
      const res = await evaluateAndNotifyReplacementLeave(r, { allowFailWithoutClockOut: true });
      if (!res?.skipped) {
        processed++;
        if (res.validation_status === "Passed") passed++;
        else if (res.validation_status === "Failed") failed++;
      }
    } catch (rowErr) {
      console.error(`Failed to validate replacement leave #${r.id}:`, rowErr.message);
    }
  }

  console.log(
    `Replacement leave validation finished: processed=${processed}, passed=${passed}, failed=${failed}`
  );
  return { processed, passed, failed };
}

// Scheduled Cron Job
const cron = require('node-cron');

const AUTO_REJECT_LEAVE_NOTE =
  'Automatically rejected because the leave was not approved before the leave start date.';
let inFlightAutoRejectPromise = null;
let lastAutoRejectCheckedDateStr = '';
let lastAutoRejectCheckedAt = 0;

async function runAutoRejectPendingLeavesPass() {
  const todayMyt = getMalaysiaTodayDateStr();
  try {
    const [expiredRows] = await pool.query(
      `SELECT leave_id, user_id, status
       FROM leave_requests
       WHERE (status ILIKE 'Pending%' OR status ILIKE 'Awaiting%')
         AND start_date::date <= ?::date`,
      [todayMyt]
    );

    lastAutoRejectCheckedDateStr = todayMyt;
    lastAutoRejectCheckedAt = Date.now();

    if (!expiredRows || expiredRows.length === 0) {
      return { rejectedCount: 0 };
    }

    let rejectedCount = 0;
    for (const row of expiredRows) {
      const leaveId = row.leave_id;
      const priorStatus = String(row.status || '');
      const pendingRoleLabel =
        priorStatus
          .replace(/^(Pending|Awaiting)\s+/i, '')
          .replace(/\s+Approval$/i, '')
          .trim() || 'System';

      const [updatedRows] = await pool.query(
        `UPDATE leave_requests
         SET status = 'Rejected',
             approver_note = ?,
             updated_at = NOW()
         WHERE leave_id = ?
           AND (status ILIKE 'Pending%' OR status ILIKE 'Awaiting%')
         RETURNING leave_id, user_id`,
        [AUTO_REJECT_LEAVE_NOTE, leaveId]
      );

      if (!updatedRows || updatedRows.length === 0) continue;
      rejectedCount++;

      try {
        await pool.query(
          `UPDATE replacement_leave_requests
           SET validation_status = 'Cancelled'
           WHERE leave_request_id = ?
             AND validation_status IN ('Pending', 'Awaiting Replacement Date', 'Waiting for Replacement Date')`,
          [leaveId]
        );
      } catch (_repErr) {}

      try {
        const [existingRej] = await pool.query(
          `SELECT id FROM leave_approvals WHERE leave_id = ? AND LOWER(status) = 'rejected' LIMIT 1`,
          [leaveId]
        );
        if (!existingRej || existingRej.length === 0) {
          await pool.query(
            `INSERT INTO leave_approvals (leave_id, approver_id, approver_role, status, remarks)
             VALUES (?, ?, ?, 'Rejected', ?)`,
            [leaveId, 'SYSTEM', String(pendingRoleLabel).slice(0, 50), AUTO_REJECT_LEAVE_NOTE]
          );
        }
      } catch (_apprErr) {}

      try {
        await logLeaveDiscussionSystemActivity(
          leaveId,
          'System automatically rejected the leave because it was not approved before the leave start date.'
        );
        await logLeaveDiscussionSystemActivity(leaveId, 'Leave request closed.');
      } catch (_discErr) {}

      try {
        broadcastPresenceUpdate({
          type: 'leave-status',
          leaveId,
          status: 'Rejected',
          userId: row.user_id,
        });
      } catch (_bcastErr) {}

      // Sync Telegram card/reply so auto-rejected leaves do not stay Pending in Telegram
      syncLeaveRequestTelegramStatus(leaveId, {
        approverId: 'SYSTEM',
        approverRole: 'System',
        remarks: AUTO_REJECT_LEAVE_NOTE,
      }).catch((tgErr) => {
        console.warn('Auto-reject Telegram sync warning:', tgErr?.message || tgErr);
      });
    }

    if (rejectedCount > 0) {
      console.log(`Auto-rejected ${rejectedCount} pending leave request(s) with start_date <= ${todayMyt}.`);
    }
    return { rejectedCount };
  } catch (error) {
    console.error('Error auto-rejecting pending leaves:', error);
    return { rejectedCount: 0, error: error.message };
  }
}

const pendingLeaveTelegramInitPromises = new Map();
const inFlightLeaveTelegramSyncIds = new Set();
let leaveTelegramColumnsEnsured = false;
let inFlightLeaveTelegramReconcilePromise = null;

async function ensureLeaveTelegramTrackingColumns() {
  if (leaveTelegramColumnsEnsured) return;
  try {
    await pool.query(`ALTER TABLE leave_requests ADD COLUMN IF NOT EXISTS telegram_message_id BIGINT`);
    await pool.query(`ALTER TABLE leave_requests ADD COLUMN IF NOT EXISTS telegram_notified_status VARCHAR(120)`);
    await pool.query(`ALTER TABLE leave_requests ADD COLUMN IF NOT EXISTS telegram_status_message_id BIGINT`);
    await pool.query(`ALTER TABLE leave_requests ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ DEFAULT CURRENT_TIMESTAMP`);
    leaveTelegramColumnsEnsured = true;
  } catch (err) {
    console.warn("ensureLeaveTelegramTrackingColumns warning:", err.message);
  }
}

async function syncLeaveRequestTelegramStatus(
  leaveId,
  { approverId = null, approverRole = "", remarks = "" } = {}
) {
  const key = String(leaveId || "").trim();
  if (!key) return { ok: false, skipped: true };

  // Wait briefly if POST /api/leave-requests is still sending/saving initial telegram_message_id
  const pendingInit = pendingLeaveTelegramInitPromises.get(key);
  if (pendingInit) {
    try {
      await Promise.race([
        pendingInit,
        new Promise((resolve) => setTimeout(resolve, 15000)),
      ]);
    } catch (_) {}
  }

  if (inFlightLeaveTelegramSyncIds.has(key)) {
    return { ok: false, inFlight: true };
  }

  inFlightLeaveTelegramSyncIds.add(key);
  try {
    await ensureLeaveTelegramTrackingColumns();

    const [fullLeaveRows] = await pool.query(
      `SELECT lr.*, p.full_name as employee_name, p.email as employee_email, p.branch, p.department, COALESCE(lr.phone, p.phone, '') AS phone
       FROM leave_requests lr
       JOIN profiles p ON p.user_id = lr.user_id
       WHERE lr.leave_id = ?
       LIMIT 1`,
      [leaveId]
    );

    if (!fullLeaveRows || fullLeaveRows.length === 0) {
      return { ok: false, notFound: true };
    }

    const leaveData = fullLeaveRows[0];
    const currentStatus = String(leaveData.status || "").trim();
    const notifiedStatus = String(leaveData.telegram_notified_status || "").trim();
    if (notifiedStatus && notifiedStatus === currentStatus) {
      return { ok: true, alreadySynced: true };
    }

    let companyId = null;
    let companyName = "";
    const [compRows] = await pool.query(
      `SELECT c.id AS company_id, c.company_name
       FROM profiles p
       LEFT JOIN LATERAL (
         SELECT b1.company_id
         FROM branches b1
         WHERE UPPER(b1.code) = UPPER(p.branch)
         ORDER BY CASE WHEN b1.company_id = 1 THEN 0 ELSE 1 END, b1.id ASC
         LIMIT 1
       ) b ON TRUE
       LEFT JOIN companies c ON c.id = (
         CASE WHEN UPPER(COALESCE(p.branch, '')) LIKE 'RV%' THEN 3
              ELSE COALESCE(
                (SELECT cur.company_id FROM company_user_roles cur WHERE cur.user_id = p.user_id AND cur.status = 'active' ORDER BY cur.company_id DESC LIMIT 1),
                b.company_id,
                CASE WHEN UPPER(COALESCE(p.branch, '')) = 'RAYRENT' THEN 2 ELSE 1 END
              )
         END
       )
       WHERE p.user_id = ?
       LIMIT 1`,
      [leaveData.user_id]
    );
    companyId = compRows?.[0]?.company_id || null;
    companyName = compRows?.[0]?.company_name || "";

    let effectiveApproverId = approverId || leaveData.approver_id || null;
    let effectiveApproverRole = approverRole || "";
    let effectiveRemarks = remarks || leaveData.approver_note || "";

    if (!effectiveApproverId || !effectiveApproverRole) {
      try {
        const [apprRows] = await pool.query(
          `SELECT approver_id, approver_role, remarks
           FROM leave_approvals
           WHERE leave_id = ?
           ORDER BY created_at DESC, id DESC
           LIMIT 1`,
          [leaveId]
        );
        if (apprRows && apprRows.length > 0) {
          if (!effectiveApproverId) effectiveApproverId = apprRows[0].approver_id || null;
          if (!effectiveApproverRole) effectiveApproverRole = apprRows[0].approver_role || "";
          if (!effectiveRemarks) effectiveRemarks = apprRows[0].remarks || "";
        }
      } catch (_) {}
    }

    let approverName = "";
    let resolvedApproverRole = "";
    if (String(effectiveApproverId || "").toUpperCase() === "SYSTEM") {
      approverName = "System";
      resolvedApproverRole = "Automated Policy";
    } else if (effectiveApproverId || effectiveApproverRole) {
      const info = await resolveApproverDisplayInfo(
        effectiveApproverId,
        effectiveApproverRole,
        companyId
      );
      approverName = info.approverName;
      resolvedApproverRole = info.approverRole;
    }

    let balanceDays = null;
    if (isAnnualOrEmergencyLeave(leaveData.leave_type)) {
      const leaveStartYear = leaveData.start_date ? new Date(leaveData.start_date).getFullYear() : new Date().getFullYear();
      balanceDays = await getAnnualLeaveBalanceForUser(leaveData.user_id, Number.isFinite(leaveStartYear) ? leaveStartYear : null);
    }

    let replacementMeta = {};
    if (isReplacementLeave(leaveData.leave_type)) {
      replacementMeta = await fetchReplacementMetaForLeave(leaveId, {
        ...leaveData,
        status: currentStatus,
      });
    }

    const enrichedLeave = {
      ...leaveData,
      full_name: leaveData.employee_name,
      company_name: companyName,
      balance_days: balanceDays,
      ...replacementMeta,
    };

    let tgRes;
    const isStillPending = currentStatus.toLowerCase().startsWith("pending");
    if (!leaveData.telegram_message_id && isStillPending && !effectiveApproverId) {
      tgRes = await sendNewLeaveRequestTelegramNotification(enrichedLeave);
    } else {
      tgRes = await sendLeaveStatusUpdateTelegramNotification(enrichedLeave, {
        nextStatus: currentStatus,
        approverName,
        approverRole: resolvedApproverRole,
        remarks: effectiveRemarks,
        telegramMessageId: leaveData.telegram_message_id || null,
      });
    }

    if (tgRes?.skipped) {
      return { ok: false, skipped: true };
    }

    const returnedMsgId = tgRes?.messageId ? Number(tgRes.messageId) : null;
    const initialMsgId =
      !leaveData.telegram_message_id && Number.isFinite(returnedMsgId) && returnedMsgId > 0
        ? returnedMsgId
        : null;
    const statusMsgId =
      Number.isFinite(returnedMsgId) && returnedMsgId > 0 ? returnedMsgId : null;

    await pool.query(
      `UPDATE leave_requests
       SET telegram_notified_status = ?,
           telegram_message_id = COALESCE(telegram_message_id, ?),
           telegram_status_message_id = COALESCE(?, telegram_status_message_id)
       WHERE leave_id = ?`,
      [currentStatus, initialMsgId, statusMsgId, leaveId]
    );

    return { ok: true, tgRes, status: currentStatus };
  } catch (tgStatusErr) {
    console.error(
      `Failed to sync Telegram leave status for leave ${leaveId}:`,
      tgStatusErr?.response?.data || tgStatusErr.message
    );
    return { ok: false, error: tgStatusErr.message };
  } finally {
    inFlightLeaveTelegramSyncIds.delete(key);
  }
}

async function reconcileLeaveTelegramNotifications() {
  if (inFlightLeaveTelegramReconcilePromise) {
    return inFlightLeaveTelegramReconcilePromise;
  }

  inFlightLeaveTelegramReconcilePromise = (async () => {
    try {
      await ensureLeaveTelegramTrackingColumns();
      const [unsyncedRows] = await pool.query(
        `SELECT leave_id, status, telegram_notified_status, telegram_message_id
         FROM leave_requests
         WHERE telegram_notified_status IS DISTINCT FROM status
           AND COALESCE(updated_at, created_at) >= NOW() - INTERVAL '7 days'
           AND (telegram_message_id IS NOT NULL OR created_at >= NOW() - INTERVAL '2 days')
         ORDER BY leave_id ASC
         LIMIT 25`
      );

      if (!unsyncedRows || unsyncedRows.length === 0) {
        return { syncedCount: 0 };
      }

      let syncedCount = 0;
      for (const row of unsyncedRows) {
        const res = await syncLeaveRequestTelegramStatus(row.leave_id);
        if (res?.ok && !res?.alreadySynced) {
          syncedCount++;
        }
      }
      if (syncedCount > 0) {
        console.log(`[Telegram] Reconciled ${syncedCount} out-of-sync leave notification(s).`);
      }
      return { syncedCount };
    } catch (err) {
      console.warn("reconcileLeaveTelegramNotifications warning:", err.message);
      return { syncedCount: 0, error: err.message };
    } finally {
      inFlightLeaveTelegramReconcilePromise = null;
    }
  })();

  return inFlightLeaveTelegramReconcilePromise;
}

async function autoRejectPendingLeaves({ force = false } = {}) {
  const todayMyt = getMalaysiaTodayDateStr();
  if (
    !force &&
    lastAutoRejectCheckedDateStr === todayMyt &&
    Date.now() - lastAutoRejectCheckedAt < 60000
  ) {
    return inFlightAutoRejectPromise || { rejectedCount: 0, cached: true };
  }
  if (!inFlightAutoRejectPromise) {
    inFlightAutoRejectPromise = runAutoRejectPendingLeavesPass().finally(() => {
      inFlightAutoRejectPromise = null;
    });
  }
  return inFlightAutoRejectPromise;
}

// Immediately auto-reject start-date-reached pending leaves & unpin yesterday's digest at 00:00 Malaysia Time
cron.schedule(
  '0 0 * * *',
  async () => {
    await autoRejectPendingLeaves({ force: true });
    await clearStaleStaffOnLeavePin(getMalaysiaTodayDateStr(), { checkLiveChat: true });
  },
  { timezone: 'Asia/Kuala_Lumpur' }
);

// End-of-day validation runs at 00:05 Malaysia Time (next day) to prevent false mid-day failures
cron.schedule(
  '5 0 * * *',
  async () => {
    await validateReplacementLeaves();
    await reconcileHalfDayAttendanceTracking({ includeYesterday: true });
    await autoRejectPendingLeaves({ force: true });
    await clearStaleStaffOnLeavePin(getMalaysiaTodayDateStr(), { checkLiveChat: true });
  },
  { timezone: 'Asia/Kuala_Lumpur' }
);

// Subsidiary Attendance Verification & Stale Telegram Pin Reconciliation Jobs:
// 1) Auto-Expire unapproved Pending Verification submissions, auto-reject expired pending leaves & reconcile pins + half-day cutoffs (every 5 minutes)
cron.schedule('*/5 * * * *', async () => {
  await autoRejectPendingLeaves();
  await reconcileLeaveTelegramNotifications();
  await attendanceVerificationService.runAttendanceExpiryJob(pgPool, notificationService);
  await reconcileStaffOnLeavePinAndDigest();
  await reconcileHalfDayAttendanceTracking();
});

// 2) Soft-delete expired attendance proof photos after retention window (hourly)
cron.schedule('0 * * * *', async () => {
  await attendanceVerificationService.runPhotoRetentionCleanupJob(pgPool);
});

// Run initial pass shortly after server boot to catch any missed windows (including expired pending leaves, unsynced leave Telegram statuses, past-date Telegram pins & half-day tracking)
setTimeout(() => {
  autoRejectPendingLeaves({ force: true })
    .then(() => reconcileLeaveTelegramNotifications())
    .catch(() => {});
  reconcileStaffOnLeavePinAndDigest({ forceLiveChatCheck: true }).catch(() => {});
  reconcileHalfDayAttendanceTracking({ includeYesterday: true }).catch(() => {});
  attendanceVerificationService.runAttendanceExpiryJob(pgPool, notificationService).catch(() => {});
  attendanceVerificationService.runPhotoRetentionCleanupJob(pgPool).catch(() => {});
}, 5000);

function getMalaysiaTodayDateStr() {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Kuala_Lumpur",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date());
}

function getMalaysiaNowParts() {
  const now = new Date();
  const dateStr = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Kuala_Lumpur",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(now);
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone: "Asia/Kuala_Lumpur",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).formatToParts(now);
  const hour = Number(parts.find((p) => p.type === "hour")?.value ?? 0) % 24;
  const minute = Number(parts.find((p) => p.type === "minute")?.value ?? 0);
  return { dateStr, hour, minute };
}

function toIsoDateOnly(value) {
  if (!value) return "";
  if (typeof value === "string" && /^\d{4}-\d{2}-\d{2}/.test(value.trim())) {
    return value.trim().slice(0, 10);
  }
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return "";
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Kuala_Lumpur",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(d);
}

function isLeaveActiveOnDate(startDate, endDate, targetDateStr = getMalaysiaTodayDateStr()) {
  const start = toIsoDateOnly(startDate);
  const end = toIsoDateOnly(endDate) || start;
  if (!start || !targetDateStr) return false;
  return targetDateStr >= start && targetDateStr <= end;
}

async function ensureTelegramDailyDigestsTable() {
  await pool.query(`
    CREATE TABLE IF NOT EXISTS telegram_daily_digests (
      digest_key VARCHAR(100) PRIMARY KEY,
      digest_date DATE NOT NULL,
      telegram_message_id BIGINT NOT NULL,
      updated_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
    )
  `).catch(() => {});
}

let isReconcilingStaffOnLeave = false;
let lastLiveChatVerifiedDate = "";
let lastLiveChatCheckAt = 0;
let lastProcessedDigestDateStr = "";

async function clearStaleStaffOnLeavePin(
  currentDateStr = getMalaysiaTodayDateStr(),
  { checkLiveChat = true } = {}
) {
  try {
    await ensureTelegramDailyDigestsTable();
    const [existingRows] = await pool.query(
      `SELECT digest_key, digest_date, telegram_message_id
       FROM telegram_daily_digests
       WHERE digest_key LIKE 'staff_on_leave_today%'`
    );

    const unpinnedIds = [];
    for (const row of existingRows || []) {
      const storedDate = toIsoDateOnly(row.digest_date);
      if (storedDate && storedDate < currentDateStr && row.telegram_message_id) {
        const unpinRes = await unpinTelegramMessage(row.telegram_message_id);
        if (unpinRes?.unpinned) {
          unpinnedIds.push(Number(row.telegram_message_id));
          await pool
            .query(`DELETE FROM telegram_daily_digests WHERE digest_key = ?`, [row.digest_key])
            .catch(() => {});
        }
      }
    }

    let liveChatOk = false;
    if (checkLiveChat) {
      const liveRes = await unpinStaleStaffOnLeaveFromChat(currentDateStr);
      liveChatOk = Boolean(liveRes?.ok);
      if (Array.isArray(liveRes?.unpinnedIds)) {
        for (const id of liveRes.unpinnedIds) {
          if (!unpinnedIds.includes(id)) unpinnedIds.push(id);
        }
      }
    }

    return {
      unpinned: unpinnedIds.length > 0,
      unpinnedIds,
      liveChatOk,
    };
  } catch (err) {
    console.warn("Could not clear stale Staff On Leave Today pin:", err.message);
    return { error: err.message, liveChatOk: false };
  }
}

function isDigestLeaveActiveOnDate(leaveRow, targetDateStr) {
  if (!leaveRow || !targetDateStr) return false;
  if (isReplacementLeave(leaveRow.leave_type) && typeof leaveRow.reason === "string") {
    const match = leaveRow.reason.match(/\[CUTI_GANTI_DATA:([\s\S]*?)\]\]/);
    if (match) {
      const cgDates = getCutiGantiDates(leaveRow.reason, null);
      if (cgDates && cgDates.length > 0) {
        return cgDates.includes(targetDateStr);
      }
    }
  }
  return isLeaveActiveOnDate(leaveRow.start_date, leaveRow.end_date, targetDateStr);
}

let staffOnLeaveDigestChain = Promise.resolve();

function sendStaffOnLeaveTodayDigest(targetDateStr = getMalaysiaTodayDateStr()) {
  const run = staffOnLeaveDigestChain.then(
    () => runStaffOnLeaveTodayDigest(targetDateStr),
    () => runStaffOnLeaveTodayDigest(targetDateStr)
  );
  staffOnLeaveDigestChain = run.catch(() => {});
  return run;
}

async function runStaffOnLeaveTodayDigest(targetDateStr = getMalaysiaTodayDateStr()) {
  try {
    await ensureTelegramDailyDigestsTable();

    // Always unpin any past-date pins (< targetDateStr) first, including live Telegram check
    await clearStaleStaffOnLeavePin(targetDateStr, { checkLiveChat: true });

    const todayDigestKey = `staff_on_leave_today:${targetDateStr}`;
    let todayDigest = null;
    try {
      const [digestRows] = await pool.query(
        `SELECT digest_key, digest_date, telegram_message_id
         FROM telegram_daily_digests
         WHERE digest_key IN (?, 'staff_on_leave_today')
         ORDER BY updated_at DESC`,
        [todayDigestKey]
      );
      todayDigest =
        (digestRows || []).find((r) => toIsoDateOnly(r.digest_date) === targetDateStr) || null;
    } catch (_digestReadErr) {}

    const existingMessageId = todayDigest?.telegram_message_id || null;

    const [rawRows] = await pool.query(
      `SELECT
         p.user_id,
         p.full_name,
         p.branch,
         COALESCE(c.company_name, '') AS company_name,
         lr.leave_id,
         lr.leave_type,
         COALESCE(lr.leave_session, 'FULL') AS leave_session,
         COALESCE(lr.start_session, 'FULL') AS start_session,
         COALESCE(lr.end_session, 'FULL') AS end_session,
         lr.days,
         lr.reason,
         lr.cuti_ganti_tarikh,
         lr.start_date,
         lr.end_date
       FROM leave_requests lr
       JOIN profiles p ON p.user_id = lr.user_id
       LEFT JOIN LATERAL (
         SELECT b1.company_id
         FROM branches b1
         WHERE UPPER(b1.code) = UPPER(p.branch)
         ORDER BY CASE WHEN b1.company_id = 1 THEN 0 ELSE 1 END, b1.id ASC
         LIMIT 1
       ) b ON TRUE
       LEFT JOIN companies c ON c.id = (
         CASE WHEN UPPER(COALESCE(p.branch, '')) LIKE 'RV%' THEN 3
              ELSE COALESCE(
                (SELECT cur.company_id FROM company_user_roles cur WHERE cur.user_id = p.user_id AND cur.status = 'active' ORDER BY cur.company_id DESC LIMIT 1),
                b.company_id,
                CASE WHEN UPPER(COALESCE(p.branch, '')) = 'RAYRENT' THEN 2 ELSE 1 END
              )
         END
       )
       WHERE lr.status = 'Approved'
         AND ?::date BETWEEN lr.start_date::date AND lr.end_date::date
       ORDER BY lr.leave_id DESC`,
      [targetDateStr]
    );

    const seenStaffByType = new Map();
    const rows = [];
    for (const row of rawRows || []) {
      if (!isDigestLeaveActiveOnDate(row, targetDateStr)) continue;
      const typeKey = formatDigestLeaveType(row.leave_type);
      const dedupeKey = `${row.user_id}::${typeKey}`;
      const rowDaySession = resolveLeaveDaySession(row, targetDateStr);
      if (seenStaffByType.has(dedupeKey)) {
        const prevEntry = seenStaffByType.get(dedupeKey);
        const prevSession = resolveLeaveDaySession(prevEntry, targetDateStr);
        if (
          prevSession !== "FULL" &&
          (rowDaySession === "FULL" || rowDaySession !== prevSession)
        ) {
          prevEntry.leave_session = "FULL";
          prevEntry.start_session = "FULL";
          prevEntry.end_session = "FULL";
        }
        continue;
      }
      const clonedRow = { ...row };
      seenStaffByType.set(dedupeKey, clonedRow);
      rows.push(clonedRow);
    }

    if (rows.length === 0) {
      if (todayDigest?.telegram_message_id) {
        const unpinRes = await unpinTelegramMessage(todayDigest.telegram_message_id);
        if (unpinRes?.unpinned) {
          await pool
            .query(`DELETE FROM telegram_daily_digests WHERE digest_key IN (?, 'staff_on_leave_today') AND digest_date = ?::date`, [
              todayDigestKey,
              targetDateStr,
            ])
            .catch(() => {});
        }
      }
      lastProcessedDigestDateStr = targetDateStr;
      return { skipped: true, count: 0 };
    }

    const sorted = [...rows].sort((a, b) => {
      const compCmp = String(a.company_name || "").localeCompare(String(b.company_name || ""));
      if (compCmp !== 0) return compCmp;
      return String(a.full_name || "").localeCompare(String(b.full_name || ""));
    });

    const tgRes = await sendStaffOnLeaveTodayTelegramNotification(sorted, targetDateStr, {
      autoPin: true,
      existingMessageId,
      previousMessageId: null,
    });

    if (tgRes?.messageId) {
      await pool
        .query(
          `INSERT INTO telegram_daily_digests (digest_key, digest_date, telegram_message_id, updated_at)
           VALUES (?, ?::date, ?, CURRENT_TIMESTAMP)
           ON CONFLICT (digest_key) DO UPDATE
           SET digest_date = EXCLUDED.digest_date,
               telegram_message_id = EXCLUDED.telegram_message_id,
               updated_at = CURRENT_TIMESTAMP`,
          [todayDigestKey, targetDateStr, tgRes.messageId]
        )
        .catch(() => {});

      if (todayDigest?.digest_key === "staff_on_leave_today") {
        await pool
          .query(`DELETE FROM telegram_daily_digests WHERE digest_key = 'staff_on_leave_today'`)
          .catch(() => {});
      }
      lastProcessedDigestDateStr = targetDateStr;
    }

    return tgRes;
  } catch (err) {
    console.error("Failed to send Staff On Leave Today Telegram digest:", err?.response?.data || err.message);
    return { error: err.message };
  }
}

async function reconcileStaffOnLeavePinAndDigest({ forceLiveChatCheck = false } = {}) {
  if (isReconcilingStaffOnLeave) return;
  isReconcilingStaffOnLeave = true;
  try {
    const { dateStr, hour, minute } = getMalaysiaNowParts();
    const shouldCheckLiveChat =
      forceLiveChatCheck ||
      lastLiveChatVerifiedDate !== dateStr ||
      Date.now() - lastLiveChatCheckAt >= 15 * 60 * 1000;

    const clearRes = await clearStaleStaffOnLeavePin(dateStr, {
      checkLiveChat: shouldCheckLiveChat,
    });
    if (shouldCheckLiveChat && clearRes?.liveChatOk) {
      lastLiveChatVerifiedDate = dateStr;
      lastLiveChatCheckAt = Date.now();
    }

    // If the server started or woke up at/after 08:30 AM MYT and missed the 08:30 cron, catch up once per day.
    // On server boot (forceLiveChatCheck), also refresh any existing digest in-place so format/status changes apply live.
    const isAtOrAfter830 =
      hour > 8 || (hour === 8 && (forceLiveChatCheck ? minute >= 30 : minute >= 31));
    if (isAtOrAfter830 && lastProcessedDigestDateStr !== dateStr) {
      if (forceLiveChatCheck) {
        await sendStaffOnLeaveTodayDigest(dateStr);
      } else {
        const todayKey = `staff_on_leave_today:${dateStr}`;
        const [existingToday] = await pool
          .query(
            `SELECT telegram_message_id FROM telegram_daily_digests
             WHERE (digest_key = ? OR digest_key = 'staff_on_leave_today')
               AND digest_date = ?::date
             LIMIT 1`,
            [todayKey, dateStr]
          )
          .catch(() => [[]]);

        if (existingToday && existingToday.length > 0) {
          lastProcessedDigestDateStr = dateStr;
        } else {
          await sendStaffOnLeaveTodayDigest(dateStr);
        }
      }
    }
  } catch (err) {
    console.warn("Staff On Leave pin reconciliation warning:", err.message);
  } finally {
    isReconcilingStaffOnLeave = false;
  }
}

// Daily Staff On Leave Today Telegram summary: Runs at 08:30 AM Malaysia Time
cron.schedule(
  "30 8 * * *",
  async () => {
    await sendStaffOnLeaveTodayDigest();
  },
  { timezone: "Asia/Kuala_Lumpur" }
);

// ==========================================================
// HALF-DAY LEAVE ATTENDANCE COMPLIANCE TRACKING & TELEGRAM
// Statuses:
//   - Pending Attendance
//   - Working Session In Progress
//   - Attendance Completed
//   - Attendance Incomplete
//   - Leave Verified
// ==========================================================
async function ensureHalfDayAttendanceTrackingTable() {
  await pool.query(`
    CREATE TABLE IF NOT EXISTS half_day_attendance_tracking (
      id SERIAL PRIMARY KEY,
      leave_id INTEGER NOT NULL,
      user_id VARCHAR(100) NOT NULL,
      leave_date DATE NOT NULL,
      half_day_session VARCHAR(20) NOT NULL,
      tracking_status VARCHAR(40) NOT NULL DEFAULT 'Pending Attendance',
      clock_in_at TIMESTAMPTZ,
      clock_out_at TIMESTAMPTZ,
      rest_cutoff_time VARCHAR(16),
      telegram_message_id BIGINT,
      telegram_incomplete_message_id BIGINT,
      telegram_last_stage VARCHAR(30),
      verified_by VARCHAR(100),
      verified_by_name VARCHAR(255),
      verified_at TIMESTAMPTZ,
      notes TEXT,
      updated_at TIMESTAMPTZ DEFAULT CURRENT_TIMESTAMP,
      UNIQUE (leave_id, leave_date)
    )
  `).catch(() => {});
}

function getMytMinutesFromDate(value) {
  if (!value) return null;
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return null;
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone: "Asia/Kuala_Lumpur",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).formatToParts(d);
  const h = Number(parts.find((p) => p.type === "hour")?.value ?? 0) % 24;
  const m = Number(parts.find((p) => p.type === "minute")?.value ?? 0);
  return h * 60 + m;
}

function parseHHMMToMinutes(timeStr, fallbackMinutes) {
  if (!timeStr) return fallbackMinutes;
  const parts = String(timeStr).trim().split(":");
  if (parts.length < 2) return fallbackMinutes;
  const h = parseInt(parts[0], 10);
  const m = parseInt(parts[1], 10);
  if (Number.isNaN(h) || Number.isNaN(m)) return fallbackMinutes;
  return h * 60 + m;
}

async function resolveEmployeeRestSchedule(userId) {
  const defaults = {
    restStart: "13:00",
    restEnd: "14:00",
    restStartMins: 13 * 60,
    restEndMins: 14 * 60,
    amIncompleteCutoffMins: 18 * 60 + 30,
  };
  if (!userId) return defaults;
  try {
    const [rows] = await pool.query(
      `SELECT bs.start_time, bs.end_time
         FROM profiles p
         LEFT JOIN LATERAL (
           SELECT b1.company_id
           FROM branches b1
           WHERE UPPER(b1.code) = UPPER(p.branch)
           ORDER BY CASE WHEN b1.company_id = 1 THEN 0 ELSE 1 END, b1.id ASC
           LIMIT 1
         ) b ON TRUE
         LEFT JOIN work_schedules ws
           ON ws.company_id = COALESCE(
             (SELECT cur.company_id FROM company_user_roles cur WHERE cur.user_id = p.user_id AND cur.status = 'active' ORDER BY cur.is_default DESC, cur.company_id DESC LIMIT 1),
             b.company_id,
             CASE WHEN UPPER(COALESCE(p.branch, '')) LIKE 'RV%' THEN 3 WHEN UPPER(COALESCE(p.branch, '')) = 'RAYRENT' THEN 2 ELSE 1 END
           )
          AND ws.status = 'active'
         JOIN break_schedules bs ON bs.schedule_id = ws.id
        WHERE p.user_id = ?
        ORDER BY ws.id ASC, bs.id ASC
        LIMIT 1`,
      [userId]
    );
    const brk = rows?.[0];
    if (brk && brk.start_time && brk.end_time) {
      const restStart = String(brk.start_time).slice(0, 5);
      const restEnd = String(brk.end_time).slice(0, 5);
      return {
        restStart,
        restEnd,
        restStartMins: parseHHMMToMinutes(restStart, 13 * 60),
        restEndMins: parseHHMMToMinutes(restEnd, 14 * 60),
        amIncompleteCutoffMins: 18 * 60 + 30,
      };
    }
  } catch (_err) {}
  return defaults;
}

function getHalfDayEntriesForLeave(leaveRow) {
  if (!leaveRow) return [];
  const startIso = toIsoDateOnly(leaveRow.start_date || leaveRow.from);
  const endIso = toIsoDateOnly(leaveRow.end_date || leaveRow.to) || startIso;
  if (!startIso) return [];

  const sess = String(leaveRow.leave_session || leaveRow.leaveSession || "").trim().toUpperCase();
  const sSess = String(leaveRow.start_session || leaveRow.startSession || "").trim().toUpperCase();
  const eSess = String(leaveRow.end_session || leaveRow.endSession || "").trim().toUpperCase();

  if (sess === "HALF_PM" || sess === "HALF_AM") {
    return [{ leaveDate: startIso, halfDaySession: sess }];
  }

  if (startIso === endIso) {
    if (sSess === "PM" || eSess === "PM") return [{ leaveDate: startIso, halfDaySession: "HALF_PM" }];
    if (sSess === "AM" || eSess === "AM") return [{ leaveDate: startIso, halfDaySession: "HALF_AM" }];
    return [];
  }

  const out = [];
  if (sSess === "PM" || sSess === "AM") {
    out.push({ leaveDate: startIso, halfDaySession: sSess === "PM" ? "HALF_PM" : "HALF_AM" });
  }
  if (eSess === "PM" || eSess === "AM") {
    out.push({ leaveDate: endIso, halfDaySession: eSess === "PM" ? "HALF_PM" : "HALF_AM" });
  }
  return out;
}

async function ensureHalfDayTrackingRowsForLeave(leaveRow) {
  if (!leaveRow || !leaveRow.leave_id || !leaveRow.user_id) return [];
  const entries = getHalfDayEntriesForLeave(leaveRow);
  if (entries.length === 0) return [];

  await ensureHalfDayAttendanceTrackingTable();
  const restCfg = await resolveEmployeeRestSchedule(leaveRow.user_id);

  for (const entry of entries) {
    await pool
      .query(
        `INSERT INTO half_day_attendance_tracking
           (leave_id, user_id, leave_date, half_day_session, tracking_status, rest_cutoff_time, updated_at)
         VALUES (?, ?, ?::date, ?, 'Pending Attendance', ?, CURRENT_TIMESTAMP)
         ON CONFLICT (leave_id, leave_date) DO UPDATE
           SET half_day_session = EXCLUDED.half_day_session,
               rest_cutoff_time = COALESCE(half_day_attendance_tracking.rest_cutoff_time, EXCLUDED.rest_cutoff_time)`,
        [
          leaveRow.leave_id,
          leaveRow.user_id,
          entry.leaveDate,
          entry.halfDaySession,
          restCfg.restEnd,
        ]
      )
      .catch(() => {});
  }
  return entries;
}

async function notifyHrAdminsOfIncompleteHalfDay({ employeeName, userId, leaveId, leaveDate, halfDaySession }) {
  try {
    const [hrRows] = await pool.query(
      `SELECT DISTINCT p.user_id
         FROM profiles p
         LEFT JOIN user_role ur ON p.user_id = ur.user_id
         LEFT JOIN roles r ON p.role_id = r.id
        WHERE p.status = 'Active'
          AND (
            LOWER(COALESCE(ur.role, '')) IN ('hr_admin', 'managing_director', 'operation_manager')
            OR LOWER(COALESCE(r.name, '')) LIKE '%hr%'
          )`
    );
    const shortTag = halfDaySession === "HALF_AM" ? "AM" : "PM";
    const sessionDesc =
      halfDaySession === "HALF_AM"
        ? "afternoon working session"
        : "morning working session before the rest period";
    for (const hr of hrRows || []) {
      if (!hr.user_id || hr.user_id === userId) continue;
      notificationService
        .createNotification({
          userId: hr.user_id,
          title: `Half Day ${shortTag} Attendance Incomplete`,
          message: `${employeeName} did not complete ${sessionDesc} for Approved Half Day ${shortTag} Leave (${leaveDate}). Pending HR Review.`,
          type: "attendance",
          scope: "team",
          relatedLeaveId: leaveId,
          sendPush: true,
        })
        .catch(() => {});
    }
  } catch (_err) {}
}

let halfDaySyncChain = Promise.resolve();

function syncHalfDayAttendanceForUserDate(userId, targetDateStr = getMalaysiaTodayDateStr(), options = {}) {
  const run = halfDaySyncChain.then(
    () => runSyncHalfDayAttendanceForUserDate(userId, targetDateStr, options),
    () => runSyncHalfDayAttendanceForUserDate(userId, targetDateStr, options)
  );
  halfDaySyncChain = run.catch(() => {});
  return run;
}

async function runSyncHalfDayAttendanceForUserDate(
  userId,
  targetDateStr = getMalaysiaTodayDateStr(),
  { allowIncompleteCheck = false, verifiedBy = null, verifiedByName = null } = {}
) {
  if (!userId || !targetDateStr) return { updated: 0 };
  try {
    await ensureHalfDayAttendanceTrackingTable();

    const [leaveRows] = await pool.query(
      `SELECT lr.leave_id, lr.user_id, lr.leave_type, lr.start_date, lr.end_date, lr.days,
              COALESCE(lr.leave_session, 'FULL') AS leave_session,
              COALESCE(lr.start_session, 'FULL') AS start_session,
              COALESCE(lr.end_session, 'FULL') AS end_session,
              lr.telegram_message_id AS leave_telegram_message_id,
              p.full_name, p.branch, p.department
         FROM leave_requests lr
         JOIN profiles p ON p.user_id = lr.user_id
        WHERE lr.user_id = ?
          AND lr.status = 'Approved'
          AND ?::date BETWEEN lr.start_date::date AND lr.end_date::date
        ORDER BY lr.leave_id ASC`,
      [userId, targetDateStr]
    );

    const halfDayLeaves = (leaveRows || []).filter((lr) => {
      const sess = resolveLeaveDaySession(lr, targetDateStr);
      return sess === "HALF_PM" || sess === "HALF_AM";
    });

    if (halfDayLeaves.length === 0) return { updated: 0 };

    const restCfg = await resolveEmployeeRestSchedule(userId);
    const { dateStr: todayMyt, hour: nowHour, minute: nowMinute } = getMalaysiaNowParts();
    const nowMytMins = nowHour * 60 + nowMinute;

    const [attRows] = await pool.query(
      `SELECT attendance_id, clock_in, clock_out, verification_status,
              clock_in_verification_status, clock_out_verification_status
         FROM attendances
        WHERE user_id = ?
          AND (clock_in AT TIME ZONE 'Asia/Kuala_Lumpur')::date = ?::date
          AND COALESCE(verification_status, 'Approved') NOT IN ('Rejected', 'Expired')
        ORDER BY clock_in ASC`,
      [userId, targetDateStr]
    );

    let updatedCount = 0;

    for (const lr of halfDayLeaves) {
      const halfDaySession = resolveLeaveDaySession(lr, targetDateStr);
      await ensureHalfDayTrackingRowsForLeave(lr);

      const [existingTrackRows] = await pool.query(
        `SELECT * FROM half_day_attendance_tracking
          WHERE leave_id = ? AND leave_date = ?::date
          LIMIT 1`,
        [lr.leave_id, targetDateStr]
      );
      const existingRow = existingTrackRows?.[0] || null;
      if (!existingRow) continue;

      let chosenClockIn = null;
      let chosenClockOut = null;
      let completedWithinWindow = false;
      let windowPassed = false;

      if (halfDaySession === "HALF_PM") {
        // Morning working session: clock in during morning, clock out before/by end of rest period (default 14:00 MYT)
        const morningPunches = (attRows || []).filter((a) => {
          const inMins = getMytMinutesFromDate(a.clock_in);
          return inMins !== null && inMins < restCfg.restEndMins;
        });
        const candidateList = morningPunches.length > 0 ? morningPunches : attRows || [];
        if (candidateList.length > 0) {
          chosenClockIn = candidateList[0].clock_in || null;
          const onTimeOutPunch = candidateList.find((a) => {
            if (!a.clock_out) return false;
            const outMins = getMytMinutesFromDate(a.clock_out);
            return outMins !== null && outMins <= restCfg.restEndMins;
          });
          if (onTimeOutPunch) {
            chosenClockOut = onTimeOutPunch.clock_out;
            completedWithinWindow = true;
          } else {
            const anyOut = candidateList.filter((a) => a.clock_out).slice(-1)[0];
            chosenClockOut = anyOut?.clock_out || null;
          }
        }
        windowPassed =
          targetDateStr < todayMyt ||
          (targetDateStr === todayMyt && nowMytMins >= restCfg.restEndMins);
      } else {
        // HALF_AM: Afternoon working session after morning leave
        const afternoonPunches = (attRows || []).filter((a) => {
          const inMins = getMytMinutesFromDate(a.clock_in);
          return inMins !== null && inMins >= 12 * 60;
        });
        const candidateList = afternoonPunches.length > 0 ? afternoonPunches : attRows || [];
        if (candidateList.length > 0) {
          chosenClockIn = candidateList[0].clock_in || null;
          const lastOut = candidateList.filter((a) => a.clock_out).slice(-1)[0];
          if (lastOut?.clock_out) {
            chosenClockOut = lastOut.clock_out;
            completedWithinWindow = true;
          }
        }
        windowPassed =
          targetDateStr < todayMyt ||
          (targetDateStr === todayMyt && nowMytMins >= restCfg.amIncompleteCutoffMins);
      }

      let nextStatus = existingRow.tracking_status || "Pending Attendance";
      let tgStage = null;

      if (existingRow.tracking_status === "Leave Verified") {
        nextStatus = "Leave Verified";
        if (completedWithinWindow) tgStage = "completed";
      } else if (completedWithinWindow) {
        nextStatus = verifiedBy ? "Leave Verified" : "Attendance Completed";
        tgStage = "completed";
      } else if (allowIncompleteCheck && windowPassed) {
        nextStatus = "Attendance Incomplete";
        tgStage = "incomplete";
      } else if (chosenClockIn && !chosenClockOut) {
        nextStatus = "Working Session In Progress";
        tgStage = "started";
      } else {
        nextStatus = "Pending Attendance";
        tgStage = null;
      }

      const prevStatus = existingRow.tracking_status;
      await pool.query(
        `UPDATE half_day_attendance_tracking
            SET tracking_status = ?,
                clock_in_at = ?,
                clock_out_at = ?,
                rest_cutoff_time = ?,
                verified_by = COALESCE(?, verified_by),
                verified_by_name = COALESCE(?, verified_by_name),
                verified_at = CASE WHEN ?::text IS NOT NULL AND verified_at IS NULL THEN CURRENT_TIMESTAMP ELSE verified_at END,
                updated_at = CURRENT_TIMESTAMP
          WHERE id = ?`,
        [
          nextStatus,
          chosenClockIn,
          completedWithinWindow ? chosenClockOut : chosenClockOut,
          restCfg.restEnd,
          verifiedBy,
          verifiedByName,
          verifiedBy,
          existingRow.id,
        ]
      );

      // Dispatch Telegram update when entering a new stage
      const prevStage = String(existingRow.telegram_last_stage || "").trim().toLowerCase();
      if (tgStage && tgStage !== prevStage) {
        const shouldSkip =
          (tgStage === "started" && prevStage === "completed") ||
          (tgStage === "incomplete" && prevStage === "completed");

        if (!shouldSkip) {
          try {
            const isIncompleteAlert = tgStage === "incomplete";
            const tgRes = await sendHalfDayAttendanceTelegramNotification(
              {
                stage: tgStage,
                tracking_status: nextStatus,
                half_day_session: halfDaySession,
                full_name: lr.full_name || userId,
                user_id: userId,
                leave_date: targetDateStr,
                clock_in_at: chosenClockIn,
                clock_out_at: isIncompleteAlert ? null : chosenClockOut,
                leave_telegram_message_id: lr.leave_telegram_message_id || null,
              },
              {
                existingMessageId: existingRow.telegram_message_id || null,
                replyToMessageId: isIncompleteAlert
                  ? existingRow.telegram_message_id || lr.leave_telegram_message_id || null
                  : lr.leave_telegram_message_id || null,
                forceNewMessage: isIncompleteAlert,
              }
            );

            if (tgRes && !tgRes.skipped) {
              if (isIncompleteAlert) {
                await pool
                  .query(
                    `UPDATE half_day_attendance_tracking
                        SET telegram_incomplete_message_id = COALESCE(?, telegram_incomplete_message_id),
                            telegram_last_stage = 'incomplete',
                            updated_at = CURRENT_TIMESTAMP
                      WHERE id = ?`,
                    [tgRes.messageId || null, existingRow.id]
                  )
                  .catch(() => {});

                await notifyHrAdminsOfIncompleteHalfDay({
                  employeeName: lr.full_name || userId,
                  userId,
                  leaveId: lr.leave_id,
                  leaveDate: targetDateStr,
                  halfDaySession,
                });
              } else {
                await pool
                  .query(
                    `UPDATE half_day_attendance_tracking
                        SET telegram_message_id = COALESCE(?, telegram_message_id),
                            telegram_last_stage = ?,
                            updated_at = CURRENT_TIMESTAMP
                      WHERE id = ?`,
                    [tgRes.messageId || existingRow.telegram_message_id || null, tgStage, existingRow.id]
                  )
                  .catch(() => {});
              }
            }
          } catch (tgHalfErr) {
            console.error(
              "Half-day attendance Telegram notification warning:",
              tgHalfErr?.response?.data || tgHalfErr.message
            );
          }
        }
      }

      if (prevStatus !== nextStatus) {
        updatedCount++;
        broadcastPresenceUpdate({
          type: "leave-status",
          leaveId: lr.leave_id,
          userId,
          halfDayTrackingStatus: nextStatus,
        });
      }
    }

    return { updated: updatedCount };
  } catch (err) {
    console.warn("syncHalfDayAttendanceForUserDate warning:", err.message);
    return { updated: 0, error: err.message };
  }
}

let isReconcilingHalfDayAttendance = false;

async function reconcileHalfDayAttendanceTracking({ includeYesterday = false } = {}) {
  if (isReconcilingHalfDayAttendance) return;
  isReconcilingHalfDayAttendance = true;
  try {
    await ensureHalfDayAttendanceTrackingTable();
    const todayStr = getMalaysiaTodayDateStr();
    const datesToCheck = [todayStr];
    if (includeYesterday) {
      const [yRows] = await pool
        .query(`SELECT (?::date - INTERVAL '1 day')::date AS yesterday`, [todayStr])
        .catch(() => [[]]);
      const yIso = toIsoDateOnly(yRows?.[0]?.yesterday);
      if (yIso) datesToCheck.unshift(yIso);
    }

    for (const dStr of datesToCheck) {
      const [candidates] = await pool.query(
        `SELECT DISTINCT lr.user_id
           FROM leave_requests lr
          WHERE lr.status = 'Approved'
            AND ?::date BETWEEN lr.start_date::date AND lr.end_date::date
            AND (
              UPPER(COALESCE(lr.leave_session, 'FULL')) IN ('HALF_PM', 'HALF_AM')
              OR UPPER(COALESCE(lr.start_session, 'FULL')) IN ('AM', 'PM')
              OR UPPER(COALESCE(lr.end_session, 'FULL')) IN ('AM', 'PM')
            )`,
        [dStr]
      );
      for (const row of candidates || []) {
        if (row?.user_id) {
          await syncHalfDayAttendanceForUserDate(row.user_id, dStr, {
            allowIncompleteCheck: true,
          });
        }
      }
    }
  } catch (err) {
    console.warn("reconcileHalfDayAttendanceTracking warning:", err.message);
  } finally {
    isReconcilingHalfDayAttendance = false;
  }
}

// Half Day PM rest-period cutoff check: Runs at 02:00 PM Malaysia Time (after 1:00–2:00 PM rest period)
cron.schedule(
  "0 14 * * *",
  async () => {
    await reconcileHalfDayAttendanceTracking();
  },
  { timezone: "Asia/Kuala_Lumpur" }
);

// Half Day AM afternoon working-session cutoff check: Runs at 06:30 PM Malaysia Time
cron.schedule(
  "30 18 * * *",
  async () => {
    await reconcileHalfDayAttendanceTracking();
  },
  { timezone: "Asia/Kuala_Lumpur" }
);

// Missing clock-in reminder: Runs at 09:15 AM Monday to Friday (Malaysia Time)
cron.schedule(
  '15 9 * * 1-5',
  async () => {
    try {
      const todayStr = getMalaysiaTodayDateStr();

      // Check if today is an all-company holiday
      const [holidays] = await pool.query(
        `SELECT * FROM company_leave_calendar WHERE status = 'Active' AND ?::date BETWEEN start_date::date AND end_date::date`,
        [todayStr]
      );
      if (holidays.length > 0 && holidays.some((h) => h.applies_to === 'all')) {
        return;
      }

      // Find active employees who have not clocked in today in MYT
      const [unclockedEmps] = await pool.query(
        `SELECT p.user_id, p.full_name
           FROM profiles p
          WHERE p.status = 'Active'
            AND p.user_id NOT IN (
              SELECT DISTINCT user_id
                FROM attendances
               WHERE (clock_in AT TIME ZONE 'Asia/Kuala_Lumpur')::date = ?::date
                 AND COALESCE(verification_status, 'Approved') NOT IN ('Rejected', 'Expired')
            )`,
        [todayStr]
      );

      // Fetch today's approved leaves so Full Day & Half Day AM skip 9:15 AM reminder,
      // while Half Day PM STILL receives a morning working-session reminder!
      const [todayLeaves] = await pool.query(
        `SELECT user_id, start_date, end_date,
                COALESCE(leave_session, 'FULL') AS leave_session,
                COALESCE(start_session, 'FULL') AS start_session,
                COALESCE(end_session, 'FULL') AS end_session
           FROM leave_requests
          WHERE status = 'Approved'
            AND ?::date BETWEEN start_date::date AND end_date::date`,
        [todayStr]
      );

      const leaveByUser = new Map();
      for (const lr of todayLeaves || []) {
        const sess = resolveLeaveDaySession(lr, todayStr);
        const prev = leaveByUser.get(lr.user_id);
        if (!prev || sess === "FULL" || (prev !== sess && prev !== "FULL")) {
          leaveByUser.set(lr.user_id, prev && prev !== sess ? "FULL" : sess);
        }
      }

      for (const emp of unclockedEmps || []) {
        const empSess = leaveByUser.get(emp.user_id);
        if (empSess === "FULL" || empSess === "HALF_AM") continue;

        const isHalfPm = empSess === "HALF_PM";
        await notificationService.createNotification({
          userId: emp.user_id,
          title: isHalfPm ? 'Half Day PM — Morning Clock-In Required' : 'Missing Clock-in Reminder',
          message: isHalfPm
            ? `Hi ${emp.full_name}, your Half Day • Afternoon (PM) leave starts after the rest period. Please clock in and clock out for your morning working session.`
            : `Hi ${emp.full_name}, you haven't clocked in for today yet. Please remember to clock in if you are on duty.`,
          type: 'attendance',
          sendPush: true,
        });
      }
    } catch (err) {
      console.error('Missing clock-in reminder cron error:', err);
    }
  },
  { timezone: 'Asia/Kuala_Lumpur' }
);


function formatDeptForApprover(dept) {
  if (!dept) return "HQ";
  let d = String(dept).trim();
  if (d.toLowerCase() === 'information technology') return 'IT';
  if (/^it$/i.test(d)) return 'IT';
  
  // Remove " Department" or " Dept" from the end if present to keep it short
  d = d.replace(/\b(Department|Dept)\b/ig, '').trim();
  
  return d;
}

app.get("/api/leave-requests", async (req, res) => {
  await ensureHalfDayAttendanceTrackingTable();
  await autoRejectPendingLeaves();
  let userId = safeString(req.query.userId || req.query.user_id);
  const viewerId = safeString(
    req.query.viewerId ||
      req.query.userId ||
      req.query.user_id ||
      req.headers['x-operator-id'] ||
      req.headers['x-user-id']
  );
  const requesterId = safeString(req.query.requesterId);
  const role = safeString(req.query.role);
  let branch = safeString(req.query.branch);
  const date = safeString(req.query.date);
  const department = safeString(req.query.department);

  try {
    const params = [];
    const filters = [];

    const rawCompanyId = req.query.company_id || req.query.companyId || req.companyId;
    let companyId = rawCompanyId ? parseInt(rawCompanyId, 10) : null;

    companyId = await resolveAssureCompanyId(req, companyId);
    const effectiveTargetId = userId || requesterId;
    const scopeLookupUid = viewerId || effectiveTargetId;
    const resolvedScope = await resolveUserScope(req, scopeLookupUid, role);
    const viewerCategory = viewerId
      ? await resolveApproverCategoryFromDb(viewerId, role, companyId)
      : classifyRoleCategory(role, null, null, resolvedScope);
    const normRole = safeLower(role).replace(/\s+/g, "_");
    const rawQueryRoleName = safeString(req.query.roleName || req.query.role_name);
    const effectiveViewerRole =
      viewerCategory && viewerCategory !== "other" ? viewerCategory : normRole;

    // Resolve full viewer DB context when querying as an approval/team viewer (no explicit userId filter)
    let viewerDbScope = "";
    let viewerRoleNames = [];
    let viewerCopiedFromRoleName = "";
    let viewerRoleType = "";
    let viewerDbBranch = "";
    let viewerDbDept = "";
    let hasLeaveApprovalPerm = false;
    let viewerApprovalCompanyIds = [];

    if (!userId && viewerId) {
      try {
        const [vProfRows] = await pool.query(
          `SELECT p.user_id, p.branch, p.department, p.role AS profile_role,
                  r_p.name AS profile_role_name, r_p.copied_from_role_name AS profile_copied_from,
                  r_p.role_type AS profile_role_type, r_p.scope_type AS profile_scope_type,
                  r_p.approval_company_ids AS profile_approval_company_ids,
                  ur.role AS ur_role, r_ur.name AS ur_role_name, r_ur.scope_type AS ur_scope_type,
                  r_ur.approval_company_ids AS ur_approval_company_ids
             FROM profiles p
             LEFT JOIN roles r_p ON r_p.id = p.role_id
             LEFT JOIN LATERAL (
               SELECT ur1.role, ur1.role_id
                 FROM user_role ur1
                WHERE ur1.user_id = p.user_id
                ORDER BY ur1.id DESC
                LIMIT 1
             ) ur ON TRUE
             LEFT JOIN roles r_ur ON r_ur.id = ur.role_id
            WHERE p.user_id = ? OR LOWER(p.email) = LOWER(?)
            LIMIT 1`,
          [viewerId, viewerId]
        );
        const vp = vProfRows?.[0] || null;
        const vCanonicalUid = safeString(vp?.user_id || viewerId);
        const rSet = new Set([role, rawQueryRoleName].map(safeString).filter(Boolean));
        if (vp) {
          viewerDbBranch = safeString(vp.branch);
          viewerDbDept = safeString(vp.department);
          [vp.profile_role, vp.profile_role_name, vp.ur_role, vp.ur_role_name]
            .map(safeString)
            .filter(Boolean)
            .forEach((n) => rSet.add(n));
          viewerCopiedFromRoleName = safeString(vp.profile_copied_from);
          viewerRoleType = safeString(vp.profile_role_type);
          viewerDbScope = safeString(vp.profile_scope_type || vp.ur_scope_type);
          viewerApprovalCompanyIds = normalizeApprovalCompanyIds(
            vp.profile_approval_company_ids || vp.ur_approval_company_ids
          );
        }

        const [vCurRows] = Number.isFinite(companyId)
          ? await pool.query(
              `SELECT cur.company_id, cur.branch_id, cur.department_id, r.name AS role_name,
                      r.copied_from_role_name, r.role_type, r.scope_type, r.approval_company_ids
                 FROM company_user_roles cur
                 JOIN roles r ON r.id = cur.role_id
                WHERE cur.user_id = ? AND cur.status = 'active'
                ORDER BY (CASE WHEN cur.company_id = ? THEN 0 ELSE 1 END), cur.is_default DESC, cur.company_id DESC`,
              [vCanonicalUid, companyId]
            )
          : await pool.query(
              `SELECT cur.company_id, cur.branch_id, cur.department_id, r.name AS role_name,
                      r.copied_from_role_name, r.role_type, r.scope_type, r.approval_company_ids
                 FROM company_user_roles cur
                 JOIN roles r ON r.id = cur.role_id
                WHERE cur.user_id = ? AND cur.status = 'active'
                ORDER BY cur.is_default DESC, cur.company_id DESC`,
              [vCanonicalUid]
            );
        if (Array.isArray(vCurRows) && vCurRows.length > 0) {
          const matchedCur = Number.isFinite(companyId)
            ? vCurRows.filter((r) => Number(r.company_id) === Number(companyId))
            : vCurRows;
          const activeCurs = matchedCur.length > 0 ? matchedCur : [vCurRows[0]];
          for (const cr of activeCurs) {
            if (cr.role_name) rSet.add(safeString(cr.role_name));
            const curApprovalIds = normalizeApprovalCompanyIds(cr.approval_company_ids);
            if (curApprovalIds.length > 0) {
              viewerApprovalCompanyIds = Array.from(new Set([...viewerApprovalCompanyIds, ...curApprovalIds]));
            }
          }
          const pCur = activeCurs[0];
          if (pCur) {
            if (pCur.copied_from_role_name) viewerCopiedFromRoleName = safeString(pCur.copied_from_role_name);
            if (pCur.role_type) viewerRoleType = safeString(pCur.role_type);
            if (pCur.scope_type) viewerDbScope = safeString(pCur.scope_type);
            if (!viewerDbBranch && pCur.branch_id) viewerDbBranch = safeString(pCur.branch_id);
            if (!viewerDbDept && pCur.department_id) viewerDbDept = safeString(pCur.department_id);
          }
        }
        viewerRoleNames = Array.from(rSet);
        const vPerms = await getUserPermissions(vCanonicalUid, role);
        hasLeaveApprovalPerm =
          Array.isArray(vPerms) &&
          (vPerms.includes("*") || vPerms.includes("leave.approval") || vPerms.includes("leave.team_requests"));
      } catch (vCtxErr) {
        console.warn("Leave viewer context resolution warning:", vCtxErr.message);
      }
    }

    const dbScopeLower = safeLower(viewerDbScope);
    const isExplicitBranchScope =
      resolvedScope === "Branch Data Only" ||
      dbScopeLower.includes("branch") ||
      effectiveViewerRole === "branch_leader" ||
      normRole.includes("branch_leader") ||
      normRole.includes("branch leader");
    const isExplicitDeptScope =
      resolvedScope === "Department Data Only" ||
      dbScopeLower.includes("department") ||
      effectiveViewerRole === "head_of_department" ||
      normRole.includes("head_of_department") ||
      normRole.includes("head of department") ||
      normRole === "hod";

    const isCrossCompanyApproverForTarget = Boolean(
      Number.isFinite(companyId) && viewerApprovalCompanyIds.includes(Number(companyId))
    );

    const isGroupWideLeaveRole =
      isCrossCompanyApproverForTarget ||
      resolvedScope === "Parent Group Data" ||
      resolvedScope === "Company Staff Data" ||
      [
        "hr_admin",
        "hr",
        "admin",
        "managing_director",
        "md",
        "superadmin",
        "operation_manager",
        "finance_manager",
        "assure_leader",
        "general_manager",
        "administrative_assistant",
      ].includes(effectiveViewerRole) ||
      (!requesterId &&
        hasLeaveApprovalPerm &&
        !isExplicitBranchScope &&
        !isExplicitDeptScope);

    if (companyId && !userId) {
      const leaveCompanyFilter = getCompanyUserSqlFilterById(companyId, "lr.user_id");
      if (leaveCompanyFilter) {
        filters.push(leaveCompanyFilter.replace(/^\s*AND\s+/i, ""));
      }
    } else if (normRole.includes("assure") && !userId) {
      filters.push(`COALESCE(
        (SELECT cur.company_id FROM company_user_roles cur WHERE cur.user_id = lr.user_id AND cur.status = 'active' ORDER BY cur.company_id DESC LIMIT 1),
        b_comp.company_id,
        CASE WHEN UPPER(p.branch) LIKE 'RV%' THEN 3 WHEN UPPER(p.branch) = 'RAYRENT' THEN 2 ELSE 1 END
      )::int = 2`);
    }

    let scopedPostFilter = null;

    if (userId) {
      filters.push("lr.user_id = ?");
      params.push(userId);
    } else if (resolvedScope === 'Own Data Only' && requesterId && !hasLeaveApprovalPerm) {
      filters.push("lr.user_id = ?");
      params.push(requesterId);
    } else if (isGroupWideLeaveRole) {
      // HR Admin, MD, Operation Manager, GM, Administrative Assistant, and company/group-wide approvers see all branches & departments within company scope
    } else if (isExplicitDeptScope) {
      const safeDept = (await resolveRequesterDepartment(req, scopeLookupUid, department || viewerDbDept)) || "";
      if (viewerId) {
        if (safeDept && safeDept.toLowerCase() !== "all") {
          filters.push(`(${getNormalizedDeptSql("p.department")} OR LOWER(lr.user_id) = LOWER(?) OR EXISTS (SELECT 1 FROM leave_approvals la_v WHERE la_v.leave_id = lr.leave_id AND LOWER(la_v.approver_id) = LOWER(?)) OR lr.status ILIKE 'Pending%')`);
          params.push(safeDept, safeDept, viewerId, viewerId);
        } else {
          filters.push(`(LOWER(lr.user_id) = LOWER(?) OR EXISTS (SELECT 1 FROM leave_approvals la_v WHERE la_v.leave_id = lr.leave_id AND LOWER(la_v.approver_id) = LOWER(?)) OR lr.status ILIKE 'Pending%')`);
          params.push(viewerId, viewerId);
        }
        scopedPostFilter = { type: "dept", safeDept, safeBranch: "" };
      } else if (safeDept && safeDept.toLowerCase() !== "all") {
        filters.push(getNormalizedDeptSql("p.department"));
        params.push(safeDept, safeDept);
      } else {
        filters.push("1 = 0");
      }
    } else if (isExplicitBranchScope) {
      const rawSafeBranch = (branch && branch.toLowerCase() !== "all") ? branch : viewerDbBranch;
      const safeBranch = (rawSafeBranch && rawSafeBranch.toLowerCase() !== "all") ? rawSafeBranch : "";
      if (viewerId) {
        if (safeBranch) {
          filters.push(`(LOWER(TRIM(p.branch)) = LOWER(TRIM(?)) OR LOWER(lr.user_id) = LOWER(?) OR EXISTS (SELECT 1 FROM leave_approvals la_v WHERE la_v.leave_id = lr.leave_id AND LOWER(la_v.approver_id) = LOWER(?)) OR lr.status ILIKE 'Pending%')`);
          params.push(safeBranch, viewerId, viewerId);
        } else {
          filters.push(`(LOWER(lr.user_id) = LOWER(?) OR EXISTS (SELECT 1 FROM leave_approvals la_v WHERE la_v.leave_id = lr.leave_id AND LOWER(la_v.approver_id) = LOWER(?)) OR lr.status ILIKE 'Pending%')`);
          params.push(viewerId, viewerId);
        }
        scopedPostFilter = { type: "branch", safeDept: "", safeBranch };
      } else {
        filters.push("LOWER(TRIM(p.branch)) = LOWER(TRIM(?))");
        params.push(safeBranch || "INVALID_BYPASS");
      }
    } else if (viewerId) {
      const fallbackBranch = (branch && branch.toLowerCase() !== "all") ? branch : viewerDbBranch;
      if (resolvedScope === "Own Data Only") {
        filters.push(`(LOWER(lr.user_id) = LOWER(?) OR EXISTS (SELECT 1 FROM leave_approvals la_v WHERE la_v.leave_id = lr.leave_id AND LOWER(la_v.approver_id) = LOWER(?)) OR lr.status ILIKE 'Pending%')`);
        params.push(viewerId, viewerId);
        scopedPostFilter = { type: "own", safeDept: "", safeBranch: "" };
      } else if (fallbackBranch && fallbackBranch.toLowerCase() !== "all") {
        filters.push(`(LOWER(TRIM(p.branch)) = LOWER(TRIM(?)) OR LOWER(lr.user_id) = LOWER(?) OR EXISTS (SELECT 1 FROM leave_approvals la_v WHERE la_v.leave_id = lr.leave_id AND LOWER(la_v.approver_id) = LOWER(?)) OR lr.status ILIKE 'Pending%')`);
        params.push(fallbackBranch, viewerId, viewerId);
        scopedPostFilter = { type: "branch", safeDept: "", safeBranch: fallbackBranch };
      }
    } else if (branch && branch !== "all") {
      filters.push("LOWER(TRIM(p.branch)) = LOWER(TRIM(?))");
      params.push(branch);
    }

    if (date) {
      filters.push("DATE(lr.created_at AT TIME ZONE 'Asia/Kuala_Lumpur') = ?");
      params.push(date);
    }

    const whereClause = filters.length ? `WHERE ${filters.join(" AND ")}` : "";

    const [rows] = await pool.query(
      `
      SELECT
        lr.leave_id,
        lr.user_id,
        COALESCE(lr.created_by, lr.user_id) AS created_by,
        COALESCE(lr.employee_id, lr.user_id) AS employee_id,
        lr.leave_type,
        lr.start_date,
        lr.end_date,
        lr.days::float AS days,
        COALESCE(lr.leave_session, 'FULL') AS leave_session,
        COALESCE(lr.start_session, 'FULL') AS start_session,
        COALESCE(lr.end_session, 'FULL') AS end_session,
        lr.reason,
        lr.status AS status,
        lr.approver_id,
        lr.approver_note,
        lr.waris_nama,
        lr.waris_phone,
        lr.waris_alamat,
        lr.waris_hubungan,
        lr.cuti_ganti_tarikh,
        lr.cuti_ganti_hari,
        lr.cuti_ganti_jam,
        lr.cuti_tanpa_gaji_phone,
        lr.cuti_tanpa_gaji_signature,
        lr.mc_file_url,
        lr.created_at,
        lr.updated_at,
        p.full_name,
        p.branch,
        p.department,
        ${Number.isFinite(companyId)
          ? `CASE
               WHEN EXISTS (SELECT 1 FROM company_user_roles cur_m WHERE cur_m.user_id = lr.user_id AND cur_m.status = 'active' AND cur_m.company_id = ${Number(companyId)}) THEN ${Number(companyId)}
               ELSE COALESCE(
                 (SELECT cur.company_id FROM company_user_roles cur WHERE cur.user_id = lr.user_id AND cur.status = 'active' ORDER BY cur.company_id DESC LIMIT 1),
                 b_comp.company_id,
                 CASE WHEN UPPER(p.branch) LIKE 'RV%' THEN 3 WHEN UPPER(p.branch) = 'RAYRENT' THEN 2 ELSE 1 END
               )
             END::int AS company_id,`
          : `COALESCE(
               (SELECT cur.company_id FROM company_user_roles cur WHERE cur.user_id = lr.user_id AND cur.status = 'active' ORDER BY cur.company_id DESC LIMIT 1),
               b_comp.company_id,
               CASE WHEN UPPER(p.branch) LIKE 'RV%' THEN 3 WHEN UPPER(p.branch) = 'RAYRENT' THEN 2 ELSE 1 END
             )::int AS company_id,`
        }
        ${Number.isFinite(companyId)
          ? `COALESCE(
               (SELECT c.company_name FROM company_user_roles cur JOIN companies c ON c.id = cur.company_id WHERE cur.user_id = lr.user_id AND cur.status = 'active' ORDER BY (CASE WHEN cur.company_id = ${Number(companyId)} THEN 0 ELSE 1 END), cur.company_id DESC LIMIT 1),
               c_branch.company_name,
               CASE WHEN UPPER(p.branch) LIKE 'RV%' THEN 'Rayhar Vacation' WHEN UPPER(p.branch) = 'RAYRENT' THEN 'RayRent' ELSE 'Rayhar Travels' END
             ) AS company_name,
             COALESCE(
               (SELECT c.company_type FROM company_user_roles cur JOIN companies c ON c.id = cur.company_id WHERE cur.user_id = lr.user_id AND cur.status = 'active' ORDER BY (CASE WHEN cur.company_id = ${Number(companyId)} THEN 0 ELSE 1 END), cur.company_id DESC LIMIT 1),
               c_branch.company_type,
               CASE WHEN UPPER(p.branch) LIKE 'RV%' OR UPPER(p.branch) = 'RAYRENT' THEN 'subsidiary' ELSE 'main' END
             ) AS company_type,`
          : `COALESCE(
               (SELECT c.company_name FROM company_user_roles cur JOIN companies c ON c.id = cur.company_id WHERE cur.user_id = lr.user_id AND cur.status = 'active' ORDER BY cur.company_id DESC LIMIT 1),
               c_branch.company_name,
               CASE WHEN UPPER(p.branch) LIKE 'RV%' THEN 'Rayhar Vacation' WHEN UPPER(p.branch) = 'RAYRENT' THEN 'RayRent' ELSE 'Rayhar Travels' END
             ) AS company_name,
             COALESCE(
               (SELECT c.company_type FROM company_user_roles cur JOIN companies c ON c.id = cur.company_id WHERE cur.user_id = lr.user_id AND cur.status = 'active' ORDER BY cur.company_id DESC LIMIT 1),
               c_branch.company_type,
               CASE WHEN UPPER(p.branch) LIKE 'RV%' OR UPPER(p.branch) = 'RAYRENT' THEN 'subsidiary' ELSE 'main' END
             ) AS company_type,`
        }
        b_comp.branch_name AS branch_name,
        COALESCE(lr.phone, p.phone, '') AS phone,
        COALESCE(p_appr.full_name, '') AS approver_name,
        COALESCE(ur_approver.role, p_appr.role, '') AS approver_role,
        GREATEST((${getEffectiveAnnualEntitlementSql("p", "EXTRACT(YEAR FROM lr.start_date)::int")} + COALESCE(adj.annual_adj, 0)) - COALESCE(l_used.annual_days_used, 0), 0)::float AS annual_leave_balance,
        GREATEST((${getEffectiveMedicalEntitlementSql("p", "EXTRACT(YEAR FROM lr.start_date)::int")} + COALESCE(adj.medical_adj, 0)) - COALESCE(l_used.medical_days_used, 0), 0)::float AS medical_leave_balance,
        GREATEST(COALESCE(adj.replacement_adj, 0) - COALESCE(l_used.replacement_days_used, 0), 0)::float AS replacement_leave_balance,
        (
          CASE 
            WHEN UPPER(lr.leave_type) IN ('SICK LEAVE', 'MEDICAL LEAVE', 'CUTI SAKIT') THEN GREATEST((${getEffectiveMedicalEntitlementSql("p", "EXTRACT(YEAR FROM lr.start_date)::int")} + COALESCE(adj.medical_adj, 0)) - COALESCE(l_used.medical_days_used, 0), 0)
            WHEN UPPER(lr.leave_type) IN ('REPLACEMENT LEAVE', 'CUTI GANTI') THEN GREATEST(COALESCE(adj.replacement_adj, 0) - COALESCE(l_used.replacement_days_used, 0), 0)
            ELSE GREATEST((${getEffectiveAnnualEntitlementSql("p", "EXTRACT(YEAR FROM lr.start_date)::int")} + COALESCE(adj.annual_adj, 0)) - COALESCE(l_used.annual_days_used, 0), 0)
          END
        )::float AS balance,
        (
          SELECT json_agg(
            json_build_object(
              'id', rlr.id,
              'replacement_date', rlr.replacement_date,
              'required_hours', rlr.required_hours,
              'actual_hours', rlr.actual_hours,
              'validation_status', rlr.validation_status,
              'working_hours_formatted', rlr.working_hours_formatted,
              'clock_in_at', rlr.clock_in_at,
              'clock_out_at', rlr.clock_out_at,
              'attendance_status', rlr.attendance_status,
              'validation_notes', rlr.validation_notes,
              'validated_at', rlr.validated_at
            )
          ) FROM replacement_leave_requests rlr WHERE rlr.leave_request_id = lr.leave_id
        ) AS replacement_validations,
        (
          SELECT json_agg(
            json_build_object(
              'id', hdt.id,
              'leave_date', hdt.leave_date,
              'half_day_session', hdt.half_day_session,
              'tracking_status', hdt.tracking_status,
              'clock_in_at', hdt.clock_in_at,
              'clock_out_at', hdt.clock_out_at,
              'rest_cutoff_time', hdt.rest_cutoff_time,
              'verified_by', hdt.verified_by,
              'verified_by_name', hdt.verified_by_name,
              'verified_at', hdt.verified_at,
              'notes', hdt.notes,
              'updated_at', hdt.updated_at
            ) ORDER BY hdt.leave_date ASC
          ) FROM half_day_attendance_tracking hdt WHERE hdt.leave_id = lr.leave_id
        ) AS half_day_tracking,
        (
          SELECT json_agg(
            json_build_object(
              'id', la.id,
              'approver_id', la.approver_id,
              'approver_role', CASE
                WHEN LOWER(TRIM(COALESCE(la.approver_role, ''))) IN (
                  '', 'managing_director', 'md', 'branch_leader', 'head_of_department', 'hod',
                  'operation_manager', 'finance_manager', 'hr_admin', 'hr', 'admin', 'employee', 'staff', 'user'
                ) AND COALESCE(r_la_cur.name, r_la_p.name, r_la_ur.name) IS NOT NULL
                THEN COALESCE(r_la_cur.name, r_la_p.name, r_la_ur.name)
                ELSE la.approver_role
              END,
              'status', la.status,
              'remarks', la.remarks,
              'created_at', la.created_at,
              'approver_name', COALESCE(p2.full_name, la.approver_id),
              'approver_department', p2.department,
              'approver_branch', p2.branch
            ) ORDER BY la.created_at ASC
          )
          FROM leave_approvals la
          LEFT JOIN profiles p2 ON p2.user_id = la.approver_id
          LEFT JOIN LATERAL (
            SELECT cur_la.role_id
            FROM company_user_roles cur_la
            WHERE cur_la.user_id = la.approver_id AND cur_la.status = 'active'
            ORDER BY
              CASE WHEN cur_la.company_id = COALESCE(
                (SELECT cur_a.company_id FROM company_user_roles cur_a WHERE cur_a.user_id = lr.user_id AND cur_a.status = 'active' ORDER BY cur_a.company_id DESC LIMIT 1),
                b_comp.company_id,
                1
              ) THEN 0 ELSE 1 END,
              cur_la.is_default DESC,
              cur_la.company_id DESC
            LIMIT 1
          ) la_cur ON TRUE
          LEFT JOIN roles r_la_cur ON r_la_cur.id = la_cur.role_id
          LEFT JOIN roles r_la_p ON r_la_p.id = p2.role_id
          LEFT JOIN LATERAL (
            SELECT ur_la.role_id
            FROM user_role ur_la
            WHERE ur_la.user_id = la.approver_id
            ORDER BY ur_la.id DESC
            LIMIT 1
          ) la_ur ON TRUE
          LEFT JOIN roles r_la_ur ON r_la_ur.id = la_ur.role_id
          WHERE la.leave_id = lr.leave_id
        ) as approval_history,
        (
          CASE 
            WHEN lr.status = 'Pending Branch Leader' THEN (SELECT UPPER(full_name) FROM profiles p2 LEFT JOIN user_role ur2 ON p2.user_id = ur2.user_id LEFT JOIN roles r2 ON p2.role_id = r2.id WHERE (LOWER(COALESCE(ur2.role, '')) LIKE '%branch%leader%' OR LOWER(COALESCE(r2.name, '')) LIKE '%branch%leader%' OR LOWER(COALESCE(p2.role, '')) LIKE '%branch%leader%') AND UPPER(p2.branch) = UPPER(p.branch) AND p2.status = 'Active' LIMIT 1)
            WHEN lr.status = 'Pending Assure Leader' THEN (
              SELECT UPPER(p2.full_name) 
              FROM profiles p2 
              LEFT JOIN company_user_roles cur2 ON p2.user_id = cur2.user_id AND cur2.status = 'active'
              LEFT JOIN roles r2 ON cur2.role_id = r2.id OR p2.role_id = r2.id
              LEFT JOIN user_role ur2 ON p2.user_id = ur2.user_id
              WHERE (LOWER(COALESCE(r2.name, '')) LIKE '%assure%' OR LOWER(COALESCE(ur2.role, '')) LIKE '%assure%' OR LOWER(COALESCE(p2.role, '')) LIKE '%assure%') 
                AND p2.status = 'Active' 
              LIMIT 1
            )
            WHEN lr.status IN ('Pending HOD', 'Pending Head of Department') THEN (SELECT UPPER(full_name) FROM profiles p2 LEFT JOIN user_role ur2 ON p2.user_id = ur2.user_id LEFT JOIN roles r2 ON p2.role_id = r2.id WHERE (LOWER(COALESCE(ur2.role, '')) LIKE '%head%department%' OR LOWER(COALESCE(ur2.role, '')) = 'hod' OR LOWER(COALESCE(r2.name, '')) LIKE '%head%department%' OR LOWER(COALESCE(r2.name, '')) = 'hod' OR LOWER(COALESCE(p2.role, '')) LIKE '%head%department%' OR LOWER(COALESCE(p2.role, '')) = 'hod') AND UPPER(p2.department) = UPPER(p.department) AND p2.status = 'Active' LIMIT 1)
            WHEN lr.status IN ('Pending Operation Manager', 'Pending Operation', 'Pending Finance', 'Pending Finance Manager') THEN (SELECT UPPER(full_name) FROM profiles p2 LEFT JOIN user_role ur2 ON p2.user_id = ur2.user_id LEFT JOIN roles r2 ON p2.role_id = r2.id WHERE (LOWER(COALESCE(ur2.role, '')) LIKE '%operation%manager%' OR LOWER(COALESCE(ur2.role, '')) LIKE '%finance%manager%' OR LOWER(COALESCE(r2.name, '')) LIKE '%operation%manager%' OR LOWER(COALESCE(r2.name, '')) LIKE '%finance%manager%' OR LOWER(COALESCE(p2.role, '')) LIKE '%operation%manager%' OR LOWER(COALESCE(p2.role, '')) LIKE '%finance%manager%') AND p2.status = 'Active' LIMIT 1)
            WHEN lr.status IN ('Pending MD', 'Pending Managing Director') THEN (SELECT UPPER(full_name) FROM profiles p2 LEFT JOIN user_role ur2 ON p2.user_id = ur2.user_id LEFT JOIN roles r2 ON p2.role_id = r2.id WHERE (LOWER(COALESCE(ur2.role, '')) LIKE '%managing%director%' OR LOWER(COALESCE(ur2.role, '')) = 'md' OR LOWER(COALESCE(r2.name, '')) LIKE '%managing%director%' OR LOWER(COALESCE(r2.name, '')) = 'md' OR LOWER(COALESCE(p2.role, '')) LIKE '%managing%director%' OR LOWER(COALESCE(p2.role, '')) = 'md') AND p2.status = 'Active' LIMIT 1)
            WHEN lr.status IN ('Pending HR', 'Pending HR Admin') THEN (SELECT UPPER(full_name) FROM profiles p2 LEFT JOIN user_role ur2 ON p2.user_id = ur2.user_id LEFT JOIN roles r2 ON p2.role_id = r2.id WHERE (LOWER(COALESCE(ur2.role, '')) LIKE '%hr%admin%' OR LOWER(COALESCE(ur2.role, '')) = 'hr' OR LOWER(COALESCE(ur2.role, '')) = 'admin' OR LOWER(COALESCE(r2.name, '')) LIKE '%hr%admin%' OR LOWER(COALESCE(r2.name, '')) = 'hr' OR LOWER(COALESCE(r2.name, '')) = 'admin' OR LOWER(COALESCE(p2.role, '')) LIKE '%hr%admin%' OR LOWER(COALESCE(p2.role, '')) = 'hr' OR LOWER(COALESCE(p2.role, '')) = 'admin') AND p2.status = 'Active' LIMIT 1)
            ELSE (
              SELECT UPPER(p2.full_name) 
              FROM profiles p2 
              LEFT JOIN user_role ur2 ON p2.user_id = ur2.user_id 
              LEFT JOIN roles r2 ON p2.role_id = r2.id 
              LEFT JOIN company_user_roles cur2 ON p2.user_id = cur2.user_id AND cur2.status = 'active'
              WHERE lr.status LIKE 'Pending %'
                AND (
                  LOWER(COALESCE(ur2.role, '')) = LOWER(SUBSTRING(lr.status FROM 9))
                  OR LOWER(COALESCE(r2.name, '')) = LOWER(SUBSTRING(lr.status FROM 9))
                  OR LOWER(COALESCE(p2.role, '')) = LOWER(SUBSTRING(lr.status FROM 9))
                  OR LOWER(COALESCE(r2.name, '')) LIKE LOWER(CONCAT('%', SUBSTRING(lr.status FROM 9), '%'))
                )
                AND p2.status = 'Active'
              LIMIT 1
            )
          END
        ) AS pending_approver_name,
        (
          CASE 
            WHEN lr.status = 'Pending Branch Leader' THEN p.branch
            WHEN lr.status = 'Pending Assure Leader' THEN 'RayRent'
            WHEN lr.status IN ('Pending HOD', 'Pending Head of Department') THEN p.department
            WHEN lr.status IN ('Pending MD', 'Pending Managing Director', 'Pending Operation Manager', 'Pending Operation', 'Pending Finance', 'Pending Finance Manager', 'Pending HR', 'Pending HR Admin') THEN 'HQ'
            ELSE COALESCE(p.branch, 'Branch')
          END
        ) AS pending_approver_context,
        (
          SELECT JSON_AGG(
            JSON_BUILD_OBJECT(
              'step_order', aw.step_order,
              'step_label', aw.step_label,
              'role_name', r.name,
              'branch_scope', aw.branch_scope
            ) ORDER BY aw.step_order ASC
          )
          FROM approval_workflow aw
          LEFT JOIN roles r ON aw.approver_role_id = r.id
          WHERE aw.company_id = COALESCE(
            (SELECT cur.company_id FROM company_user_roles cur WHERE cur.user_id = lr.user_id AND cur.status = 'active' ORDER BY cur.company_id DESC LIMIT 1),
            b_comp.company_id,
            CASE WHEN UPPER(p.branch) LIKE 'RV%' THEN 3 WHEN UPPER(p.branch) = 'RAYRENT' THEN 2 ELSE 1 END
          ) AND aw.module = 'leave'
        ) AS workflow_steps,
        (
          SELECT COUNT(*)::int
          FROM leave_discussions ld
          WHERE ld.leave_request_id = lr.leave_id
            AND ld.message_type = 'comment'
        ) AS discussion_count,
        (
          SELECT COUNT(*)::int
          FROM leave_discussions ld
          LEFT JOIN leave_discussion_reads ldr
            ON ldr.leave_request_id = ld.leave_request_id
           AND LOWER(ldr.user_id) = LOWER(?)
          WHERE ld.leave_request_id = lr.leave_id
            AND ld.message_type = 'comment'
            AND ? <> ''
            AND LOWER(ld.sender_id) <> LOWER(?)
            AND (ldr.last_read_at IS NULL OR ld.created_at > ldr.last_read_at)
        ) AS unread_discussion_count
      FROM leave_requests lr
      JOIN profiles p ON p.user_id = lr.user_id
      LEFT JOIN LATERAL (
        SELECT b1.company_id, b1.name AS branch_name
        FROM branches b1
        WHERE UPPER(TRIM(b1.code)) = UPPER(TRIM(p.branch))
        ORDER BY CASE
          ${Number.isFinite(companyId)
            ? `WHEN b1.company_id = ${Number(companyId)} AND EXISTS (
                 SELECT 1 FROM company_user_roles cur_b
                 WHERE cur_b.user_id = p.user_id AND cur_b.status = 'active' AND cur_b.company_id = b1.company_id
               ) THEN 0`
            : ""}
          WHEN EXISTS (
            SELECT 1 FROM company_user_roles cur_b
            WHERE cur_b.user_id = p.user_id AND cur_b.status = 'active' AND cur_b.company_id = b1.company_id
          ) THEN 1
          ${Number.isFinite(companyId) ? `WHEN b1.company_id = ${Number(companyId)} THEN 2` : ""}
          WHEN b1.company_id = 1 THEN 3
          ELSE 4
        END, b1.company_id DESC, b1.id ASC
        LIMIT 1
      ) b_comp ON TRUE
      LEFT JOIN companies c_branch ON c_branch.id = b_comp.company_id
      LEFT JOIN user_role ur_approver ON ur_approver.user_id = lr.approver_id
      LEFT JOIN profiles p_appr ON p_appr.user_id = lr.approver_id
      LEFT JOIN (
        SELECT employee_id,
               COALESCE(year, EXTRACT(YEAR FROM COALESCE(created_at, CURRENT_TIMESTAMP))::int) AS adj_year,
               SUM(CASE WHEN UPPER(leave_type) IN ('ANNUAL LEAVE', 'ANNUAL & EMERGENCY LEAVE', 'ANNUAL/EMERGENCY LEAVE', 'CUTI TAHUNAN') THEN adjustment_days ELSE 0 END) AS annual_adj,
               SUM(CASE WHEN leave_type IN ('Sick Leave', 'Medical Leave', 'Cuti Sakit') THEN adjustment_days ELSE 0 END) AS medical_adj,
               SUM(CASE WHEN UPPER(leave_type) IN ('REPLACEMENT LEAVE', 'CUTI GANTI') THEN adjustment_days ELSE 0 END) AS replacement_adj
        FROM leave_balance_adjustments
        GROUP BY employee_id, COALESCE(year, EXTRACT(YEAR FROM COALESCE(created_at, CURRENT_TIMESTAMP))::int)
      ) adj ON adj.employee_id = lr.user_id AND adj.adj_year = EXTRACT(YEAR FROM lr.start_date)::int
      LEFT JOIN (
        SELECT user_id,
               EXTRACT(YEAR FROM start_date)::int AS leave_year,
               SUM(CASE WHEN (leave_type ILIKE '%Annual%' OR leave_type ILIKE '%Emergency%' OR leave_type ILIKE '%Tahunan%' OR leave_type ILIKE '%Kecemasan%') AND status = 'Approved' THEN days ELSE 0 END) AS annual_days_used,
               SUM(CASE WHEN leave_type IN ('Cuti Sakit', 'Sick Leave', 'Medical Leave') AND status = 'Approved' THEN days ELSE 0 END) AS medical_days_used,
               SUM(CASE WHEN UPPER(leave_type) IN ('REPLACEMENT LEAVE', 'CUTI GANTI') AND status = 'Approved' THEN days ELSE 0 END) AS replacement_days_used
        FROM leave_requests
        GROUP BY user_id, EXTRACT(YEAR FROM start_date)::int
      ) l_used ON l_used.user_id = lr.user_id AND l_used.leave_year = EXTRACT(YEAR FROM lr.start_date)::int
      ${whereClause}
      ORDER BY lr.created_at DESC, lr.leave_id DESC
      `,
      [viewerId, viewerId, viewerId, ...params]
    );

    if (rows && rows.length > 0) {
      try {
        const companyIds = rows.map((r) => r.company_id || 1);
        const wfCtx = await loadLeaveWorkflowContext(companyIds);
        const staffByUserId = new Map(
          (wfCtx.activeStaff || []).map((s) => [String(s.user_id || "").toLowerCase(), s])
        );

        for (const row of rows) {
          const staffInfo = staffByUserId.get(String(row.user_id || "").toLowerCase()) || {};
          const resolved = buildCompanyWorkflowResolution(wfCtx, row.company_id || 1, {
            user_id: row.user_id,
            branch: row.branch,
            department: row.department,
            role: staffInfo.role,
            role_name: staffInfo.role_name,
            copied_from_role_name: staffInfo.copied_from_role_name,
            role_type: staffInfo.role_type,
            scope_type: staffInfo.scope_type,
          });

          if (resolved.workflowStepsForUi && resolved.workflowStepsForUi.length > 0) {
            row.workflow_steps = resolved.workflowStepsForUi;
          }

          if (typeof row.status === "string" && row.status.startsWith("Pending ")) {
            const matchedIdx = findStepIndexForStatus(resolved.effectiveSteps, row.status);
            const matchedStep =
              matchedIdx !== -1 ? resolved.effectiveSteps[matchedIdx] : null;
            if (matchedStep) {
              if (matchedStep.approver_name) {
                row.pending_approver_name = matchedStep.approver_name;
              }
              if (matchedStep.approver_context) {
                row.pending_approver_context = matchedStep.approver_context;
              }
            } else if (resolved.effectiveSteps && resolved.effectiveSteps.length > 0) {
              // Stale pending status no longer in HR's configured workflow: align to current step
              let historyList = [];
              if (Array.isArray(row.approval_history)) {
                historyList = row.approval_history;
              } else if (typeof row.approval_history === "string" && row.approval_history.trim()) {
                try {
                  historyList = JSON.parse(row.approval_history);
                } catch (_) {
                  historyList = [];
                }
              }
              const approvedCount = historyList.filter((h) =>
                String(h?.status || "").toLowerCase().includes("approved")
              ).length;
              const targetIdx = Math.min(approvedCount, resolved.effectiveSteps.length - 1);
              const targetStep = resolved.effectiveSteps[targetIdx];
              if (targetStep) {
                const originalStatus = row.status;
                const alignedStatus = `Pending ${targetStep.role_name || targetStep.step_label || "Approver"}`;
                row.status = alignedStatus;
                row.pending_approver_name = targetStep.approver_name || "";
                row.pending_approver_context = targetStep.approver_context || "";
                if (alignedStatus !== originalStatus && row.leave_id) {
                  pool
                    .query("UPDATE leave_requests SET status = ? WHERE leave_id = ? AND status = ?", [
                      alignedStatus,
                      row.leave_id,
                      originalStatus,
                    ])
                    .catch((e) => console.warn("Stale leave status self-heal warning:", e.message));
                }
              }
            } else {
              // Fallback: find matching approver strictly within the applicant's company/branch/dept
              const pendingRoleName = row.status.replace(/^Pending\s+/i, "").trim();
              const cat = classifyRoleCategory(pendingRoleName, null, null, null);
              if (cat !== "employee") {
                const companyStaff = (wfCtx.activeStaff || []).filter(
                  (s) =>
                    Number(s.company_id || 1) === Number(row.company_id || 1) ||
                    (Number(s.company_id) === 1 &&
                      (s.scope_type === "Parent Group Access" || s.scope_type === "Parent Group Data"))
                );
                const found = findApproverForStep({
                  step: {
                    role_name: pendingRoleName,
                    role_category: cat,
                    is_hod: cat === "head_of_department",
                    is_branch_leader: cat === "branch_leader",
                  },
                  activeStaff: companyStaff,
                  applicantUserId: row.user_id,
                  applicantBranch: row.branch,
                  applicantDept: row.department,
                  companyId: row.company_id || 1,
                });
                if (found?.full_name) {
                  row.pending_approver_name = String(found.full_name).toUpperCase();
                }
              }
            }
          }
        }
      } catch (enrichErr) {
        console.warn("Leave workflow enrichment warning:", enrichErr.message);
      }
    }

    let resultRows = rows || [];
    if (scopedPostFilter && viewerId && resultRows.length > 0) {
      const cleanViewerId = viewerId.trim().toLowerCase();
      const normalizeDeptToken = (val) =>
        String(val || "")
          .trim()
          .replace(/\s+department$/i, "")
          .trim()
          .toLowerCase();
      const targetDept = normalizeDeptToken(scopedPostFilter.safeDept);
      const targetBranch = String(scopedPostFilter.safeBranch || "").trim().toLowerCase();
      const resolvedViewerBranch = (branch && branch.toLowerCase() !== "all") ? branch : viewerDbBranch;
      const resolvedViewerDept = department || viewerDbDept;

      resultRows = resultRows.filter((row) => {
        if (String(row.user_id || "").trim().toLowerCase() === cleanViewerId) return true;
        if (
          Array.isArray(row.approval_history) &&
          row.approval_history.some(
            (h) => String(h.approver_id || "").trim().toLowerCase() === cleanViewerId
          )
        ) {
          return true;
        }
        if (scopedPostFilter.type === "dept" && targetDept) {
          if (normalizeDeptToken(row.department) === targetDept) return true;
        }
        if (scopedPostFilter.type === "branch" && targetBranch) {
          if (String(row.branch || "").trim().toLowerCase() === targetBranch) return true;
        }
        if (/^Pending\b/i.test(String(row.status || "").trim())) {
          return canApproverActOnPendingLeave({
            userId: viewerId,
            employeeId: viewerId,
            userCategoryRole: effectiveViewerRole,
            userRoleNames: viewerRoleNames,
            userCopiedFromRoleName: viewerCopiedFromRoleName,
            userRoleType: viewerRoleType,
            userScopeType: viewerDbScope || resolvedScope,
            userBranch: resolvedViewerBranch,
            userDepartment: resolvedViewerDept,
            isCrossCompanyApprover: isCrossCompanyApproverForTarget,
            leaveRow: row,
          });
        }
        return false;
      });
    }

    res.json({ success: true, leaveRequests: resultRows });
  } catch (err) {
    console.error("Leave Requests Error:", err);
    res.status(500).json({ success: false, error: err.message });
  }
});

// ===============================
// CALCULATE LEAVE DAYS (Excluding Weekends & Holidays)
// ===============================
app.get("/api/calculate-leave-days", async (req, res) => {
  const start = safeString(req.query.start);
  const end = safeString(req.query.end);
  const branch = safeString(req.query.branch);
  const durationMode = safeLower(req.query.durationMode || req.query.duration_mode || 'full');
  const halfDaySession = safeString(req.query.halfDaySession || req.query.half_day_session || '').toUpperCase();
  const startSession = safeString(req.query.startSession || req.query.start_session || 'FULL').toUpperCase();
  const endSession = safeString(req.query.endSession || req.query.end_session || 'FULL').toUpperCase();
  if (!start || !end) return res.status(400).json({ success: false, error: "Missing dates" });

  try {
    const branchZoneMap = await getBranchZoneMap();
    const userZone = branchZoneMap.get(branch) || (String(branch).toUpperCase() === 'HQ' ? 'ZONE_A' : 'ZONE_B');

    const parseLocalDate = (iso) => {
      const m = String(iso).match(/^(\d{4})-(\d{2})-(\d{2})/);
      return m ? new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]), 12, 0, 0) : new Date(iso);
    };

    const isShortDayForZone = (dt) => {
      if (isNaN(dt.getTime())) return false;
      const dow = dt.getDay(); // 0 Sun .. 6 Sat
      const dom = dt.getDate();
      if (userZone === 'ZONE_A') {
        // Zone A: Thursday is 08:30-13:00 except first Thursday when full
        return dow === 4 && dom > 7;
      }
      // Zone B: Saturday is 08:30-13:00 except first Saturday (closed)
      return dow === 6 && dom > 7;
    };

    const d1 = parseLocalDate(start);
    const d2 = parseLocalDate(end);
    let baseDays = 0;

    for (let d = new Date(d1); d <= d2; d.setDate(d.getDate() + 1)) {
      baseDays++;
    }

    let days = baseDays;
    if (baseDays <= 0) {
      days = 0;
    } else if (durationMode === 'half' || (durationMode !== 'full' && start === end && (halfDaySession === 'AM' || halfDaySession === 'PM'))) {
      days = 0.5;
    } else if (baseDays === 1) {
      days = (startSession === 'AM' || startSession === 'PM') ? 0.5 : 1.0;
    } else {
      let deduction = 0;
      if (startSession === 'PM' || startSession === 'AM') deduction += 0.5;
      if (endSession === 'AM' || endSession === 'PM') deduction += 0.5;
      days = Math.max(0.5, Math.round((baseDays - deduction) * 10) / 10);
    }

    res.json({
      success: true,
      days,
      baseDays,
      zone: userZone,
      isStartHalfWorkday: isShortDayForZone(d1),
      isEndHalfWorkday: isShortDayForZone(d2),
    });
  } catch (err) {
    console.error("Calculate Leave Days Error:", err);
    res.status(500).json({ success: false, error: err.message });
  }
});

app.post("/api/leave-requests/:id/upload-mc", uploadLimiter, upload.single("lampiranMc"), async (req, res) => {
  const leaveId = safeString(req.params.id);
  try {
    const [rows] = await pool.query(`
      SELECT l.*, p.full_name AS name, p.branch, p.department
      FROM leave_requests l 
      JOIN profiles p ON l.user_id = p.user_id 
      WHERE l.leave_id = ?
    `, [leaveId]);

    if (!rows || rows.length === 0) {
      return res.status(404).json({ success: false, error: "Leave request not found" });
    }

    const leaveRequest = rows[0];
    const employeeName = leaveRequest.name || "Unknown";
    const employeeBranch = leaveRequest.branch || "HQ";

    let mc_file_url = null;
    if (req.file) {
      const fileCheck = validateUploadedFile(req.file);
      if (!fileCheck.valid) {
        return res.status(400).json({ success: false, error: fileCheck.error });
      }
      const safeExt = getSafeUploadExtension(req.file.originalname);
      const safeFilename = `${crypto.randomUUID()}${safeExt}`;
      const filename = path.basename(safeFilename);
      if (!/^[a-zA-Z0-9._-]+$/.test(filename) || filename.includes("..")) {
        return res.status(400).json({ success: false, error: "Invalid filename" });
      }

      const uploadsRoot = path.resolve(uploadsDir);
      const cleanFolder = `${employeeName} (${employeeBranch})`
        .replace(/\.{2,}/g, "")
        .replace(/[^a-zA-Z0-9_\- ]/g, "_")
        .trim();
      let folderName = path.basename(cleanFolder).trim();
      if (!folderName || folderName === "." || folderName === ".." || !/^[a-zA-Z0-9_\- ]+$/.test(folderName)) {
        folderName = "general";
      }
      const userUploadsDir = path.resolve(uploadsRoot, folderName);

      if (!userUploadsDir.startsWith(uploadsRoot + path.sep)) {
        return res.status(400).json({ success: false, error: "Invalid directory" });
      }

      if (!fs.existsSync(userUploadsDir)) {
        fs.mkdirSync(userUploadsDir, { recursive: true });
      }

      const resolvedPath = path.resolve(userUploadsDir, filename);
      if (!resolvedPath.startsWith(userUploadsDir + path.sep)) {
        return res.status(400).json({ success: false, error: "Invalid file path" });
      }

      const resolvedTempDir = path.resolve(tempDir);
      const requestedTempFile = path.basename(String(req.file.filename || req.file.path || ""));
      let verifiedTempFile = null;
      for (const existingFile of fs.readdirSync(resolvedTempDir)) {
        if (existingFile === requestedTempFile) {
          verifiedTempFile = existingFile;
          break;
        }
      }

      if (!verifiedTempFile) {
        return res.status(400).json({ success: false, error: "Invalid source file path" });
      }

      const resolvedSource = path.resolve(resolvedTempDir, verifiedTempFile);
      if (!resolvedSource.startsWith(resolvedTempDir + path.sep)) {
        return res.status(400).json({ success: false, error: "Invalid source file path" });
      }

      fs.renameSync(resolvedSource, resolvedPath);

      mc_file_url = `/uploads/${folderName}/${filename}`;
      const supabaseStoragePath = `${folderName}/${filename}`;

      uploadToSupabaseStorage(resolvedPath, supabaseStoragePath, req.file.mimetype);

      await pool.query(
        "UPDATE leave_requests SET mc_file_url = ? WHERE leave_id = ?",
        [mc_file_url, leaveId]
      );

      res.json({ success: true, mc_file_url });

      // --- SEND UPLOADED MC FILE TO HR TELEGRAM GROUP ---
      (async () => {
        try {
          let companyName = "";
          const [compRows] = await pool.query(
            `SELECT c.company_name
             FROM profiles p
             LEFT JOIN LATERAL (
               SELECT b1.company_id
               FROM branches b1
               WHERE UPPER(b1.code) = UPPER(p.branch)
               ORDER BY CASE WHEN b1.company_id = 1 THEN 0 ELSE 1 END, b1.id ASC
               LIMIT 1
             ) b ON TRUE
             LEFT JOIN companies c ON c.id = (
               CASE WHEN UPPER(COALESCE(p.branch, '')) LIKE 'RV%' THEN 3
                    ELSE COALESCE(
                      (SELECT cur.company_id FROM company_user_roles cur WHERE cur.user_id = p.user_id AND cur.status = 'active' ORDER BY cur.company_id DESC LIMIT 1),
                      b.company_id,
                      CASE WHEN UPPER(COALESCE(p.branch, '')) = 'RAYRENT' THEN 2 ELSE 1 END
                    )
               END
             )
             WHERE p.user_id = ?
             LIMIT 1`,
            [leaveRequest.user_id]
          );
          companyName = compRows?.[0]?.company_name || "";

          await sendLeaveMcAttachmentTelegramNotification(
            {
              ...leaveRequest,
              full_name: employeeName,
              branch: employeeBranch,
              company_name: companyName,
              mc_file_url,
              mc_file_path: resolvedPath,
              mc_mime_type: req.file.mimetype || null,
              mc_original_name: req.file.originalname || null,
            },
            { replyToMessageId: leaveRequest.telegram_message_id || null }
          );
        } catch (tgMcErr) {
          console.error(
            "Failed to send Telegram MC attachment notification:",
            tgMcErr?.response?.data || tgMcErr.message
          );
        }
      })();
      return;
    } else {
      return res.status(400).json({ success: false, error: "No file uploaded" });
    }
  } catch (error) {
    console.error("Upload MC Error:", error);
    res.status(500).json({ success: false, error: error.message });
  }
});

app.post("/api/leave-requests", uploadLimiter, upload.single("lampiranMc"), async (req, res) => {
  const user_id = safeString(req.body?.user_id);
  const leave_type = safeString(req.body?.leave_type);
  const start_date = safeString(req.body?.start_date);
  const end_date = safeString(req.body?.end_date);
  const rawDays = Number(req.body?.days);
  const days = Number.isFinite(rawDays) ? Math.round(rawDays * 10) / 10 : NaN;
  const leave_session = safeString(req.body?.leave_session || 'FULL').toUpperCase() || 'FULL';
  const start_session = safeString(req.body?.start_session || 'FULL').toUpperCase() || 'FULL';
  const end_session = safeString(req.body?.end_session || 'FULL').toUpperCase() || 'FULL';
  const reason = req.body?.reason;
  const safeReason = safeString(reason);
  const waris_nama = safeString(req.body?.waris_nama) || null;
  const waris_phone = safeString(req.body?.waris_phone) || null;
  const waris_alamat = safeString(req.body?.waris_alamat) || null;
  const waris_hubungan = safeString(req.body?.waris_hubungan) || null;
  const cuti_ganti_tarikh = safeString(req.body?.cuti_ganti_tarikh) || null;
  const cuti_ganti_hari = safeString(req.body?.cuti_ganti_hari) || null;
  const cuti_ganti_jam = req.body?.cuti_ganti_jam ?? null;
  const cuti_tanpa_gaji_phone = safeString(req.body?.cuti_tanpa_gaji_phone) || null;
  const cuti_tanpa_gaji_signature = safeString(req.body?.cuti_tanpa_gaji_signature);
  const phone = safeString(req.body?.phone);
  const no_telefon = safeString(req.body?.no_telefon);
  const no_kad_pengenalan = safeString(req.body?.no_kad_pengenalan);

  const applicantPhone = phone || no_telefon || no_kad_pengenalan || null;

  if (safeString(req.body?.action) === 'Earn RL') {
    const replacement_date = safeString(req.body?.replacement_date);
    const description = safeString(req.body?.description);
    if (!user_id || !replacement_date || !description) {
      return res.status(400).json({ success: false, error: "Missing required fields for Earning RL" });
    }
    
    // Check if duplicate
    const [dup] = await pool.query(`SELECT id FROM replacement_leave_requests WHERE employee_id = ? AND replacement_date = ? AND validation_status != 'Failed' AND validation_status != 'Cancelled'`, [user_id, replacement_date]);
    if (dup.length > 0) {
      return res.status(400).json({ success: false, error: "You have already claimed Replacement Leave for this date." });
    }

    // Insert into replacement_leave_requests
    await pool.query(`INSERT INTO replacement_leave_requests (employee_id, replacement_date, description, validation_status, required_hours) VALUES (?, ?, ?, 'Pending', 4.00)`, [user_id, replacement_date, description]);
    
    // We could trigger a validation check right here, but the cron will catch it.
    return res.json({ success: true, message: "Replacement Leave credit claimed and is pending validation." });
  }

  if (!user_id || !leave_type || !start_date || !end_date || !Number.isFinite(days) || days <= 0) {
    return res.status(400).json({
      success: false,
      error: `Missing or invalid required fields: user_id=${!!user_id}, leave_type=${!!leave_type}, start_date=${!!start_date}, end_date=${!!end_date}, days=${days}`,
    });
  }

  if (Math.abs(days * 2 - Math.round(days * 2)) > 1e-6) {
    return res.status(400).json({
      success: false,
      error: "Leave days must be in 0.5-day increments (e.g., 0.5, 1.0, 1.5).",
    });
  }

  const signature_val = cuti_tanpa_gaji_signature === "true";
  
  let cutiGantiData = [];
  if (leave_type === 'Replacement Leave' || leave_type === 'Cuti Ganti') {
    const match = safeReason.match(/\[CUTI_GANTI_DATA:([\s\S]*?)\]\]/);
    if (match) {
      try {
        const rawJson = safeReason.substring(
          safeReason.indexOf('[CUTI_GANTI_DATA:') + 17,
          safeReason.lastIndexOf(']]') + 1
        );
        cutiGantiData = JSON.parse(rawJson);
      } catch(e) {
        console.error("Backend JSON parse failed for Cuti Ganti Data", e);
      }
    } else if (cuti_ganti_tarikh) {
      cutiGantiData = [{ tarikh: cuti_ganti_tarikh, hari: cuti_ganti_hari, jam: cuti_ganti_jam }];
    }
  }
  
  try {
    const [empRows] = await pool.query(`SELECT p.branch, p.department, p.full_name, p.role,
      ${getEffectiveAnnualEntitlementSql("p")} AS annual_leave_entitlement,
      COALESCE(adj.total_adjustment, 0) AS total_adjustment
      FROM profiles p
      LEFT JOIN (
          SELECT employee_id, 
                 SUM(CASE WHEN UPPER(leave_type) IN ('ANNUAL LEAVE', 'ANNUAL & EMERGENCY LEAVE', 'ANNUAL/EMERGENCY LEAVE', 'CUTI TAHUNAN') THEN adjustment_days ELSE 0 END) AS total_adjustment,
                 SUM(CASE WHEN UPPER(leave_type) IN ('SICK LEAVE', 'SICK LEAVE (MC)', 'MEDICAL LEAVE', 'CUTI SAKIT') THEN adjustment_days ELSE 0 END) AS medical_adj,
                 SUM(CASE WHEN UPPER(leave_type) IN ('REPLACEMENT LEAVE', 'CUTI GANTI') THEN adjustment_days ELSE 0 END) AS replacement_adj
          FROM leave_balance_adjustments
          WHERE COALESCE(year, EXTRACT(YEAR FROM COALESCE(created_at, CURRENT_TIMESTAMP))::int) = EXTRACT(YEAR FROM CURRENT_DATE)::int
          GROUP BY employee_id
        ) adj ON adj.employee_id = p.user_id WHERE p.user_id = ?`, [user_id]);
    const employeeBranch = empRows[0]?.branch || "HQ";
    const employeeDept = empRows[0]?.department || "";
    const employeeName = empRows[0]?.full_name || user_id;
    const employeeRole = empRows[0]?.role || "";

    // Validate Replacement Leave Dates
    if (cutiGantiData.length > 0) {
      for (const cg of cutiGantiData) {
        if (!cg.tarikhGanti) continue;
        
        // 0. Keterangan is required
        if (!cg.keterangan && !safeReason) {
           return res.status(400).json({ success: false, error: "Keterangan/Tugasan is required for Replacement Leave." });
        }

        // 1. No strict check on Replacement Date >= Leave Date.
        // 2. No Weekend or Public Holiday restriction on Tarikh Ganti (any date is allowed).
        
        // 3. Not duplicated
        const [dupCheck] = await pool.query(`SELECT id FROM replacement_leave_requests WHERE employee_id = ? AND replacement_date = ? AND validation_status != 'Failed'`, [user_id, cg.tarikhGanti]);
        if (dupCheck.length > 0) {
          return res.status(400).json({ success: false, error: `Replacement Date ${cg.tarikhGanti} has already been claimed.` });
        }
        
        // 4. Not an approved leave date
        const [leaveCheck] = await pool.query(`SELECT leave_id FROM leave_requests WHERE user_id = ? AND status IN ('Approved', 'Pending HOD', 'Pending Branch Leader') AND ? BETWEEN start_date AND end_date`, [user_id, cg.tarikhGanti]);
        if (leaveCheck.length > 0) {
          return res.status(400).json({ success: false, error: `Replacement Date ${cg.tarikhGanti} falls on your existing approved leave.` });
        }
      }
    }

    let mc_file_url = null;
    let mcLocalFilePath = null;
    let mcMimeType = null;
    let mcOriginalName = null;
    if (req.file) {
      mcMimeType = req.file.mimetype || null;
      mcOriginalName = req.file.originalname || null;
      const fileCheck = validateUploadedFile(req.file);
      if (!fileCheck.valid) {
        return res.status(400).json({ success: false, error: fileCheck.error });
      }
      const safeExt = getSafeUploadExtension(req.file.originalname);
      const safeFilename = `${crypto.randomUUID()}${safeExt}`;
      const filename = path.basename(safeFilename);
      const uploadsRoot = path.resolve(uploadsDir);
      const resolvedTempDir = path.resolve(tempDir);
      const requestedTempFile = path.basename(String(req.file.filename || req.file.path || ""));
      let verifiedTempFile = null;
      for (const existingFile of fs.readdirSync(resolvedTempDir)) {
        if (existingFile === requestedTempFile) {
          verifiedTempFile = existingFile;
          break;
        }
      }

      if (!verifiedTempFile) {
        throw new Error("Invalid source file path");
      }

      const resolvedSource = path.resolve(resolvedTempDir, verifiedTempFile);

      if (!resolvedSource.startsWith(resolvedTempDir + path.sep)) {
        throw new Error("Invalid source file path");
      }

      try {
        if (!/^[a-zA-Z0-9._-]+$/.test(filename) || filename.includes("..")) {
          throw new Error("Invalid filename");
        }

        // Sanitize employee name and branch to avoid invalid folder names
        const cleanFolder = `${employeeName} (${employeeBranch})`
          .replace(/\.{2,}/g, "")
          .replace(/[^a-zA-Z0-9_\- ]/g, "_")
          .trim();
        let folderName = path.basename(cleanFolder).trim();
        if (!folderName || folderName === "." || folderName === ".." || !/^[a-zA-Z0-9_\- ]+$/.test(folderName)) {
          folderName = "general";
        }
        const userUploadsDir = path.resolve(uploadsRoot, folderName);

        if (!userUploadsDir.startsWith(uploadsRoot + path.sep)) {
          throw new Error("Invalid destination directory");
        }

        // Ensure subdirectory exists
        if (!fs.existsSync(userUploadsDir)) {
          fs.mkdirSync(userUploadsDir, { recursive: true });
        }

        // Move file from temp to subdirectory
        const resolvedPath = path.resolve(userUploadsDir, filename);
        if (!resolvedPath.startsWith(userUploadsDir + path.sep)) {
          throw new Error("Invalid path");
        }

        fs.renameSync(resolvedSource, resolvedPath);

        // Store relative path URL
        mc_file_url = `/uploads/${folderName}/${filename}`;
        mcLocalFilePath = resolvedPath;

        // Backup to Supabase with folder structure
        const supabaseStoragePath = `${folderName}/${filename}`;
        uploadToSupabaseStorage(resolvedPath, supabaseStoragePath, req.file.mimetype);
      } catch (fileErr) {
        console.error("❌ Error organizing file into subfolder:", fileErr);
        // Fallback: move to base uploadsDir
        try {
          const fallbackFilename = path.basename(`${crypto.randomUUID()}${safeExt}`);
          if (!/^[a-zA-Z0-9._-]+$/.test(fallbackFilename) || fallbackFilename.includes("..")) {
            throw new Error("Invalid fallback filename");
          }
          const resolvedFallback = path.resolve(uploadsRoot, fallbackFilename);

          if (!resolvedFallback.startsWith(uploadsRoot + path.sep)) {
            throw new Error("Invalid destination");
          }

          if (fs.existsSync(resolvedSource)) {
            fs.renameSync(resolvedSource, resolvedFallback);
            mc_file_url = `/uploads/${fallbackFilename}`;
            mcLocalFilePath = resolvedFallback;
            uploadToSupabaseStorage(resolvedFallback, fallbackFilename, req.file.mimetype);
          }
        } catch (fallbackErr) {
          console.error("❌ Fallback move also failed:", fallbackErr);
        }
      }
    }
    // 1. Resolve company_id for the employee
    const [empCompRows] = await pool.query(
      `SELECT COALESCE(
        (SELECT cur.company_id FROM company_user_roles cur WHERE cur.user_id = p.user_id AND cur.status = 'active' ORDER BY cur.company_id DESC LIMIT 1),
        b.company_id,
        CASE WHEN UPPER(p.branch) = 'RAYRENT' THEN 2 ELSE 1 END
      )::int AS company_id,
      COALESCE(
        (SELECT cur.role_id FROM company_user_roles cur WHERE cur.user_id = p.user_id AND cur.status = 'active' ORDER BY cur.company_id DESC LIMIT 1),
        p.role_id
      ) AS role_id
      FROM profiles p
      LEFT JOIN LATERAL (
        SELECT b1.company_id, b1.name AS branch_name
        FROM branches b1
        WHERE UPPER(b1.code) = UPPER(p.branch)
        ORDER BY CASE WHEN b1.company_id = 1 THEN 0 ELSE 1 END, b1.id ASC
        LIMIT 1
      ) b ON TRUE
      WHERE p.user_id = ?`,
      [user_id]
    );
    let applicantCompanyId = empCompRows[0]?.company_id || 1;
    if (String(employeeBranch || '').toUpperCase().startsWith('RV')) {
      applicantCompanyId = 3;
    }

    let initialStatus = 'Pending HOD';
    let resolvedSubmitWorkflow = null;

    if (leave_type === 'Cuti Sakit' || leave_type === 'Sick Leave') {
      initialStatus = 'Approved';
    } else {
      try {
        const wfCtx = await loadLeaveWorkflowContext([applicantCompanyId]);
        const applicantStaff = (wfCtx.activeStaff || []).find(
          (s) => String(s.user_id || '').toLowerCase() === String(user_id || '').toLowerCase()
        ) || {};
        resolvedSubmitWorkflow = buildCompanyWorkflowResolution(wfCtx, applicantCompanyId, {
          user_id,
          branch: employeeBranch,
          department: employeeDept,
          role: applicantStaff.role || employeeRole,
          role_name: applicantStaff.role_name,
          copied_from_role_name: applicantStaff.copied_from_role_name,
          role_type: applicantStaff.role_type,
          scope_type: applicantStaff.scope_type,
        });
        initialStatus = resolvedSubmitWorkflow.initialStatus || initialStatus;
      } catch (wfResolveErr) {
        console.warn('Leave submit workflow resolution warning:', wfResolveErr.message);
        const normEmpRole = (employeeRole || '').toLowerCase().trim();
        const hasDept = Boolean(normalizeDeptValue(employeeDept));
        if (String(employeeBranch).toUpperCase().startsWith('RV') || applicantCompanyId === 3) {
          initialStatus = 'Pending Administrative Assistant';
        } else if (String(employeeBranch).toUpperCase() === 'HQ') {
          if (normEmpRole === 'head_of_department' || normEmpRole === 'head of department' || !hasDept) {
            initialStatus = 'Pending Operation Manager';
          } else {
            initialStatus = 'Pending HOD';
          }
        } else {
          initialStatus = 'Pending Branch Leader';
        }
      }
    }

    try {
      await pool.query(`ALTER TABLE leave_requests ADD COLUMN IF NOT EXISTS phone VARCHAR(50)`);
      await pool.query(`ALTER TABLE profiles ADD COLUMN IF NOT EXISTS phone VARCHAR(50)`);
      await pool.query(`ALTER TABLE leave_requests ADD COLUMN IF NOT EXISTS created_by VARCHAR(100)`);
      await pool.query(`ALTER TABLE leave_requests ADD COLUMN IF NOT EXISTS employee_id VARCHAR(100)`);
      await ensureLeaveTelegramTrackingColumns();
      await pool.query(`ALTER TABLE leave_requests ADD COLUMN IF NOT EXISTS leave_session VARCHAR(30) DEFAULT 'FULL'`);
      await pool.query(`ALTER TABLE leave_requests ADD COLUMN IF NOT EXISTS start_session VARCHAR(20) DEFAULT 'FULL'`);
      await pool.query(`ALTER TABLE leave_requests ADD COLUMN IF NOT EXISTS end_session VARCHAR(20) DEFAULT 'FULL'`);
      await pool.query(`ALTER TABLE leave_requests ALTER COLUMN days TYPE NUMERIC(5,1) USING days::numeric(5,1)`);
    } catch(migErr) {}

    const [result] = await pool.query(
      `
      INSERT INTO leave_requests
        (user_id, created_by, employee_id, leave_type, start_date, end_date, days, leave_session, start_session, end_session, reason, status, waris_nama, waris_phone, waris_alamat, waris_hubungan, cuti_ganti_tarikh, cuti_ganti_hari, cuti_ganti_jam, cuti_tanpa_gaji_phone, cuti_tanpa_gaji_signature, mc_file_url, phone)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `,
      [
        user_id, user_id, user_id, leave_type, start_date, end_date, days, leave_session, start_session, end_session, safeReason, initialStatus, waris_nama, waris_phone, waris_alamat, waris_hubungan, cuti_ganti_tarikh || null, cuti_ganti_hari || null, cuti_ganti_jam || null, cuti_tanpa_gaji_phone || null, signature_val, mc_file_url, applicantPhone
      ]
    );

    if (cutiGantiData.length > 0) {
      for (const cg of cutiGantiData) {
        if (!cg.tarikhGanti) continue;
        const replaceDate = cg.tarikhGanti;
        const leaveDate = cg.tarikhCuti || start_date;
        const description = cg.keterangan || safeReason.split('\n\n[CUTI_GANTI_DATA')[0];
        // jamGanti is "--" from UI, fallback to 4
        const reqJam = cg.jamGanti && cg.jamGanti !== "--" ? Number(cg.jamGanti) : 4;

        await pool.query(
          `INSERT INTO replacement_leave_requests (employee_id, leave_request_id, leave_date, replacement_date, description, required_hours, validation_status) VALUES (?, ?, ?, ?, ?, ?, 'Pending')`,
          [user_id, result.insertId, leaveDate, replaceDate, description, reqJam]
        );
      }
    }

    const [rows] = await pool.query(
      `SELECT lr.*, p.full_name, p.branch, p.department, p.email, COALESCE(lr.phone, p.phone, '') AS phone FROM leave_requests lr JOIN profiles p ON p.user_id = lr.user_id WHERE lr.leave_id = ?`,
      [result.insertId]
    );

    // Save Phone number to profile for auto-population on future leave requests
    const safeApplicantPhone = safeString(applicantPhone);
    if (safeApplicantPhone) {
      try {
        await pool.query(
          `UPDATE profiles SET phone = ? WHERE user_id = ?`,
          [safeApplicantPhone, user_id]
        );
      } catch (phoneErr) {
        console.error("Warning: could not save phone to profile:", phoneErr);
      }
    }

    let leaveData = rows[0];

    // Log System Activity for Leave Discussion timeline
    try {
      await logLeaveDiscussionSystemActivity(result.insertId, "Leave request submitted.");
      if (initialStatus === "Approved") {
        await logLeaveDiscussionSystemActivity(result.insertId, "Leave request completed (auto-approved).");
      } else {
        await logLeaveDiscussionSystemActivity(
          result.insertId,
          `Waiting for ${formatLeaveStageRoleLabel(initialStatus)} approval.`
        );
      }
    } catch (sysLogErr) {
      console.warn("Leave discussion initial system activity warning:", sysLogErr.message);
    }

    lastAutoRejectCheckedAt = 0;
    const submittedStartIso = toIsoDateOnly(start_date);
    if (
      /^(Pending|Awaiting)/i.test(String(initialStatus || "")) &&
      submittedStartIso &&
      submittedStartIso <= getMalaysiaTodayDateStr()
    ) {
      await autoRejectPendingLeaves({ force: true });
      const [refreshedRows] = await pool.query(
        `SELECT lr.*, p.full_name, p.branch, p.department, p.email, COALESCE(lr.phone, p.phone, '') AS phone FROM leave_requests lr JOIN profiles p ON p.user_id = lr.user_id WHERE lr.leave_id = ?`,
        [result.insertId]
      );
      if (refreshedRows && refreshedRows[0]) {
        leaveData = refreshedRows[0];
      }
    }

    res.status(201).json({ success: true, leaveRequest: leaveData });
    broadcastPresenceUpdate({ type: 'leave-status', leaveId: result.insertId, status: leaveData?.status || initialStatus, userId: user_id });

    // --- SEND TELEGRAM NOTIFICATION TO HR GROUP (NOTIFICATION ONLY) ---
    const leaveIdKey = String(result.insertId);
    const telegramInitPromise = (async () => {
      try {
        let companyName = "";
        if (applicantCompanyId) {
          const [compRows] = await pool.query(
            `SELECT company_name FROM companies WHERE id = ? LIMIT 1`,
            [applicantCompanyId]
          );
          companyName = compRows?.[0]?.company_name || "";
        }
        let balanceDays = null;
        if (isAnnualOrEmergencyLeave(leaveData?.leave_type)) {
          const leaveStartYear = leaveData?.start_date ? new Date(leaveData.start_date).getFullYear() : new Date().getFullYear();
          balanceDays = await getAnnualLeaveBalanceForUser(leaveData.user_id, Number.isFinite(leaveStartYear) ? leaveStartYear : null);
        }
        let replacementMeta = {};
        if (isReplacementLeave(leaveData?.leave_type)) {
          replacementMeta = await fetchReplacementMetaForLeave(result.insertId, leaveData);
        }
        const tgRes = await sendNewLeaveRequestTelegramNotification({
          ...leaveData,
          company_name: companyName,
          balance_days: balanceDays,
          ...replacementMeta,
          mc_file_path: mcLocalFilePath,
          mc_mime_type: mcMimeType,
          mc_original_name: mcOriginalName,
        });
        if (!tgRes?.skipped) {
          const notifiedStatus = String(leaveData?.status || initialStatus || "").trim();
          await pool.query(
            `UPDATE leave_requests
             SET telegram_message_id = COALESCE(telegram_message_id, ?),
                 telegram_notified_status = CASE WHEN status = ? THEN ? ELSE telegram_notified_status END
             WHERE leave_id = ?`,
            [tgRes?.messageId || null, notifiedStatus, notifiedStatus, result.insertId]
          ).catch(() => {});
        }
        if (
          String(leaveData?.status || initialStatus || "").trim().toLowerCase() === "approved"
        ) {
          const entries = await ensureHalfDayTrackingRowsForLeave(leaveData);
          if (isLeaveActiveOnDate(leaveData?.start_date, leaveData?.end_date)) {
            await sendStaffOnLeaveTodayDigest();
          }
          for (const entry of entries) {
            if (entry.leaveDate <= getMalaysiaTodayDateStr()) {
              await syncHalfDayAttendanceForUserDate(leaveData.user_id, entry.leaveDate, {
                allowIncompleteCheck: entry.leaveDate < getMalaysiaTodayDateStr(),
              });
            }
          }
        }
      } catch (tgErr) {
        console.error("Failed to send Telegram leave notification:", tgErr?.response?.data || tgErr.message);
      } finally {
        pendingLeaveTelegramInitPromises.delete(leaveIdKey);
      }
    })();
    pendingLeaveTelegramInitPromises.set(leaveIdKey, telegramInitPromise);
    
    // Generate and save the leave form PDF locally and on Supabase Storage
    generateAndSaveLeaveFormPDF(result.insertId);

    // --- SEND IN-APP NOTIFICATION TO USER ---
    try {
      await notificationService.createNotification({
        userId: user_id,
        title: 'Leave Request Submitted',
        message: (leaveData.leave_type?.trim().toLowerCase() === 'sick leave' || leaveData.leave_type?.trim().toLowerCase() === 'cuti sakit')
          ? `Your request for ${leaveData.leave_type} (${leaveData.days} day(s)) has been submitted and automatically approved.`
          : `Your request for ${leaveData.leave_type} (${leaveData.days} day(s)) has been submitted and is pending approval.`,
        type: 'leave_approval',
        scope: 'personal',
        sendPush: true,
      });
    } catch (notifErr) {
      console.error("Failed to create in-app notification for user:", notifErr);
    }

    // --- SEND EMAIL NOTIFICATION TO USER ---
    if (leaveData && leaveData.email) {
      emailService.sendLeaveSubmittedEmailToUser({
        employeeEmail: leaveData.email,
        employeeName: leaveData.full_name,
        leaveType: leaveData.leave_type,
        startDate: emailService.formatDMY(leaveData.start_date),
        endDate: emailService.formatDMY(leaveData.end_date)
      }).catch(err => {
        console.error("Failed to send leave submitted email to user:", err);
      });
    }

    // --- SEND EMAIL NOTIFICATION TO HOD / BRANCH LEADER / OPERATION MANAGER / MANAGING DIRECTOR & HR ---
    if (initialStatus !== "Approved" && leaveData) {
      try {
        let approverEmail = "";
        let approverUserId = null;
        let approverTitle = "Approver";
        let approverName = "Approver";

        // Prefer the exact approver resolved from the applicant's company/branch/department workflow
        const firstResolvedStep = resolvedSubmitWorkflow?.firstStep;
        if (firstResolvedStep?.approver) {
          approverEmail = firstResolvedStep.approver.email || "";
          approverUserId = firstResolvedStep.approver.user_id || null;
          approverName = firstResolvedStep.approver.full_name || firstResolvedStep.role_name || "Approver";
          approverTitle = firstResolvedStep.role_name || firstResolvedStep.approver.role_name || "Approver";
        } else if (initialStatus === "Pending Managing Director" || initialStatus === "Pending MD") {
          const [mdRows] = await pool.query(
            `SELECT p.email, p.user_id, p.full_name FROM profiles p LEFT JOIN user_role ur ON p.user_id = ur.user_id LEFT JOIN roles r ON p.role_id = r.id WHERE (LOWER(COALESCE(ur.role, '')) LIKE '%managing%director%' OR LOWER(COALESCE(ur.role, '')) = 'md' OR LOWER(COALESCE(r.name, '')) LIKE '%managing%director%' OR LOWER(COALESCE(r.name, '')) = 'md' OR LOWER(COALESCE(p.role, '')) LIKE '%managing%director%' OR LOWER(COALESCE(p.role, '')) = 'md') AND p.status = 'Active' LIMIT 1`
          );
          if (mdRows && mdRows.length > 0) {
            approverEmail = mdRows[0].email;
            approverUserId = mdRows[0].user_id;
            approverName = mdRows[0].full_name || "Managing Director";
            approverTitle = "Managing Director";
          }
        } else if (initialStatus === "Pending Operation Manager" || initialStatus === "Pending Operation" || initialStatus === "Pending Finance") {
          const [omRows] = await pool.query(
            `SELECT p.email, p.user_id, p.full_name FROM profiles p LEFT JOIN user_role ur ON p.user_id = ur.user_id LEFT JOIN roles r ON p.role_id = r.id WHERE (LOWER(COALESCE(ur.role, '')) LIKE '%operation%manager%' OR LOWER(COALESCE(ur.role, '')) LIKE '%finance%manager%' OR LOWER(COALESCE(r.name, '')) LIKE '%operation%manager%' OR LOWER(COALESCE(r.name, '')) LIKE '%finance%manager%' OR LOWER(COALESCE(p.role, '')) LIKE '%operation%manager%' OR LOWER(COALESCE(p.role, '')) LIKE '%finance%manager%') AND p.status = 'Active' LIMIT 1`
          );
          if (omRows && omRows.length > 0) {
            approverEmail = omRows[0].email;
            approverUserId = omRows[0].user_id;
            approverName = omRows[0].full_name || "Operation Manager";
            approverTitle = "Operation Manager";
          }
        } else if (initialStatus === "Pending Branch Leader") {
          const [blRows] = await pool.query(
            `SELECT p.email, p.user_id, p.full_name FROM profiles p LEFT JOIN user_role ur ON p.user_id = ur.user_id LEFT JOIN roles r ON p.role_id = r.id WHERE (LOWER(COALESCE(ur.role, '')) LIKE '%branch%leader%' OR LOWER(COALESCE(r.name, '')) LIKE '%branch%leader%' OR LOWER(COALESCE(r.copied_from_role_name, '')) LIKE '%branch%leader%' OR LOWER(COALESCE(p.role, '')) LIKE '%branch%leader%') AND UPPER(p.branch) = UPPER(?) AND p.status = 'Active' LIMIT 1`,
            [leaveData.branch]
          );
          if (blRows && blRows.length > 0) {
            approverEmail = blRows[0].email;
            approverUserId = blRows[0].user_id;
            approverName = blRows[0].full_name || "Branch Leader";
            approverTitle = "Branch Leader";
          }
        } else if (initialStatus === "Pending HOD" || initialStatus === "Pending Head of Department") {
          const [hodRows] = await pool.query(
            `SELECT p.email, p.user_id, p.full_name FROM profiles p LEFT JOIN user_role ur ON p.user_id = ur.user_id LEFT JOIN roles r ON p.role_id = r.id WHERE (LOWER(COALESCE(ur.role, '')) LIKE '%head%department%' OR LOWER(COALESCE(ur.role, '')) = 'hod' OR LOWER(COALESCE(r.name, '')) LIKE '%head%department%' OR LOWER(COALESCE(r.name, '')) = 'hod' OR LOWER(COALESCE(r.copied_from_role_name, '')) LIKE '%head%department%' OR LOWER(COALESCE(p.role, '')) LIKE '%head%department%' OR LOWER(COALESCE(p.role, '')) = 'hod') AND (LOWER(p.department) = LOWER(?) OR ?::text IS NULL) AND p.status = 'Active' LIMIT 1`,
            [employeeDept, employeeDept]
          );
          if (hodRows && hodRows.length > 0) {
            approverEmail = hodRows[0].email;
            approverUserId = hodRows[0].user_id;
            approverName = hodRows[0].full_name || "Head of Department";
            approverTitle = "Head of Department";
          }
        }

        if (approverEmail) {
          emailService.sendLeaveApprovalEmail({
            approverEmail: approverEmail,
            approverName: approverName,
            employeeName: leaveData.full_name,
            employeeId: leaveData.user_id,
            department: leaveData.department || employeeDept,
            branch: leaveData.branch || employeeBranch,
            leaveType: leaveData.leave_type,
            startDate: emailService.formatDMY(leaveData.start_date),
            endDate: emailService.formatDMY(leaveData.end_date),
            totalDays: leaveData.days,
            leaveReason: leaveData.reason,
            approvalUrl: `https://rayharstaffportal.vercel.app/leave/admin?leaveId=${result.insertId}`
          }).catch(err => {
            console.error("Failed to send approver notification email:", err);
          });
        }

        if (approverUserId) {
          await notificationService.createNotification({
            userId: approverUserId,
            title: `New Leave Request: ${leaveData.full_name}`,
            message: `${leaveData.leave_type} (${leaveData.days} day(s)) from ${emailService.formatDMY(leaveData.start_date)} to ${emailService.formatDMY(leaveData.end_date)} requires your approval.`,
            type: 'leave_approval',
            scope: 'team',
            relatedLeaveId: result.insertId,
            sendEmail: !!approverEmail,
            emailData: {
              type: 'leave_request',
              approverEmail,
              approverName: approverTitle,
              employeeName: leaveData.full_name,
              leaveType: leaveData.leave_type,
              startDate: emailService.formatDMY(leaveData.start_date),
              endDate: emailService.formatDMY(leaveData.end_date),
              days: leaveData.days,
              reason: leaveData.reason,
              leaveId: result.insertId,
            },
            sendPush: true,
          });
        }

        // Determine exact target title for progress notification
        let waitingTargetTitle = "";
        if (firstResolvedStep) {
          const stepTitle = firstResolvedStep.role_name || approverTitle || "Approver";
          const stepCtx = firstResolvedStep.approver_context || employeeBranch || "";
          if (firstResolvedStep.approver?.full_name) {
            waitingTargetTitle = `${stepTitle} (${String(firstResolvedStep.approver.full_name).toUpperCase()} • ${stepCtx})`;
          } else if (stepCtx) {
            waitingTargetTitle = `${stepTitle} (${stepCtx})`;
          } else {
            waitingTargetTitle = stepTitle;
          }
        } else if (initialStatus === "Pending Managing Director" || initialStatus === "Pending MD") {
          waitingTargetTitle = "Managing Director";
        } else if (initialStatus === "Pending Operation Manager" || initialStatus === "Pending Operation" || initialStatus === "Pending Finance") {
          waitingTargetTitle = "Operation Manager";
        } else if (initialStatus === "Pending Branch Leader") {
          const [blRows] = await pool.query(
            `SELECT UPPER(p.full_name) AS full_name FROM profiles p LEFT JOIN user_role ur ON p.user_id = ur.user_id LEFT JOIN roles r ON p.role_id = r.id WHERE (LOWER(COALESCE(ur.role, '')) LIKE '%branch%leader%' OR LOWER(COALESCE(r.name, '')) LIKE '%branch%leader%' OR LOWER(COALESCE(p.role, '')) LIKE '%branch%leader%') AND LOWER(p.branch) = LOWER(?) AND p.status = 'Active' LIMIT 1`,
            [employeeBranch]
          );
          const blName = (blRows && blRows.length > 0 && blRows[0].full_name) ? blRows[0].full_name : "";
          waitingTargetTitle = blName ? `Branch Leader (${blName} • ${employeeBranch})` : `Branch Leader (${employeeBranch})`;
        } else if (initialStatus === "Pending HOD" || initialStatus === "Pending Head of Department") {
          const [hodRows] = await pool.query(
            `SELECT UPPER(p.full_name) AS full_name, p.department FROM profiles p LEFT JOIN user_role ur ON p.user_id = ur.user_id LEFT JOIN roles r ON p.role_id = r.id WHERE (LOWER(COALESCE(ur.role, '')) LIKE '%head%department%' OR LOWER(COALESCE(ur.role, '')) = 'hod' OR LOWER(COALESCE(r.name, '')) LIKE '%head%department%' OR LOWER(COALESCE(r.name, '')) = 'hod' OR LOWER(COALESCE(p.role, '')) LIKE '%head%department%' OR LOWER(COALESCE(p.role, '')) = 'hod') AND (LOWER(p.department) = LOWER(?) OR ?::text IS NULL) AND p.status = 'Active' LIMIT 1`,
            [leaveData.department, leaveData.department]
          );
          const dCode = formatDeptForApprover((hodRows && hodRows.length > 0 && hodRows[0].department) ? hodRows[0].department : leaveData.department);
          waitingTargetTitle = `Head of Department (${dCode})`;
        } else {
          waitingTargetTitle = initialStatus.replace(/^Pending\s+/i, "").trim() || "Approver";
        }

        const employeeMsg = `Your leave application for ${leaveData.leave_type} (${leaveData.days} day(s)) is currently waiting for ${waitingTargetTitle}.`;
        const teamMsg = `${leaveData.full_name}'s leave application for ${leaveData.leave_type} (${leaveData.days} day(s)) is currently waiting for ${waitingTargetTitle}.`;

        // Personal notification for the employee (goes to Personal tab)
        await notificationService.createNotification({
          userId: leaveData.user_id, 
          title: `Leave Approval Progress`, 
          message: employeeMsg, 
          type: 'leave_approval',
          scope: 'personal',
          relatedLeaveId: result.insertId,
          sendPush: true,
        });

        // Team notification title for progress (shown in Team Management tab)
        const teamProgressTitle = `Leave Approval Progress: ${leaveData.full_name}`;

        // Notify all elevated roles (HR Admins, Managing Director, Operation Manager)
        // AND if branch employee, also include the active branch leader of that branch
        const [elevatedRows] = await pool.query(
          `SELECT DISTINCT p.email, p.user_id, ur.role 
           FROM profiles p 
           JOIN user_role ur ON p.user_id = ur.user_id 
           LEFT JOIN roles r ON p.role_id = r.id
           WHERE (
             ur.role IN ('hr_admin', 'managing_director', 'operation_manager', 'finance_manager')
             OR (
               (LOWER(COALESCE(ur.role, '')) LIKE '%branch%leader%' OR LOWER(COALESCE(r.name, '')) LIKE '%branch%leader%' OR LOWER(COALESCE(p.role, '')) LIKE '%branch%leader%')
               AND UPPER(p.branch) = UPPER(?)
             )
           )
           AND p.status = 'Active' 
           AND p.user_id != ?`,
          [leaveData.branch || employeeBranch || '', leaveData.user_id]
        );
        for (const el of (elevatedRows || [])) {
          if (el.user_id === approverUserId) continue; // Already received direct action notification
          if (el.email && el.role === 'hr_admin') {
            const safeName = escapeHtml(leaveData.full_name || 'Employee');
            const fallbackHtml = `<p>FYI - New Leave Application from ${safeName}.</p>`;
            sendNotificationEmail(el.email, `FYI - New Leave Application: ${safeName}`, fallbackHtml).catch(err => {
              console.error("Failed to send HR notification email:", err);
            });
          }
          if (el.user_id) {
            let userTeamMsg = teamMsg;
            if (
              ((el.role === 'managing_director' || el.role === 'md') && (initialStatus === 'Pending Managing Director' || initialStatus === 'Pending MD')) ||
              ((el.role === 'operation_manager' || el.role === 'finance_manager') && (initialStatus === 'Pending Operation Manager' || initialStatus === 'Pending Operation' || initialStatus === 'Pending Finance'))
            ) {
              userTeamMsg = `${leaveData.full_name}'s leave application for ${leaveData.leave_type} (${leaveData.days} day(s)) is currently waiting for your approval.`;
            }

            // Send "Leave Approval Progress: [Name]" (matches 3rd screenshot, personalized for approver)
            notificationService.createNotification({
              userId: el.user_id,
              title: teamProgressTitle,
              message: userTeamMsg,
              type: 'leave_approval',
              scope: 'team',
              relatedLeaveId: result.insertId,
              sendPush: false,
            }).catch(err => console.error("Failed to send team progress notification:", err));
          }
        }

      } catch (mailErr) {
        console.error("Error sending workflow emails/notifications:", mailErr);
      }
    } else if (initialStatus === "Approved" && leaveData) {
      try {
        const leaveNotifTitle = `${leaveData.full_name} submitted a Leave Request`;
        const leaveNotifMessage = `${leaveData.leave_type} - ${new Date(leaveData.start_date).toLocaleDateString("en-GB")} - ${leaveData.days} Day(s)`;
        const teamProgressTitle = `Leave Approved`;
        const teamMsg = `${leaveData.full_name}'s leave application for ${leaveData.leave_type} (${leaveData.days} day(s)) was automatically approved.`;
        
        // Notify all elevated roles
        const [elevatedRows] = await pool.query(
          `SELECT DISTINCT p.email, p.user_id, ur.role 
           FROM profiles p 
           JOIN user_role ur ON p.user_id = ur.user_id 
           WHERE ur.role IN ('hr_admin', 'managing_director', 'operation_manager', 'finance_manager') 
             AND p.status = 'Active' 
             AND p.user_id != ?`,
          [leaveData.user_id]
        );

        for (const el of (elevatedRows || [])) {
          if (el.email && el.role === 'hr_admin') {
            const safeName = escapeHtml(leaveData.full_name || 'Employee');
            const fallbackHtml = `<p>FYI - New Leave Application from ${safeName} (Auto-Approved).</p>`;
            if (typeof sendNotificationEmail !== 'undefined') {
              sendNotificationEmail(el.email, `FYI - Auto-Approved Leave Application: ${safeName}`, fallbackHtml).catch(err => {
                console.error("Failed to send HR notification email:", err);
              });
            }
          }
          if (el.user_id) {
            notificationService.createNotification({
              userId: el.user_id,
              title: leaveNotifTitle,
              message: leaveNotifMessage,
              type: 'leave_approval',
              scope: 'team',
              relatedLeaveId: result.insertId,
              sendPush: true,
            }).catch(err => console.error("Failed to send elevated in-app notification:", err));

            notificationService.createNotification({
              userId: el.user_id,
              title: teamProgressTitle,
              message: teamMsg,
              type: 'leave_approval',
              scope: 'team',
              relatedLeaveId: result.insertId,
              sendPush: false,
            }).catch(err => console.error("Failed to send team progress notification:", err));
          }
        }
      } catch (mailErr) {
        console.error("Error sending auto-approved notifications:", mailErr);
      }
    }

  } catch (err) {
    console.error("Create Leave Request Error:", err);
    res.status(500).json({ success: false, error: err.message });
  }
});

app.patch("/api/leave-requests/:leaveId/status", async (req, res) => {
  const leaveId = safeString(req.params.leaveId);
  const status = safeString(req.body?.status);
  const approver_id = safeString(req.body?.approver_id);
  const approver_note = safeString(req.body?.approver_note);
  const remarks = safeString(req.body?.remarks);
  const action = safeString(req.body?.action);
  const role = safeString(req.body?.role);

  // status can be 'Approved', 'Rejected', etc.
  // action can be 'Approve' or 'Reject'


  try {
    const [leaveRows] = await pool.query("SELECT * FROM leave_requests WHERE leave_id = ?", [leaveId]);
    if (leaveRows.length === 0) return res.status(404).json({ success: false, error: "Leave not found" });
    
    const currentStatus = leaveRows[0].status;
    const user_id = leaveRows[0].user_id;
    const leaveCreatedBy = leaveRows[0].created_by || user_id;
    const leaveEmployeeId = leaveRows[0].employee_id || user_id;

    // Auto-reject if still Pending when leave start date is today or earlier (not approved before start date)
    const targetLeaveStartIso = toIsoDateOnly(leaveRows[0].start_date);
    if (
      /^(Pending|Awaiting)/i.test(String(currentStatus || "")) &&
      targetLeaveStartIso &&
      targetLeaveStartIso <= getMalaysiaTodayDateStr()
    ) {
      await autoRejectPendingLeaves({ force: true });
      if (action === "Approve" || status === "Approved") {
        return res.status(400).json({
          success: false,
          error:
            "Leave request has been automatically rejected because it was not approved before the leave start date.",
        });
      }
      return res.json({
        success: true,
        status: "Rejected",
        message: AUTO_REJECT_LEAVE_NOTE,
      });
    }

    // --- SECURITY CHECK: PREVENT SELF-APPROVAL / SELF-REJECTION ---
    // A user who submits their own leave request MUST NOT be able to Approve or Reject their own leave request.
    // Rule applies dynamically to all roles (HR Admin, HOD, Branch Leader, Operation Manager, Managing Director, etc.)
    const currentApproverId = safeString(req.user?.id || req.user?.user_id || approver_id).trim().toLowerCase();
    const currentApproverEmpId = safeString(req.user?.employee_id || req.user?.user_id || approver_id).trim().toLowerCase();

    const isSelfApproval = Boolean(
      (currentApproverId && (
        currentApproverId === String(leaveCreatedBy).trim().toLowerCase() ||
        currentApproverId === String(leaveEmployeeId).trim().toLowerCase() ||
        currentApproverId === String(user_id).trim().toLowerCase()
      )) ||
      (currentApproverEmpId && (
        currentApproverEmpId === String(leaveEmployeeId).trim().toLowerCase() ||
        currentApproverEmpId === String(leaveCreatedBy).trim().toLowerCase() ||
        currentApproverEmpId === String(user_id).trim().toLowerCase()
      ))
    );

    if (isSelfApproval) {
      return res.status(403).json({
        success: false,
        error: "Unauthorized: You cannot approve or reject your own leave request."
      });
    }

    // Resolve applicant's company, branch, and department upfront for both authorization and workflow advancement
    let empBranch = "";
    let empDept = "";
    let empCompId = 1;
    try {
      const [empBranchCheck] = await pool.query(
        `SELECT p.branch, p.department,
                COALESCE(
                  (SELECT cur.company_id FROM company_user_roles cur WHERE cur.user_id = p.user_id AND cur.status = 'active' ORDER BY cur.company_id DESC LIMIT 1),
                  b.company_id,
                  CASE WHEN UPPER(p.branch) = 'RAYRENT' THEN 2 ELSE 1 END
                )::int AS company_id
         FROM profiles p
         LEFT JOIN LATERAL (
           SELECT b1.company_id
           FROM branches b1
           WHERE UPPER(b1.code) = UPPER(p.branch)
           ORDER BY CASE WHEN b1.company_id = 1 THEN 0 ELSE 1 END, b1.id ASC
           LIMIT 1
         ) b ON TRUE
         WHERE p.user_id = ?`,
        [user_id]
      );
      empBranch = empBranchCheck[0]?.branch || "";
      empDept = empBranchCheck[0]?.department || "";
      empCompId = empBranchCheck[0]?.company_id || 1;
      if (String(empBranch).toUpperCase().startsWith("RV")) {
        empCompId = 3;
      }
    } catch (_) {}

    // --- SECURITY CHECK: HOD/Branch Leader must match Department/Branch (unless live Scope Boundary is Company/Group-wide or authorized via approval_company_ids) ---
    const approverCategory = await resolveApproverCategoryFromDb(approver_id, role, empCompId);
    const normApproverRole = safeLower(role).replace(/\s+/g, "_");
    const effectiveApproverCat = approverCategory && approverCategory !== "other" ? approverCategory : normApproverRole;

    let approverLiveScopeType = "";
    let approverApprovalCompanyIds = [];
    if (approver_id) {
      try {
        const [appScopeRows] = await pool.query(
          `SELECT COALESCE(r_cur.scope_type, r_p.scope_type, r_ur.scope_type, '') AS scope_type,
                  r_cur.approval_company_ids AS cur_approval_ids,
                  r_p.approval_company_ids AS p_approval_ids,
                  r_ur.approval_company_ids AS ur_approval_ids
             FROM profiles p
             LEFT JOIN LATERAL (
               SELECT cur1.role_id
                 FROM company_user_roles cur1
                WHERE cur1.user_id = p.user_id AND cur1.status = 'active'
                ORDER BY (CASE WHEN cur1.company_id = ? THEN 0 ELSE 1 END), cur1.is_default DESC, cur1.company_id DESC
                LIMIT 1
             ) cur ON TRUE
             LEFT JOIN roles r_cur ON r_cur.id = cur.role_id
             LEFT JOIN roles r_p ON r_p.id = p.role_id
             LEFT JOIN LATERAL (
               SELECT ur1.role_id
                 FROM user_role ur1
                WHERE ur1.user_id = p.user_id
                ORDER BY ur1.id DESC
                LIMIT 1
             ) ur ON TRUE
             LEFT JOIN roles r_ur ON r_ur.id = ur.role_id
            WHERE p.user_id = ?
            LIMIT 1`,
          [empCompId, approver_id]
        );
        if (appScopeRows && appScopeRows.length > 0) {
          const ar = appScopeRows[0];
          approverLiveScopeType = safeString(ar.scope_type);
          approverApprovalCompanyIds = Array.from(
            new Set([
              ...normalizeApprovalCompanyIds(ar.cur_approval_ids),
              ...normalizeApprovalCompanyIds(ar.p_approval_ids),
              ...normalizeApprovalCompanyIds(ar.ur_approval_ids),
            ])
          );
        }
      } catch (appScopeErr) {
        console.warn("Approver scope/cross-company check warning:", appScopeErr.message);
      }
    }

    const hasCompanyOrGroupScope = /company|parent|group/i.test(approverLiveScopeType);
    const isCrossCompanyApproverForTarget = Boolean(
      empCompId && approverApprovalCompanyIds.includes(Number(empCompId))
    );

    if (
      approver_id &&
      !hasCompanyOrGroupScope &&
      !isCrossCompanyApproverForTarget &&
      (effectiveApproverCat === "head_of_department" || effectiveApproverCat === "branch_leader")
    ) {
      const [approverRows] = await pool.query(
        "SELECT branch, department FROM profiles WHERE user_id = ?",
        [approver_id]
      );
      const [employeeRows] = await pool.query(
        "SELECT branch, department FROM profiles WHERE user_id = ?",
        [user_id]
      );

      if (approverRows.length > 0 && employeeRows.length > 0) {
        const approverData = approverRows[0];
        const employeeData = employeeRows[0];

        if (effectiveApproverCat === "head_of_department") {
          const appDept = normalizeDeptValue(approverData.department);
          const empDeptVal = normalizeDeptValue(employeeData.department);
          if (!appDept || !empDeptVal || appDept.toLowerCase() !== empDeptVal.toLowerCase()) {
            return res.status(403).json({ success: false, error: "Unauthorized: You can only approve requests from your own department." });
          }
        } else if (effectiveApproverCat === "branch_leader") {
          if (String(approverData.branch || "").trim().toUpperCase() !== String(employeeData.branch || "").trim().toUpperCase()) {
            return res.status(403).json({ success: false, error: "Unauthorized: You can only approve requests from your own branch." });
          }
        }
      }
    }
    const isValidStatus = (s) => !s || ['Approved', 'Rejected', 'Cancelled'].includes(s) || (typeof s === 'string' && s.startsWith('Pending'));
    let nextStatus = status; // Default to what frontend sent
    if (nextStatus && !isValidStatus(nextStatus)) return res.status(400).json({ success: false, error: 'Invalid status value' });

    const isHrApprover = ['hr_admin', 'hr', 'admin', 'superadmin'].includes(effectiveApproverCat) || ['hr_admin', 'hr', 'admin', 'superadmin'].includes(normApproverRole);
    let resolvedPatchWorkflow = null;
    let resolvedNextStep = null;

    if (action === 'Reject' || status === 'Rejected') {
      nextStatus = 'Rejected';
    } else if (action === 'Approve' || status === 'Approved') {
      if (isHrApprover) {
        // HR Admin acts as highest approver and can finalize approval regardless of MD/OM presence
        nextStatus = 'Approved';
      } else {
        try {
          const wfCtx = await loadLeaveWorkflowContext([empCompId]);
          const applicantStaff = (wfCtx.activeStaff || []).find(
            (s) => String(s.user_id || '').toLowerCase() === String(user_id || '').toLowerCase()
          ) || {};
          resolvedPatchWorkflow = buildCompanyWorkflowResolution(wfCtx, empCompId, {
            user_id,
            branch: empBranch,
            department: empDept,
            role: applicantStaff.role,
            role_name: applicantStaff.role_name,
            copied_from_role_name: applicantStaff.copied_from_role_name,
            role_type: applicantStaff.role_type,
            scope_type: applicantStaff.scope_type,
          });
        } catch (wfPatchErr) {
          console.warn('Patch workflow resolution warning:', wfPatchErr.message);
        }

        const effectiveSteps = resolvedPatchWorkflow?.effectiveSteps || [];
        if (effectiveSteps.length > 0) {
          let stepIdx = findStepIndexForStatus(effectiveSteps, currentStatus);
          if (stepIdx === -1) {
            try {
              const [apprRows] = await pool.query(
                "SELECT COUNT(*)::int AS cnt FROM leave_approvals WHERE leave_id = ? AND status = 'Approved'",
                [leaveId]
              );
              stepIdx = Math.min(apprRows[0]?.cnt || 0, effectiveSteps.length - 1);
            } catch (_) {
              stepIdx = 0;
            }
          }

          if (stepIdx < effectiveSteps.length - 1) {
            resolvedNextStep = effectiveSteps[stepIdx + 1];
            nextStatus = `Pending ${resolvedNextStep.role_name || resolvedNextStep.step_label || 'Approver'}`;
          } else {
            nextStatus = 'Approved';
          }
        } else {
          // Fallback for unconfigured companies
          if (currentStatus === 'Pending' || currentStatus.startsWith('Pending HOD')) {
            nextStatus = 'Pending Operation Manager';
          } else if (currentStatus === 'Pending Branch Leader') {
            if (empCompId === 2 || String(empBranch).toUpperCase() === 'RAYRENT') {
              nextStatus = 'Approved';
            } else {
              nextStatus = 'Pending MD';
            }
          } else {
            nextStatus = 'Approved';
          }
        }
      }
    }

    await ensureLeaveTelegramTrackingColumns();
    await pool.query(
      `UPDATE leave_requests SET status = ?, approver_id = ?, approver_note = ?, updated_at = NOW() WHERE leave_id = ?`,
      [nextStatus, approver_id || null, remarks || approver_note || null, leaveId]
    );

    // Sync replacement leave status (independent of leave_requests.status)
    if (nextStatus === 'Approved') {
      await pool.query(
        `UPDATE replacement_leave_requests SET validation_status = 'Awaiting Replacement Date' WHERE leave_request_id = ? AND validation_status = 'Pending'`,
        [leaveId]
      );
    } else if (nextStatus === 'Rejected') {
      await pool.query(
        `UPDATE replacement_leave_requests SET validation_status = 'Cancelled' WHERE leave_request_id = ?`,
        [leaveId]
      );
    }

    // Resolve real role display name (e.g. "Employee - testing", "Fleet Supervisor") before logging to leave_approvals & discussion
    const { approverRole: resolvedActorLabel } = await resolveApproverDisplayInfo(approver_id, role, empCompId);
    const storedApproverRole = resolvedActorLabel || role;

    // Log to leave_approvals
    await pool.query(
      `INSERT INTO leave_approvals (leave_id, approver_id, approver_role, status, remarks) VALUES (?, ?, ?, ?, ?)`,
      [leaveId, approver_id, storedApproverRole, action === 'Approve' ? 'Approved' : 'Rejected', remarks || null]
    );

    // Log System Activity to leave_discussions (keeps approval remarks strictly separate)
    try {
      const actorLabel = resolvedActorLabel || formatLeaveStageRoleLabel(role);
      if (nextStatus === 'Rejected') {
        await logLeaveDiscussionSystemActivity(leaveId, `${actorLabel} rejected the leave.`);
        await logLeaveDiscussionSystemActivity(leaveId, `Leave request closed.`);
      } else if (nextStatus === 'Approved') {
        await logLeaveDiscussionSystemActivity(leaveId, `${actorLabel} approved the leave.`);
        await logLeaveDiscussionSystemActivity(leaveId, `Leave request completed.`);
      } else if (nextStatus && nextStatus.startsWith('Pending ')) {
        await logLeaveDiscussionSystemActivity(leaveId, `${actorLabel} approved the leave.`);
        await logLeaveDiscussionSystemActivity(
          leaveId,
          `Forwarded to ${formatLeaveStageRoleLabel(nextStatus)} for approval.`
        );
      }
    } catch (sysLogErr) {
      console.warn("Leave discussion status system activity warning:", sysLogErr.message);
    }

    res.json({ success: true, nextStatus });
    broadcastPresenceUpdate({ type: 'leave-status', leaveId, status: nextStatus, userId: user_id });

    // Re-generate and save the leave form PDF with the updated status
    generateAndSaveLeaveFormPDF(leaveId);

    // --- SEND EMAIL NOTIFICATION ON STATUS CHANGE ---
    try {
      const [fullLeaveRows] = await pool.query(
        `SELECT lr.*, p.full_name as employee_name, p.email as employee_email, p.branch, p.department 
         FROM leave_requests lr 
         JOIN profiles p ON p.user_id = lr.user_id 
         WHERE lr.leave_id = ?`,
        [leaveId]
      );

      if (fullLeaveRows.length > 0) {
        const leaveData = fullLeaveRows[0];

        // --- UPDATE & NOTIFY HR TELEGRAM GROUP ON STATUS CHANGE ---
        (async () => {
          try {
            await syncLeaveRequestTelegramStatus(leaveId, {
              approverId: approver_id,
              approverRole: role,
              remarks: remarks || approver_note || "",
            });

            const normalizedNextStatus = String(nextStatus || "").trim().toLowerCase();
            if (normalizedNextStatus === "approved") {
              const entries = await ensureHalfDayTrackingRowsForLeave(leaveData);
              if (isLeaveActiveOnDate(leaveData?.start_date, leaveData?.end_date)) {
                await sendStaffOnLeaveTodayDigest();
              }
              const todayStr = getMalaysiaTodayDateStr();
              for (const entry of entries) {
                if (entry.leaveDate <= todayStr) {
                  await syncHalfDayAttendanceForUserDate(leaveData.user_id, entry.leaveDate, {
                    allowIncompleteCheck: entry.leaveDate < todayStr,
                  });
                }
              }
            } else if (
              ["rejected", "cancelled", "canceled"].includes(normalizedNextStatus)
            ) {
              await pool
                .query(`DELETE FROM half_day_attendance_tracking WHERE leave_id = ?`, [leaveId])
                .catch(() => {});
              if (isLeaveActiveOnDate(leaveData?.start_date, leaveData?.end_date)) {
                await sendStaffOnLeaveTodayDigest();
              }
            }
          } catch (tgStatusErr) {
            console.error(
              "Failed to send Telegram leave status update:",
              tgStatusErr?.response?.data || tgStatusErr.message
            );
          }
        })();

        let targetEmail = null;
        let targetUserId = null;
        let subject = "";
        let html = "";
        let notificationTitle = "";
        let notificationMessage = "";

        if (nextStatus.startsWith("Pending ") && resolvedNextStep?.approver) {
          targetEmail = resolvedNextStep.approver.email || null;
          targetUserId = resolvedNextStep.approver.user_id || null;
          const nextRoleTitle = resolvedNextStep.role_name || nextStatus.replace(/^Pending\s+/i, "").trim();
          subject = `Leave Request Pending ${nextRoleTitle} Approval: ${leaveData.employee_name}`;
          html = `<p>Previous approval stage complete for <strong>${escapeHtml(leaveData.employee_name)}</strong>. It is now pending your ${escapeHtml(nextRoleTitle)} review.</p>`;
          notificationTitle = `Leave Approval Required`;
          notificationMessage = `${leaveData.employee_name} requires your ${nextRoleTitle} approval for a leave request.`;
        } else if (nextStatus === "Pending Operation" || nextStatus === "Pending Operation Manager" || nextStatus === "Pending Finance") {
          const [omRows] = await pool.query(`SELECT p.email, p.user_id FROM profiles p LEFT JOIN user_role ur ON p.user_id = ur.user_id LEFT JOIN roles r ON p.role_id = r.id WHERE (LOWER(COALESCE(ur.role, '')) IN ('operation_manager', 'operation manager', 'finance_manager', 'finance manager') OR LOWER(COALESCE(r.name, '')) IN ('operation_manager', 'operation manager', 'finance_manager', 'finance manager')) AND p.status = 'Active' LIMIT 1`);
          if (omRows.length > 0) {
            targetEmail = omRows[0].email;
            targetUserId = omRows[0].user_id;
            subject = `Leave Request Pending Operation Manager Approval: ${leaveData.employee_name}`;
            html = `<p>Approval stage complete for <strong>${escapeHtml(leaveData.employee_name)}</strong>. It is now pending your Operation Manager review.</p>`;
            notificationTitle = `Leave Approval Required`;
            notificationMessage = `${leaveData.employee_name} requires your Operation Manager approval for a leave request.`;
          }
        } else if (nextStatus === "Pending MD" || nextStatus === "Pending Managing Director") {
          const [mdRows] = await pool.query(`SELECT p.email, p.user_id FROM profiles p LEFT JOIN user_role ur ON p.user_id = ur.user_id LEFT JOIN roles r ON p.role_id = r.id WHERE (LOWER(COALESCE(ur.role, '')) IN ('managing_director', 'managing director', 'md') OR LOWER(COALESCE(r.name, '')) IN ('managing_director', 'managing director', 'md')) AND p.status = 'Active' LIMIT 1`);
          if (mdRows.length > 0) {
            targetEmail = mdRows[0].email;
            targetUserId = mdRows[0].user_id;
            subject = `Leave Request Pending Managing Director Approval: ${leaveData.employee_name}`;
            html = `<p>Branch Leader has approved a leave request for <strong>${escapeHtml(leaveData.employee_name)}</strong>. It is now pending your final Managing Director approval.</p>`;
            notificationTitle = `Leave Final Approval Required`;
            notificationMessage = `${leaveData.employee_name} requires your Managing Director approval for a leave request.`;
          }
        } else if (nextStatus === "Pending Assure Leader") {
          const [assureRows] = await pool.query(
            `SELECT p.email, p.user_id, p.full_name
             FROM profiles p 
             LEFT JOIN company_user_roles cur ON p.user_id = cur.user_id AND cur.company_id = 2 AND cur.status = 'active'
             LEFT JOIN roles r ON cur.role_id = r.id OR p.role_id = r.id
             LEFT JOIN user_role ur ON p.user_id = ur.user_id
             WHERE (LOWER(COALESCE(r.name, '')) LIKE '%assure%' OR LOWER(COALESCE(ur.role, '')) LIKE '%assure%' OR LOWER(COALESCE(p.role, '')) LIKE '%assure%') 
               AND p.status = 'Active' 
             LIMIT 1`
          );
          if (assureRows.length > 0) {
            targetEmail = assureRows[0].email;
            targetUserId = assureRows[0].user_id;
            subject = `Leave Request Pending Assure Leader Approval: ${leaveData.employee_name}`;
            html = `<p>Branch Leader has approved a leave request for <strong>${escapeHtml(leaveData.employee_name)}</strong>. It is now awaiting your final Assure Leader approval.</p>`;
            notificationTitle = `Leave Final Approval Required`;
            notificationMessage = `${leaveData.employee_name} requires your Assure Leader approval for a leave request.`;
          }
        } else if (nextStatus === "Approved" || nextStatus === "Rejected") {
          targetEmail = leaveData.employee_email;
          targetUserId = leaveData.user_id;
          subject = `Leave Request ${nextStatus}: ${leaveData.leave_type}`;
          html = `<p>Hello ${escapeHtml(leaveData.employee_name)},</p><p>Your leave request for <strong>${escapeHtml(leaveData.leave_type)}</strong> has been <strong>${escapeHtml(nextStatus)}</strong>.</p>`;
          notificationTitle = `Leave Request ${nextStatus}`;
          notificationMessage = `Your request for ${leaveData.leave_type} has been ${nextStatus.toLowerCase()}.`;

          if (targetEmail) {
            const payload = {
              employeeEmail: targetEmail,
              employeeName: leaveData.employee_name,
              leaveType: leaveData.leave_type,
              startDate: emailService.formatDMY(leaveData.start_date),
              endDate: emailService.formatDMY(leaveData.end_date),
              rejectionReason: remarks || approver_note || "No reason provided."
            };
            if (nextStatus === "Approved") {
              emailService.sendLeaveApprovedEmail(payload).catch(console.error);
            } else {
              emailService.sendLeaveRejectedEmail(payload).catch(console.error);
            }
            targetEmail = null; // Clear targetEmail so we don't send duplicate fallback email
          }
          notificationTitle = `Leave Request ${nextStatus}`;
          notificationMessage = `Your request for ${leaveData.leave_type} has been ${nextStatus.toLowerCase()}.`;

          // Notify all elevated roles (HR Admins, Managing Director, Operation Manager)
          // AND if branch employee, also include the active branch leader of that branch
          const [elevatedFinalRows] = await pool.query(
            `SELECT DISTINCT p.email, p.user_id, ur.role 
             FROM profiles p 
             JOIN user_role ur ON p.user_id = ur.user_id 
             LEFT JOIN roles r ON p.role_id = r.id
             WHERE (
               ur.role IN ('hr_admin', 'managing_director', 'operation_manager', 'finance_manager')
               OR LOWER(COALESCE(r.name, '')) LIKE '%assure%'
               OR (
                 (LOWER(COALESCE(ur.role, '')) LIKE '%branch%leader%' OR LOWER(COALESCE(r.name, '')) LIKE '%branch%leader%' OR LOWER(COALESCE(p.role, '')) LIKE '%branch%leader%')
                 AND UPPER(p.branch) = UPPER(?)
               )
             )
             AND p.status = 'Active' 
             AND p.user_id != ?`,
            [leaveData.branch || '', leaveData.user_id]
          );
          for (const member of (elevatedFinalRows || [])) {
            if (member.user_id === approver_id) continue;
            if (member.email && member.role === 'hr_admin') {
              const safeName = escapeHtml(leaveData.employee_name || 'Employee');
              sendNotificationEmail(member.email, `Leave Request ${nextStatus}: ${safeName}`, `<p>The leave request for <strong>${safeName}</strong> has been <strong>${escapeHtml(nextStatus)}</strong>.</p>`).catch(console.error);
            }
            if (member.user_id) {
              notificationService.createNotification({
                userId: member.user_id,
                title: `Leave ${nextStatus}: ${leaveData.employee_name}`,
                message: `${leaveData.employee_name}'s request for ${leaveData.leave_type} (${leaveData.days} day(s)) is now ${nextStatus.toLowerCase()}.`,
                type: 'status_update',
                scope: 'team',
                relatedLeaveId: leaveId,
                sendPush: true,
              }).catch(console.error);
            }
          }
        }

        // 1. If next stage is Pending (HOD -> OM -> MD), notify next approver
        if (targetUserId && nextStatus.startsWith("Pending ")) {
          await notificationService.createNotification({
            userId: targetUserId,
            title: notificationTitle,
            message: notificationMessage,
            type: 'leave_approval',
            scope: 'team',
            relatedLeaveId: leaveId,
            sendEmail: !!targetEmail,
            emailData: { to: targetEmail, subject, html },
            sendPush: true,
          });

          // Also notify employee of intermediate progress
          let progressMsg = "";
          const sUpper = nextStatus.toUpperCase();
          if (sUpper.includes("MD") || sUpper.includes("MANAGING DIRECTOR")) {
            progressMsg = "Your leave application is currently waiting for Managing Director.";
          } else if (sUpper.includes("OPERATION") || sUpper.includes("FINANCE")) {
            progressMsg = "Your leave application is currently waiting for Operation Manager.";
          } else if (sUpper.includes("HOD") || sUpper.includes("HEAD OF DEPARTMENT")) {
            const [hodRows] = await pool.query(
              `SELECT UPPER(p.full_name) AS full_name, p.department FROM profiles p LEFT JOIN user_role ur ON p.user_id = ur.user_id LEFT JOIN roles r ON p.role_id = r.id WHERE (LOWER(COALESCE(ur.role, '')) LIKE '%head%department%' OR LOWER(COALESCE(ur.role, '')) = 'hod' OR LOWER(COALESCE(r.name, '')) LIKE '%head%department%' OR LOWER(COALESCE(r.name, '')) = 'hod' OR LOWER(COALESCE(p.role, '')) LIKE '%head%department%' OR LOWER(COALESCE(p.role, '')) = 'hod') AND (LOWER(p.department) = LOWER(?) OR ?::text IS NULL) AND p.status = 'Active' LIMIT 1`,
              [leaveData.department, leaveData.department]
            );
            const hName = (hodRows && hodRows.length > 0 && hodRows[0].full_name) ? hodRows[0].full_name : "";
            const dCode = formatDeptForApprover((hodRows && hodRows.length > 0 && hodRows[0].department) ? hodRows[0].department : leaveData.department);
            progressMsg = hName 
              ? `Your leave application is currently waiting for Head of Department (${hName} • ${dCode}).`
              : `Your leave application is currently waiting for Head of Department (${dCode}).`;
          } else if (sUpper.includes("BRANCH LEADER")) {
            const [blRows] = await pool.query(
              `SELECT UPPER(p.full_name) AS full_name FROM profiles p LEFT JOIN user_role ur ON p.user_id = ur.user_id LEFT JOIN roles r ON p.role_id = r.id WHERE (LOWER(COALESCE(ur.role, '')) LIKE '%branch%leader%' OR LOWER(COALESCE(r.name, '')) LIKE '%branch%leader%' OR LOWER(COALESCE(p.role, '')) LIKE '%branch%leader%') AND UPPER(p.branch) = UPPER(?) AND p.status = 'Active' LIMIT 1`,
              [leaveData.branch]
            );
            const bName = (blRows && blRows.length > 0 && blRows[0].full_name) ? blRows[0].full_name : "";
            progressMsg = bName
              ? `Your leave application is currently waiting for Branch Leader (${bName} • ${leaveData.branch}).`
              : `Your leave application is currently waiting for Branch Leader (${leaveData.branch}).`;
          } else {
            const waitingFor = nextStatus.replace("Pending ", "");
            progressMsg = `Your leave application is currently waiting for ${waitingFor}.`;
          }

          await notificationService.createNotification({
            userId: leaveData.user_id,
            title: `Leave Approval Progress`,
            message: progressMsg,
            type: 'status_update',
            scope: 'personal',
            relatedLeaveId: leaveId,
            sendPush: true,
          });

          // Also notify HR Admins, Managing Director, Operation Manager, and branch leader of approval progress
          const targetWaitingTitle = sUpper.includes("MD") || sUpper.includes("MANAGING DIRECTOR") 
            ? "Managing Director" 
            : (sUpper.includes("OPERATION") || sUpper.includes("FINANCE") ? "Operation Manager" : (sUpper.includes("HOD") ? "Head of Department" : "Branch Leader"));
          const teamProgressTitle = `Leave Approval Progress: ${leaveData.employee_name}`;
          const teamProgressMsg = `${leaveData.employee_name}'s leave application for ${leaveData.leave_type} (${leaveData.days} day(s)) is currently waiting for ${targetWaitingTitle}.`;

          const [elevatedProgRows] = await pool.query(
            `SELECT DISTINCT p.user_id, ur.role 
             FROM profiles p 
             JOIN user_role ur ON p.user_id = ur.user_id 
             LEFT JOIN roles r ON p.role_id = r.id
             WHERE (
               ur.role IN ('hr_admin', 'managing_director', 'operation_manager', 'finance_manager')
               OR LOWER(COALESCE(r.name, '')) LIKE '%assure%'
               OR (
                 (LOWER(COALESCE(ur.role, '')) LIKE '%branch%leader%' OR LOWER(COALESCE(r.name, '')) LIKE '%branch%leader%' OR LOWER(COALESCE(p.role, '')) LIKE '%branch%leader%')
                 AND UPPER(p.branch) = UPPER(?)
               )
             )
             AND p.status = 'Active' 
             AND p.user_id != ?`,
            [leaveData.branch || '', leaveData.user_id]
          );
          for (const el of (elevatedProgRows || [])) {
            if (el.user_id === targetUserId || el.user_id === approver_id) continue;

            notificationService.createNotification({
              userId: el.user_id,
              title: teamProgressTitle,
              message: teamProgressMsg,
              type: 'leave_approval',
              scope: 'team',
              relatedLeaveId: leaveId,
              sendPush: true,
            }).catch(err => console.error("Failed to send intermediate progress notification to elevated role:", err));
          }
        } 
        // 2. If final status is Approved
        else if (nextStatus === "Approved") {
          await notificationService.createNotification({
            userId: leaveData.user_id,
            title: `Leave Approved`,
            message: `Your request for ${leaveData.leave_type} (${leaveData.days} day(s)) has been approved.`,
            type: 'approval',
            scope: 'personal',
            relatedLeaveId: leaveId,
            sendEmail: !!leaveData.employee_email,
            emailData: {
              type: 'leave_approved',
              employeeEmail: leaveData.employee_email,
              employeeName: leaveData.employee_name,
              leaveType: leaveData.leave_type,
              startDate: emailService.formatDMY(leaveData.start_date),
              endDate: emailService.formatDMY(leaveData.end_date),
              days: leaveData.days,
              approverName: approver_id || 'Management',
            },
            sendPush: true,
          });
        } 
        // 3. If status is Rejected
        else if (nextStatus === "Rejected") {
          await notificationService.createNotification({
            userId: leaveData.user_id,
            title: `Leave Rejected`,
            message: `Your request for ${leaveData.leave_type} was not approved.${remarks ? ' Reason: ' + remarks : ''}`,
            type: 'leave',
            scope: 'personal',
            relatedLeaveId: leaveId,
            sendEmail: !!leaveData.employee_email,
            emailData: {
              type: 'leave_rejected',
              employeeEmail: leaveData.employee_email,
              employeeName: leaveData.employee_name,
              leaveType: leaveData.leave_type,
              startDate: emailService.formatDMY(leaveData.start_date),
              endDate: emailService.formatDMY(leaveData.end_date),
              approverName: approver_id || 'Management',
              remarks: remarks || approver_note || '',
            },
            sendPush: true,
          });
        }
        // Record immutable audit trail entry for leave approval/rejection/step progression
        const auditCategory = nextStatus === "Approved"
          ? "APPROVAL_LEAVE_APPROVED"
          : nextStatus === "Rejected"
            ? "APPROVAL_LEAVE_REJECTED"
            : "APPROVAL_LEAVE_STEP";
        const auditVerb = nextStatus === "Approved"
          ? "Approved"
          : nextStatus === "Rejected"
            ? "Rejected"
            : "Approved step & forwarded";
        const auditRemarks = remarks || approver_note || "";
        const startIso = leaveData.start_date ? String(leaveData.start_date).slice(0, 10) : "";
        const endIso = leaveData.end_date ? String(leaveData.end_date).slice(0, 10) : "";
        const dateRange = startIso && endIso && startIso !== endIso ? `${startIso} to ${endIso}` : startIso;
        const leaveCompId = empCompId || await resolveCompanyIdForUser(pgPool, leaveData.user_id, req.companyId);

        await recordSystemAudit(req, {
          category: auditCategory,
          description: `${auditVerb} ${leaveData.leave_type} (${leaveData.days}d${dateRange ? `, ${dateRange}` : ""}) for ${leaveData.employee_name || leaveData.user_id} (${leaveData.user_id}) — Status: ${nextStatus}${auditRemarks ? ` — Remarks: ${auditRemarks}` : ""}`,
          oldValues: { status: currentStatus },
          newValues: {
            leave_id: leaveId,
            employee_id: leaveData.user_id,
            employee_name: leaveData.employee_name,
            leave_type: leaveData.leave_type,
            days: leaveData.days,
            start_date: startIso || null,
            end_date: endIso || null,
            status: nextStatus,
            approver_role: approver_role || null,
            remarks: auditRemarks || null,
          },
          companyId: leaveCompId,
        });
      }
    } catch (mailErr) {
      console.error("Error sending status change email:", mailErr);
    }


  } catch (err) {
    console.error("Update Leave Request Error:", err);
    res.status(500).json({ success: false, error: err.message });
  }
});

// ===============================
// VERIFY HALF-DAY LEAVE ATTENDANCE (HR / APPROVER CONFIRMATION -> Leave Verified)
// ===============================
app.post("/api/leave-requests/:id/verify-half-day", async (req, res) => {
  const leaveId = parseInt(req.params.id, 10);
  const actorId = safeString(req.body?.actor_id || req.headers["x-user-id"]);
  const actorRole = safeString(req.body?.role || req.headers["x-user-role"]);
  const targetLeaveDate = safeString(req.body?.leave_date);
  const notes = safeString(req.body?.notes);

  if (!Number.isFinite(leaveId)) {
    return res.status(400).json({ success: false, error: "Invalid leave ID." });
  }
  if (!actorId) {
    return res.status(400).json({ success: false, error: "Verifier identity is required." });
  }

  try {
    await ensureHalfDayAttendanceTrackingTable();

    const [leaveRows] = await pool.query(
      `SELECT lr.*, p.full_name
         FROM leave_requests lr
         JOIN profiles p ON p.user_id = lr.user_id
        WHERE lr.leave_id = ?
        LIMIT 1`,
      [leaveId]
    );
    const leaveRow = leaveRows?.[0];
    if (!leaveRow) {
      return res.status(404).json({ success: false, error: "Leave request not found." });
    }
    if (String(leaveRow.user_id).toLowerCase() === actorId.toLowerCase()) {
      return res.status(403).json({ success: false, error: "You cannot verify your own half-day leave." });
    }

    const normRole = safeLower(actorRole).replace(/[\s-]+/g, "_");
    const allowedRoles = [
      "hr_admin",
      "hr",
      "admin",
      "managing_director",
      "md",
      "operation_manager",
      "finance_manager",
      "branch_leader",
      "head_of_department",
      "hod",
      "assure_leader",
      "superadmin",
    ];
    if (normRole && !allowedRoles.some((r) => normRole.includes(r))) {
      const hrAllowed = await verifyHrReviewerPermission(pgPool, actorId, actorRole);
      if (!hrAllowed) {
        return res.status(403).json({ success: false, error: "Unauthorized to verify half-day leave." });
      }
    }

    const [actorRows] = await pool.query(
      `SELECT full_name FROM profiles WHERE user_id = ? LIMIT 1`,
      [actorId]
    );
    const actorName = actorRows?.[0]?.full_name || actorId;

    await ensureHalfDayTrackingRowsForLeave(leaveRow);

    if (targetLeaveDate) {
      await pool.query(
        `UPDATE half_day_attendance_tracking
            SET tracking_status = 'Leave Verified',
                verified_by = ?,
                verified_by_name = ?,
                verified_at = CURRENT_TIMESTAMP,
                notes = COALESCE(NULLIF(?, ''), notes),
                updated_at = CURRENT_TIMESTAMP
          WHERE leave_id = ? AND leave_date = ?::date`,
        [actorId, actorName, notes, leaveId, targetLeaveDate]
      );
    } else {
      await pool.query(
        `UPDATE half_day_attendance_tracking
            SET tracking_status = 'Leave Verified',
                verified_by = ?,
                verified_by_name = ?,
                verified_at = CURRENT_TIMESTAMP,
                notes = COALESCE(NULLIF(?, ''), notes),
                updated_at = CURRENT_TIMESTAMP
          WHERE leave_id = ?`,
        [actorId, actorName, notes, leaveId]
      );
    }

    const [updatedRows] = await pool.query(
      `SELECT * FROM half_day_attendance_tracking WHERE leave_id = ? ORDER BY leave_date ASC`,
      [leaveId]
    );

    await logLeaveDiscussionSystemActivity(
      leaveId,
      `Half-day attendance & leave verified by ${actorName}.`
    ).catch(() => {});

    broadcastPresenceUpdate({
      type: "leave-status",
      leaveId,
      userId: leaveRow.user_id,
      halfDayTrackingStatus: "Leave Verified",
    });

    const halfDayCompId = await resolveCompanyIdForUser(pgPool, leaveRow.user_id, req.companyId);
    await recordSystemAudit(req, {
      category: 'APPROVAL_HALF_DAY_VERIFY',
      description: `Verified half-day leave #${leaveId} for ${leaveRow.full_name || leaveRow.user_id} (${leaveRow.user_id})${targetLeaveDate ? ` on ${targetLeaveDate}` : ''}${notes ? ` — Notes: ${notes}` : ''}`,
      newValues: {
        leave_id: leaveId,
        employee_id: leaveRow.user_id,
        employee_name: leaveRow.full_name,
        leave_date: targetLeaveDate || null,
        tracking_status: 'Leave Verified',
        notes: notes || null,
      },
      companyId: halfDayCompId,
      operator: { id: actorId, name: actorName, role: actorRole || undefined },
    });

    res.json({ success: true, half_day_tracking: updatedRows || [] });
  } catch (err) {
    console.error("Verify Half-Day Leave Error:", err);
    res.status(500).json({ success: false, error: err.message });
  }
});

// ===============================
// LEAVE DISCUSSION & SYSTEM ACTIVITY
// ===============================

const DISCUSSION_MAX_MESSAGE_LENGTH = 1000;

function normalizeDiscussionRole(rawRole) {
  const r = safeLower(rawRole).replace(/[\s-]+/g, "_");
  if (!r) return "employee";
  if (["hr", "hr_admin", "admin", "superadmin"].includes(r) || r.includes("hr_admin") || r.includes("hr admin")) return "hr_admin";
  if (r === "md" || r.includes("managing_director") || r.includes("managing director")) return "managing_director";
  if (r.includes("operation_manager") || r.includes("finance_manager")) return "operation_manager";
  if (r === "hod" || r.includes("head_of_department") || r.includes("head of department")) return "head_of_department";
  if (r.includes("branch_leader")) return "branch_leader";
  if (r.includes("assure")) return "assure_leader";
  if (r === "staff" || r === "user") return "employee";
  return r;
}

function formatLeaveStageRoleLabel(statusOrRole) {
  const raw = String(statusOrRole || "").replace(/^Pending\s+/i, "").trim();
  const norm = normalizeDiscussionRole(raw);
  switch (norm) {
    case "head_of_department": return "Head of Department";
    case "branch_leader": return "Branch Leader";
    case "operation_manager": return "Operation Manager";
    case "managing_director": return "Managing Director";
    case "hr_admin": return "HR Admin";
    case "assure_leader": return "Assure Leader";
    case "employee": return "Employee";
    default:
      return raw ? raw.replace(/_/g, " ").replace(/\b\w/g, (c) => c.toUpperCase()) : "Approver";
  }
}

async function logLeaveDiscussionSystemActivity(leaveId, message) {
  if (!leaveId || !message) return;
  await pool.query(
    `INSERT INTO leave_discussions (leave_request_id, sender_id, sender_role, message_type, message)
     VALUES (?, 'system', 'system', 'system', ?)`,
    [leaveId, message]
  );
}

function matchesLeaveStageRole(normUserRole, leaveStatus, callerRoleName = "", callerCategory = "") {
  const u = normalizeDiscussionRole(normUserRole).replace(/[\s_-]+/g, "");
  const disp = String(callerRoleName || "").toLowerCase().replace(/[\s_-]+/g, "").trim();
  const pendingPart = String(leaveStatus || "").replace(/^Pending\s+/i, "").trim();
  const p = pendingPart.toLowerCase().replace(/[\s_-]+/g, "").trim();
  if (!p) return false;
  if (u === p) return true;
  if (disp && disp === p) return true;
  if (p === "hod" && (u === "headofdepartment" || callerCategory === "head_of_department")) return true;
  if (p === "headofdepartment" && (u === "headofdepartment" || callerCategory === "head_of_department")) return true;
  if (p === "branchleader" && (u === "branchleader" || callerCategory === "branch_leader")) return true;
  if (p.includes("supervisor") && (u === "branchleader" || callerCategory === "branch_leader")) return true;
  if (p === "md" && (u === "managingdirector" || callerCategory === "managing_director")) return true;
  if ((p === "operation" || p === "finance" || p === "financemanager") && (u === "operationmanager" || callerCategory === "operation_manager")) return true;
  if ((p === "hr" || p === "admin") && (u === "hradmin" || callerCategory === "hr_admin")) return true;
  if (p.includes("assure") && (u.includes("assure") || callerCategory === "assure_leader")) return true;

  const pCategory = classifyRoleCategory(pendingPart, null, null, null);
  if (pCategory && pCategory !== "other" && pCategory !== "employee") {
    if (callerCategory && callerCategory === pCategory) return true;
    if (u && u === pCategory.replace(/_/g, "")) return true;
  }
  return false;
}

async function resolveDiscussionCaller(req, fallbackUserId, fallbackRole) {
  const callerId = safeString(
    fallbackUserId ||
      req.user?.userId ||
      req.user?.id ||
      req.query?.userId ||
      req.query?.user_id ||
      req.body?.sender_id ||
      req.body?.user_id ||
      req.headers["x-operator-id"] ||
      req.headers["x-user-id"]
  );

  let headerRole = "";
  try {
    headerRole = req.headers["x-operator-role"]
      ? decodeURIComponent(String(req.headers["x-operator-role"]))
      : "";
  } catch {
    headerRole = String(req.headers["x-operator-role"] || "");
  }

  let callerRole = safeString(
    fallbackRole ||
      req.user?.role ||
      req.query?.role ||
      req.body?.sender_role ||
      req.body?.role ||
      req.headers["x-user-role"] ||
      headerRole
  );
  let callerRoleName = "";
  let callerCopiedFrom = "";
  let callerRoleType = "";
  let callerScopeType = "";
  let callerBranch = "";
  let callerDepartment = "";

  if (callerId) {
    try {
      const [profRows] = await pool.query(
        `SELECT p.branch, p.department,
                COALESCE(r.name, ur.role, p.role, '') AS role_name,
                COALESCE(ur.role, r.name, p.role, '') AS resolved_role,
                r.copied_from_role_name,
                r.role_type,
                r.scope_type
         FROM profiles p
         LEFT JOIN LATERAL (
           SELECT cur1.role_id
           FROM company_user_roles cur1
           WHERE cur1.user_id = p.user_id AND cur1.status = 'active'
           ORDER BY cur1.company_id DESC, cur1.is_default DESC
           LIMIT 1
         ) cur ON TRUE
         LEFT JOIN LATERAL (
           SELECT ur1.role, ur1.role_id
           FROM user_role ur1
           WHERE ur1.user_id = p.user_id
           ORDER BY ur1.id DESC
           LIMIT 1
         ) ur ON TRUE
         LEFT JOIN roles r ON r.id = COALESCE(cur.role_id, p.role_id, ur.role_id)
         WHERE LOWER(p.user_id) = LOWER(?)
         LIMIT 1`,
        [callerId]
      );
      if (profRows && profRows.length > 0) {
        callerBranch = profRows[0].branch || "";
        callerDepartment = profRows[0].department || "";
        callerRoleName = profRows[0].role_name || "";
        callerCopiedFrom = profRows[0].copied_from_role_name || "";
        callerRoleType = profRows[0].role_type || "";
        callerScopeType = profRows[0].scope_type || "";
        if (!callerRole && profRows[0].resolved_role) {
          callerRole = profRows[0].resolved_role;
        }
      }
    } catch (_) {}
  }

  const callerCategory = classifyRoleCategory(
    callerRoleName || callerRole,
    callerCopiedFrom,
    callerRoleType,
    callerScopeType
  );
  const normalizedRole =
    callerCategory && callerCategory !== "other"
      ? callerCategory
      : normalizeDiscussionRole(callerRole);

  return {
    callerId,
    callerRole: normalizedRole,
    callerRoleName: callerRoleName || callerRole,
    callerCategory,
    callerBranch,
    callerDepartment,
  };
}

async function evaluateLeaveDiscussionAccess(leaveId, caller) {
  const [leaveRows] = await pool.query(
    `SELECT lr.*, p.full_name AS employee_name, p.branch AS employee_branch, p.department AS employee_department
     FROM leave_requests lr
     JOIN profiles p ON p.user_id = lr.user_id
     WHERE lr.leave_id = ?`,
    [leaveId]
  );
  if (!leaveRows || leaveRows.length === 0) {
    return { notFound: true };
  }

  const leave = leaveRows[0];
  const uid = String(caller.callerId || "").trim().toLowerCase();
  const ownerIds = [leave.user_id, leave.created_by, leave.employee_id]
    .filter(Boolean)
    .map((v) => String(v).trim().toLowerCase());

  const isOwner = Boolean(uid && ownerIds.includes(uid));
  const normRole = normalizeDiscussionRole(caller.callerRole);
  const callerCat = caller.callerCategory || normRole;
  const callerRoleName = caller.callerRoleName || "";
  const isHrAdmin = normRole === "hr_admin" || callerCat === "hr_admin";
  const isPending = String(leave.status || "").trim().toLowerCase().startsWith("pending");

  const cleanCallerDept = normalizeDeptValue(caller.callerDepartment);
  const cleanLeaveDept = normalizeDeptValue(leave.employee_department);
  const sameDept = Boolean(
    cleanCallerDept && cleanLeaveDept && cleanCallerDept.toLowerCase() === cleanLeaveDept.toLowerCase()
  );
  const sameBranch =
    !caller.callerBranch ||
    !leave.employee_branch ||
    caller.callerBranch.trim().toLowerCase() === leave.employee_branch.trim().toLowerCase();

  const isScopedApprover =
    normRole === "head_of_department" || callerCat === "head_of_department"
      ? sameDept
      : normRole === "branch_leader" || callerCat === "branch_leader"
        ? sameBranch
        : true;

  const isCurrentApprover =
    !isOwner &&
    isPending &&
    isScopedApprover &&
    matchesLeaveStageRole(normRole, leave.status, callerRoleName, callerCat);

  const [historyRows] = await pool.query(
    `SELECT approver_id, approver_role FROM leave_approvals WHERE leave_id = ?`,
    [leaveId]
  );
  const isPreviousApprover =
    !isOwner &&
    (historyRows || []).some(
      (h) =>
        (uid && String(h.approver_id || "").trim().toLowerCase() === uid) ||
        normalizeDiscussionRole(h.approver_role) === normRole ||
        (callerRoleName && String(h.approver_role || "").trim().toLowerCase() === callerRoleName.trim().toLowerCase())
    );

  let isFutureApprover = false;
  if (!isOwner && !isCurrentApprover && !isPreviousApprover) {
    try {
      const [wfRows] = await pool.query(
        `SELECT r.name AS role_name, aw.step_label
         FROM approval_workflow aw
         LEFT JOIN roles r ON aw.approver_role_id = r.id
         WHERE aw.module = 'leave'`
      );
      isFutureApprover = (wfRows || []).some((s) =>
        matchesLeaveStageRole(normRole, `Pending ${s.role_name || s.step_label || ""}`, callerRoleName, callerCat)
      );
    } catch (_) {}
  }

  const canView =
    isOwner ||
    isCurrentApprover ||
    isPreviousApprover ||
    isFutureApprover ||
    isHrAdmin ||
    ["managing_director", "operation_manager", "assure_leader", "head_of_department", "branch_leader"].includes(
      normRole
    ) ||
    ["managing_director", "operation_manager", "assure_leader", "head_of_department", "branch_leader"].includes(
      callerCat
    );

  const canPost = Boolean(canView && isPending && (isOwner || isCurrentApprover || isHrAdmin));

  let reason = "";
  if (!canView) {
    reason = "You do not have permission to view this leave discussion.";
  } else if (!isPending) {
    reason = `This leave request has been ${String(leave.status || "").toLowerCase()}. The discussion is now read-only.`;
  } else if (!canPost) {
    reason = isPreviousApprover
      ? "Read-only: You have already completed your approval stage."
      : `Read-only: You can participate once this request reaches your approval stage (currently ${leave.status}).`;
  }

  return {
    notFound: false,
    leave,
    isOwner,
    isHrAdmin,
    isCurrentApprover,
    isPending,
    canView,
    canPost,
    mode: !canView ? "denied" : canPost ? "participant" : "read_only",
    reason,
    currentApproverLabel: isPending
      ? formatLeaveStageRoleLabel(leave.status)
      : `Closed (${leave.status})`,
  };
}

async function resolveCurrentStageApproverUsers(leave) {
  const statusStr = String(leave.status || "").trim();
  const sUpper = statusStr.toUpperCase();
  const dept = leave.employee_department || leave.department || "";
  const branch = leave.employee_branch || leave.branch || "";

  if (sUpper.includes("HOD") || sUpper.includes("HEAD OF DEPARTMENT")) {
    const [rows] = await pool.query(
      `SELECT DISTINCT p.user_id, p.email, p.full_name
       FROM profiles p
       LEFT JOIN user_role ur ON p.user_id = ur.user_id
       LEFT JOIN roles r ON p.role_id = r.id
       WHERE (
         LOWER(COALESCE(ur.role, '')) LIKE '%head%department%'
         OR LOWER(COALESCE(ur.role, '')) = 'hod'
         OR LOWER(COALESCE(r.name, '')) LIKE '%head%department%'
         OR LOWER(COALESCE(r.name, '')) = 'hod'
         OR LOWER(COALESCE(p.role, '')) LIKE '%head%department%'
         OR LOWER(COALESCE(p.role, '')) = 'hod'
       )
       AND (LOWER(COALESCE(p.department, '')) = LOWER(?) OR ? = '')
       AND p.status = 'Active'`,
      [dept, dept]
    );
    return rows || [];
  }

  if (sUpper.includes("BRANCH LEADER")) {
    const [rows] = await pool.query(
      `SELECT DISTINCT p.user_id, p.email, p.full_name
       FROM profiles p
       LEFT JOIN user_role ur ON p.user_id = ur.user_id
       LEFT JOIN roles r ON p.role_id = r.id
       WHERE (
         LOWER(COALESCE(ur.role, '')) LIKE '%branch%leader%'
         OR LOWER(COALESCE(r.name, '')) LIKE '%branch%leader%'
         OR LOWER(COALESCE(p.role, '')) LIKE '%branch%leader%'
       )
       AND UPPER(COALESCE(p.branch, '')) = UPPER(?)
       AND p.status = 'Active'`,
      [branch]
    );
    return rows || [];
  }

  if (sUpper.includes("OPERATION") || sUpper.includes("FINANCE")) {
    const [rows] = await pool.query(
      `SELECT DISTINCT p.user_id, p.email, p.full_name
       FROM profiles p
       LEFT JOIN user_role ur ON p.user_id = ur.user_id
       LEFT JOIN roles r ON p.role_id = r.id
       WHERE (
         LOWER(COALESCE(ur.role, '')) LIKE '%operation%manager%'
         OR LOWER(COALESCE(ur.role, '')) LIKE '%finance%manager%'
         OR LOWER(COALESCE(r.name, '')) LIKE '%operation%manager%'
         OR LOWER(COALESCE(r.name, '')) LIKE '%finance%manager%'
       ) AND p.status = 'Active'`
    );
    return rows || [];
  }

  if (sUpper.includes("MD") || sUpper.includes("MANAGING DIRECTOR")) {
    const [rows] = await pool.query(
      `SELECT DISTINCT p.user_id, p.email, p.full_name
       FROM profiles p
       LEFT JOIN user_role ur ON p.user_id = ur.user_id
       LEFT JOIN roles r ON p.role_id = r.id
       WHERE (
         LOWER(COALESCE(ur.role, '')) LIKE '%managing%director%'
         OR LOWER(COALESCE(ur.role, '')) = 'md'
         OR LOWER(COALESCE(r.name, '')) LIKE '%managing%director%'
         OR LOWER(COALESCE(r.name, '')) = 'md'
       ) AND p.status = 'Active'`
    );
    return rows || [];
  }

  if (sUpper.includes("ASSURE")) {
    const [rows] = await pool.query(
      `SELECT DISTINCT p.user_id, p.email, p.full_name
       FROM profiles p
       LEFT JOIN user_role ur ON p.user_id = ur.user_id
       LEFT JOIN roles r ON p.role_id = r.id
       WHERE (
         LOWER(COALESCE(ur.role, '')) LIKE '%assure%'
         OR LOWER(COALESCE(r.name, '')) LIKE '%assure%'
         OR LOWER(COALESCE(p.role, '')) LIKE '%assure%'
       ) AND p.status = 'Active'`
    );
    return rows || [];
  }

  if (sUpper.includes("HR")) {
    const [rows] = await pool.query(
      `SELECT DISTINCT p.user_id, p.email, p.full_name
       FROM profiles p
       LEFT JOIN user_role ur ON p.user_id = ur.user_id
       LEFT JOIN roles r ON p.role_id = r.id
       WHERE (
         LOWER(COALESCE(ur.role, '')) IN ('hr_admin', 'hr', 'admin')
         OR LOWER(COALESCE(r.name, '')) LIKE '%hr%admin%'
       ) AND p.status = 'Active'`
    );
    return rows || [];
  }

  const stagePart = statusStr.replace(/^Pending\s+/i, "").trim();
  if (!stagePart) return [];
  const stageCat = classifyRoleCategory(stagePart, null, null, null);
  const [rows] = await pool.query(
    `SELECT DISTINCT p.user_id, p.email, p.full_name, p.branch, p.department
     FROM profiles p
     LEFT JOIN company_user_roles cur ON cur.user_id = p.user_id AND cur.status = 'active'
     LEFT JOIN user_role ur ON p.user_id = ur.user_id
     LEFT JOIN roles r ON r.id = COALESCE(cur.role_id, p.role_id, ur.role_id)
     WHERE (
       LOWER(COALESCE(ur.role, '')) = LOWER(?)
       OR LOWER(COALESCE(r.name, '')) = LOWER(?)
       OR LOWER(COALESCE(r.name, '')) LIKE LOWER(?)
     )
     AND (? != 'branch_leader' OR UPPER(COALESCE(p.branch, '')) = UPPER(?))
     AND (? != 'head_of_department' OR LOWER(COALESCE(p.department, '')) = LOWER(?))
     AND p.status = 'Active'`,
    [stagePart, stagePart, `%${stagePart}%`, stageCat, branch, stageCat, dept]
  );
  return rows || [];
}

app.get("/api/leave-requests/:leaveId/discussions", async (req, res) => {
  const leaveId = parseInt(safeString(req.params.leaveId), 10);
  if (!Number.isFinite(leaveId) || leaveId <= 0) {
    return res.status(400).json({ success: false, error: "Invalid leave request ID" });
  }

  try {
    const caller = await resolveDiscussionCaller(req);
    const access = await evaluateLeaveDiscussionAccess(leaveId, caller);
    if (access.notFound) {
      return res.status(404).json({ success: false, error: "Leave request not found" });
    }
    if (!access.canView) {
      return res.status(403).json({ success: false, error: access.reason });
    }

    const [rows] = await pool.query(
      `SELECT
         ld.*,
         CASE
           WHEN ld.message_type = 'system' OR LOWER(ld.sender_role) = 'system' THEN 'System'
           ELSE COALESCE(p.full_name, ld.sender_id)
         END AS sender_name,
         NULL AS sender_avatar,
         p.department AS sender_department,
         p.branch AS sender_branch
       FROM leave_discussions ld
       LEFT JOIN profiles p ON LOWER(p.user_id) = LOWER(ld.sender_id)
       WHERE ld.leave_request_id = ?
       ORDER BY ld.created_at ASC, ld.id ASC`,
      [leaveId]
    );

    let unreadCount = 0;
    if (caller.callerId) {
      const [unreadRows] = await pool.query(
        `SELECT COUNT(*)::int AS cnt
         FROM leave_discussions ld
         LEFT JOIN leave_discussion_reads ldr
           ON ldr.leave_request_id = ld.leave_request_id
          AND LOWER(ldr.user_id) = LOWER(?)
         WHERE ld.leave_request_id = ?
           AND ld.message_type = 'comment'
           AND LOWER(ld.sender_id) <> LOWER(?)
           AND (ldr.last_read_at IS NULL OR ld.created_at > ldr.last_read_at)`,
        [caller.callerId, leaveId, caller.callerId]
      );
      unreadCount = unreadRows?.[0]?.cnt || 0;
    }

    res.json({
      success: true,
      discussions: rows || [],
      unreadCount,
      currentApproverLabel: access.currentApproverLabel,
      permission: {
        canView: access.canView,
        canPost: access.canPost,
        mode: access.mode,
        reason: access.reason,
        isOwner: access.isOwner,
        isHrAdmin: access.isHrAdmin,
        isCurrentApprover: access.isCurrentApprover,
      },
    });
  } catch (err) {
    console.error("Get Leave Discussions Error:", err);
    res.status(500).json({ success: false, error: err.message });
  }
});

app.post("/api/leave-requests/:leaveId/discussions", uploadLimiter, upload.single("attachment"), async (req, res) => {
  const leaveId = parseInt(safeString(req.params.leaveId), 10);
  if (!Number.isFinite(leaveId) || leaveId <= 0) {
    return res.status(400).json({ success: false, error: "Invalid leave request ID" });
  }

  try {
    const caller = await resolveDiscussionCaller(
      req,
      req.body?.sender_id || req.body?.user_id,
      req.body?.sender_role || req.body?.role
    );
    if (!caller.callerId) {
      return res.status(401).json({ success: false, error: "Missing sender identity" });
    }

    const access = await evaluateLeaveDiscussionAccess(leaveId, caller);
    if (access.notFound) {
      return res.status(404).json({ success: false, error: "Leave request not found" });
    }
    if (!access.canPost) {
      return res.status(403).json({
        success: false,
        error: access.reason || "You cannot post to this leave discussion.",
      });
    }

    const rawMessage = typeof req.body?.message === "string" ? req.body.message.trim() : "";
    if (rawMessage.length > DISCUSSION_MAX_MESSAGE_LENGTH) {
      return res.status(400).json({
        success: false,
        error: `Message cannot exceed ${DISCUSSION_MAX_MESSAGE_LENGTH} characters.`,
      });
    }
    if (!rawMessage && !req.file) {
      return res.status(400).json({
        success: false,
        error: "Please provide a message or attach a file.",
      });
    }

    let attachmentUrl = null;
    let attachmentName = null;
    let attachmentMime = null;
    let attachmentSize = null;

    if (req.file) {
      const check = validateDiscussionFile(req.file);
      if (!check.valid) {
        return res.status(400).json({ success: false, error: check.error });
      }

      const safeExt = getSafeUploadExtension(req.file.originalname);
      const safeFilename = path.basename(`${crypto.randomUUID()}${safeExt}`);
      const uploadsRoot = path.resolve(uploadsDir);
      const discussionDir = path.resolve(uploadsRoot, "discussions", String(leaveId));
      if (!discussionDir.startsWith(uploadsRoot + path.sep)) {
        return res.status(400).json({ success: false, error: "Invalid storage directory" });
      }
      if (!fs.existsSync(discussionDir)) {
        fs.mkdirSync(discussionDir, { recursive: true });
      }

      const resolvedTempDir = path.resolve(tempDir);
      const requestedTempFile = path.basename(String(req.file.filename || req.file.path || ""));
      let verifiedTempFile = null;
      for (const existingFile of fs.readdirSync(resolvedTempDir)) {
        if (existingFile === requestedTempFile) {
          verifiedTempFile = existingFile;
          break;
        }
      }
      if (!verifiedTempFile) {
        return res.status(400).json({ success: false, error: "Invalid uploaded temp file" });
      }

      const resolvedSource = path.resolve(resolvedTempDir, verifiedTempFile);
      const resolvedDest = path.resolve(discussionDir, safeFilename);
      if (!resolvedDest.startsWith(discussionDir + path.sep)) {
        return res.status(400).json({ success: false, error: "Invalid attachment path" });
      }

      fs.renameSync(resolvedSource, resolvedDest);
      attachmentUrl = `/uploads/discussions/${leaveId}/${safeFilename}`;
      attachmentName = path.basename(String(req.file.originalname || safeFilename)).slice(0, 255);
      attachmentMime = safeString(req.file.mimetype).slice(0, 150) || null;
      attachmentSize = typeof req.file.size === "number" ? req.file.size : null;

      uploadToSupabaseStorage(resolvedDest, `discussions/${leaveId}/${safeFilename}`, req.file.mimetype);
    }

    const storedRole = access.isOwner ? "employee" : caller.callerRole;
    const [insertRes] = await pool.query(
      `INSERT INTO leave_discussions
        (leave_request_id, sender_id, sender_role, message_type, message, attachment_url, attachment_name, attachment_mime, attachment_size)
       VALUES (?, ?, ?, 'comment', ?, ?, ?, ?, ?)`,
      [
        leaveId,
        caller.callerId,
        storedRole,
        rawMessage,
        attachmentUrl,
        attachmentName,
        attachmentMime,
        attachmentSize,
      ]
    );

    // Mark read for the sender immediately
    await pool.query(
      `INSERT INTO leave_discussion_reads (leave_request_id, user_id, last_read_at)
       VALUES (?, ?, NOW())
       ON CONFLICT (leave_request_id, user_id)
       DO UPDATE SET last_read_at = NOW()`,
      [leaveId, caller.callerId]
    );

    const [createdRows] = await pool.query(
      `SELECT
         ld.*,
         COALESCE(p.full_name, ld.sender_id) AS sender_name,
         NULL AS sender_avatar,
         p.department AS sender_department,
         p.branch AS sender_branch
       FROM leave_discussions ld
       LEFT JOIN profiles p ON LOWER(p.user_id) = LOWER(ld.sender_id)
       WHERE ld.id = ?`,
      [insertRes.insertId]
    );

    const discussion = createdRows[0];
    res.status(201).json({ success: true, discussion });

    broadcastPresenceUpdate({
      type: "leave-discussion",
      leaveId,
      senderId: caller.callerId,
    });

    // Dispatch Notifications asynchronously
    (async () => {
      try {
        const leave = access.leave;
        const senderDisplayName = discussion?.sender_name || caller.callerId;
        const senderRoleLabel = formatLeaveStageRoleLabel(storedRole);
        const snippet = rawMessage
          ? rawMessage.length > 90
            ? `${rawMessage.slice(0, 87)}...`
            : rawMessage
          : `Attached ${attachmentName || "a document"}.`;

        if (access.isOwner) {
          // Employee posted -> notify current stage approver(s)
          const approvers = await resolveCurrentStageApproverUsers(leave);
          for (const appr of approvers) {
            if (!appr.user_id || String(appr.user_id).toLowerCase() === caller.callerId.toLowerCase()) {
              continue;
            }
            await notificationService.createNotification({
              userId: appr.user_id,
              title: `Leave Discussion: ${leave.employee_name || senderDisplayName}`,
              message: `${leave.employee_name || senderDisplayName} replied on their ${leave.leave_type} request: "${snippet}"`,
              type: "leave_discussion",
              scope: "team",
              relatedLeaveId: leaveId,
              subjectUserId: leave.user_id,
              sendPush: true,
            });
            await pool.query(
              `UPDATE notifications SET action_url = ? WHERE related_leave_id = ? AND user_id = ? AND type = 'leave_discussion' AND action_url IS NULL`,
              [`/leave/admin?leaveId=${leaveId}&focus=discussion`, leaveId, appr.user_id]
            );
          }
        } else {
          // Current Approver or HR Admin posted -> notify Employee
          if (leave.user_id && String(leave.user_id).toLowerCase() !== caller.callerId.toLowerCase()) {
            await notificationService.createNotification({
              userId: leave.user_id,
              title: `Leave Discussion Update`,
              message: `${senderRoleLabel} (${senderDisplayName}) commented on your ${leave.leave_type} request: "${snippet}"`,
              type: "leave_discussion",
              scope: "personal",
              relatedLeaveId: leaveId,
              sendPush: true,
            });
            await pool.query(
              `UPDATE notifications SET action_url = ? WHERE related_leave_id = ? AND user_id = ? AND type = 'leave_discussion' AND action_url IS NULL`,
              [`/leave/forms?leaveId=${leaveId}&focus=discussion`, leaveId, leave.user_id]
            );
          }

          // If HR Admin intervened on a non-HR stage, also inform the current stage approver
          if (access.isHrAdmin && !access.isCurrentApprover) {
            const approvers = await resolveCurrentStageApproverUsers(leave);
            for (const appr of approvers) {
              if (
                !appr.user_id ||
                String(appr.user_id).toLowerCase() === caller.callerId.toLowerCase() ||
                String(appr.user_id).toLowerCase() === String(leave.user_id).toLowerCase()
              ) {
                continue;
              }
              await notificationService.createNotification({
                userId: appr.user_id,
                title: `HR Note on Leave: ${leave.employee_name || leave.user_id}`,
                message: `HR Admin (${senderDisplayName}) added a note on ${leave.employee_name || "employee"}'s ${leave.leave_type} discussion: "${snippet}"`,
                type: "leave_discussion",
                scope: "team",
                relatedLeaveId: leaveId,
                subjectUserId: leave.user_id,
                sendPush: true,
              });
              await pool.query(
                `UPDATE notifications SET action_url = ? WHERE related_leave_id = ? AND user_id = ? AND type = 'leave_discussion' AND action_url IS NULL`,
                [`/leave/admin?leaveId=${leaveId}&focus=discussion`, leaveId, appr.user_id]
              );
            }
          }
        }
      } catch (notifErr) {
        console.error("Leave discussion notification error:", notifErr);
      }
    })();
  } catch (err) {
    console.error("Post Leave Discussion Error:", err);
    res.status(500).json({ success: false, error: err.message });
  }
});

app.post("/api/leave-requests/:leaveId/discussions/read", async (req, res) => {
  const leaveId = parseInt(safeString(req.params.leaveId), 10);
  const userId = safeString(req.body?.user_id || req.headers["x-operator-id"] || req.headers["x-user-id"]);
  if (!Number.isFinite(leaveId) || leaveId <= 0 || !userId) {
    return res.status(400).json({ success: false, error: "Invalid leaveId or user_id" });
  }
  try {
    await pool.query(
      `INSERT INTO leave_discussion_reads (leave_request_id, user_id, last_read_at)
       VALUES (?, ?, NOW())
       ON CONFLICT (leave_request_id, user_id)
       DO UPDATE SET last_read_at = NOW()`,
      [leaveId, userId]
    );
    res.json({ success: true });
  } catch (err) {
    console.error("Mark Leave Discussion Read Error:", err);
    res.status(500).json({ success: false, error: err.message });
  }
});

// ===============================
// NOTIFICATIONS
// ===============================

app.get("/api/notifications", async (req, res) => {
  const user_id = safeString(req.query.user_id);
  const rawQueryCid = safeString(req.query.company_id || req.query.companyId).toLowerCase();
  const isAllCompanies = rawQueryCid === "all";
  const rawCid = isAllCompanies ? null : (req.query.company_id || req.query.companyId || req.companyId);
  const companyId = rawCid ? parseInt(rawCid, 10) : null;
  const limit = parseInt(safeString(req.query.limit) || "50", 10) || 50;
  const offset = parseInt(safeString(req.query.offset) || "0", 10) || 0;
  const type = safeString(req.query.type) || null;
  const unreadOnly = safeString(req.query.unreadOnly) === "true" || safeString(req.query.unread) === "1";
  const scope = safeString(req.query.scope) || null;
  const month = safeString(req.query.month) || null;

  if (!user_id) return res.status(400).json({ success: false, error: "user_id required" });

  try {
    const notifications = await notificationService.getNotifications(user_id, {
      limit,
      offset,
      type,
      unreadOnly,
      scope,
      month,
      companyId,
    });
    const unreadData = await notificationService.getUnreadCount(user_id, companyId);

    res.json({
      success: true,
      notifications,
      unreadCount: unreadData.total,
      myUnreadCount: unreadData.my,
      teamUnreadCount: unreadData.team,
    });
  } catch (err) {
    console.error("Fetch Notifications Error:", err);
    res.status(500).json({ success: false, error: err.message });
  }
});

app.get("/api/notifications/unread-count", async (req, res) => {
  const user_id = safeString(req.query.user_id);
  const rawQueryCid = safeString(req.query.company_id || req.query.companyId).toLowerCase();
  const isAllCompanies = rawQueryCid === "all";
  const rawCid = isAllCompanies ? null : (req.query.company_id || req.query.companyId || req.companyId);
  const companyId = rawCid ? parseInt(rawCid, 10) : null;
  if (!user_id) return res.status(400).json({ success: false, error: "user_id required" });

  try {
    const unreadData = await notificationService.getUnreadCount(user_id, companyId);
    res.json({
      success: true,
      unreadCount: unreadData.total,
      myUnreadCount: unreadData.my,
      teamUnreadCount: unreadData.team,
    });
  } catch (err) {
    console.error("Get Unread Count Error:", err);
    res.status(500).json({ success: false, error: err.message });
  }
});

app.post("/api/notifications", async (req, res) => {
  const userId = safeString(req.body?.userId);
  const user_id = safeString(req.body?.user_id);
  const title = safeString(req.body?.title);
  const message = safeString(req.body?.message);
  const type = safeString(req.body?.type);
  const scope = safeString(req.body?.scope);
  const { relatedLeaveId, related_leave_id, sendEmail, emailData, sendPush } = req.body || {};
  const targetUser = userId || user_id;

  if (!targetUser || !title || !message) {
    return res.status(400).json({ success: false, error: "user_id, title, and message are required" });
  }

  try {
    const created = await notificationService.createNotification({
      userId: targetUser,
      title,
      message,
      type: type || 'system',
      scope: scope || null,
      relatedLeaveId: relatedLeaveId || related_leave_id || null,
      sendEmail: !!sendEmail,
      emailData: emailData || null,
      sendPush: sendPush !== false,
    });
    res.json({ success: true, notification: created });
  } catch (err) {
    console.error("Create Notification Error:", err);
    res.status(500).json({ success: false, error: err.message });
  }
});

app.patch("/api/notifications/:id/read", async (req, res) => {
  const id = safeString(req.params.id);
  const userId = safeString(req.body?.user_id) || safeString(req.body?.userId) || safeString(req.query.user_id);
  try {
    await notificationService.markAsRead(id, userId);
    res.json({ success: true });
  } catch (err) {
    console.error("Mark Notification Read Error:", err);
    res.status(500).json({ success: false, error: err.message });
  }
});

app.patch("/api/notifications/read-all", async (req, res) => {
  const userId = safeString(req.body?.user_id) || safeString(req.body?.userId);
  const scope = safeString(req.body?.scope) || safeString(req.query.scope) || null;
  if (!userId) return res.status(400).json({ success: false, error: "user_id required" });
  try {
    await notificationService.markAllAsRead(userId, scope);
    res.json({ success: true });
  } catch (err) {
    console.error("Mark All Notifications Read Error:", err);
    res.status(500).json({ success: false, error: err.message });
  }
});

app.delete("/api/notifications/:id", async (req, res) => {
  const id = safeString(req.params.id);
  const userId = safeString(req.query.user_id) || safeString(req.body?.user_id) || safeString(req.body?.userId);
  try {
    await notificationService.deleteNotification(id, userId);
    res.json({ success: true });
  } catch (err) {
    console.error("Delete Notification Error:", err);
    res.status(500).json({ success: false, error: err.message });
  }
});

// Register FCM Push Token
app.post("/api/notifications/fcm-token", async (req, res) => {
  const userId = safeString(req.body?.userId);
  const user_id = safeString(req.body?.user_id);
  const token = safeString(req.body?.token);
  const platform = safeString(req.body?.platform);
  const targetUser = userId || user_id;
  if (!targetUser || !token) {
    return res.status(400).json({ success: false, error: "user_id and token are required" });
  }

  try {
    const pushService = require("./services/pushService");
    await pushService.registerPushToken(targetUser, token, platform || 'web');
    res.json({ success: true, message: "Push token registered" });
  } catch (err) {
    console.error("Register Push Token Error:", err);
    res.status(500).json({ success: false, error: err.message });
  }
});

// HR Adjust Attendance & Notify Employee
app.patch("/api/attendances/:id/adjust", async (req, res) => {
  const id = safeString(req.params.id);
  const clock_in = safeString(req.body?.clock_in);
  const clock_out = safeString(req.body?.clock_out);
  const attendance_type = safeString(req.body?.attendance_type);
  const remarks = safeString(req.body?.remarks);

  try {
    const [attRows] = await pool.query("SELECT * FROM attendances WHERE attendance_id = ?", [id]);
    if (attRows.length === 0) {
      return res.status(404).json({ success: false, error: "Attendance record not found" });
    }
    const att = attRows[0];

    await pool.query(
      `UPDATE attendances 
       SET clock_in = COALESCE(?, clock_in),
           clock_out = COALESCE(?, clock_out),
           attendance_type = COALESCE(?, attendance_type)
       WHERE attendance_id = ?`,
      [clock_in || null, clock_out || null, attendance_type || null, id]
    );

    const attDate = att.clock_in ? new Date(att.clock_in).toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' }) : 'today';

    // Notify employee of HR attendance edit
    await notificationService.createNotification({
      userId: att.user_id,
      title: 'Attendance Record Updated',
      message: `Your attendance record for ${attDate} was updated by HR.${remarks ? ' Note: ' + remarks : ''}`,
      type: 'attendance',
      sendPush: true,
    });

    const [attEmpRows] = await pool.query("SELECT full_name FROM profiles WHERE user_id = ? LIMIT 1", [att.user_id]).catch(() => [[]]);
    const attEmpName = attEmpRows?.[0]?.full_name || att.user_id;
    const attCompId = att.company_id || await resolveCompanyIdForUser(pgPool, att.user_id, req.companyId);
    await recordSystemAudit(req, {
      category: 'APPROVAL_ATTENDANCE_ADJUST',
      description: `Adjusted attendance #${id} (${attDate}) for ${attEmpName} (${att.user_id})${remarks ? ` — Remarks: ${remarks}` : ''}`,
      oldValues: { clock_in: att.clock_in, clock_out: att.clock_out, attendance_type: att.attendance_type },
      newValues: {
        attendance_id: id,
        employee_id: att.user_id,
        employee_name: attEmpName,
        clock_in: clock_in || att.clock_in,
        clock_out: clock_out || att.clock_out,
        attendance_type: attendance_type || att.attendance_type,
        remarks: remarks || null,
      },
      companyId: attCompId,
    });

    res.json({ success: true, message: "Attendance record updated and employee notified" });
  } catch (err) {
    console.error("Adjust Attendance Error:", err);
    res.status(500).json({ success: false, error: err.message });
  }
});

// ===============================


// ==========================================
// EMPLOYEE PERSONAL INFORMATION & TODAY ATTENDANCE
// ==========================================
app.get("/api/employees/:userId", async (req, res) => {
  const userId = safeString(req.params.userId);
  try {
    const [rows] = await pool.query(
      `SELECT p.user_id, p.full_name as name, p.full_name, p.email, p.ic_number, p.phone, p.gender, p.dob, p.join_date,
              p.branch, p.department, p.status, p.created_at, p.updated_at,
              COALESCE(p.attendance_exempt, FALSE) AS attendance_exempt,
              (COALESCE(p.attendance_exempt, FALSE) OR COALESCE(r.attendance_exempt, FALSE)) AS effective_attendance_exempt,
              COALESCE(r.attendance_exempt, FALSE) AS role_attendance_exempt,
              ${getEffectiveAnnualEntitlementSql("p")} AS annual_leave_entitlement,
              ${getEffectiveMedicalEntitlementSql("p")} AS medical_leave_entitlement,
              COALESCE(p.unpaid_leave_entitlement, 0)::float AS unpaid_leave_entitlement,
              COALESCE(p.custom_leave_allocation, FALSE) AS custom_leave_allocation,
              COALESCE((
                SELECT SUM(adjustment_days)
                FROM leave_balance_adjustments lba
                WHERE LOWER(lba.employee_id) = LOWER(p.user_id)
                  AND UPPER(lba.leave_type) IN ('REPLACEMENT LEAVE', 'CUTI GANTI')
              ), 0)::float AS replacement_leave_entitlement
       FROM profiles p
       LEFT JOIN roles r ON r.id = p.role_id
       WHERE LOWER(p.user_id) = LOWER(?) OR LOWER(p.email) = LOWER(?)
       LIMIT 1`,
      [userId, userId]
    );
    if (!rows || rows.length === 0) {
      return res.status(404).json({ success: false, error: "Employee not found" });
    }
    res.json({ success: true, employee: rows[0] });
  } catch (err) {
    console.error("Get employee by id error:", err);
    res.status(500).json({ success: false, error: err.message });
  }
});

app.put("/api/employees/:userId/personal-info", async (req, res) => {
  const userId = safeString(req.params.userId);
  const body = req.body || {};

  const hasField = (key) => Object.prototype.hasOwnProperty.call(body, key);
  const full_name = safeString(body.full_name);
  const ic_number = safeString(body.ic_number);
  const phone = safeString(body.phone);
  const gender = safeString(body.gender);
  const rawDob = safeString(body.dob);
  const rawJoinDate = safeString(body.join_date);
  const dob = /^\d{4}-\d{2}-\d{2}$/.test(rawDob) ? rawDob : null;
  const join_date = /^\d{4}-\d{2}-\d{2}$/.test(rawJoinDate) ? rawJoinDate : null;
  const branch = safeString(body.branch);
  const rawDept = safeString(body.department);
  const department = rawDept && rawDept.toUpperCase() !== "NONE" ? rawDept : "";
  const status = safeString(body.status);
  const operatorName = safeString(body.operatorName) || "HR Admin";

  const parseLeaveInput = (val) => {
    if (val === null || val === undefined || String(val).trim() === "") return null;
    const num = Number(val);
    return Number.isFinite(num) && num >= 0 ? Math.round(num * 10) / 10 : null;
  };
  const annualLeaveDays = parseLeaveInput(body.annual_leave_days);
  const medicalLeaveDays = parseLeaveInput(body.medical_leave_days);
  const replacementLeaveDays = parseLeaveInput(body.replacement_leave_days);
  const unpaidLeaveDays = parseLeaveInput(body.unpaid_leave_days);

  if (!userId) {
    return res.status(400).json({ success: false, error: "Missing userId" });
  }

  try {
    // Defensive schema guard so personal info & leave allocation columns always exist
    await pool.query(`ALTER TABLE profiles ADD COLUMN IF NOT EXISTS ic_number VARCHAR(30)`).catch(() => {});
    await pool.query(`ALTER TABLE profiles ADD COLUMN IF NOT EXISTS phone VARCHAR(50)`).catch(() => {});
    await pool.query(`ALTER TABLE profiles ADD COLUMN IF NOT EXISTS gender VARCHAR(20)`).catch(() => {});
    await pool.query(`ALTER TABLE profiles ADD COLUMN IF NOT EXISTS dob DATE`).catch(() => {});
    await pool.query(`ALTER TABLE profiles ADD COLUMN IF NOT EXISTS join_date DATE`).catch(() => {});
    await pool.query(`ALTER TABLE profiles ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ DEFAULT CURRENT_TIMESTAMP`).catch(() => {});
    await pool.query(`ALTER TABLE profiles ADD COLUMN IF NOT EXISTS custom_leave_allocation BOOLEAN DEFAULT FALSE`).catch(() => {});
    await pool.query(`ALTER TABLE profiles ADD COLUMN IF NOT EXISTS unpaid_leave_entitlement NUMERIC(5,1) DEFAULT 0.0`).catch(() => {});
    await pool.query(`ALTER TABLE profiles ADD COLUMN IF NOT EXISTS attendance_exempt BOOLEAN DEFAULT FALSE`).catch(() => {});

    const setClauses = ["updated_at = CURRENT_TIMESTAMP"];
    const setParams = [];

    if (full_name) {
      setClauses.push("full_name = ?");
      setParams.push(full_name);
    }
    if (hasField("ic_number")) {
      setClauses.push("ic_number = ?");
      setParams.push(ic_number || null);
    }
    if (hasField("phone")) {
      setClauses.push("phone = ?");
      setParams.push(phone || null);
    }
    if (hasField("gender")) {
      setClauses.push("gender = ?");
      setParams.push(gender || null);
    }
    if (hasField("dob")) {
      setClauses.push(dob ? "dob = ?::date" : "dob = NULL");
      if (dob) setParams.push(dob);
    }
    if (hasField("join_date")) {
      setClauses.push(join_date ? "join_date = ?::date" : "join_date = NULL");
      if (join_date) setParams.push(join_date);
    }
    if (branch) {
      setClauses.push("branch = ?");
      setParams.push(branch);
    }
    if (hasField("department")) {
      setClauses.push("department = ?");
      setParams.push(department || null);
    }
    if (status) {
      setClauses.push("status = ?");
      setParams.push(status);
    }
    if (hasField("attendance_exempt")) {
      setClauses.push("attendance_exempt = ?");
      setParams.push(Boolean(body.attendance_exempt));
    }

    let touchedCustomLeave = false;
    if (annualLeaveDays !== null) {
      setClauses.push("annual_leave_entitlement = ?");
      setParams.push(annualLeaveDays);
      touchedCustomLeave = true;
    }
    if (medicalLeaveDays !== null) {
      setClauses.push("medical_leave_entitlement = ?");
      setParams.push(medicalLeaveDays);
      touchedCustomLeave = true;
    }
    if (unpaidLeaveDays !== null) {
      setClauses.push("unpaid_leave_entitlement = ?");
      setParams.push(unpaidLeaveDays);
      touchedCustomLeave = true;
    }
    if (touchedCustomLeave) {
      setClauses.push("custom_leave_allocation = TRUE");
    }

    setParams.push(userId);

    const [prevEmpRows] = await pool.query(
      `SELECT full_name, ic_number, phone, gender, dob, join_date, branch, department, status, attendance_exempt
       FROM profiles WHERE LOWER(user_id) = LOWER(?) LIMIT 1`,
      [userId]
    ).catch(() => [[]]);
    const prevEmp = prevEmpRows?.[0] || null;

    await pool.query(
      `UPDATE profiles
       SET ${setClauses.join(", ")}
       WHERE LOWER(user_id) = LOWER(?)`,
      setParams
    );

    if (replacementLeaveDays !== null) {
      try {
        const [profIdRows] = await pool.query(
          `SELECT user_id FROM profiles WHERE LOWER(user_id) = LOWER(?) LIMIT 1`,
          [userId]
        );
        const canonicalUserId = profIdRows?.[0]?.user_id || userId;
        const [repRows] = await pool.query(
          `SELECT COALESCE(SUM(adjustment_days), 0)::float AS total_adj
           FROM leave_balance_adjustments
           WHERE LOWER(employee_id) = LOWER(?)
             AND UPPER(leave_type) IN ('REPLACEMENT LEAVE', 'CUTI GANTI')`,
          [canonicalUserId]
        );
        const currentRep = Number(repRows?.[0]?.total_adj || 0);
        const delta = Math.round((replacementLeaveDays - currentRep) * 10) / 10;
        if (delta !== 0) {
          await pool.query(
            `INSERT INTO leave_balance_adjustments (employee_id, leave_type, adjustment_days, reason, approved_by)
             VALUES (?, ?, ?, ?, ?)`,
            [canonicalUserId, "Replacement Leave", delta, "Manual Leave Allocation", operatorName]
          );
        }
      } catch (repUpdateErr) {
        console.warn("Could not update replacement leave allocation:", repUpdateErr.message);
      }
    }

    // Sync department/branch updates across user_role and company_user_roles
    if (hasField("department")) {
      await pool.query(
        `UPDATE user_role SET department = ? WHERE LOWER(user_id) = LOWER(?)`,
        [department || null, userId]
      ).catch(() => {});
    }
    if (branch || hasField("department")) {
      const curClauses = ["updated_at = CURRENT_TIMESTAMP"];
      const curParams = [];
      if (branch) {
        curClauses.push("branch_id = ?");
        curParams.push(branch);
      }
      if (hasField("department")) {
        curClauses.push("department_id = ?");
        curParams.push(department || null);
      }
      curParams.push(userId);
      await pool.query(
        `UPDATE company_user_roles
         SET ${curClauses.join(", ")}
         WHERE LOWER(user_id) = LOWER(?) AND status = 'active'`,
        curParams
      ).catch(() => {});
    }

    const [updatedRows] = await pool.query(
      `SELECT p.user_id, p.full_name AS name, p.full_name, p.email, p.ic_number, p.phone,
              p.gender, p.dob, p.join_date, p.branch, p.department, p.status, p.created_at, p.updated_at,
              ${getEffectiveAnnualEntitlementSql("p")} AS annual_leave_entitlement,
              ${getEffectiveMedicalEntitlementSql("p")} AS medical_leave_entitlement,
              COALESCE(p.unpaid_leave_entitlement, 0)::float AS unpaid_leave_entitlement,
              COALESCE(p.custom_leave_allocation, FALSE) AS custom_leave_allocation,
              COALESCE((
                SELECT SUM(adjustment_days)
                FROM leave_balance_adjustments lba
                WHERE LOWER(lba.employee_id) = LOWER(p.user_id)
                  AND UPPER(lba.leave_type) IN ('REPLACEMENT LEAVE', 'CUTI GANTI')
              ), 0)::float AS replacement_leave_entitlement
       FROM profiles p
       WHERE LOWER(p.user_id) = LOWER(?)
       LIMIT 1`,
      [userId]
    );

    if (typeof broadcastPresenceUpdate === "function") {
      broadcastPresenceUpdate({
        type: "config-change",
        timestamp: new Date().toISOString(),
        userId,
        action: `Updated personal info for ${updatedRows?.[0]?.full_name || userId}`,
      });
    }

    const updatedEmp = updatedRows?.[0] || null;
    const updEmpName = updatedEmp?.full_name || full_name || userId;
    const updCompId = await resolveCompanyIdForUser(pgPool, updatedEmp?.user_id || userId, req.companyId);
    const updatedFields = {};
    if (full_name) updatedFields.full_name = full_name;
    if (hasField("ic_number")) updatedFields.ic_number = ic_number || null;
    if (hasField("phone")) updatedFields.phone = phone || null;
    if (hasField("gender")) updatedFields.gender = gender || null;
    if (hasField("dob")) updatedFields.dob = dob;
    if (hasField("join_date")) updatedFields.join_date = join_date;
    if (branch) updatedFields.branch = branch;
    if (hasField("department")) updatedFields.department = department || null;
    if (status) updatedFields.status = status;
    if (hasField("attendance_exempt")) updatedFields.attendance_exempt = Boolean(body.attendance_exempt);
    if (annualLeaveDays !== null) updatedFields.annual_leave_days = annualLeaveDays;
    if (medicalLeaveDays !== null) updatedFields.medical_leave_days = medicalLeaveDays;
    if (replacementLeaveDays !== null) updatedFields.replacement_leave_days = replacementLeaveDays;
    if (unpaidLeaveDays !== null) updatedFields.unpaid_leave_days = unpaidLeaveDays;

    const fieldLabels = {
      full_name: 'Name',
      ic_number: 'IC Number',
      phone: 'Phone',
      gender: 'Gender',
      dob: 'Date of Birth',
      join_date: 'Join Date',
      branch: 'Branch',
      department: 'Department',
      status: 'Status',
      attendance_exempt: 'Attendance Exempt',
      annual_leave_days: 'Annual Leave',
      medical_leave_days: 'Medical Leave',
      replacement_leave_days: 'Replacement Leave',
      unpaid_leave_days: 'Unpaid Leave',
    };
    const normalizeCmp = (v) => {
      if (v === null || v === undefined || v === '') return '';
      if (v instanceof Date) return v.toISOString().slice(0, 10);
      return String(v).trim();
    };
    const changedSummaryParts = [];
    const diffOld = {};
    const diffNew = { user_id: updatedEmp?.user_id || userId };
    for (const [key, newVal] of Object.entries(updatedFields)) {
      const label = fieldLabels[key] || key;
      const hasPrevKey = prevEmp && Object.prototype.hasOwnProperty.call(prevEmp, key);
      const oldVal = hasPrevKey ? prevEmp[key] : undefined;
      if (!hasPrevKey || normalizeCmp(oldVal) !== normalizeCmp(newVal)) {
        if (hasPrevKey) {
          diffOld[key] = oldVal;
          const oldStr = normalizeCmp(oldVal) || 'None';
          const newStr = normalizeCmp(newVal) || 'None';
          changedSummaryParts.push(`${label} (${oldStr} → ${newStr})`);
        } else {
          changedSummaryParts.push(label);
        }
        diffNew[key] = newVal;
      }
    }
    const changedSummary = changedSummaryParts.length > 0
      ? `: ${changedSummaryParts.join(', ')}`
      : '';

    await recordSystemAudit(req, {
      category: 'PERSONNEL_UPDATE',
      description: `Updated personal profile for ${updEmpName} (${updatedEmp?.user_id || userId})${changedSummary}`,
      oldValues: Object.keys(diffOld).length > 0 ? diffOld : prevEmp,
      newValues: diffNew,
      companyId: updCompId,
    });

    res.json({
      success: true,
      message: "Personal information updated successfully",
      employee: updatedEmp,
    });
  } catch (err) {
    console.error("Update personal info error:", err);
    res.status(500).json({ success: false, error: err.message });
  }
});

// GET TODAY'S ATTENDANCE SESSIONS (Ordered latest session first: Page 1 = latest)
app.get("/api/employees/:userId/today-attendance", async (req, res) => {
  const userId = safeString(req.params.userId);
  let queryDate = safeString(req.query.date);
  if (!queryDate) {
    const now = new Date();
    const klOffset = 8 * 60; // UTC+8
    const utc = now.getTime() + (now.getTimezoneOffset() * 60000);
    const klTime = new Date(utc + (klOffset * 60000));
    const yyyy = klTime.getFullYear();
    const mm = String(klTime.getMonth() + 1).padStart(2, '0');
    const dd = String(klTime.getDate()).padStart(2, '0');
    queryDate = `${yyyy}-${mm}-${dd}`;
  }

  try {
    const [branchRows] = await pool.query(
      `SELECT p.branch, p.department, p.full_name, b.code, b.name AS branch_name, b.latitude, b.longitude
       FROM profiles p
       LEFT JOIN LATERAL (
         SELECT b1.code, b1.name, b1.latitude, b1.longitude
         FROM branches b1
         WHERE UPPER(b1.code) = UPPER(p.branch) OR UPPER(b1.name) = UPPER(p.branch)
         ORDER BY CASE WHEN b1.company_id = 1 THEN 0 ELSE 1 END, CASE WHEN UPPER(b1.code) = UPPER(p.branch) THEN 0 ELSE 1 END, b1.id ASC
         LIMIT 1
       ) b ON TRUE
       WHERE LOWER(p.user_id) = LOWER(?)
       LIMIT 1`,
      [userId]
    );
    const branchInfo = branchRows.length > 0 ? branchRows[0] : null;
    const defaultBranchCode = branchInfo?.branch || "HQ";
    const defaultBranchName = branchInfo?.branch_name || (defaultBranchCode === "HQ" ? "Rayhar HQ" : defaultBranchCode);
    const defaultLat = branchInfo?.latitude != null ? Number(branchInfo.latitude) : 4.6778;
    const defaultLng = branchInfo?.longitude != null ? Number(branchInfo.longitude) : 10.78758646;

    let resolvedWorkingStatus = "PRESENT";
    try {
      const [rawOnLeaveTodayRows] = await pool.query(
        `SELECT status, leave_type, reason, cuti_ganti_tarikh, start_date, end_date
         FROM leave_requests
         WHERE LOWER(user_id) = LOWER(?)
           AND status = 'Approved'
           AND ?::date BETWEEN (start_date AT TIME ZONE 'Asia/Kuala_Lumpur')::date AND (end_date AT TIME ZONE 'Asia/Kuala_Lumpur')::date`,
        [userId, queryDate]
      );
      const onLeaveTodayRows = rawOnLeaveTodayRows.filter(lr => isEmployeeOnLeaveOnDate(lr, queryDate));
      if (onLeaveTodayRows.length > 0) {
        resolvedWorkingStatus = "ON LEAVE";
      }

      const [companyLeaveTodayRows] = await pool.query(
        `SELECT * FROM company_leave_calendar WHERE status = 'Active' AND ?::date BETWEEN (start_date AT TIME ZONE 'Asia/Kuala_Lumpur')::date AND (end_date AT TIME ZONE 'Asia/Kuala_Lumpur')::date`,
        [queryDate]
      );
      const empBranch = branchInfo?.branch || "";
      const empDept = branchInfo?.department || "";
      const matchingCompanyLeave = companyLeaveTodayRows.find(cl => {
        if (cl.applies_to === 'all') return true;
        if (cl.applies_to === 'branch' && cl.branch_id) {
          return safeArraySplit(cl.branch_id).includes(empBranch);
        }
        if (cl.applies_to === 'department' && cl.department_id) {
          const depts = safeArraySplit(cl.department_id);
          const normEmpDept = safeLower(empDept).replace(/\bdepartment\b/g, '').trim();
          return depts.some(d => {
            const normClDept = d.toLowerCase().replace(/\bdepartment\b/g, '').trim();
            return normEmpDept === normClDept || empDept === d;
          });
        }
        return false;
      });
      if (matchingCompanyLeave) {
        resolvedWorkingStatus = "COMPANY LEAVE";
      } else {
        const [onOutstationTodayRows] = await pool.query(
          `SELECT destination FROM outstation_assignments WHERE LOWER(user_id) = LOWER(?) AND status != 'Cancelled' AND ?::date BETWEEN (start_date AT TIME ZONE 'Asia/Kuala_Lumpur')::date AND (end_date AT TIME ZONE 'Asia/Kuala_Lumpur')::date`,
          [userId, queryDate]
        );
        if (onOutstationTodayRows.length > 0) {
          resolvedWorkingStatus = "OUTSTATION";
        }
      }
    } catch (statusErr) {
      console.warn("Error resolving today attendance working_status:", statusErr);
    }

    const [attRows] = await pool.query(
      `SELECT 
         attendance_id,
         user_id,
         clock_in,
         clock_out,
         location,
         attendance_type,
         distance_meters,
         clock_in_latitude,
         clock_in_longitude,
         clock_out_latitude,
         clock_out_longitude,
         TO_CHAR(clock_in AT TIME ZONE 'Asia/Kuala_Lumpur', 'FMHH12:MI AM') AS clock_in_time_12,
         TO_CHAR(clock_out AT TIME ZONE 'Asia/Kuala_Lumpur', 'FMHH12:MI AM') AS clock_out_time_12,
         TO_CHAR(clock_in AT TIME ZONE 'Asia/Kuala_Lumpur', 'HH24:MI') AS clock_in_time_24,
         TO_CHAR(clock_out AT TIME ZONE 'Asia/Kuala_Lumpur', 'HH24:MI') AS clock_out_time_24
       FROM attendances
       WHERE LOWER(user_id) = LOWER(?)
         AND (
           (clock_in AT TIME ZONE 'Asia/Kuala_Lumpur')::date = ?::date
           OR (date IS NOT NULL AND date = ?::date)
         )
       ORDER BY clock_in DESC`,
      [userId, queryDate, queryDate]
    );

    let totalDurationMinutes = 0;
    const sessions = attRows.map((row, idx) => {
      const lat = row.clock_in_latitude != null ? Number(row.clock_in_latitude) : (row.clock_out_latitude != null ? Number(row.clock_out_latitude) : defaultLat);
      const lng = row.clock_in_longitude != null ? Number(row.clock_in_longitude) : (row.clock_out_longitude != null ? Number(row.clock_out_longitude) : defaultLng);
      const locName = row.location || defaultBranchName || "HQ";
      
      let durationMinutes = 0;
      let workingHoursStr = "0 H 00 M";
      if (row.clock_in && row.clock_out) {
        const inMs = new Date(row.clock_in).getTime();
        const outMs = new Date(row.clock_out).getTime();
        if (outMs > inMs) {
          durationMinutes = Math.round((outMs - inMs) / 60000);
          const hrs = Math.floor(durationMinutes / 60);
          const mins = durationMinutes % 60;
          workingHoursStr = `${hrs} H ${String(mins).padStart(2, '0')} M`;
        }
      } else if (row.clock_in && !row.clock_out) {
        workingHoursStr = "In Progress";
      }

      totalDurationMinutes += durationMinutes;

      return {
        attendance_id: row.attendance_id,
        session_number: idx + 1,
        clock_in: row.clock_in,
        clock_out: row.clock_out,
        clock_in_time_12: row.clock_in_time_12 ? row.clock_in_time_12.replace(':', '.') : "--:--",
        clock_out_time_12: row.clock_out_time_12 ? row.clock_out_time_12.replace(':', '.') : "--:--",
        clock_in_time_24: row.clock_in_time_24 || "",
        clock_out_time_24: row.clock_out_time_24 || "",
        working_status: resolvedWorkingStatus,
        location: locName,
        latitude: lat,
        longitude: lng,
        location_formatted: `${locName} ( ${Number(lat).toFixed(4)}, ${Number(lng).toFixed(8)} )`,
        working_hours: workingHoursStr,
        duration_minutes: durationMinutes,
        has_recorded_clock_in: !!row.clock_in,
        has_recorded_clock_out: !!row.clock_out,
      };
    });

    const totHrs = Math.floor(totalDurationMinutes / 60);
    const totMins = totalDurationMinutes % 60;
    const totalWorkingHoursStr = `${totHrs} H ${String(totMins).padStart(2, '0')} M`;

    return res.json({
      success: true,
      queryDate,
      employee_id: userId,
      defaultLocation: {
        name: defaultBranchName,
        code: defaultBranchCode,
        latitude: defaultLat,
        longitude: defaultLng,
        location_formatted: `${defaultBranchName} ( ${Number(defaultLat).toFixed(4)}, ${Number(defaultLng).toFixed(8)} )`
      },
      working_status: resolvedWorkingStatus,
      sessions,
      total_working_hours: totalWorkingHoursStr,
      total_duration_minutes: totalDurationMinutes
    });
  } catch (err) {
    console.error("Get Today Attendance Error:", err);
    res.status(500).json({ success: false, error: err.message });
  }
});

app.post("/api/employees/:userId/today-attendance", async (req, res) => {
  const userId = safeString(req.params.userId);
  const attendance_id = req.body?.attendance_id ? parseInt(req.body.attendance_id) : null;
  const clock_in = safeString(req.body?.clock_in);
  const clock_out = safeString(req.body?.clock_out);
  const attendance_type = "Present";
  const location = safeString(req.body?.location);

  try {
    const klNow = new Date(Date.now() + 8 * 60 * 60 * 1000);
    let todayDateStr = req.body?.date || klNow.toISOString().split('T')[0];

    let existingHasClockIn = false;
    let existingHasClockOut = false;
    if (attendance_id) {
      const [attDateRows] = await pool.query(
        `SELECT TO_CHAR(clock_in AT TIME ZONE 'Asia/Kuala_Lumpur', 'YYYY-MM-DD') AS kl_date,
                clock_in IS NOT NULL AS has_clock_in,
                clock_out IS NOT NULL AS has_clock_out
         FROM attendances
         WHERE attendance_id = ? AND LOWER(user_id) = LOWER(?)
         LIMIT 1`,
        [attendance_id, userId]
      );
      if (attDateRows.length > 0) {
        if (attDateRows[0].kl_date) {
          todayDateStr = attDateRows[0].kl_date;
        }
        existingHasClockIn = Boolean(attDateRows[0].has_clock_in);
        existingHasClockOut = Boolean(attDateRows[0].has_clock_out);
      }
    }

    const formatTimestamp = (val) => {
      if (!val) return null;
      let str = String(val).trim();
      let datePart = todayDateStr;
      if (str.includes('T')) {
        const tSplit = str.split('T');
        if (/^\d{4}-\d{2}-\d{2}$/.test(tSplit[0].trim())) {
          datePart = tSplit[0].trim();
        }
        str = tSplit[1].trim();
      }

      str = str.replace(/(\+|-)\d{2}:?\d{2}$/, '').replace(/Z$/, '').trim();
      const isAM = /am/i.test(str);
      const isPM = /pm/i.test(str);
      str = str.replace(/am|pm/gi, '').trim().replace(/\./g, ':');

      const parts = str.split(':').map(p => p.trim());
      let h = parseInt(parts[0], 10);
      let m = parts[1] ? parseInt(parts[1], 10) : 0;
      let s = parts[2] ? parseInt(parts[2], 10) : 0;

      if (isNaN(h)) return null;
      if (isNaN(m)) m = 0;
      if (isNaN(s)) s = 0;

      if (isPM && h < 12) h += 12;
      if (isAM && h === 12) h = 0;

      const hhStr = String(h).padStart(2, '0');
      const mmStr = String(m).padStart(2, '0');
      const ssStr = String(s).padStart(2, '0');

      return `${datePart}T${hhStr}:${mmStr}:${ssStr}+08:00`;
    };

    const finalClockIn = existingHasClockIn ? null : formatTimestamp(clock_in);
    const finalClockOut = existingHasClockOut ? null : formatTimestamp(clock_out);

    const [bRows] = await pool.query(
      `SELECT b.latitude, b.longitude, b.code, b.name 
       FROM profiles p 
       LEFT JOIN LATERAL (
         SELECT b1.latitude, b1.longitude, b1.code, b1.name
         FROM branches b1
         WHERE UPPER(b1.code) = UPPER(p.branch) OR UPPER(b1.name) = UPPER(p.branch)
         ORDER BY CASE WHEN b1.company_id = 1 THEN 0 ELSE 1 END, CASE WHEN UPPER(b1.code) = UPPER(p.branch) THEN 0 ELSE 1 END, b1.id ASC
         LIMIT 1
       ) b ON TRUE
       WHERE LOWER(p.user_id) = LOWER(?) LIMIT 1`,
      [userId]
    );
    const bLat = bRows.length > 0 && bRows[0].latitude != null ? Number(bRows[0].latitude) : 4.6778;
    const bLng = bRows.length > 0 && bRows[0].longitude != null ? Number(bRows[0].longitude) : 10.78758646;
    const bName = location || (bRows.length > 0 ? (bRows[0].name || bRows[0].code) : "HQ");

    if (attendance_id) {
      await pool.query(
        `UPDATE attendances
         SET clock_out = COALESCE(NULLIF(?::timestamptz, NULL), clock_out),
             clock_in = COALESCE(NULLIF(?::timestamptz, NULL), clock_in),
             attendance_type = 'Present',
             location = COALESCE(NULLIF(?, ''), location)
         WHERE attendance_id = ? AND LOWER(user_id) = LOWER(?)`,
        [finalClockOut || null, finalClockIn || null, location || null, attendance_id, userId]
      );
    } else {
      const [existing] = await pool.query(
        `SELECT attendance_id, clock_in, clock_out FROM attendances
         WHERE LOWER(user_id) = LOWER(?)
         AND (clock_in AT TIME ZONE 'Asia/Kuala_Lumpur')::date = ?::date
         ORDER BY clock_in DESC
         LIMIT 1`,
        [userId, todayDateStr]
      );

      if (existing.length > 0 && !existing[0].clock_out && finalClockOut) {
        await pool.query(
          `UPDATE attendances
           SET clock_out = NULLIF(?::timestamptz, NULL),
               clock_in = COALESCE(NULLIF(?::timestamptz, NULL), clock_in),
               attendance_type = 'Present',
               location = COALESCE(NULLIF(?, ''), location)
           WHERE attendance_id = ?`,
          [finalClockOut, finalClockIn || null, location || null, existing[0].attendance_id]
        );
      } else {
        await pool.query(
          `INSERT INTO attendances (user_id, clock_in, clock_out, attendance_type, location, date, clock_in_latitude, clock_in_longitude)
           VALUES (?, COALESCE(NULLIF(?::timestamptz, NULL), CURRENT_TIMESTAMP), NULLIF(?::timestamptz, NULL), 'Present', ?, ?::date, ?, ?)`,
          [userId, finalClockIn || null, finalClockOut || null, bName || "HQ", todayDateStr, bLat, bLng]
        );
      }
    }

    res.json({ success: true, message: "Today's attendance record updated" });
  } catch (err) {
    console.error("Save Today Attendance Error:", err);
    res.status(500).json({ success: false, error: err.message });
  }
});


app.get("/api/employees/:userId/analytics", async (req, res) => {
  const userId = safeString(req.params.userId);
  try {
    const month = safeString(req.query.month);
    const year = safeString(req.query.year);
    const now = new Date();

    const {
      yearNum,
      targetMonthPrefix,
      monthDate,
      isFutureMonth,
      isCurrentMonth,
      isFutureYear,
      isCurrentYear,
      yearsToFetch,
    } = resolveAnalyticsPeriod(month, year, now);

    const compFilter = getCompanyUserSqlFilter(req, "p.user_id");
    const [empRows] = await pool.query(
      `SELECT p.*, ${getEffectiveAnnualEntitlementSql("p", String(yearNum))} AS effective_annual_entitlement, ${getEffectiveMedicalEntitlementSql("p", String(yearNum))} AS effective_medical_entitlement FROM profiles p WHERE p.user_id = ? ${compFilter}`,
      [userId]
    );
    if (empRows.length === 0) {
      return res.json({
        success: true,
        analytics: {
          attendance: {
            monthly: { rate: 0, present: 0, late: 0, absent: 0 },
            yearly: { rate: 0, present: 0, late: 0, absent: 0 }
          },
          leave: {
            annual: { taken: 0, balance: 0, entitlement: 0, adjustment: 0 },
            sick: { taken: 0, balance: 0, entitlement: 0, adjustment: 0 },
            replacement: { taken: 0, balance: 0, entitlement: 0, adjustment: 0 },
            unpaid: { taken: 0, balance: 0 },
            emergency: { taken: 0, balance: 0 },
            entitlement: 0,
            totalTaken: 0,
            used: 0,
            remaining: 0,
            utilizationRate: 0,
            pending: 0,
            rejected: 0,
            approvedApplications: 0
          }
        }
      });
    }
    const employee = empRows[0];

    const currentMonthStart = startOfMonth(monthDate);
    const currentMonthEnd = endOfMonth(monthDate);
    const currentYearStart = new Date(`${yearNum}-01-01T00:00:00Z`);
    const currentYearEnd = new Date(`${yearNum}-12-31T23:59:59.999Z`);

    // Fetch data only for the resolved period years
    const yearPlaceholders = yearsToFetch.map(() => '?').join(',');

    const [companyLeaves] = await pool.query(`SELECT * FROM company_leave_calendar WHERE status = 'Active' AND EXTRACT(YEAR FROM start_date) IN (${yearPlaceholders})`, yearsToFetch);
    
    // Fetch earned replacement leaves
    const [earnedRlRows] = await pool.query(`SELECT SUM(CASE WHEN validation_status IN ('Passed', 'Validated') THEN 1 ELSE 0 END) as earned FROM replacement_leave_requests WHERE employee_id = ?`, [userId]);
    const replacementEarned = parseInt(earnedRlRows[0]?.earned || 0);

    // Fetch leave balance adjustments for this employee for target year
    const [adjRows] = await pool.query(
      "SELECT leave_type, SUM(adjustment_days) AS total_adjustment FROM leave_balance_adjustments WHERE employee_id = ? AND COALESCE(year, EXTRACT(YEAR FROM COALESCE(created_at, CURRENT_TIMESTAMP))::int) = ? GROUP BY leave_type",
      [userId, yearNum]
    );
      let totalAdjustment = 0, medicalAdj = 0, replacementAdj = replacementEarned;
      adjRows.forEach(row => {
          const t = String(row.leave_type).toUpperCase();
          if (['ANNUAL LEAVE', 'ANNUAL & EMERGENCY LEAVE', 'ANNUAL/EMERGENCY LEAVE', 'CUTI TAHUNAN'].includes(t)) totalAdjustment += parseFloat(row.total_adjustment);
          else if (['SICK LEAVE', 'SICK LEAVE (MC)', 'MEDICAL LEAVE', 'CUTI SAKIT'].includes(t)) medicalAdj += parseFloat(row.total_adjustment);
          else if (['REPLACEMENT LEAVE', 'CUTI GANTI'].includes(t)) replacementAdj += parseFloat(row.total_adjustment);
      });

    const [allLeaves] = await pool.query(`SELECT * FROM leave_requests WHERE user_id = ? AND EXTRACT(YEAR FROM start_date) IN (${yearPlaceholders})`, [userId, ...yearsToFetch]);
    const userLeaves = allLeaves.filter(l => l.status === 'Approved');

    const [attendances] = await pool.query(`SELECT clock_in, clock_out FROM attendances WHERE user_id = ? AND EXTRACT(YEAR FROM clock_in) IN (${yearPlaceholders})`, [userId, ...yearsToFetch]);

    const monthEndToUse = isCurrentMonth && isBefore(now, currentMonthEnd) ? now : currentMonthEnd;
    const yearEndToUse = isCurrentYear && isBefore(now, currentYearEnd) ? now : currentYearEnd;

    const monthlyExpected = isFutureMonth
      ? 0
      : calculateExpectedWorkingDays(currentMonthStart, monthEndToUse, employee, companyLeaves, userLeaves, malaysiaHolidays);
    const yearlyExpected = isFutureYear
      ? 0
      : calculateExpectedWorkingDays(currentYearStart, yearEndToUse, employee, companyLeaves, userLeaves, malaysiaHolidays);

    let monthlyPresentDays = new Set();
    let monthlyLateDays = new Set();
    let yearlyPresentDays = new Set();
    let yearlyLateDays = new Set();

    attendances.forEach(a => {
      const klTime = new Date(new Date(a.clock_in).getTime() + 8 * 60 * 60 * 1000);
      const d = klTime.toISOString().split('T')[0];
      const hh = klTime.getUTCHours();
      const mm = klTime.getUTCMinutes();
      const hasMorningHalfDay = userLeaves.some((ul) => {
        const sDate = ul.start_date ? new Date(ul.start_date).toISOString().split('T')[0] : '';
        const eDate = ul.end_date ? new Date(ul.end_date).toISOString().split('T')[0] : sDate;
        const sess = String(ul.leave_session || '').toUpperCase();
        const sSess = String(ul.start_session || '').toUpperCase();
        const eSess = String(ul.end_session || '').toUpperCase();
        return (
          (d === sDate && (sess === 'HALF_AM' || sSess === 'AM')) ||
          (d === eDate && eSess === 'AM')
        );
      });
      const lateTimeStr = hasMorningHalfDay
        ? '14:10:00'
        : (employee.shift_id ? (employee.shift_start || '09:00:00') : '09:00:00');
      const [lhStr, lmStr] = lateTimeStr.split(':');
      const lh = parseInt(lhStr);
      const lm = parseInt(lmStr);
      const isLate = hh > lh || (hh === lh && mm > lm);

      if (!isFutureMonth && d.startsWith(targetMonthPrefix)) {
        monthlyPresentDays.add(d);
        if (isLate) monthlyLateDays.add(d);
      }
      
      if (!isFutureYear && d.startsWith(yearNum.toString())) {
        yearlyPresentDays.add(d);
        if (isLate) yearlyLateDays.add(d);
      }
    });

    let monthlyPresent = monthlyPresentDays.size;
    let monthlyLate = monthlyLateDays.size;
    let yearlyPresent = yearlyPresentDays.size;
    let yearlyLate = yearlyLateDays.size;

    const monthlyAttendanceRate = monthlyExpected > 0 ? Math.round((monthlyPresent / monthlyExpected) * 100) : 0;
    const yearlyAttendanceRate = yearlyExpected > 0 ? Math.round((yearlyPresent / yearlyExpected) * 100) : 0;
    let monthlyAbsent = isFutureMonth ? 0 : Math.max(0, monthlyExpected - monthlyPresent);
    let yearlyAbsent = isFutureYear ? 0 : Math.max(0, yearlyExpected - yearlyPresent);

    const {
      annualTaken,
      sickTaken,
      unpaidTaken,
      emergencyTaken,
      replacementTaken,
      pendingLeaves,
      rejectedLeaves,
      approvedApplications,
    } = summarizeLeavesForYear(allLeaves, yearNum);

    // Dynamic leave balance: entitlement + adjustments
    const annualEntitlement = parseInt(employee.effective_annual_entitlement ?? employee.annual_leave_entitlement ?? 14, 10);
    const medicalEntitlement = parseInt(employee.effective_medical_entitlement ?? employee.medical_leave_entitlement ?? 14, 10);
    const totalAnnualAllowed = annualEntitlement + totalAdjustment;
    const totalMedicalAllowed = medicalEntitlement + medicalAdj;
    const totalLeaveBalance = totalAnnualAllowed + totalMedicalAllowed;
    const totalTaken = annualTaken + sickTaken + emergencyTaken + unpaidTaken + replacementTaken;
    const remainingAnnual = Math.max(0, totalAnnualAllowed - annualTaken);
    const remainingSick = Math.max(0, totalMedicalAllowed - sickTaken);
    const remainingReplacement = Math.max(0, replacementAdj - replacementTaken);
    const remainingLeaveBalance = remainingAnnual + remainingSick;
    const leaveUtilizationRate = totalAnnualAllowed > 0 ? Math.round((annualTaken / totalAnnualAllowed) * 100) : 0;

    res.json({
      success: true,
      analytics: {
        attendance: {
          monthly: { rate: Math.min(100, monthlyAttendanceRate), present: monthlyPresent, late: monthlyLate, absent: monthlyAbsent },
          yearly: { rate: Math.min(100, yearlyAttendanceRate), present: yearlyPresent, late: yearlyLate, absent: yearlyAbsent }
        },
        leave: {
          annual: { taken: annualTaken, balance: remainingAnnual, entitlement: totalAnnualAllowed, adjustment: totalAdjustment },
          sick: { taken: sickTaken, balance: remainingSick, entitlement: totalMedicalAllowed, adjustment: medicalAdj },
          replacement: { taken: replacementTaken, balance: remainingReplacement, entitlement: replacementAdj, adjustment: replacementAdj },
          unpaid: { taken: unpaidTaken, balance: 0 },
          emergency: { taken: emergencyTaken, balance: 0 },
          entitlement: totalAnnualAllowed,
          totalTaken,
          used: annualTaken,
          remaining: remainingAnnual,
          utilizationRate: totalAnnualAllowed > 0 ? Math.round((annualTaken / totalAnnualAllowed) * 100) : 0,
          pending: pendingLeaves,
          rejected: rejectedLeaves,
          approvedApplications
        }
      }
    });
  } catch (err) {
    console.error("Analytics Error:", err);
    res.status(500).json({ success: false, error: err.message });
  }
});

// EMPLOYEES
// ===============================
app.get("/api/employees", async (req, res) => {
  const role = safeString(req.query.role);
  const branch = safeString(req.query.branch);
  const date = safeString(req.query.date);
  const status = safeString(req.query.status);
  const department = safeString(req.query.department);
  const rawCompanyId = req.query.company_id || req.query.companyId;
  const companyId = rawCompanyId ? parseInt(rawCompanyId, 10) : null;

  try {
    const params = [];
    const filters = [];
    const reqUid = safeString(req.query.userId || req.query.user_id || req.query.requesterId);
    const resolvedScope = await resolveUserScope(req, reqUid, role);

    if (resolvedScope === "Own Data Only" && reqUid) {
      filters.push("p.user_id = ?");
      params.push(reqUid);
    } else if (resolvedScope === "Department Data Only") {
      const safeDept = (await resolveRequesterDepartment(req, reqUid, department)) || "INVALID_BYPASS";
      filters.push(getNormalizedDeptSql("p.department"));
      params.push(safeDept, safeDept);
    } else if (resolvedScope === "Branch Data Only") {
      const safeBranch = (branch && branch.toLowerCase() !== "all") ? branch : "INVALID_BYPASS";
      filters.push("LOWER(p.branch) = LOWER(?)");
      params.push(safeBranch);
    } else if (resolvedScope !== "Company Staff Data" && resolvedScope !== "Parent Group Data" && branch && branch.toLowerCase() !== "all") {
      filters.push("LOWER(p.branch) = LOWER(?)");
      params.push(branch);
    }

    if (status) {
      filters.push("p.status = ?");
      params.push(status);
    }

    let effectiveCompanyId = req?.companyId || req?.query?.company_id || req?.query?.companyId;
    effectiveCompanyId = await resolveAssureCompanyId(req, effectiveCompanyId);
    const companyFilter = getCompanyUserSqlFilterById(effectiveCompanyId, "p.user_id");
    if (companyFilter) {
      filters.push(companyFilter.replace(/^\s*AND\s+/i, ""));
    }

    const branchFilter = filters.length > 0 ? "WHERE " + filters.join(" AND ") : "";

    const [rows] = await pool.query(
      `
      SELECT
        p.user_id,
        p.full_name,
        p.email,
        p.ic_number,
        p.phone,
        p.gender,
        p.dob,
        p.join_date,
        ${companyId ? 'COALESCE(cur_scope.branch_id, temp_ewa.temp_branch, p.branch)' : 'COALESCE(temp_ewa.temp_branch, p.branch)'} AS branch,
        p.branch AS permanent_branch,
        temp_ewa.temp_branch AS temp_branch,
        ${companyId ? 'COALESCE(cur_scope.department_id, p.department)' : 'p.department'} AS department,
        p.status, p.created_at, p.updated_at,
        COALESCE(p.attendance_exempt, FALSE) AS profile_attendance_exempt,
        ${companyId ? "COALESCE(r_comp.attendance_exempt, r.attendance_exempt, FALSE)" : "COALESCE(r.attendance_exempt, FALSE)"} AS role_attendance_exempt,
        (COALESCE(p.attendance_exempt, FALSE) OR ${companyId ? "COALESCE(r_comp.attendance_exempt, r.attendance_exempt, FALSE)" : "COALESCE(r.attendance_exempt, FALSE)"}) AS attendance_exempt,
        (
          SELECT COALESCE(json_agg(json_build_object('company_id', c2.id, 'company_name', c2.company_name, 'company_type', c2.company_type, 'is_default', cur2.is_default)), '[]'::json)
          FROM company_user_roles cur2
          JOIN companies c2 ON cur2.company_id = c2.id
          WHERE cur2.user_id = p.user_id AND cur2.status = 'active'
        ) AS assigned_companies,
        ${companyId ? "COALESCE(r_comp.name, r.name, ur.role, 'Employee')" : "COALESCE(r.name, ur.role, 'Employee')"} AS role_name,
        ${companyId ? "COALESCE(cur_scope.role_id, p.role_id, ur.role_id, r.id)" : "COALESCE(p.role_id, ur.role_id, r.id)"} AS role_id,
        ${companyId ? "COALESCE(r_comp.is_system_role, r.is_system_role, true)" : "COALESCE(r.is_system_role, true)"} AS is_system_role,
        LOWER(REPLACE(COALESCE(${companyId ? "r_comp.name, " : ""}ur.role, r.name, 'employee'), ' ', '_')) AS role,
        COALESCE(lr.pending_leaves, 0) AS pending_leaves,
        COALESCE(lr.approved_leaves, 0) AS approved_leaves,
        COALESCE(lr.rejected_leaves, 0) AS rejected_leaves,
        COALESCE(lr.total_leave_requests, 0) AS total_leave_requests,
        COALESCE(lr.mc_leaves, 0) AS mc_leaves,
        ${getEffectiveAnnualEntitlementSql("p")} AS annual_leave_entitlement,
        ${getEffectiveMedicalEntitlementSql("p")} AS medical_leave_entitlement,
        COALESCE(p.unpaid_leave_entitlement, 0)::float AS unpaid_leave_entitlement,
        COALESCE(p.custom_leave_allocation, FALSE) AS custom_leave_allocation,
        COALESCE(adj.annual_adj, 0)::float AS annual_adj,
        COALESCE(adj.medical_adj, 0)::float AS medical_adj,
        COALESCE(adj.replacement_adj, 0)::float AS replacement_adj,
        COALESCE(adj.replacement_adj, 0)::float AS replacement_leave_entitlement,
        COALESCE(lr.annual_days_used, 0)::float AS annual_days_used,
        GREATEST((${getEffectiveAnnualEntitlementSql("p")} + COALESCE(adj.annual_adj, 0)) - COALESCE(lr.annual_days_used, 0), 0)::float AS annual_leave_balance,
        GREATEST((${getEffectiveMedicalEntitlementSql("p")} + COALESCE(adj.medical_adj, 0)) - COALESCE(lr.medical_days_used, 0), 0)::float AS medical_leave_balance,
        GREATEST(COALESCE(adj.replacement_adj, 0) - COALESCE(lr.replacement_days_used, 0), 0)::float AS replacement_leave_balance,
        COALESCE(att.days_present, 0) AS days_present,
        LEAST(100, ROUND((COALESCE(att.days_present, 0)::numeric / NULLIF(EXTRACT(DAY FROM CURRENT_DATE), 0)) * 100)) AS attendance_rate,
        COALESCE(leave_today.is_on_leave_today, 0) AS is_on_leave_today,
        COALESCE(outstation_today.is_outstation_today, 0) AS is_outstation_today,
        today.clock_in AS today_clock_in,
        today.clock_out AS today_clock_out,
        today.attendance_type AS today_attendance_type,
        today.location AS today_location
      FROM profiles p
      ${companyId ? `LEFT JOIN LATERAL (
        SELECT cur_sc.branch_id, cur_sc.department_id, cur_sc.role_id
        FROM company_user_roles cur_sc
        WHERE cur_sc.user_id = p.user_id AND cur_sc.company_id = ?
        ORDER BY (CASE WHEN cur_sc.status = 'active' THEN 0 ELSE 1 END) ASC, cur_sc.is_default DESC, cur_sc.updated_at DESC NULLS LAST, cur_sc.id DESC
        LIMIT 1
      ) cur_scope ON true
      LEFT JOIN roles r_comp ON r_comp.id = cur_scope.role_id` : ""}
      LEFT JOIN LATERAL (
        SELECT ur.role, ur.role_id, ur.department
        FROM user_role ur
        WHERE ur.user_id = p.user_id
        ORDER BY ur.id DESC
        LIMIT 1
      ) ur ON true
      LEFT JOIN LATERAL (
        SELECT r.id, r.name, r.is_system_role, r.scope_type, r.attendance_exempt
        FROM roles r
        WHERE r.id = p.role_id
           OR (p.role_id IS NULL AND r.id = ur.role_id)
           OR (p.role_id IS NULL AND ur.role_id IS NULL AND LOWER(TRIM(r.name)) = LOWER(TRIM(REPLACE(ur.role, '_', ' '))))
        ORDER BY 
          CASE 
            WHEN r.id = p.role_id THEN 1
            WHEN r.id = ur.role_id THEN 2
            ELSE 3
          END ASC
        LIMIT 1
      ) r ON true
      LEFT JOIN (
        SELECT employee_id, 
               SUM(CASE WHEN UPPER(leave_type) IN ('ANNUAL LEAVE', 'ANNUAL & EMERGENCY LEAVE', 'ANNUAL/EMERGENCY LEAVE', 'CUTI TAHUNAN') THEN adjustment_days ELSE 0 END) AS annual_adj,
               SUM(CASE WHEN leave_type IN ('Sick Leave', 'Medical Leave', 'Cuti Sakit') THEN adjustment_days ELSE 0 END) AS medical_adj,
               SUM(CASE WHEN UPPER(leave_type) IN ('REPLACEMENT LEAVE', 'CUTI GANTI') THEN adjustment_days ELSE 0 END) AS replacement_adj
        FROM leave_balance_adjustments
        WHERE COALESCE(year, EXTRACT(YEAR FROM COALESCE(created_at, CURRENT_TIMESTAMP))::int) = EXTRACT(YEAR FROM CURRENT_DATE)::int
        GROUP BY employee_id
      ) adj ON adj.employee_id = p.user_id
      LEFT JOIN (
        SELECT
          user_id,
          SUM(CASE WHEN (leave_type ILIKE '%Annual%' OR leave_type ILIKE '%Emergency%' OR leave_type ILIKE '%Tahunan%' OR leave_type ILIKE '%Kecemasan%') AND status = 'Approved' THEN days ELSE 0 END) AS annual_days_used,
          SUM(CASE WHEN leave_type IN ('Cuti Sakit', 'Sick Leave', 'Medical Leave') AND status = 'Approved' THEN days ELSE 0 END) AS medical_days_used,
          SUM(CASE WHEN UPPER(leave_type) IN ('REPLACEMENT LEAVE', 'CUTI GANTI') AND status = 'Approved' THEN days ELSE 0 END) AS replacement_days_used,
          SUM(CASE WHEN status LIKE 'Pending%' THEN 1 ELSE 0 END) AS pending_leaves,
          SUM(CASE WHEN status = 'Approved' THEN 1 ELSE 0 END) AS approved_leaves,
          SUM(CASE WHEN status = 'Rejected' THEN 1 ELSE 0 END) AS rejected_leaves,
          SUM(CASE WHEN leave_type IN ('Cuti Sakit', 'Sick Leave', 'Medical Leave') THEN 1 ELSE 0 END) AS mc_leaves,
          COUNT(*) AS total_leave_requests
        FROM leave_requests
        WHERE EXTRACT(YEAR FROM start_date) = EXTRACT(YEAR FROM CURRENT_DATE)
        GROUP BY user_id
      ) lr ON lr.user_id = p.user_id
      LEFT JOIN (
        SELECT
          user_id,
          COUNT(DISTINCT DATE(clock_in)) AS days_present
        FROM attendances
        WHERE EXTRACT(YEAR FROM clock_in) = EXTRACT(YEAR FROM ${date ? '?::date' : 'CURRENT_DATE' + '::date'})
        AND EXTRACT(MONTH FROM clock_in) = EXTRACT(MONTH FROM ${date ? '?::date' : 'CURRENT_DATE' + '::date'})
        GROUP BY user_id
      ) att ON att.user_id = p.user_id
      LEFT JOIN (
        SELECT 
          user_id,
          MIN(clock_in) AS clock_in,
          MAX(clock_out) AS clock_out,
          (ARRAY_AGG(attendance_type ORDER BY clock_in ASC))[1] AS attendance_type,
          (ARRAY_AGG(location ORDER BY clock_in ASC))[1] AS location
        FROM attendances
        WHERE DATE(clock_in AT TIME ZONE 'Asia/Kuala_Lumpur') = ${date ? '?::date' : '(CURRENT_TIMESTAMP AT TIME ZONE \'Asia/Kuala_Lumpur\')::date'}
        GROUP BY user_id
      ) today ON today.user_id = p.user_id
      LEFT JOIN (
        SELECT user_id, 1 AS is_on_leave_today
        FROM leave_requests
        WHERE status = 'Approved' 
        AND ${date ? '?::date' : 'CURRENT_DATE'} BETWEEN DATE(start_date) AND DATE(end_date)
        GROUP BY user_id
      ) leave_today ON leave_today.user_id = p.user_id
      LEFT JOIN (
        SELECT user_id, 1 AS is_outstation_today
        FROM outstation_assignments
        WHERE status != 'Cancelled' 
        AND ${date ? '?::date' : 'CURRENT_DATE'} BETWEEN DATE(start_date) AND DATE(end_date)
        GROUP BY user_id
      ) outstation_today ON outstation_today.user_id = p.user_id
      LEFT JOIN (
        SELECT user_id, location AS temp_branch
        FROM employee_work_assignment
        WHERE status = 'Active' 
        AND ${date ? '?::date' : 'CURRENT_DATE'} BETWEEN (start_date AT TIME ZONE 'Asia/Kuala_Lumpur')::date AND COALESCE((end_date AT TIME ZONE 'Asia/Kuala_Lumpur')::date, '2099-12-31'::date)
      ) temp_ewa ON temp_ewa.user_id = p.user_id
      ${branchFilter}
      ORDER BY 
        CASE 
          WHEN LOWER(REPLACE(ur.role, ' ', '_')) = 'managing_director' THEN 1
          WHEN LOWER(REPLACE(ur.role, ' ', '_')) IN ('operation_manager', 'finance_manager') THEN 2
          WHEN LOWER(REPLACE(ur.role, ' ', '_')) = 'hr_admin' THEN 3
          WHEN LOWER(REPLACE(ur.role, ' ', '_')) = 'head_of_department' THEN 4
          WHEN LOWER(REPLACE(ur.role, ' ', '_')) = 'branch_leader' THEN 5
          WHEN LOWER(REPLACE(ur.role, ' ', '_')) = 'branch_officer' THEN 6
          WHEN LOWER(REPLACE(ur.role, ' ', '_')) = 'employee' THEN 7
          ELSE 8
        END ASC,
        p.full_name ASC
      `,
      [...(companyId ? [companyId] : []), ...(date ? [date, date, date, date, date, date] : []), ...params]
    );

    const branchZoneMap = await getBranchZoneMap();
    let queryDateObj;
    if (date) {
      const parts = date.split('-');
      queryDateObj = new Date(parseInt(parts[0]), parseInt(parts[1])-1, parseInt(parts[2]));
    } else {
      const now = new Date();
      const klOffset = 8 * 60;
      queryDateObj = new Date(now.getTime() + (now.getTimezoneOffset() * 60000) + (klOffset * 60000));
    }

    const employees = rows.map((employee) => {
      const userZone = branchZoneMap.get(employee.branch) || 'ZONE_B';
      const isRestDay = checkIsWeekend(userZone, queryDateObj);
      return {
        ...employee,
        today_status: computeEmployeeTodayStatus({
          ...employee,
          is_outstation: employee.is_outstation_today,
          is_on_leave: employee.is_on_leave_today,
          is_rest_day: isRestDay
        })
      };
    });

    // Defensive guarantee: Ensure one entry per staff member (1 name, 1 email, no duplicates)
    const uniqueEmployeesMap = new Map();
    for (const emp of employees) {
      const key = emp.user_id ? `id:${emp.user_id}` : (emp.email ? `email:${String(emp.email).toLowerCase().trim()}` : null);
      if (key && !uniqueEmployeesMap.has(key)) {
        uniqueEmployeesMap.set(key, emp);
      } else if (!key) {
        uniqueEmployeesMap.set(`idx:${uniqueEmployeesMap.size}`, emp);
      }
    }
    const deduplicatedEmployees = Array.from(uniqueEmployeesMap.values());

    res.json({ success: true, employees: deduplicatedEmployees });
  } catch (err) {
    console.error("Employees Error:", err);
    res.status(500).json({ success: false, error: err.message });
  }
});

// ===============================
// UPDATE EMPLOYEE STATUS
// ===============================
app.post("/api/employees/status", async (req, res) => {
  const user_id = safeString(req.body?.user_id);
  const status = safeString(req.body?.status);
  const changer_role = safeString(req.body?.changer_role);

  if (!user_id || !status) {
    return res.status(400).json({ success: false, error: "Missing required fields: user_id or status" });
  }

  // Security check: Only authorized roles can modify employee status
  const normalizedRole = changer_role.toLowerCase().replace(/\s+/g, "_");
  const allowedRoles = ["hr_admin", "hr", "admin", "managing_director", "md", "operation_manager", "finance_manager"];
  if (changer_role && !allowedRoles.includes(normalizedRole)) {
    return res.status(403).json({ success: false, error: "Unauthorized: Only HR Admins, Managing Directors, or Operation Managers can change employee status." });
  }

  try {
    const [beforeStatusRows] = await pool.query(
      "SELECT full_name, status FROM profiles WHERE user_id = ? LIMIT 1",
      [user_id]
    ).catch(() => [[]]);
    const previousStatus = beforeStatusRows?.[0]?.status || 'Unknown';

    await pool.query(
      "UPDATE profiles SET status = ?, updated_at = CURRENT_TIMESTAMP WHERE user_id = ?",
      [status, user_id]
    );

    if (status === "Inactive") {
      const [empRoleRows] = await pool.query(
        "SELECT id, name FROM roles WHERE LOWER(TRIM(name)) = 'employee' LIMIT 1"
      );
      const validEmpRole = empRoleRows && empRoleRows.length > 0 ? empRoleRows[0].name : "Employee";
      const validEmpRoleId = empRoleRows && empRoleRows.length > 0 ? empRoleRows[0].id : null;

      await pool.query(
        "UPDATE user_role SET role = ?, role_id = COALESCE(?, role_id) WHERE user_id = ? AND LOWER(REPLACE(role, ' ', '_')) IN ('branch_leader', 'head_of_department')",
        [validEmpRole, validEmpRoleId, user_id]
      );
      await pool.query(
        "UPDATE profiles SET role = ?, role_id = COALESCE(?, role_id) WHERE user_id = ? AND LOWER(REPLACE(role, ' ', '_')) IN ('branch_leader', 'head_of_department')",
        [validEmpRole, validEmpRoleId, user_id]
      );
    }

    // Sync status with company_user_roles
    try {
      if (status === "Inactive" || status === "Deleted") {
        await pool.query("UPDATE company_user_roles SET status = 'inactive', updated_at = CURRENT_TIMESTAMP WHERE user_id = ?", [user_id]);
      } else if (status === "Active") {
        const [reactivated] = await pool.query(
          "UPDATE company_user_roles SET status = 'active', updated_at = CURRENT_TIMESTAMP WHERE user_id = ? AND is_default = TRUE RETURNING id",
          [user_id]
        );
        if (!reactivated || reactivated.length === 0) {
          const [latestReactivated] = await pool.query(
            `UPDATE company_user_roles
             SET status = 'active', is_default = TRUE, updated_at = CURRENT_TIMESTAMP
             WHERE id = (
               SELECT id FROM company_user_roles
               WHERE user_id = ?
               ORDER BY updated_at DESC NULLS LAST, id DESC
               LIMIT 1
             )
             RETURNING id`,
            [user_id]
          );
          if (!latestReactivated || latestReactivated.length === 0) {
            const [profRows] = await pool.query(
              `SELECT p.branch, p.department, p.role_id,
                      COALESCE(
                        (SELECT b.company_id FROM branches b WHERE UPPER(TRIM(b.code)) = UPPER(TRIM(p.branch)) AND b.company_id IS NOT NULL LIMIT 1),
                        CASE WHEN UPPER(TRIM(COALESCE(p.branch, ''))) = 'RAYRENT' THEN 2 ELSE 1 END
                      ) AS resolved_company_id
               FROM profiles p WHERE p.user_id = ? LIMIT 1`,
              [user_id]
            );
            if (profRows && profRows.length > 0) {
              const pr = profRows[0];
              await pool.query(
                `INSERT INTO company_user_roles (user_id, company_id, role_id, branch_id, department_id, is_default, status, updated_at)
                 VALUES (?, ?, ?, ?, ?, TRUE, 'active', CURRENT_TIMESTAMP)`,
                [user_id, pr.resolved_company_id, pr.role_id || null, pr.branch || null, pr.department || null]
              );
            }
          }
        }
      }
    } catch (curStatusErr) {
      console.warn("company_user_roles status sync warning:", curStatusErr.message);
    }
    
    // Log the activity
    const [empRows] = await pool.query("SELECT full_name FROM profiles WHERE user_id = ?", [user_id]);
    const targetName = empRows.length > 0 ? empRows[0].full_name : user_id;
    await pool.query(
      `INSERT INTO activity_logs (user_id, actor, action, target, context, type) VALUES ($1, $2, $3, $4, $5, $6)`,
      [user_id, 'HR', status === 'Inactive' ? 'inactivated staff' : 'changed staff status', targetName, `Status changed to ${status}`, 'system']
    );

    const statusCompId = await resolveCompanyIdForUser(pgPool, user_id, req.companyId);
    const isDeleteAction = String(status).toLowerCase() === 'deleted';
    await recordSystemAudit(req, {
      category: isDeleteAction ? 'PERSONNEL_DELETE' : 'PERSONNEL_STATUS_CHANGE',
      description: isDeleteAction
        ? `Deleted staff ${targetName} (${user_id}) (previous status: ${previousStatus})`
        : `Changed staff status for ${targetName} (${user_id}) from ${previousStatus} to ${status}`,
      oldValues: { status: previousStatus },
      newValues: { user_id, full_name: targetName, status },
      companyId: statusCompId,
    });

    res.json({ success: true, message: `Employee status updated to ${status} successfully.` });
    broadcastPresenceUpdate({ type: 'employee-status-change', userId: user_id, status });
  } catch (err) {
    console.error("Update Employee Status Error:", err);
    res.status(500).json({ success: false, error: err.message });
  }
});

// Update Employee Role (Custom or System Role)
app.patch("/api/employees/:userId/role", async (req, res) => {
  const userId = safeString(req.params.userId);
  const roleName = safeString(req.body?.role_name || req.body?.role);
  const roleId = safeString(req.body?.role_id);
  const operatorName = safeString(req.body?.operatorName || 'HR Admin');

  if (!userId || (!roleName && !roleId)) {
    return res.status(400).json({ success: false, error: "User ID and Role are required" });
  }

  try {
    let roleRow = null;
    if (roleId) {
      const [rows] = await pool.query("SELECT id, name, is_system_role FROM roles WHERE id = ?", [roleId]);
      if (rows && rows.length > 0) roleRow = rows[0];
    }
    if (!roleRow && roleName) {
      const [rows] = await pool.query(
        `SELECT id, name, is_system_role FROM roles 
         WHERE LOWER(TRIM(name)) = LOWER(TRIM(?))
            OR LOWER(REPLACE(name, ' ', '_')) = LOWER(TRIM(?))
         LIMIT 1`,
        [roleName, roleName]
      );
      if (rows && rows.length > 0) roleRow = rows[0];
    }

    if (!roleRow) {
      return res.status(404).json({ success: false, error: "Specified role not found" });
    }

    const canonicalRoleName = roleRow.name;
    const [prevRoleRows] = await pool.query("SELECT role FROM profiles WHERE user_id = ? LIMIT 1", [userId]).catch(() => [[]]);
    const previousRole = prevRoleRows?.[0]?.role || null;

    await pool.query(
      `UPDATE profiles SET role_id = ?, role = ?, updated_at = CURRENT_TIMESTAMP WHERE user_id = ?`,
      [roleRow.id, canonicalRoleName, userId]
    );

    const [urRows] = await pool.query("SELECT id FROM user_role WHERE user_id = ?", [userId]);
    if (urRows && urRows.length > 0) {
      await pool.query(
        `UPDATE user_role SET role_id = ?, role = ? WHERE user_id = ?`,
        [roleRow.id, canonicalRoleName, userId]
      );
    } else {
      await pool.query(
        "INSERT INTO user_role (user_id, role, role_id) VALUES (?, ?, ?)",
        [userId, canonicalRoleName, roleRow.id]
      );
    }

    // Sync with company_user_roles so old role is deactivated and new role is active
    try {
      await pool.query(
        "UPDATE company_user_roles SET is_default = FALSE, status = 'inactive', updated_at = CURRENT_TIMESTAMP WHERE user_id = ? AND role_id != ?",
        [userId, roleRow.id]
      );
      await pool.query(
        `INSERT INTO company_user_roles (user_id, company_id, role_id, branch_id, department_id, is_default, status, updated_at)
         SELECT ?, 1, ?, p.branch, p.department, TRUE, 'active', CURRENT_TIMESTAMP
         FROM profiles p WHERE p.user_id = ?
         ON CONFLICT (user_id, company_id, role_id) DO UPDATE SET
           is_default = TRUE,
           status = 'active',
           updated_at = CURRENT_TIMESTAMP`,
        [userId, roleRow.id, userId]
      );
    } catch (curErr) {
      console.warn("company_user_roles role sync warning:", curErr.message);
    }

    const [pRows] = await pool.query("SELECT full_name FROM profiles WHERE user_id = ?", [userId]);
    const empName = pRows && pRows.length > 0 ? pRows[0].full_name : userId;

    await pool.query(
      `INSERT INTO activity_logs (user_id, actor, action, target, context, type) VALUES ($1, $2, $3, $4, $5, $6)`,
      [userId, operatorName, 'role change', empName, `Assigned role '${roleRow.name}'`, 'system']
    );

    const roleCompId = await resolveCompanyIdForUser(pgPool, userId, req.companyId);
    await recordSystemAudit(req, {
      category: 'PERSONNEL_ROLE_CHANGE',
      description: `Updated role for ${empName} (${userId}) from ${previousRole || 'Unassigned'} to ${roleRow.name}`,
      oldValues: previousRole ? { role: previousRole } : null,
      newValues: { user_id: userId, full_name: empName, role: roleRow.name, role_id: roleRow.id },
      companyId: roleCompId,
    });

    broadcastPresenceUpdate({
      type: "config-change",
      timestamp: new Date().toISOString(),
      action: `Role updated for ${empName} to ${roleRow.name}`
    });

    res.json({
      success: true,
      message: `Employee role updated to ${roleRow.name} successfully.`,
      role: roleRow
    });
  } catch (err) {
    console.error("Update Employee Role Error:", err);
    res.status(500).json({ success: false, error: err.message });
  }
});

// ===============================
// DEPARTMENT HOD TRANSFER
// ===============================
app.post("/api/departments/hod-transfer", async (req, res) => {
  const departmentName = safeString(req.body?.departmentName);
  const newHodUserId = safeString(req.body?.newHodUserId);
  const changedByUserId = safeString(req.body?.changedByUserId);
  const branch = safeString(req.body?.branch);

  if (!departmentName || !newHodUserId || !changedByUserId) {
    return res.status(400).json({ success: false, error: "Missing required fields" });
  }

  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();

    const [roleRows] = await connection.query(
      "SELECT id, name FROM roles WHERE LOWER(REPLACE(name, ' ', '_')) IN ('employee', 'head_of_department')"
    );
    const empRoleObj = roleRows.find(r => r.name.toLowerCase() === 'employee') || { name: 'Employee', id: null };
    const hodRoleObj = roleRows.find(r => r.name.toLowerCase().replace(/\s+/g, '_') === 'head_of_department') || { name: 'Head of Department', id: null };

    // 1. Find the current HOD for this department and branch
    const [currentHodRows] = await connection.query(
      `SELECT ur.user_id 
       FROM user_role ur 
       JOIN profiles p ON p.user_id = ur.user_id 
       WHERE LOWER(REPLACE(ur.role, ' ', '_')) = 'head_of_department' 
       AND LOWER(p.department) = LOWER(?) 
       AND LOWER(p.branch) = LOWER(?)`,
      [departmentName, branch || 'HQ']
    );

    const previousHodId = currentHodRows.length > 0 ? currentHodRows[0].user_id : null;

    // 2. If there's an existing HOD, demote them to 'Employee'
    if (previousHodId) {
      await connection.query(
        "UPDATE user_role SET role = ?, role_id = COALESCE(?, role_id) WHERE user_id = ?",
        [empRoleObj.name, empRoleObj.id, previousHodId]
      );
      await connection.query(
        "UPDATE profiles SET role = ?, role_id = COALESCE(?, role_id) WHERE user_id = ?",
        [empRoleObj.name, empRoleObj.id, previousHodId]
      );
    }

    // 3. Promote the new user to 'Head of Department'
    await connection.query(
      "UPDATE user_role SET role = ?, role_id = COALESCE(?, role_id), department = ? WHERE user_id = ?",
      [hodRoleObj.name, hodRoleObj.id, departmentName, newHodUserId]
    );
    await connection.query(
      "UPDATE profiles SET role = ?, role_id = COALESCE(?, role_id), department = ? WHERE user_id = ?",
      [hodRoleObj.name, hodRoleObj.id, departmentName, newHodUserId]
    );

    // 4. Log the transfer in hod_history
    await connection.query(
      `INSERT INTO hod_history (department, previous_hod_id, new_hod_id, changed_by_id) 
       VALUES (?, ?, ?, ?)`,
      [departmentName, previousHodId, newHodUserId, changedByUserId]
    );

    await connection.commit();

    const [hodNames] = await pool.query(
      "SELECT user_id, full_name FROM profiles WHERE user_id IN (?, ?)",
      [newHodUserId, previousHodId || '__NONE__']
    ).catch(() => [[]]);
    const newHodName = hodNames?.find((r) => r.user_id === newHodUserId)?.full_name || newHodUserId;
    const prevHodName = previousHodId
      ? (hodNames?.find((r) => r.user_id === previousHodId)?.full_name || previousHodId)
      : 'None';
    const hodCompId = await resolveCompanyIdForUser(pgPool, newHodUserId, req.companyId);
    await recordSystemAudit(req, {
      category: 'PERSONNEL_HOD_TRANSFER',
      description: `Transferred Head of Department for ${departmentName} (${branch || 'HQ'}) from ${prevHodName} to ${newHodName} (${newHodUserId})`,
      oldValues: previousHodId ? { hod_user_id: previousHodId, hod_name: prevHodName } : null,
      newValues: { department: departmentName, branch: branch || 'HQ', hod_user_id: newHodUserId, hod_name: newHodName },
      companyId: hodCompId,
    });

    res.json({ success: true, message: "HOD transferred successfully" });
  } catch (err) {
    await connection.rollback();
    console.error("HOD Transfer Error:", err);
    res.status(500).json({ success: false, error: err.message });
  } finally {
    connection.release();
  }
});

// ===============================
// LOGIN
// ===============================
const jwt = require("jsonwebtoken");
const bcrypt = require("bcryptjs");

app.post("/api/login", async (req, res) => {
  const email = safeString(req.body?.email);
  const password = isString(req.body?.password) ? req.body.password : "";
  if (!email || !password) {
    return res.status(400).json({ success: false, error: "Email and password are required", message: "Email and password are required" });
  }

  try {
    const [rows] = await pool.query(
      "SELECT * FROM profiles WHERE LOWER(TRIM(email)) = LOWER(TRIM(?))",
      [email]
    );

    if (rows.length === 0) {
      return res.status(401).json({ success: false, error: "User not found", message: "User not found" });
    }

    const user = rows[0];

    // Block login for Inactive users
    if (user.status && user.status.trim().toLowerCase() === 'inactive') {
      return res.status(403).json({ 
        success: false, 
        error: "Your account has been deactivated. Please contact HR.", 
        message: "Your account has been deactivated. Please contact HR." 
      });
    }

    // Block login for Deleted users
    const deletedStatuses = ['deleted', 'deleted staff'];
    if (user.status && deletedStatuses.includes(user.status.trim().toLowerCase())) {
      return res.status(403).json({ 
        success: false, 
        error: "This account has been deleted. Please contact HR if you believe this is a mistake.", 
        message: "This account has been deleted. Please contact HR if you believe this is a mistake." 
      });
    }

    let isMatch = false;
    if (typeof user.password === 'string' && (user.password.startsWith('$2a$') || user.password.startsWith('$2b$') || user.password.startsWith('$2y$'))) {
      isMatch = await bcrypt.compare(password, user.password);
    } else {
      // Fallback for legacy plain-text passwords while new signups are hashed
      isMatch = password === user.password;
    }

    if (!isMatch) {
      return res.status(401).json({ success: false, error: "Wrong password", message: "Wrong password" });
    }

    // get role and role_id from user_role and roles table
    const [roleRows] = await pool.query(
      `SELECT ur.role, ur.role_id, r.name as role_name, r.is_system_role, r.scope_type, r.attendance_exempt AS role_attendance_exempt, r.approval_company_ids 
       FROM user_role ur 
       LEFT JOIN roles r ON r.id = ur.role_id OR LOWER(r.name) = LOWER(ur.role) OR LOWER(REPLACE(r.name, ' ', '_')) = LOWER(ur.role)
       WHERE ur.user_id = ? OR ur.user_id = ?
       LIMIT 1`,
      [user.user_id, user.email]
    );

    let cleanRole = roleRows[0]?.role ? String(roleRows[0].role).trim().toLowerCase() : "employee";
    if (cleanRole === 'hr' || cleanRole === 'hr admin' || cleanRole === 'hr_admin' || cleanRole === 'admin') cleanRole = 'hr_admin';
    if (cleanRole === 'md' || cleanRole === 'managing director' || cleanRole === 'managing_director') cleanRole = 'managing_director';
    if (cleanRole === 'branch leader' || cleanRole === 'branch_leader') cleanRole = 'branch_leader';
    if (cleanRole === 'branch officer' || cleanRole === 'branch_officer') cleanRole = 'branch_officer';
    if (cleanRole === 'finance manager' || cleanRole === 'finance_manager' || cleanRole === 'operation manager' || cleanRole === 'operations manager' || cleanRole === 'operation_manager') cleanRole = 'operation_manager';
    if (cleanRole === 'head of department' || cleanRole === 'hod' || cleanRole === 'head_of_department') cleanRole = 'head_of_department';

    const role = cleanRole;
    const roleId = roleRows[0]?.role_id || user.role_id || null;
    const roleName = roleRows[0]?.role_name || (role === 'hr_admin' ? 'HR Admin' : role === 'managing_director' ? 'Managing Director' : role === 'operation_manager' ? 'Operation Manager' : role === 'head_of_department' ? 'Head of Department' : role === 'branch_leader' ? 'Branch Leader' : 'Employee');
    const isSystemRole = roleRows[0]?.is_system_role ?? true;
    
    // Resolve scope_type reliably for login response
    let roleScopeType = roleRows[0]?.scope_type || null;
    const [curLoginRows] = await pool.query(
      "SELECT cur.company_id, cur.role_id, r.scope_type, r.attendance_exempt AS role_attendance_exempt, r.approval_company_ids FROM company_user_roles cur LEFT JOIN roles r ON cur.role_id = r.id WHERE cur.user_id = ? AND cur.status = 'active' ORDER BY cur.is_default DESC LIMIT 1",
      [user.user_id]
    );
    if (!roleScopeType && curLoginRows[0]?.scope_type) {
      roleScopeType = curLoginRows[0].scope_type;
    }
    if (!roleScopeType && user.role_id) {
      const [pRoleRows] = await pool.query("SELECT scope_type, name FROM roles WHERE id = ? LIMIT 1", [user.role_id]);
      if (pRoleRows[0]?.scope_type) roleScopeType = pRoleRows[0].scope_type;
    }
    if (!roleScopeType || roleScopeType === 'Current Company Only' || cleanRole === 'employee') {
      if (cleanRole === 'employee') roleScopeType = 'Own Data Only';
      else if (cleanRole === 'hr_admin' || cleanRole === 'managing_director') roleScopeType = 'Parent Group Data';
      else if (cleanRole === 'branch_leader' || cleanRole === 'branch_officer') roleScopeType = 'Branch Data Only';
      else if (cleanRole === 'operation_manager' || cleanRole === 'head_of_department') roleScopeType = 'Company Staff Data';
      else roleScopeType = 'Own Data Only';
    } else if (roleScopeType === 'Parent Group Access') {
      roleScopeType = 'Parent Group Data';
    }

    // Fetch user permissions
    const userPerms = await getUserPermissions(user.user_id, role);

    // create token
    if (!jwtSecret) {
      return res.status(500).json({
        success: false,
        error: "Missing JWT_SECRET backend environment variable",
        message: "Missing JWT_SECRET backend environment variable",
      });
    }

    const token = jwt.sign(
      {
        id: user.user_id,
        role: role,
        role_id: roleId,
        permissions: userPerms
      },
      jwtSecret,
      { expiresIn: "1d" }
    );

    // Fetch additional profile fields needed by the frontend
    const [profileRows] = await pool.query(
      "SELECT full_name, email, branch, department, status, role_id, COALESCE(attendance_exempt, FALSE) AS attendance_exempt, created_at FROM profiles WHERE user_id = ? LIMIT 1",
      [user.user_id]
    );
    const profile = profileRows[0] || {};
    const effectiveAttendanceExempt = Boolean(
      profile.attendance_exempt ||
      curLoginRows[0]?.role_attendance_exempt ||
      roleRows[0]?.role_attendance_exempt
    );
    const approvalCompanyIds = normalizeApprovalCompanyIds(
      curLoginRows[0]?.approval_company_ids || roleRows[0]?.approval_company_ids
    );

    const [curRows] = await pool.query(
      "SELECT company_id FROM company_user_roles WHERE user_id = ? AND status = 'active' ORDER BY is_default DESC LIMIT 1",
      [user.user_id]
    );
    const defaultCompanyId = curRows[0]?.company_id || null;

    res.json({
      success: true,
      token,
      user: {
        user_id: user.user_id,
        id: user.user_id,
        full_name: profile.full_name || user.full_name,
        name: profile.full_name || user.full_name,
        email: profile.email || user.email,
        branch: profile.branch,
        department: profile.department,
        status: profile.status,
        company_id: defaultCompanyId,
        role: role,
        role_id: roleId,
        role_name: roleName,
        is_system_role: isSystemRole,
        scope_type: roleScopeType,
        attendance_exempt: effectiveAttendanceExempt,
        approval_company_ids: approvalCompanyIds,
        permissions: userPerms,
        created_at: profile.created_at
      }
    });

  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// ===============================
// USER DETAILS
// ===============================
app.get("/api/user-details/:identifier", async (req, res) => {
  const identifier = safeString(req.params.identifier);

  try {
    const [rows] = await pool.query(
      `
      SELECT
        p.user_id,
        p.full_name,
        p.email,
        p.status,
        p.branch,
        p.department,
        p.created_at,
        p.updated_at,
        ${getEffectiveAnnualEntitlementSql("p")} AS annual_leave_entitlement,
        ${getEffectiveMedicalEntitlementSql("p")} AS medical_leave_entitlement,
        b.operating_zone,
        COALESCE(adj.total_adjustment, 0)::float AS total_adjustment,
        COALESCE(adj.medical_adj, 0)::float AS medical_adj,
        COALESCE(adj.replacement_adj, 0)::float AS replacement_adj,
        COALESCE(ur.role, p.role, 'employee') AS role,
        COALESCE(p.role_id, ur.role_id, r.id) AS role_id,
        COALESCE(r.name, ur.role, p.role, 'Employee') AS role_name,
        r.copied_from_role_name AS copied_from_role_name,
        COALESCE(r.is_system_role, TRUE) AS is_system_role,
        r.scope_type AS scope_type,
        COALESCE(p.attendance_exempt, FALSE) AS profile_attendance_exempt,
        COALESCE(r.attendance_exempt, FALSE) AS role_attendance_exempt,
        r.approval_company_ids AS role_approval_company_ids
      FROM profiles p
      LEFT JOIN LATERAL (
        SELECT ur.role, ur.role_id, ur.department
        FROM user_role ur
        WHERE ur.user_id = p.user_id
        ORDER BY ur.id DESC
        LIMIT 1
      ) ur ON true
      LEFT JOIN LATERAL (
        SELECT r.id, r.name, r.is_system_role, r.scope_type, r.copied_from_role_name, r.attendance_exempt, r.approval_company_ids
        FROM roles r
        WHERE r.id = p.role_id
           OR (p.role_id IS NULL AND r.id = ur.role_id)
           OR (p.role_id IS NULL AND ur.role_id IS NULL AND LOWER(TRIM(r.name)) = LOWER(TRIM(REPLACE(ur.role, '_', ' '))))
        ORDER BY 
          CASE 
            WHEN r.id = p.role_id THEN 1
            WHEN r.id = ur.role_id THEN 2
            ELSE 3
          END ASC
        LIMIT 1
      ) r ON true
      LEFT JOIN LATERAL (
        SELECT b1.*
        FROM branches b1
        WHERE b1.code = p.branch
        ORDER BY CASE WHEN b1.company_id = 1 THEN 0 ELSE 1 END, b1.id ASC
        LIMIT 1
      ) b ON TRUE
      LEFT JOIN (
          SELECT employee_id, 
                 SUM(CASE WHEN UPPER(leave_type) IN ('ANNUAL LEAVE', 'ANNUAL & EMERGENCY LEAVE', 'ANNUAL/EMERGENCY LEAVE', 'CUTI TAHUNAN') THEN adjustment_days ELSE 0 END) AS total_adjustment,
                 SUM(CASE WHEN UPPER(leave_type) IN ('SICK LEAVE', 'SICK LEAVE (MC)', 'MEDICAL LEAVE', 'CUTI SAKIT') THEN adjustment_days ELSE 0 END) AS medical_adj,
                 SUM(CASE WHEN UPPER(leave_type) IN ('REPLACEMENT LEAVE', 'CUTI GANTI') THEN adjustment_days ELSE 0 END) AS replacement_adj
          FROM leave_balance_adjustments
          WHERE COALESCE(year, EXTRACT(YEAR FROM COALESCE(created_at, CURRENT_TIMESTAMP))::int) = EXTRACT(YEAR FROM CURRENT_DATE)::int
          GROUP BY employee_id
        ) adj ON adj.employee_id = p.user_id
      WHERE p.user_id = ? OR p.email = ?
      LIMIT 1
      `,
      [identifier, identifier]
    );

    if (rows.length === 0) {
      return res.status(404).json({ success: false, error: "User not found" });
    }

    const user = rows[0];
    const userPermsDetail = await getUserPermissionsWithLevels(user.user_id, user.role);

    const rawCompanyId = req.query.company_id || req.query.companyId || req.companyId;
    let companyId = rawCompanyId ? parseInt(rawCompanyId, 10) : null;

    const normUserRole = safeLower(user.role).replace(/\s+/g, "_");
    const [uCompRows] = Number.isFinite(companyId)
      ? await pool.query(
          "SELECT cur.company_id, cur.role_id, r.name AS role_name, r.is_system_role, r.scope_type, r.copied_from_role_name, r.attendance_exempt AS role_attendance_exempt, r.approval_company_ids FROM company_user_roles cur LEFT JOIN roles r ON cur.role_id = r.id WHERE cur.user_id = ? AND cur.status = 'active' ORDER BY (CASE WHEN cur.company_id = ? THEN 0 ELSE 1 END), cur.is_default DESC, cur.company_id DESC LIMIT 1",
          [user.user_id, companyId]
        )
      : await pool.query(
          "SELECT cur.company_id, cur.role_id, r.name AS role_name, r.is_system_role, r.scope_type, r.copied_from_role_name, r.attendance_exempt AS role_attendance_exempt, r.approval_company_ids FROM company_user_roles cur LEFT JOIN roles r ON cur.role_id = r.id WHERE cur.user_id = ? AND cur.status = 'active' ORDER BY cur.company_id DESC, cur.is_default DESC LIMIT 1",
          [user.user_id]
        );
    const assignedCompanyId = uCompRows[0]?.company_id || (user.branch === 'RAYRENT' ? 2 : 1);
    const finalAttendanceExempt = Boolean(
      user.profile_attendance_exempt ||
      uCompRows[0]?.role_attendance_exempt ||
      user.role_attendance_exempt
    );
    const finalApprovalCompanyIds = normalizeApprovalCompanyIds(
      uCompRows[0]?.approval_company_ids || user.role_approval_company_ids
    );
    const finalRoleId = uCompRows[0]?.role_id || user.role_id;
    const finalRoleName = uCompRows[0]?.role_name || user.role_name;
    const finalCopiedFromRoleName = uCompRows[0]?.copied_from_role_name || user.copied_from_role_name || null;
    const finalIsSystemRole = uCompRows[0]?.is_system_role !== undefined ? uCompRows[0].is_system_role : user.is_system_role;
    const rawUserScope = uCompRows[0]?.scope_type || user.scope_type || "";
    const resolvedScopeType = (!rawUserScope || rawUserScope === 'Current Company Only')
      ? (
          normUserRole === 'employee' ? 'Own Data Only' :
          normUserRole === 'hr_admin' || normUserRole === 'managing_director' ? 'Parent Group Data' :
          normUserRole === 'branch_leader' || normUserRole === 'branch_officer' || normUserRole.includes('supervisor') || normUserRole.includes('leader') ? 'Branch Data Only' :
          normUserRole === 'operation_manager' || normUserRole === 'head_of_department' || normUserRole.includes('assure') ? 'Company Staff Data' :
          'Own Data Only'
        )
      : (rawUserScope === 'Parent Group Access' ? 'Parent Group Data' : rawUserScope);

    if (normUserRole === 'assure_leader' || normUserRole.includes('assure')) {
      if (assignedCompanyId) {
        companyId = assignedCompanyId;
      }
    }
    let belongsToCompany = true;
    if (companyId && companyId !== 1) {
      const [compCheck] = await pool.query(
        `SELECT 1 FROM company_user_roles WHERE user_id = ? AND company_id = ? AND status = 'active' LIMIT 1`,
        [user.user_id, companyId]
      );
      belongsToCompany = compCheck.length > 0;
    }

    res.json({
      success: true,
      profile: {
        user_id: user.user_id,
        full_name: user.full_name,
        email: user.email,
        status: user.status,
        branch: user.branch,
        department: user.department, 
        created_at: user.created_at, 
        updated_at: user.updated_at,
        annual_leave_entitlement: belongsToCompany ? (user.annual_leave_entitlement ?? 14) : 0,
        operating_zone: user.operating_zone || 'ZONE_B',
        total_adjustment: belongsToCompany ? user.total_adjustment : 0,
        medical_adj: belongsToCompany ? user.medical_adj : 0,
        replacement_adj: belongsToCompany ? user.replacement_adj : 0,
        medical_leave_entitlement: belongsToCompany ? (user.medical_leave_entitlement ?? 14) : 0,
        belongs_to_company: belongsToCompany,
        company_id: assignedCompanyId,
        role_id: finalRoleId,
        role_name: finalRoleName,
        copied_from_role_name: finalCopiedFromRoleName,
        is_system_role: finalIsSystemRole,
        scope_type: resolvedScopeType,
        attendance_exempt: finalAttendanceExempt,
        approval_company_ids: finalApprovalCompanyIds
      },
      company_id: assignedCompanyId,
      role: user.role,
      role_id: finalRoleId,
      role_name: finalRoleName,
      copied_from_role_name: finalCopiedFromRoleName,
      is_system_role: finalIsSystemRole,
      scope_type: resolvedScopeType,
      attendance_exempt: finalAttendanceExempt,
      approval_company_ids: finalApprovalCompanyIds,
      permissions: userPermsDetail.keys,
      permission_levels: userPermsDetail.levels
    });
  } catch (err) {
    console.error("User Details Error:", err);
    res.status(500).json({ success: false, error: err.message });
  }
});

// ===============================
// ATTENDANCE STATUS
// ===============================
app.get("/api/attendance-status", async (req, res) => {
  const empId = safeString(req.query.empId);
  if (!empId) {
    return res.status(400).json({ success: false, error: "Missing empId" });
  }
  try {
    const compFilter = getCompanyUserSqlFilter(req, "p.user_id");
    const [empProfile] = await pool.query(
      `SELECT p.branch, p.department,
              (COALESCE(p.attendance_exempt, FALSE) OR EXISTS (
                SELECT 1 FROM roles r_ex
                WHERE COALESCE(r_ex.attendance_exempt, FALSE) = TRUE
                  AND (
                    r_ex.id = p.role_id
                    OR r_ex.id IN (
                      SELECT cur_ex.role_id FROM company_user_roles cur_ex
                      WHERE cur_ex.user_id = p.user_id AND cur_ex.status = 'active' AND cur_ex.role_id IS NOT NULL
                    )
                    OR LOWER(TRIM(r_ex.name)) = LOWER(TRIM(COALESCE(p.role, '')))
                  )
              )) AS effective_attendance_exempt
       FROM profiles p
       WHERE p.user_id = ? ${compFilter}`,
      [empId]
    );
    if (empProfile.length > 0 && empProfile[0].effective_attendance_exempt) {
      return res.json({
        success: true,
        active: false,
        record: null,
        isOnLeave: false,
        isOutstation: false,
        attendanceExempt: true,
        attendanceStatus: {
          type: "ATTENDANCE_EXEMPT",
          name: "Attendance Exempt (No Clock-In Required)",
          attendanceRequired: false,
          clockInAllowed: false
        }
      });
    }
    if (empProfile.length === 0) {
      return res.json({
        success: true,
        active: false,
        record: null,
        isOnLeave: false,
        isOutstation: false,
        attendanceStatus: {
          type: "NORMAL",
          name: null,
          attendanceRequired: true,
          clockInAllowed: true
        }
      });
    }

    const todayStr = getMalaysiaTodayDateStr();
    const [leaveRows] = await pool.query(
      `SELECT leave_id, leave_type, start_date, end_date, days, status,
              COALESCE(leave_session, 'FULL') AS leave_session,
              COALESCE(start_session, 'FULL') AS start_session,
              COALESCE(end_session, 'FULL') AS end_session
         FROM leave_requests
        WHERE user_id = ?
          AND status = 'Approved'
          AND ?::date BETWEEN start_date::date AND end_date::date
        ORDER BY leave_id DESC`,
      [empId, todayStr]
    );

    let effectiveLeaveSession = null;
    let activeHalfDayLeaveRow = null;
    for (const lr of leaveRows || []) {
      if (!isDigestLeaveActiveOnDate(lr, todayStr)) continue;
      const daySess = resolveLeaveDaySession(lr, todayStr);
      if (!effectiveLeaveSession) {
        effectiveLeaveSession = daySess;
        if (daySess === "HALF_PM" || daySess === "HALF_AM") {
          activeHalfDayLeaveRow = lr;
        }
      } else if (effectiveLeaveSession !== daySess) {
        effectiveLeaveSession = "FULL";
        activeHalfDayLeaveRow = null;
      }
    }

    const isFullDayLeave = effectiveLeaveSession === "FULL";
    const isHalfDayLeave =
      effectiveLeaveSession === "HALF_PM" || effectiveLeaveSession === "HALF_AM";
    const isOnLeave = isFullDayLeave;

    const [outstationRows] = await pool.query(`
        SELECT * FROM outstation_assignments 
        WHERE user_id = ? AND status != 'Cancelled' AND (CURRENT_TIMESTAMP AT TIME ZONE 'Asia/Kuala_Lumpur')::date BETWEEN (start_date AT TIME ZONE 'Asia/Kuala_Lumpur')::date AND (end_date AT TIME ZONE 'Asia/Kuala_Lumpur')::date
      `, [empId]);
      
    const isOutstation = outstationRows.length > 0;

    const [rows] = await pool.query(`
      SELECT * FROM attendances
      WHERE user_id = ?
      AND (clock_in AT TIME ZONE 'Asia/Kuala_Lumpur')::date = (CURRENT_TIMESTAMP AT TIME ZONE 'Asia/Kuala_Lumpur')::date
      AND clock_out IS NULL
      AND COALESCE(verification_status, 'Approved') NOT IN ('Rejected', 'Expired')
      ORDER BY clock_in DESC
      LIMIT 1
      `, [empId]);

    let attendanceStatus = {
      type: "NORMAL",
      name: null,
      attendanceRequired: true,
      clockInAllowed: true
    };

    if (empProfile.length > 0) {
      const p = empProfile[0];
      const [companyLeaveTodayRows] = await pool.query(
        `SELECT * FROM company_leave_calendar WHERE status = 'Active' AND (CURRENT_TIMESTAMP AT TIME ZONE 'Asia/Kuala_Lumpur')::date BETWEEN (start_date AT TIME ZONE 'Asia/Kuala_Lumpur')::date AND (end_date AT TIME ZONE 'Asia/Kuala_Lumpur')::date`
      );

      const matchingLeave = companyLeaveTodayRows.find(cl => {
        if (cl.applies_to === 'all') return true;
        if (cl.applies_to === 'branch' && cl.branch_id) {
          return safeArraySplit(cl.branch_id).includes(p.branch);
        }
        if (cl.applies_to === 'department' && cl.department_id) {
          const depts = safeArraySplit(cl.department_id);
          const normEmpDept = safeLower(p.department).replace(/\bdepartment\b/g, '').trim();
          return depts.some(d => {
            const normClDept = d.toLowerCase().replace(/\bdepartment\b/g, '').trim();
            return normEmpDept === normClDept || p.department === d;
          });
        }
        return false;
      });

      if (matchingLeave) {
        attendanceStatus = {
          type: "COMPANY_LEAVE",
          name: matchingLeave.leave_name,
          attendanceRequired: false,
          clockInAllowed: false
        };
      } else if (isFullDayLeave) {
        attendanceStatus = {
          type: "APPROVED_LEAVE",
          name: "Approved Full Day Leave",
          session: "FULL",
          attendanceRequired: false,
          clockInAllowed: true
        };
      } else if (isHalfDayLeave && activeHalfDayLeaveRow) {
        await ensureHalfDayAttendanceTrackingTable();
        const [trackRows] = await pool
          .query(
            `SELECT tracking_status, clock_in_at, clock_out_at, rest_cutoff_time
               FROM half_day_attendance_tracking
              WHERE leave_id = ? AND leave_date = ?::date
              LIMIT 1`,
            [activeHalfDayLeaveRow.leave_id, todayStr]
          )
          .catch(() => [[]]);
        const trackRow = trackRows?.[0] || null;
        const isPm = effectiveLeaveSession === "HALF_PM";

        attendanceStatus = {
          type: isPm ? "HALF_DAY_PM" : "HALF_DAY_AM",
          name: isPm ? "Half Day • Afternoon (PM)" : "Half Day • Morning (AM)",
          session: effectiveLeaveSession,
          leaveId: activeHalfDayLeaveRow.leave_id,
          leaveType: activeHalfDayLeaveRow.leave_type,
          trackingStatus:
            trackRow?.tracking_status ||
            (rows.length > 0 ? "Working Session In Progress" : "Pending Attendance"),
          clockInAt: trackRow?.clock_in_at || rows[0]?.clock_in || null,
          clockOutAt: trackRow?.clock_out_at || null,
          restCutoffTime: trackRow?.rest_cutoff_time || "14:00",
          workingSessionLabel: isPm
            ? "Morning: Working Session (Clock In & Clock Out Required Before Rest)"
            : "Afternoon: Working Session (Clock In & Clock Out Required After Rest)",
          leaveSessionLabel: isPm
            ? "Afternoon: On Leave (Approved Half Day PM)"
            : "Morning: On Leave (Approved Half Day AM)",
          attendanceRequired: true,
          clockInAllowed: true
        };
      }
    }

    res.json({
      success: true,
      active: rows.length > 0,
      record: rows[0] || null,
      isOnLeave: isOnLeave,
      isHalfDayLeave: isHalfDayLeave,
      isOutstation: isOutstation,
      attendanceStatus: attendanceStatus
    });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// ===============================
// AGGREGATED EMPLOYEE LOCATIONS
// Returns the latest clock-in location for each employee for today
// Fields: user_id, full_name, branch, last_updated, latitude, longitude, accuracy
// Optional query: branch
// ===============================
app.get("/api/employee-locations", async (req, res) => {
  try {
    const branch = safeString(req.query?.branch);
    const department = safeString(req.query?.department);
    const role = safeString(req.query?.role);
    const companyId = req.companyId || req.query.company_id || req.query.companyId;
    const rows = await getEmployeeLocations(branch, department, role, companyId);
    res.json({ success: true, locations: rows });
  } catch (err) {
    console.error("/api/employee-locations error:", err);
    res.status(500).json({ success: false, error: err.message });
  }
});

// Helper: Resolve authenticated user ID (JWT first, safe fallback to session headers/body)
function resolveAuthenticatedUserId(req) {
  const tokenHeader = req.headers?.authorization;
  if (tokenHeader && tokenHeader.startsWith("Bearer ") && jwtSecret) {
    try {
      const rawToken = tokenHeader.split(" ")[1];
      const payload = jwt.verify(rawToken, jwtSecret);
      const tokenUid = safeString(payload?.user_id || payload?.id || payload?.userId);
      if (tokenUid) return tokenUid;
    } catch (_) {
      // Ignore invalid/expired token and fall back cleanly
    }
  }
  return safeString(
    req.user?.user_id ||
    req.user?.id ||
    req.user?.userId ||
    req.headers?.['x-user-id'] ||
    req.body?.user_id ||
    req.body?.userId
  );
}

function broadcastUserActivityUpdate(payload) {
  if (employeeLocationsClients.length === 0) return;
  const serialized = `data: ${JSON.stringify(payload)}\n\n`;
  employeeLocationsClients.forEach((c) => {
    try { (c.res || c).write(serialized); } catch (_) { /* ignore */ }
  });
}

// Track website activity ping (throttled on client; SSE broadcast only on Offline/Idle -> Online transition)
const USER_ACTIVITY_ONLINE_MS = 5 * 60 * 1000;
app.post("/api/user-activity/ping", async (req, res) => {
  try {
    await ensureUserActivityTable();
    const userId = resolveAuthenticatedUserId(req);
    if (!userId) {
      return res.status(400).json({ success: false, error: "Missing user identity" });
    }

    const [prevRows] = await pool.query(
      `SELECT last_active_at, is_signed_out FROM user_activity WHERE user_id = ?`,
      [userId]
    );
    const prev = prevRows && prevRows[0];
    const wasOfflineOrIdle =
      !prev ||
      Boolean(prev.is_signed_out) ||
      !prev.last_active_at ||
      (Date.now() - new Date(prev.last_active_at).getTime()) > USER_ACTIVITY_ONLINE_MS;

    const [rows] = await pool.query(
      `INSERT INTO user_activity (user_id, last_active_at, is_signed_out, updated_at)
       VALUES (?, CURRENT_TIMESTAMP, FALSE, CURRENT_TIMESTAMP)
       ON CONFLICT (user_id) DO UPDATE
       SET last_active_at = CURRENT_TIMESTAMP,
           is_signed_out = FALSE,
           updated_at = CURRENT_TIMESTAMP
       RETURNING user_id, last_active_at, is_signed_out`,
      [userId]
    );
    const updated = rows && rows[0];

    if (wasOfflineOrIdle && updated) {
      broadcastUserActivityUpdate({
        type: "user-activity",
        userId: updated.user_id,
        last_active_at: updated.last_active_at,
        is_signed_out: false,
      });
    }

    res.json({
      success: true,
      user_id: userId,
      last_active_at: updated?.last_active_at || new Date().toISOString(),
      is_signed_out: false,
    });
  } catch (err) {
    console.error("/api/user-activity/ping error:", err.message || err);
    res.status(500).json({ success: false, error: err.message });
  }
});

// Mark user offline on logout while preserving last_active_at
app.post("/api/user-activity/offline", async (req, res) => {
  try {
    await ensureUserActivityTable();
    const userId = resolveAuthenticatedUserId(req);
    if (!userId) {
      return res.status(400).json({ success: false, error: "Missing user identity" });
    }

    const [rows] = await pool.query(
      `UPDATE user_activity
       SET is_signed_out = TRUE,
           updated_at = CURRENT_TIMESTAMP
       WHERE user_id = ?
       RETURNING user_id, last_active_at, is_signed_out`,
      [userId]
    );
    const updated = rows && rows[0];

    broadcastUserActivityUpdate({
      type: "user-activity",
      userId,
      last_active_at: updated?.last_active_at || null,
      is_signed_out: true,
    });

    res.json({
      success: true,
      user_id: userId,
      last_active_at: updated?.last_active_at || null,
      is_signed_out: true,
    });
  } catch (err) {
    console.error("/api/user-activity/offline error:", err.message || err);
    res.status(500).json({ success: false, error: err.message });
  }
});

// Broadcast a live GPS refresh request to online staff (10-second cooldown)
let lastGpsRefreshBroadcastMs = 0;
const GPS_REFRESH_COOLDOWN_MS = 10 * 1000;
app.post("/api/employee-locations/request-refresh", (req, res) => {
  const now = Date.now();
  const elapsed = now - lastGpsRefreshBroadcastMs;
  if (elapsed < GPS_REFRESH_COOLDOWN_MS) {
    const retryAfterSec = Math.ceil((GPS_REFRESH_COOLDOWN_MS - elapsed) / 1000);
    return res.json({
      success: true,
      throttled: true,
      retryAfterSec,
      requestedAt: new Date(lastGpsRefreshBroadcastMs).toISOString(),
    });
  }

  lastGpsRefreshBroadcastMs = now;
  const payload = {
    type: "request-gps-refresh",
    requestedAt: new Date(now).toISOString(),
  };
  const serialized = `data: ${JSON.stringify(payload)}\n\n`;
  sseClients.forEach((client) => {
    try { client.write(serialized); } catch (_) { /* ignore */ }
  });

  res.json({
    success: true,
    throttled: false,
    notifiedClients: sseClients.length,
    requestedAt: payload.requestedAt,
  });
});
app.post('/api/employee-location-update', async (req, res) => {
  try {
    const { latitude, longitude, accuracy, timestamp } = req.body || {};
    const user_id = safeString(req.body?.user_id);
    const uid = user_id || safeString(req.user?.user_id) || null;
    if (!uid || latitude == null || longitude == null) {
      return res.status(400).json({ success: false, error: 'Missing required fields' });
    }

    const [att] = await pool.query(
      `SELECT clock_in, clock_out FROM attendances 
       WHERE user_id = ? AND (clock_in AT TIME ZONE 'Asia/Kuala_Lumpur')::date = (CURRENT_TIMESTAMP AT TIME ZONE 'Asia/Kuala_Lumpur')::date 
       ORDER BY clock_in DESC LIMIT 1`,
      [uid]
    );
    if (!att.length || att[0].clock_out) {
       return res.json({ success: true, message: 'No active shift' });
    }

    // Insert into employee_location_logs (throttled to at most once every ~25-30 minutes per employee)
    try {
      const [lastLogRows] = await pool.query(
        `SELECT recorded_at FROM employee_location_logs 
         WHERE (user_id = ? OR employee_id = ?) 
         ORDER BY recorded_at DESC, id DESC LIMIT 1`,
        [uid, uid]
      );
      const lastLogTime = lastLogRows && lastLogRows[0] && lastLogRows[0].recorded_at 
        ? new Date(lastLogRows[0].recorded_at).getTime() 
        : 0;
      const timeSinceLastLog = Date.now() - lastLogTime;
      // 25 minutes buffer (25 * 60 * 1000) to avoid sub-minute drift
      const THIRTY_MIN_MS = 25 * 60 * 1000;
      if (timeSinceLastLog >= THIRTY_MIN_MS) {
        await pool.query(
          `INSERT INTO employee_location_logs (user_id, employee_id, latitude, longitude, accuracy, recorded_at)
           VALUES (?, ?, ?, ?, ?, ?)`,
          [uid, uid, latitude, longitude, accuracy || null, timestamp || new Date()]
        );
      }
    } catch (e) {
      console.warn('employee_location_logs insert failed', e.message);
    }

    // Optionally update today's latest attendance record's clock_in_* fields if not already populated
    try {
      const [rows] = await pool.query(`SELECT user_id, clock_in, clock_in_latitude FROM attendances WHERE user_id = ? AND (clock_in AT TIME ZONE 'Asia/Kuala_Lumpur')::date = (CURRENT_TIMESTAMP AT TIME ZONE 'Asia/Kuala_Lumpur')::date ORDER BY clock_in DESC LIMIT 1`, [uid]);
      const rec = Array.isArray(rows) && rows[0];
      if (rec && rec.user_id && rec.clock_in && !rec.clock_in_latitude) {
        await pool.query(`UPDATE attendances SET clock_in_latitude = ?, clock_in_longitude = ?, clock_in_accuracy = ? WHERE user_id = ? AND clock_in = ?`, [latitude, longitude, accuracy || null, rec.user_id, rec.clock_in]);
      }
    } catch (e) {
      console.warn('Failed to update attendances with location', e.message);
    }

    // Compute active outstation assignment and distance, then broadcast presence and arrival events
    try {
      // find active assignment for today
      const today = new Date().toISOString().split('T')[0];
      const [assignRows] = await pool.query(`SELECT * FROM outstation_assignments WHERE user_id = ? AND status = 'Active' AND ? BETWEEN start_date AND COALESCE(end_date, ?) LIMIT 1`, [uid, today, '2099-12-31']);
      let arrivalPayload = null;
      if (assignRows && assignRows.length > 0) {
        const assign = assignRows[0];
        let targetLat = assign.latitude || null;
        let targetLng = assign.longitude || null;
        let radius = assign.radius || assign.allowed_radius || 100;
        if ((!targetLat || !targetLng) && assign.branch) {
          const [brows] = await pool.query('SELECT latitude, longitude FROM branches WHERE code = ? OR name = ? LIMIT 1', [assign.branch, assign.branch]);
          if (brows && brows.length > 0) {
            targetLat = brows[0].latitude;
            targetLng = brows[0].longitude;
          }
        }
        if (targetLat && targetLng) {
          const toRad = (v) => v * Math.PI / 180;
          const R = 6371e3;
          const dLat = toRad(targetLat - latitude);
          const dLon = toRad(targetLng - longitude);
          const a = Math.sin(dLat/2) * Math.sin(dLat/2) + Math.cos(toRad(latitude)) * Math.cos(toRad(targetLat)) * Math.sin(dLon/2) * Math.sin(dLon/2);
          const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1-a));
          const dist = R * c;
          const arrived = dist <= (radius || 100);
          arrivalPayload = { type: 'outstation-arrival', userId: uid, arrived: arrived, distance_m: Math.round(dist), radius_m: radius, assignmentId: assign.id };
        }
      }

      if (typeof broadcastPresenceUpdate === 'function') {
        if (arrivalPayload) broadcastPresenceUpdate(arrivalPayload);
        else broadcastPresenceUpdate({ type: 'location-update', userId: uid });
      }
    } catch (e) {
      console.warn('Failed to compute/broadcast arrival status', e.message || e);
      try { if (typeof broadcastPresenceUpdate === 'function') broadcastPresenceUpdate({ type: 'location-update', userId: uid }); } catch (e) {}
    }

    return res.json({ success: true });
  } catch (err) {
    console.error('/api/employee-location-update error', err);
    res.status(500).json({ success: false, error: err.message });
  }
});

// Location history for an employee
app.get('/api/employee-location-history', async (req, res) => {
try {
  const userId = safeString(req.query.userId) || safeString(req.query.user_id);
  const page = Math.max(1, parseInt(safeString(req.query.page) || '1', 10));
  const limit = Math.min(200, Math.max(1, parseInt(safeString(req.query.limit) || '50', 10)));
  const offset = (page - 1) * limit;

  if (!userId) return res.status(400).json({ success: false, error: 'Missing userId' });

  // 1. Employee profile & branch
  const [profRows] = await pool.query(`SELECT branch FROM profiles WHERE user_id = ?`, [String(userId)]);
  const permBranch = profRows[0]?.branch || 'HQ';

  // 2. Temporary work assignments
  const [tempAssignments] = await pool.query(`
    SELECT location, start_date, COALESCE(end_date, '2099-12-31') as end_date
    FROM employee_work_assignment
    WHERE user_id = ?
  `, [String(userId)]);

  // 3. Branches table for coordinates
  const [branchesRows] = await pool.query(`SELECT code, name, latitude, longitude, radius FROM branches`);
  const branchMap = new Map();
  (branchesRows || []).forEach(b => {
    if (b.code) branchMap.set(b.code, b);
    if (b.name) branchMap.set(b.name, b);
  });

  // 4. Outstation assignments
  const [outstationRows] = await pool.query(`
    SELECT start_date, end_date FROM outstation_assignments
    WHERE user_id = ? AND status IN ('Approved', 'Active')
  `, [String(userId)]);
  const outstationDatesSet = new Set();
  (outstationRows || []).forEach(o => {
    if (!o.start_date) return;
    const s = new Date(o.start_date);
    const e = o.end_date ? new Date(o.end_date) : new Date(o.start_date);
    for (let d = new Date(s); d <= e; d.setDate(d.getDate() + 1)) {
      outstationDatesSet.add(d.toISOString().split('T')[0]);
    }
  });

  // 5. Leave requests
  const [leaveRows] = await pool.query(`
    SELECT leave_type, start_date, end_date FROM leave_requests
    WHERE user_id = ? AND status = 'Approved'
  `, [String(userId)]);
  const replacementDatesSet = new Set();
  const leaveDatesMap = new Map();
  (leaveRows || []).forEach(l => {
    if (!l.start_date) return;
    const typeUpper = String(l.leave_type || '').toUpperCase();
    const isRepl = typeUpper.includes('REPLACEMENT') || typeUpper.includes('GANTI');
    const s = new Date(l.start_date);
    const e = l.end_date ? new Date(l.end_date) : new Date(l.start_date);
    for (let d = new Date(s); d <= e; d.setDate(d.getDate() + 1)) {
      const dStr = d.toISOString().split('T')[0];
      if (isRepl) replacementDatesSet.add(dStr);
      else leaveDatesMap.set(dStr, l.leave_type);
    }
  });

  // 6. Replacement leave validations
  const [rlRows] = await pool.query(`
    SELECT replacement_date FROM replacement_leave_requests
    WHERE employee_id = ? AND validation_status IN ('Passed', 'Validated')
  `, [String(userId)]);
  (rlRows || []).forEach(r => {
    if (!r.replacement_date) return;
    replacementDatesSet.add(new Date(r.replacement_date).toISOString().split('T')[0]);
  });

  // Helper: Haversine distance
  const calcDistance = (lat1, lon1, lat2, lon2) => {
    if (lat1 == null || lon1 == null || lat2 == null || lon2 == null) return null;
    const p1 = Number(lat1), p2 = Number(lon1), p3 = Number(lat2), p4 = Number(lon2);
    if (isNaN(p1) || isNaN(p2) || isNaN(p3) || isNaN(p4)) return null;
    const R = 6371000;
    const dLat = ((p3 - p1) * Math.PI) / 180;
    const dLon = ((p4 - p2) * Math.PI) / 180;
    const a = Math.sin(dLat / 2) ** 2 + Math.cos((p1 * Math.PI) / 180) * Math.cos((p3 * Math.PI) / 180) * Math.sin(dLon / 2) ** 2;
    return Math.round(R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a)));
  };

  const resolveLocationDetails = (lat, lng, ts) => {
    const pointDate = new Date(ts);
    let activeBranchCode = permBranch;
    for (const ta of tempAssignments) {
      if (pointDate >= new Date(ta.start_date) && pointDate <= new Date(ta.end_date)) {
        activeBranchCode = ta.location;
        break;
      }
    }
    const bObj = branchMap.get(activeBranchCode);
    const bLat = bObj ? parseFloat(bObj.latitude) : null;
    const bLng = bObj ? parseFloat(bObj.longitude) : null;
    const radius = bObj ? (bObj.radius || 100) : 100;
    const pLat = Number(lat), pLng = Number(lng);
    const isNoGPS = (!pLat && !pLng) || (pLat === 0 && pLng === 0);
    let distance = null;
    if (!isNoGPS && bLat != null && bLng != null) {
      distance = calcDistance(pLat, pLng, bLat, bLng);
    }
    const location_status = isNoGPS ? 'NO GPS' : (distance !== null && distance > radius ? 'OFF-SITE' : 'ON-SITE');
    return { branch: activeBranchCode, distance, location_status };
  };

  const getAttendanceStatus = (ts, isClockIn, isClockOut) => {
    const dateStr = new Date(ts).toISOString().split('T')[0];
    if (isClockOut) return 'Clock Out';
    if (isClockIn) {
      if (replacementDatesSet.has(dateStr)) return 'Replacement Leave';
      if (outstationDatesSet.has(dateStr)) return 'Outstation';
      return 'Clock In';
    }
    if (replacementDatesSet.has(dateStr)) return 'Replacement Leave';
    if (outstationDatesSet.has(dateStr)) return 'Outstation';
    if (leaveDatesMap.has(dateStr)) return leaveDatesMap.get(dateStr) || 'On Leave';
    return null;
  };

  // 7. Count total records for pagination (location logs + clock in + clock out)
  const [[{ total_logs }]] = await pool.query(
    `SELECT COUNT(*) as total_logs FROM employee_location_logs WHERE (user_id = ? OR employee_id = ?)`,
    [String(userId), String(userId)]
  );
  const [[{ total_clock_in }]] = await pool.query(
    `SELECT COUNT(*) as total_clock_in FROM attendances WHERE user_id = ? AND clock_in IS NOT NULL`,
    [String(userId)]
  );
  const [[{ total_clock_out }]] = await pool.query(
    `SELECT COUNT(*) as total_clock_out FROM attendances WHERE user_id = ? AND clock_out IS NOT NULL`,
    [String(userId)]
  );
  
  // We combine all 3 sources. For total, sum them (dedup happens after fetch).
  // Actually we fetch all 3 and merge, so the real total must account for dedup.
  // For simplicity, get total from location_logs only + attendance entries not in logs.
  // The total we show is the count of unique minute-buckets.
  // Easiest: fetch all timestamps (just timestamps), build dedup count, then paginate that.
  
  const monthStr = safeString(req.query.month); // e.g. '2026-09'
  let timeFilterLog = '';
  let timeFilterAtt = '';
  let queryParams = [String(userId), String(userId), String(userId), String(userId)];
  if (monthStr && /^\d{4}-\d{2}$/.test(monthStr)) {
    timeFilterLog = " AND TO_CHAR(recorded_at AT TIME ZONE 'Asia/Kuala_Lumpur', 'YYYY-MM') = ?";
    timeFilterAtt = " AND TO_CHAR(clock_in AT TIME ZONE 'Asia/Kuala_Lumpur', 'YYYY-MM') = ?";
    const timeFilterAttOut = " AND TO_CHAR(clock_out AT TIME ZONE 'Asia/Kuala_Lumpur', 'YYYY-MM') = ?";
    queryParams.push(monthStr, monthStr, monthStr);
    
    var allLogTsData = await pool.query(
      `SELECT recorded_at as ts, 'log' as source FROM employee_location_logs WHERE (user_id = $1 OR employee_id = $2) ${timeFilterLog.replace('?', '$5')}
       UNION ALL
       SELECT clock_in as ts, 'clock_in' as source FROM attendances WHERE user_id = $3 AND clock_in IS NOT NULL ${timeFilterAtt.replace('?', '$6')}
       UNION ALL
       SELECT clock_out as ts, 'clock_out' as source FROM attendances WHERE user_id = $4 AND clock_out IS NOT NULL AND clock_out_latitude IS NOT NULL ${timeFilterAttOut.replace('?', '$7')}
       ORDER BY ts DESC`,
      [String(userId), String(userId), String(userId), String(userId), monthStr, monthStr, monthStr]
    );
  } else {
    var allLogTsData = await pool.query(
      `SELECT recorded_at as ts, 'log' as source FROM employee_location_logs WHERE (user_id = $1 OR employee_id = $2) 
       UNION ALL
       SELECT clock_in as ts, 'clock_in' as source FROM attendances WHERE user_id = $3 AND clock_in IS NOT NULL
       UNION ALL
       SELECT clock_out as ts, 'clock_out' as source FROM attendances WHERE user_id = $4 AND clock_out IS NOT NULL AND clock_out_latitude IS NOT NULL
       ORDER BY ts DESC`,
      [String(userId), String(userId), String(userId), String(userId)]
    );
  }
  const allLogTs = allLogTsData[0];
  
  // Deduplicate by minute
  const seenMinutes = new Map();
  allLogTs.forEach(row => {
    if (!row.ts) return;
    const minKey = Math.floor(new Date(row.ts).getTime() / 60000);
    if (!seenMinutes.has(minKey)) seenMinutes.set(minKey, { ts: row.ts, source: row.source });
  });
  
  const sortedKeys = [...seenMinutes.entries()].sort((a, b) => b[0] - a[0]);
  const totalCount = sortedKeys.length;
  const pageKeys = sortedKeys.slice(offset, offset + limit);
  
  if (pageKeys.length === 0) {
    return res.json({ success: true, history: [], total: totalCount, page, limit, hasMore: false });
  }
  
  // Get min and max timestamps for this page to fetch actual full records
  const pageTs = pageKeys.map(([k]) => k);
  const minMs = Math.min(...pageTs) * 60000;
  const maxMs = Math.max(...pageTs) * 60000 + 59999;
  const minTs = new Date(minMs).toISOString();
  const maxTs = new Date(maxMs).toISOString();
  
  // Fetch location logs for this time window
  const [logsRows] = await pool.query(
    `SELECT latitude, longitude, accuracy, recorded_at as timestamp, 'update' as event_type 
     FROM employee_location_logs 
     WHERE (user_id = ? OR employee_id = ?) AND recorded_at BETWEEN ? AND ?
     ORDER BY recorded_at DESC, id DESC`,
    [String(userId), String(userId), minTs, maxTs]
  );
  
  // Fetch clock ins for this window
  const [clockInRows] = await pool.query(
    `SELECT clock_in_latitude as latitude, clock_in_longitude as longitude, clock_in_accuracy as accuracy, clock_in as timestamp, 'clock_in' as event_type
     FROM attendances WHERE user_id = ? AND clock_in BETWEEN ? AND ?
     ORDER BY clock_in DESC`,
    [String(userId), minTs, maxTs]
  );
  
  // Fetch clock outs for this window
  const [clockOutRows] = await pool.query(
    `SELECT clock_out_latitude as latitude, clock_out_longitude as longitude, NULL as accuracy, clock_out as timestamp, 'clock_out' as event_type
     FROM attendances WHERE user_id = ? AND clock_out IS NOT NULL AND clock_out BETWEEN ? AND ?
     AND clock_out_latitude IS NOT NULL
     ORDER BY clock_out DESC`,
    [String(userId), minTs, maxTs]
  );
  
  // Map all points
  const allPoints = [
    ...(clockOutRows || []).map(r => ({ ...r, isClockOut: true })),
    ...(clockInRows || []).map(r => ({ ...r, isClockIn: true })),
    ...(logsRows || []).map(r => ({ ...r, is_update: true })),
  ];
  
  // Deduplicate by minute, prefer clock in/out
  const pointByMinute = new Map();
  allPoints.forEach(item => {
    if (!item.timestamp) return;
    const minKey = Math.floor(new Date(item.timestamp).getTime() / 60000);
    const existing = pointByMinute.get(minKey);
    const priority = item.isClockOut ? 3 : item.isClockIn ? 2 : 1;
    const existingPriority = !existing ? 0 : (existing.isClockOut ? 3 : existing.isClockIn ? 2 : 1);
    if (!existing || priority > existingPriority) {
      pointByMinute.set(minKey, item);
    }
  });
  
  // Only return points that are in our page keys
  const pageKeySet = new Set(pageKeys.map(([k]) => k));
  const result = [];
  pageKeys.forEach(([minKey]) => {
    const item = pointByMinute.get(minKey);
    if (!item) return;
    const locDetails = resolveLocationDetails(item.latitude, item.longitude, item.timestamp);
    result.push({
      lat: item.latitude,
      lng: item.longitude,
      accuracy: item.accuracy,
      timestamp: item.timestamp,
      ...locDetails,
      attendance_status: getAttendanceStatus(item.timestamp, !!item.isClockIn, !!item.isClockOut),
      is_update: !!item.is_update,
    });
  });
  
  result.sort((a, b) => new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime());
  
  return res.json({
    success: true,
    history: result,
    total: totalCount,
    page,
    limit,
    hasMore: offset + limit < totalCount,
  });
} catch (e) {
  console.error('/api/employee-location-history error', e.message || e);
  res.status(500).json({ success: false, error: e.message || String(e) });
}
});

// Outstation arrival/area check endpoint
app.post('/api/outstation/check-arrival', async (req, res) => {
  try {
    const user_id = safeString(req.body?.user_id);
    const { latitude, longitude } = req.body || {};
    if (!user_id || latitude == null || longitude == null) return res.status(400).json({ success: false, error: 'Missing fields' });

    // Find active outstation assignment for today
    const today = new Date().toISOString().split('T')[0];
    const [rows] = await pool.query(`SELECT * FROM outstation_assignments WHERE user_id = ? AND status = 'Active' AND ? BETWEEN start_date AND COALESCE(end_date, ?) LIMIT 1`, [user_id, today, '2099-12-31']);
    if (!rows || rows.length === 0) return res.json({ success: true, arrived: false, message: 'No active outstation assignment' });
    const assign = rows[0];

    let targetLat = assign.latitude || null;
    let targetLng = assign.longitude || null;
    let radius = assign.radius || assign.allowed_radius || 100;

    if ((!targetLat || !targetLng) && assign.branch) {
      const [brows] = await pool.query('SELECT latitude, longitude FROM branches WHERE code = ? OR name = ? LIMIT 1', [assign.branch, assign.branch]);
      if (brows && brows.length > 0) {
        targetLat = brows[0].latitude;
        targetLng = brows[0].longitude;
      }
    }

    if (!targetLat || !targetLng) return res.json({ success: true, arrived: false, message: 'Assignment has no target coordinates' });

    // Haversine
    const toRad = (v) => v * Math.PI / 180;
    const R = 6371e3;
    const dLat = toRad(targetLat - latitude);
    const dLon = toRad(targetLng - longitude);
    const a = Math.sin(dLat/2) * Math.sin(dLat/2) + Math.cos(toRad(latitude)) * Math.cos(toRad(targetLat)) * Math.sin(dLon/2) * Math.sin(dLon/2);
    const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1-a));
    const dist = R * c;

    const arrived = dist <= (radius || 100);
    return res.json({ success: true, arrived, distance_m: Math.round(dist), radius_m: radius, assignment: assign });
  } catch (e) {
    console.error('/api/outstation/check-arrival error', e.message || e);
    res.status(500).json({ success: false, error: e.message || String(e) });
  }
});

// ===============================
// CLOCK IN
// ===============================
app.post("/api/attendance", async (req, res) => {
  const user_id = safeString(req.body?.user_id);
  const location = safeString(req.body?.location);
  const attendance_type = safeString(req.body?.attendance_type);
  const { latitude, longitude, accuracy, distance, photo_data, device_info } = req.body || {};

  if (!user_id) {
    return res
      .status(400)
      .json({ success: false, error: "Missing user_id" });
  }

  try {
    const [empProfile] = await pool.query(
      `SELECT email, branch, department, full_name as name FROM profiles WHERE user_id = ?`,
      [user_id]
    );

    let finalLocation = location;
    let finalType = attendance_type || 'Normal';

    if (empProfile.length > 0) {
      const p = empProfile[0];
      const [companyLeaveTodayRows] = await pool.query(
        `SELECT * FROM company_leave_calendar WHERE status = 'Active' AND (CURRENT_TIMESTAMP AT TIME ZONE 'Asia/Kuala_Lumpur')::date BETWEEN (start_date AT TIME ZONE 'Asia/Kuala_Lumpur')::date AND (end_date AT TIME ZONE 'Asia/Kuala_Lumpur')::date`
      );

      const matchingLeave = companyLeaveTodayRows.find(cl => {
        if (cl.applies_to === 'all') return true;
        if (cl.applies_to === 'branch' && cl.branch_id) {
          return safeArraySplit(cl.branch_id).includes(p.branch);
        }
        if (cl.applies_to === 'department' && cl.department_id) {
          const depts = safeArraySplit(cl.department_id);
          const normEmpDept = safeLower(p.department).replace(/\bdepartment\b/g, '').trim();
          return depts.some(d => {
            const normClDept = d.toLowerCase().replace(/\bdepartment\b/g, '').trim();
            return normEmpDept === normClDept || p.department === d;
          });
        }
        return false;
      });

      if (matchingLeave) {
        return res.status(403).json({
          success: false,
          code: "COMPANY_LEAVE",
          message: "Today is designated as Company Leave. Attendance is not required."
        });
      }

      // If no location provided, fallback to permanent branch
      if (!finalLocation) {
        finalLocation = p.branch;
        finalType = 'Normal';
      }
    }

    // Check if user already has an active clock-in session today (clock_out IS NULL)
    const [existingActive] = await pool.query(
      `SELECT * FROM attendances 
       WHERE user_id = ? 
       AND (clock_in AT TIME ZONE 'Asia/Kuala_Lumpur')::date = (CURRENT_TIMESTAMP AT TIME ZONE 'Asia/Kuala_Lumpur')::date
       AND clock_out IS NULL
       AND COALESCE(verification_status, 'Approved') NOT IN ('Rejected', 'Expired')
       ORDER BY clock_in DESC 
       LIMIT 1`,
      [user_id]
    );

    if (existingActive && existingActive.length > 0) {
      const [outstationRows] = await pool.query(
        `SELECT destination FROM outstation_assignments WHERE user_id = ? AND status != 'Cancelled' AND (CURRENT_TIMESTAMP AT TIME ZONE 'Asia/Kuala_Lumpur')::date BETWEEN (start_date AT TIME ZONE 'Asia/Kuala_Lumpur')::date AND (end_date AT TIME ZONE 'Asia/Kuala_Lumpur')::date`,
        [user_id]
      );
      return res.json({ 
        success: true, 
        record: existingActive[0], 
        isOnOutstation: outstationRows.length > 0,
        message: "Already clocked in." 
      });
    }

    // Company photo verification policy check
    const policy = await attendanceVerificationService.getEffectiveCompanyPolicy(pgPool, user_id, req.companyId);
    const isOutstation = String(finalType).toUpperCase() === 'OUTSTATION';
    const requiresPhoto = !isOutstation && (policy.verification_rule === 'geofence_photo' || policy.verification_rule === 'live_photo');
    const requiresHrApproval = requiresPhoto && policy.photo_hr_approval_required !== false;

    let verifiedDist = distance ?? null;
    if (!isOutstation && policy.verification_rule === 'geofence_photo') {
      const geo = await attendanceVerificationService.verifyBranchGeofence(pgPool, finalLocation, latitude, longitude, policy.company_id);
      if (!geo.ok) {
        return res.status(400).json({
          success: false,
          code: geo.outside ? 'OUTSIDE_BRANCH_RADIUS' : 'GEOFENCE_ERROR',
          error: geo.reason,
        });
      }
      verifiedDist = geo.distance;
    }

    let photoUrl = null;
    let approvalExpiresAt = null;
    let photoRetentionUntil = null;
    let verificationStatus = 'Approved';
    let clockInVerificationStatus = 'Approved';

    if (requiresPhoto) {
      if (!photo_data) {
        return res.status(400).json({
          success: false,
          code: 'PHOTO_REQUIRED',
          error: 'Live camera verification photo is required for attendance.',
        });
      }
      photoUrl = await saveAndBackupAttendancePhoto(photo_data, user_id, 'in');
      const retDate = attendanceVerificationService.computePhotoRetentionTimestamp(policy.photo_retention_days);
      photoRetentionUntil = retDate ? retDate.toISOString() : null;

      if (requiresHrApproval) {
        const expDate = await attendanceVerificationService.computeApprovalExpiryTimestamp(
          pgPool,
          policy.company_id,
          policy.approval_expiry_mode,
          policy.approval_expiry_days
        );
        approvalExpiresAt = expDate ? expDate.toISOString() : null;
        verificationStatus = 'Pending Verification';
        clockInVerificationStatus = 'Pending Verification';
      } else {
        approvalExpiresAt = null;
        verificationStatus = 'Approved';
        clockInVerificationStatus = 'Approved';
      }
    }

    const safeDeviceInfo = safeString(device_info || req.headers['user-agent'] || '').slice(0, 300) || null;

    const [result] = await pool.query(
      `INSERT INTO attendances (
         user_id, company_id, clock_in, location, attendance_type, distance_meters,
         clock_in_latitude, clock_in_longitude, clock_in_accuracy,
         verification_status, clock_in_verification_status, clock_in_photo_url, clock_in_device_info,
         approval_expires_at, photo_retention_until
       ) VALUES (?, ?, NOW(), ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?::timestamptz, ?::timestamptz)`,
      [
        user_id,
        policy.company_id,
        finalLocation,
        finalType,
        verifiedDist,
        latitude || null,
        longitude || null,
        accuracy || null,
        verificationStatus,
        clockInVerificationStatus,
        photoUrl,
        safeDeviceInfo,
        approvalExpiresAt,
        photoRetentionUntil
      ]
    );

    const insertedId = result.insertId || result.rows?.[0]?.attendance_id;

    if (requiresPhoto && insertedId) {
      await attendanceVerificationService.insertAuditLog(pgPool, {
        attendanceId: insertedId,
        employeeId: user_id,
        companyId: policy.company_id,
        action: 'Attendance Submitted',
        actorId: user_id,
        actorName: empProfile[0]?.name || user_id,
        remarks: requiresHrApproval
          ? 'Clock-In submitted with live photo. Pending HR verification.'
          : 'Clock-In recorded with live photo proof (auto-approved).',
        metadata: { punch: 'clock_in', location: finalLocation, device_info: safeDeviceInfo, hr_approval_required: requiresHrApproval }
      }).catch((e) => console.error('Clock-in audit log error:', e.message));
    }

    if (latitude && longitude) {
      try {
        await pool.query(
          `INSERT INTO employee_location_logs (user_id, employee_id, attendance_id, latitude, longitude, accuracy, location_type, recorded_at) VALUES (?, ?, ?, ?, ?, ?, 'CLOCK_IN', NOW())`,
          [user_id, user_id, insertedId || null, latitude, longitude, accuracy || null]
        );
      } catch (logErr) {
        console.error('Failed to log initial clock_in location:', logErr);
      }
    }

    let rows = [];
    if (insertedId) {
      const [fetchedRows] = await pool.query(
        `SELECT * FROM attendances WHERE attendance_id = ?`,
        [insertedId]
      );
      rows = fetchedRows;
    } else {
      // Fallback if insertId not available
      const [fetchedRows] = await pool.query(
        `SELECT * FROM attendances WHERE user_id = ? ORDER BY clock_in DESC LIMIT 1`,
        [user_id]
      );
      rows = fetchedRows;
    }

    const [outstationRows] = await pool.query(
      `SELECT destination FROM outstation_assignments WHERE user_id = ? AND status != 'Cancelled' AND (CURRENT_TIMESTAMP AT TIME ZONE 'Asia/Kuala_Lumpur')::date BETWEEN (start_date AT TIME ZONE 'Asia/Kuala_Lumpur')::date AND (end_date AT TIME ZONE 'Asia/Kuala_Lumpur')::date`,
      [user_id]
    );

    res.json({ success: true, record: rows[0], isOnOutstation: outstationRows.length > 0 });
    broadcastPresenceUpdate({ type: 'clock-in', userId: user_id, attendanceType: finalType, location: finalLocation });
    syncHalfDayAttendanceForUserDate(user_id, getMalaysiaTodayDateStr()).catch(() => {});

    // --- SEND LATE EMAIL ---
    try {
      if (empProfile.length > 0 && empProfile[0].email && rows.length > 0) {
        const clockInDate = new Date(rows[0].clock_in);
        // Format to HH:MM:SS in KL time
        const klTimeStr = clockInDate.toLocaleString('en-US', { timeZone: 'Asia/Kuala_Lumpur', hour12: false, hour: '2-digit', minute: '2-digit', second: '2-digit' });
        
        const empCompanyId = empProfile[0]?.company_id || getEmployeeCompanyId(user_id);
        const { isLate } = isAttendanceLate(rows[0].clock_in, empCompanyId);
        if (isLate) {
          emailService.sendLateEmail({
            employeeEmail: empProfile[0].email,
            employeeName: empProfile[0].name || user_id,
            clockInTime: klTimeStr
          }).catch(console.error);
        }
      }
    } catch (lateEmailErr) {
      console.error("Failed to send late email:", lateEmailErr);
    }

    // --- IRREGULAR CLOCK-IN LOCATION: Notify elevated roles when staff clocks in under Temporary Assignment ---
    if (finalType === 'Temporary Assignment') {
      try {
        const employeeName = empProfile[0]?.name || user_id;
        const irregTitle = `Irregular Clock-In Location`;
        const irregMsg = `${employeeName} clocked in at ${finalLocation} under Temporary Branch Assignment`;

        // Fetch HR Admins, MDs, Operation Managers, Finance Managers, and Superadmins
        const [elevatedRows] = await pool.query(
          `SELECT p.user_id FROM profiles p JOIN user_role ur ON p.user_id = ur.user_id 
           WHERE ur.role IN ('hr_admin', 'managing_director', 'operation_manager', 'finance_manager', 'superadmin') 
           AND p.status = 'Active'`
        );

        for (const elevated of (elevatedRows || [])) {
          if (elevated.user_id && elevated.user_id !== user_id) {
            notificationService.createNotification({
              userId: elevated.user_id,
              title: irregTitle,
              message: irregMsg,
              type: 'attendance',
              scope: 'team',
              sendPush: true,
            }).catch(err => console.error(`Failed to send Irregular Clock-In notif to ${elevated.user_id}:`, err));
          }
        }

        // Also notify employee's HOD or Permanent Branch Leader
        const empBranch = empProfile[0]?.branch || 'HQ';
        const empDept = empProfile[0]?.department || '';
        const isHQ = empBranch === 'HQ';
        let supervisorRows = [];
        if (isHQ) {
          const [hRows] = await pool.query(
            `SELECT p.user_id FROM profiles p LEFT JOIN user_role ur ON p.user_id = ur.user_id LEFT JOIN roles r ON p.role_id = r.id 
             WHERE (LOWER(COALESCE(p.role, '')) LIKE '%head%department%' OR LOWER(COALESCE(p.role, '')) = 'hod' OR LOWER(COALESCE(ur.role, '')) LIKE '%head%department%' OR LOWER(COALESCE(ur.role, '')) = 'hod' OR LOWER(COALESCE(r.name, '')) LIKE '%head%department%' OR LOWER(COALESCE(r.name, '')) = 'hod') AND LOWER(p.department) = LOWER(?) AND p.branch = 'HQ' AND p.status = 'Active' LIMIT 1`,
            [empDept]
          );
          supervisorRows = hRows;
        } else {
          const [bRows] = await pool.query(
            `SELECT p.user_id FROM profiles p LEFT JOIN user_role ur ON p.user_id = ur.user_id LEFT JOIN roles r ON p.role_id = r.id 
             WHERE (LOWER(COALESCE(p.role, '')) LIKE '%branch%leader%' OR LOWER(COALESCE(ur.role, '')) LIKE '%branch%leader%' OR LOWER(COALESCE(r.name, '')) LIKE '%branch%leader%') AND LOWER(p.branch) = LOWER(?) AND p.status = 'Active' LIMIT 1`,
            [empBranch]
          );
          supervisorRows = bRows;
        }
        for (const sup of (supervisorRows || [])) {
          if (sup.user_id && sup.user_id !== user_id) {
            notificationService.createNotification({
              userId: sup.user_id,
              title: irregTitle,
              message: irregMsg,
              type: 'attendance',
              scope: 'team',
              sendPush: true,
            }).catch(err => console.error(`Failed to send Irregular Clock-In notif to supervisor ${sup.user_id}:`, err));
          }
        }

        // Also notify destination branch leader if different from permanent branch and not HQ
        if (finalLocation && finalLocation !== empBranch && finalLocation !== 'HQ') {
          const [destBRows] = await pool.query(
            `SELECT p.user_id FROM profiles p LEFT JOIN user_role ur ON p.user_id = ur.user_id LEFT JOIN roles r ON p.role_id = r.id 
             WHERE (LOWER(COALESCE(p.role, '')) LIKE '%branch%leader%' OR LOWER(COALESCE(ur.role, '')) LIKE '%branch%leader%' OR LOWER(COALESCE(r.name, '')) LIKE '%branch%leader%') AND LOWER(p.branch) = LOWER(?) AND p.status = 'Active' LIMIT 1`,
            [finalLocation]
          );
          for (const destSup of (destBRows || [])) {
            if (destSup.user_id && destSup.user_id !== user_id) {
              notificationService.createNotification({
                userId: destSup.user_id,
                title: irregTitle,
                message: irregMsg,
                type: 'attendance',
                scope: 'team',
                sendPush: true,
              }).catch(err => console.error(`Failed to send Irregular Clock-In notif to dest branch leader ${destSup.user_id}:`, err));
            }
          }
        }
      } catch (irregErr) {
        console.error('Error sending Irregular Clock-In notifications:', irregErr);
      }
    }

  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// ===============================
// CLOCK OUT
// ===============================
app.post("/api/clock-out", async (req, res) => {
  const user_id = safeString(req.body?.user_id);
  const { latitude, longitude, accuracy, distance, photo_data, device_info } = req.body || {};
  if (!user_id) {
    return res.status(400).json({ success: false, error: "Missing user_id" });
  }

  try {
    // Fetch active session first
    const [activeRows] = await pool.query(
      `SELECT * FROM attendances
       WHERE user_id = ?
       AND (clock_in AT TIME ZONE 'Asia/Kuala_Lumpur')::date = (CURRENT_TIMESTAMP AT TIME ZONE 'Asia/Kuala_Lumpur')::date
       AND clock_out IS NULL
       AND COALESCE(verification_status, 'Approved') NOT IN ('Rejected', 'Expired')
       ORDER BY clock_in DESC
       LIMIT 1`,
      [user_id]
    );
    const activeRow = activeRows?.[0] || null;

    // Company policy check (geofence still applies; photo verification is only required on clock-in)
    const policy = await attendanceVerificationService.getEffectiveCompanyPolicy(pgPool, user_id, req.companyId);
    const isOutstation = activeRow && String(activeRow.attendance_type || '').toUpperCase() === 'OUTSTATION';

    let verifiedDist = distance;
    if (!isOutstation && policy.verification_rule === 'geofence_photo') {
      const targetBranch = activeRow?.location || policy.branch;
      const geo = await attendanceVerificationService.verifyBranchGeofence(pgPool, targetBranch, latitude, longitude, policy.company_id);
      if (!geo.ok) {
        return res.status(400).json({
          success: false,
          code: geo.outside ? 'OUTSIDE_BRANCH_RADIUS' : 'GEOFENCE_ERROR',
          error: geo.reason,
        });
      }
      verifiedDist = geo.distance;
    }

    // Build the SET clause dynamically to include coordinates & optional subsidiary photo proof
    const coordUpdates = [];
    const coordValues = [];
    if (latitude !== undefined && latitude !== null) { coordUpdates.push(`clock_out_latitude = ?`); coordValues.push(latitude); }
    if (longitude !== undefined && longitude !== null) { coordUpdates.push(`clock_out_longitude = ?`); coordValues.push(longitude); }
    if (accuracy !== undefined && accuracy !== null) { coordUpdates.push(`clock_out_accuracy = ?`); coordValues.push(accuracy); }
    if (verifiedDist !== undefined && verifiedDist !== null) { coordUpdates.push(`clock_out_distance_meters = ?`); coordValues.push(verifiedDist); }

    // Clock-out is automatically approved (verification only applies to clock-in)
    let outPhotoUrl = null;
    const safeDeviceInfo = safeString(device_info || req.headers['user-agent'] || '').slice(0, 300) || null;
    if (photo_data) {
      outPhotoUrl = await saveAndBackupAttendancePhoto(photo_data, user_id, 'out');
      const retDate = attendanceVerificationService.computePhotoRetentionTimestamp(policy.photo_retention_days);
      const photoRetentionIso = retDate ? retDate.toISOString() : null;
      coordUpdates.push(`clock_out_photo_url = ?`); coordValues.push(outPhotoUrl);
      coordUpdates.push(`clock_out_device_info = ?`); coordValues.push(safeDeviceInfo);
      if (photoRetentionIso) {
        coordUpdates.push(`photo_retention_until = GREATEST(COALESCE(photo_retention_until, ?::timestamptz), ?::timestamptz)`);
        coordValues.push(photoRetentionIso, photoRetentionIso);
      }
    } else if (safeDeviceInfo) {
      coordUpdates.push(`clock_out_device_info = ?`); coordValues.push(safeDeviceInfo);
    }
    coordUpdates.push(`clock_out_verification_status = 'Approved'`);

    const setClause = coordUpdates.length > 0
      ? `clock_out = NOW(), ${coordUpdates.join(", ")}`
      : `clock_out = NOW()`;

    await pool.query(
      `UPDATE attendances
       SET ${setClause}
       WHERE user_id = ?
       AND (clock_in AT TIME ZONE 'Asia/Kuala_Lumpur')::date = (CURRENT_TIMESTAMP AT TIME ZONE 'Asia/Kuala_Lumpur')::date
       AND clock_out IS NULL`,
      [...coordValues, user_id]
    );

    const [rows] = await pool.query(`
      SELECT * FROM attendances
      WHERE user_id = ?
      AND (clock_in AT TIME ZONE 'Asia/Kuala_Lumpur')::date = (CURRENT_TIMESTAMP AT TIME ZONE 'Asia/Kuala_Lumpur')::date
      ORDER BY clock_in DESC
      LIMIT 1
      `,
      [user_id]
    );

    // ==========================================
    // REPLACEMENT LEAVE AUTO-VALIDATION
    // ==========================================
    try {
      const [pendingReps] = await pool.query(`
        SELECT *
        FROM replacement_leave_requests
        WHERE employee_id = ?
          AND replacement_date = (CURRENT_TIMESTAMP AT TIME ZONE 'Asia/Kuala_Lumpur')::date
          AND validation_status IN ('Pending', 'Awaiting Replacement Date', 'Waiting for Replacement Date', 'Failed')
      `, [user_id]);

      for (const rep of pendingReps) {
        await evaluateAndNotifyReplacementLeave(rep, { allowFailWithoutClockOut: false });
      }
    } catch (valErr) {
      console.error("Replacement leave validation error:", valErr);
    }

    res.json({ success: true, record: rows[0] });
    broadcastPresenceUpdate({ type: 'clock-out', userId: user_id });
    syncHalfDayAttendanceForUserDate(user_id, getMalaysiaTodayDateStr()).catch(() => {});
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// ===============================
// SUBSIDIARY ATTENDANCE PHOTO VERIFICATION & REVIEW
// ===============================
async function verifyHrReviewerPermission(pgPool, actorId, claimedRole) {
  const normalizedClaim = String(claimedRole || '').toLowerCase().trim().replace(/\s+/g, '_');
  const matchesAllowedRole = (val) => {
    if (!val) return false;
    return (
      val === 'hr' ||
      val === 'admin' ||
      val.includes('hr_admin') ||
      val.includes('managing_director') ||
      val.includes('superadmin')
    );
  };
  if (!actorId) return matchesAllowedRole(normalizedClaim);

  const res = await pgPool.query(
    `SELECT LOWER(REPLACE(COALESCE(ur.role, p.role, ''), ' ', '_')) AS role_name
       FROM profiles p
       LEFT JOIN user_role ur ON ur.user_id = p.user_id
      WHERE p.user_id = $1
      ORDER BY ur.id DESC NULLS LAST
      LIMIT 1`,
    [actorId]
  );
  const dbRole = res.rows?.[0]?.role_name || '';
  if (matchesAllowedRole(dbRole)) return true;
  if (matchesAllowedRole(normalizedClaim)) return true;

  // Also check company_user_roles joined with roles
  const curRes = await pgPool.query(
    `SELECT LOWER(REPLACE(COALESCE(r.name, ''), ' ', '_')) AS role_name
       FROM company_user_roles cur
       JOIN roles r ON cur.role_id = r.id
      WHERE cur.user_id = $1 AND cur.status = 'active'`,
    [actorId]
  );
  return (curRes.rows || []).some((row) => matchesAllowedRole(row.role_name));
}

// Get effective verification policy for an employee (Main Company always geofence-only)
app.get("/api/attendance/verification-policy/:userId", async (req, res) => {
  try {
    const userId = safeString(req.params.userId);
    if (!userId) return res.status(400).json({ success: false, error: "Missing userId" });
    const policy = await attendanceVerificationService.getEffectiveCompanyPolicy(pgPool, userId, req.companyId);
    res.json({ success: true, policy });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// Get full Attendance Details + Audit Timeline
app.get("/api/attendance/details/:attendanceId", async (req, res) => {
  try {
    const attendanceId = parseInt(req.params.attendanceId, 10);
    if (!Number.isFinite(attendanceId)) {
      return res.status(400).json({ success: false, error: "Invalid attendanceId" });
    }
    const [attRes, auditRes] = await Promise.all([
      pgPool.query(
        `SELECT a.*, p.full_name, p.branch AS permanent_branch, p.department,
                c.company_name, c.company_type
           FROM attendances a
           LEFT JOIN profiles p ON p.user_id = a.user_id
           LEFT JOIN companies c ON c.id = a.company_id
          WHERE a.attendance_id = $1
          LIMIT 1`,
        [attendanceId]
      ),
      pgPool.query(
        `SELECT * FROM attendance_audit_logs
          WHERE attendance_id = $1
          ORDER BY created_at ASC, id ASC`,
        [attendanceId]
      ),
    ]);

    if (!attRes.rows || attRes.rows.length === 0) {
      return res.status(404).json({ success: false, error: "Attendance record not found" });
    }
    const record = attRes.rows[0];
    const summary = attendanceVerificationService.resolveVerificationSummary(record, "Present");
    res.json({
      success: true,
      record: {
        ...record,
        resolved_verification_status: summary.verificationStatus,
        resolved_attendance_status: summary.attendanceStatus,
      },
      audit_logs: auditRes.rows || [],
    });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// HR Admin Approve or Reject Pending Verification attendance
app.post("/api/attendance/:attendanceId/review", async (req, res) => {
  const attendanceId = parseInt(req.params.attendanceId, 10);
  const decision = safeLower(req.body?.decision);
  const remarks = safeString(req.body?.remarks);
  const reviewerId = safeString(req.body?.reviewer_id || req.headers['x-user-id']);
  const reviewerName = safeString(req.body?.reviewer_name) || reviewerId || 'HR Admin';
  const reviewerRole = safeString(req.body?.reviewer_role || req.headers['x-user-role']);

  if (!Number.isFinite(attendanceId) || !['approve', 'reject'].includes(decision)) {
    return res.status(400).json({ success: false, error: "Invalid attendanceId or decision (approve/reject)." });
  }
  if (!reviewerId) {
    return res.status(400).json({ success: false, error: "Reviewer identity is required." });
  }
  if (decision === 'reject' && !remarks) {
    return res.status(400).json({ success: false, error: "Remarks are required when rejecting attendance." });
  }

  const client = await pgPool.connect();
  try {
    const isAllowed = await verifyHrReviewerPermission(pgPool, reviewerId, reviewerRole);
    if (!isAllowed) {
      client.release();
      return res.status(403).json({ success: false, error: "Only authorized HR roles can review photo attendance." });
    }

    await client.query('BEGIN');
    const curRes = await client.query(
      `SELECT a.*, c.company_type
         FROM attendances a
         LEFT JOIN companies c ON c.id = a.company_id
        WHERE a.attendance_id = $1
        FOR UPDATE OF a`,
      [attendanceId]
    );
    const att = curRes.rows?.[0];
    if (!att) {
      await client.query('ROLLBACK');
      client.release();
      return res.status(404).json({ success: false, error: "Attendance record not found." });
    }
    if (att.verification_status !== 'Pending Verification') {
      await client.query('ROLLBACK');
      client.release();
      return res.status(409).json({ success: false, error: `Record is already ${att.verification_status}.` });
    }

    const newStatus = decision === 'approve' ? 'Approved' : 'Rejected';
    const updRes = await client.query(
      `UPDATE attendances
          SET verification_status = $1,
              clock_in_verification_status = CASE WHEN clock_in_verification_status = 'Pending Verification' THEN $1 ELSE clock_in_verification_status END,
              clock_out_verification_status = CASE WHEN clock_out_verification_status = 'Pending Verification' THEN $1 ELSE clock_out_verification_status END,
              reviewed_by = $2,
              reviewed_by_name = $3,
              reviewed_at = NOW(),
              review_remarks = $4
        WHERE attendance_id = $5
        RETURNING *`,
      [newStatus, reviewerId, reviewerName, remarks || null, attendanceId]
    );

    await attendanceVerificationService.insertAuditLog(client, {
      attendanceId,
      employeeId: att.user_id,
      companyId: att.company_id,
      action: decision === 'approve' ? 'Attendance Approved' : 'Attendance Rejected',
      actorId: reviewerId,
      actorName: reviewerName,
      remarks: remarks || (decision === 'approve' ? 'Verified by HR Admin.' : 'Rejected by HR Admin.'),
    });

    await client.query('COMMIT');
    const updated = updRes.rows[0];

    notificationService.createNotification({
      userId: att.user_id,
      title: decision === 'approve' ? 'Attendance Approved' : 'Attendance Rejected',
      message: decision === 'approve'
        ? `Your attendance submission has been approved by ${reviewerName}${remarks ? ` (${remarks})` : ''}.`
        : `Your attendance submission was rejected by ${reviewerName}: ${remarks}. Status: Absent (Rejected).`,
      type: 'attendance',
      scope: 'personal',
      sendPush: true,
    }).catch((e) => console.error('Review notification error:', e.message));

    broadcastPresenceUpdate({ type: 'attendance-reviewed', attendanceId, userId: att.user_id, status: newStatus });
    if (att.clock_in) {
      const attDateIso = toIsoDateOnly(att.clock_in);
      if (attDateIso) {
        syncHalfDayAttendanceForUserDate(att.user_id, attDateIso, {
          verifiedBy: decision === 'approve' ? reviewerId : null,
          verifiedByName: decision === 'approve' ? reviewerName : null,
        }).catch(() => {});
      }
    }

    const [revEmpRows] = await pool.query("SELECT full_name FROM profiles WHERE user_id = ? LIMIT 1", [att.user_id]).catch(() => [[]]);
    const revEmpName = revEmpRows?.[0]?.full_name || att.user_id;
    const revCompId = att.company_id || await resolveCompanyIdForUser(pgPool, att.user_id, req.companyId);
    await recordSystemAudit(req, {
      category: decision === 'approve' ? 'APPROVAL_ATTENDANCE_APPROVED' : 'APPROVAL_ATTENDANCE_REJECTED',
      description: `${decision === 'approve' ? 'Approved' : 'Rejected'} attendance verification #${attendanceId} for ${revEmpName} (${att.user_id})${remarks ? ` — Remarks: ${remarks}` : ''}`,
      oldValues: { verification_status: att.verification_status },
      newValues: {
        attendance_id: attendanceId,
        employee_id: att.user_id,
        employee_name: revEmpName,
        verification_status: newStatus,
        remarks: remarks || null,
      },
      companyId: revCompId,
      operator: { id: reviewerId, name: reviewerName, role: reviewerRole || undefined },
    });

    res.json({ success: true, record: updated });
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    res.status(500).json({ success: false, error: err.message });
  } finally {
    client.release();
  }
});

// HR Admin Manual Override: Absent (Expired) -> Present (Override)
app.post("/api/attendance/:attendanceId/override", async (req, res) => {
  const attendanceId = parseInt(req.params.attendanceId, 10);
  const overrideReason = safeString(req.body?.override_reason);
  const overrideBy = safeString(req.body?.override_by || req.headers['x-user-id']);
  const overrideByName = safeString(req.body?.override_by_name) || overrideBy || 'HR Admin';
  const overrideRole = safeString(req.body?.override_role || req.headers['x-user-role']);

  if (!Number.isFinite(attendanceId)) {
    return res.status(400).json({ success: false, error: "Invalid attendanceId." });
  }
  if (!overrideReason) {
    return res.status(400).json({ success: false, error: "Override reason is mandatory." });
  }
  if (!overrideBy) {
    return res.status(400).json({ success: false, error: "Override actor identity is required." });
  }

  const client = await pgPool.connect();
  try {
    const isAllowed = await verifyHrReviewerPermission(pgPool, overrideBy, overrideRole);
    if (!isAllowed) {
      client.release();
      return res.status(403).json({ success: false, error: "Only authorized HR roles can override expired attendance." });
    }

    await client.query('BEGIN');
    const curRes = await client.query(
      `SELECT * FROM attendances WHERE attendance_id = $1 FOR UPDATE`,
      [attendanceId]
    );
    const att = curRes.rows?.[0];
    if (!att) {
      await client.query('ROLLBACK');
      client.release();
      return res.status(404).json({ success: false, error: "Attendance record not found." });
    }
    if (att.verification_status !== 'Expired') {
      await client.query('ROLLBACK');
      client.release();
      return res.status(400).json({ success: false, error: "Only Absent (Expired) records can be overridden." });
    }

    const updRes = await client.query(
      `UPDATE attendances
          SET original_status_before_override = 'Absent (Expired)',
              verification_status = 'Overridden',
              clock_in_verification_status = CASE WHEN clock_in_verification_status = 'Expired' THEN 'Overridden' ELSE clock_in_verification_status END,
              clock_out_verification_status = CASE WHEN clock_out_verification_status = 'Expired' THEN 'Overridden' ELSE clock_out_verification_status END,
              override_by = $1,
              override_by_name = $2,
              override_at = NOW(),
              override_reason = $3
        WHERE attendance_id = $4
        RETURNING *`,
      [overrideBy, overrideByName, overrideReason, attendanceId]
    );

    await attendanceVerificationService.insertAuditLog(client, {
      attendanceId,
      employeeId: att.user_id,
      companyId: att.company_id,
      action: 'Attendance Overridden',
      actorId: overrideBy,
      actorName: overrideByName,
      remarks: overrideReason,
      metadata: { from: 'Absent (Expired)', to: 'Present (Override)' },
    });

    await client.query('COMMIT');
    const updated = updRes.rows[0];

    notificationService.createNotification({
      userId: att.user_id,
      title: 'Attendance Manually Overridden',
      message: `Your expired attendance was manually overridden to Present (Override) by ${overrideByName}: ${overrideReason}.`,
      type: 'attendance',
      scope: 'personal',
      sendPush: true,
    }).catch((e) => console.error('Override notification error:', e.message));

    broadcastPresenceUpdate({ type: 'attendance-overridden', attendanceId, userId: att.user_id });
    if (att.clock_in) {
      const attDateIso = toIsoDateOnly(att.clock_in);
      if (attDateIso) {
        syncHalfDayAttendanceForUserDate(att.user_id, attDateIso, {
          verifiedBy: overrideBy,
          verifiedByName: overrideByName,
        }).catch(() => {});
      }
    }

    const [ovrEmpRows] = await pool.query("SELECT full_name FROM profiles WHERE user_id = ? LIMIT 1", [att.user_id]).catch(() => [[]]);
    const ovrEmpName = ovrEmpRows?.[0]?.full_name || att.user_id;
    const ovrCompId = att.company_id || await resolveCompanyIdForUser(pgPool, att.user_id, req.companyId);
    await recordSystemAudit(req, {
      category: 'APPROVAL_ATTENDANCE_OVERRIDE',
      description: `Overrode expired attendance #${attendanceId} for ${ovrEmpName} (${att.user_id}) to Present (Override) — Reason: ${overrideReason}`,
      oldValues: { verification_status: att.verification_status },
      newValues: {
        attendance_id: attendanceId,
        employee_id: att.user_id,
        employee_name: ovrEmpName,
        verification_status: 'Overridden',
        override_reason: overrideReason,
      },
      companyId: ovrCompId,
      operator: { id: overrideBy, name: overrideByName, role: overrideRole || undefined },
    });

    res.json({ success: true, record: updated });
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    res.status(500).json({ success: false, error: err.message });
  } finally {
    client.release();
  }
});

// ===============================
// PERSONAL ATTENDANCE HISTORY
// ===============================
app.get("/api/attendance/history", async (req, res) => {
  const userId = safeString(req.query.userId);
  const month = safeString(req.query.month);
  const year = safeString(req.query.year);

  const isAllMonth = month === 'all';
  const requestedYear = parseInt(year) || new Date().getFullYear();

  try {
    const compFilter = getCompanyUserSqlFilter(req, "user_id");
    // 1. Fetch user profile to check branch and department
    const [profileRows] = await pool.query(
      `SELECT branch, department, created_at FROM profiles WHERE user_id = ? ${compFilter}`,
      [userId]
    );
    if (profileRows.length === 0) {
      return res.json({ success: true, history: [] });
    }
    const userProfile = profileRows[0];

    // 2. Fetch all attendance records for this user in requestedYear
    const [clockRows] = await pool.query(
      `SELECT 
        attendance_id,
        company_id,
        clock_in,
        clock_out,
        location,
        attendance_type,
        clock_in_latitude,
        clock_in_longitude,
        clock_out_latitude,
        clock_out_longitude,
        verification_status,
        clock_in_verification_status,
        clock_out_verification_status,
        clock_in_photo_url,
        clock_out_photo_url,
        clock_in_photo_deleted,
        clock_out_photo_deleted,
        approval_expires_at,
        photo_retention_until,
        reviewed_by_name,
        reviewed_at,
        review_remarks,
        expired_at,
        expiry_reason,
        override_by_name,
        override_at,
        override_reason,
        original_status_before_override,
        TO_CHAR(clock_in AT TIME ZONE 'Asia/Kuala_Lumpur', 'HH12:MI AM') AS time_in,
        TO_CHAR(clock_out AT TIME ZONE 'Asia/Kuala_Lumpur', 'HH12:MI AM') AS time_out,
          TO_CHAR(clock_in AT TIME ZONE 'Asia/Kuala_Lumpur', 'YYYY-MM-DD') AS date,
          TO_CHAR(clock_in AT TIME ZONE 'Asia/Kuala_Lumpur', 'YYYY-MM-DD') AS date_kl,
          distance_meters
      FROM attendances
      WHERE user_id = ?
      AND EXTRACT(YEAR FROM (clock_in AT TIME ZONE 'Asia/Kuala_Lumpur')) = ?
      ORDER BY clock_in DESC`,
      [userId, requestedYear]
    );

    // 4. Fetch approved leaves for this user in requestedYear
    const [leaveRows] = await pool.query(
      `SELECT start_date, end_date, leave_type
      FROM leave_requests
      WHERE user_id = ? AND status = 'Approved'
      AND (
        EXTRACT(YEAR FROM start_date) = ?
        OR EXTRACT(YEAR FROM end_date) = ?
      )`,
      [userId, requestedYear, requestedYear]
    );

    // 4b. Fetch outstation assignments for this user in requestedYear
    const [outstationRows] = await pool.query(
      `SELECT start_date, end_date, status
      FROM outstation_assignments
      WHERE user_id = ? AND status != 'Cancelled'
      AND (
        EXTRACT(YEAR FROM start_date) = ?
        OR EXTRACT(YEAR FROM end_date) = ?
      )`,
      [userId, requestedYear, requestedYear]
    );

    // 4. Fetch active company leaves in requestedYear
    const [companyLeaves] = await pool.query(
      `SELECT start_date, end_date, leave_name, applies_to, branch_id, department_id
      FROM company_leave_calendar
      WHERE status = 'Active'
      AND (
        EXTRACT(YEAR FROM start_date) = ?
        OR EXTRACT(YEAR FROM end_date) = ?
      )`,
      [requestedYear, requestedYear]
    );

    // 5. Generate all relevant dates
    const klNow = new Date(Date.now() + 8 * 60 * 60 * 1000); // Current KL time
    const currentYear = klNow.getUTCFullYear();
    const currentMonth = klNow.getUTCMonth() + 1;
    const currentDay = klNow.getUTCDate();

    let startDate, endDate;
    if (isAllMonth) {
      // From Jan 1st of requestedYear to either Dec 31st (if past year) or today (if current year)
      startDate = new Date(Date.UTC(requestedYear, 0, 1));
      if (requestedYear < currentYear) {
        endDate = new Date(Date.UTC(requestedYear, 11, 31));
      } else if (requestedYear === currentYear) {
        endDate = new Date(Date.UTC(requestedYear, currentMonth - 1, currentDay));
        // Extend to include active Company Leave dates beyond today within this year
        const lastDayOfYear = new Date(Date.UTC(requestedYear, 11, 31));
        companyLeaves.forEach(cl => {
          const clEnd = new Date(cl.end_date);
          const clEndStr = clEnd.toISOString().split('T')[0];
          const clEndYear = parseInt(clEndStr.split('-')[0]);
          if (clEndYear === requestedYear) {
            const clEndUTC = new Date(Date.UTC(clEndYear, parseInt(clEndStr.split('-')[1]) - 1, parseInt(clEndStr.split('-')[2])));
            if (clEndUTC > endDate && clEndUTC <= lastDayOfYear) {
              endDate = clEndUTC;
            }
          }
        });
      } else {
        endDate = new Date(Date.UTC(requestedYear, 0, 1)); // Future year
      }
    } else {
      const requestedMonth = parseInt(month) || currentMonth;
      startDate = new Date(Date.UTC(requestedYear, requestedMonth - 1, 1));
      const lastDayOfMonth = new Date(Date.UTC(requestedYear, requestedMonth, 0));
      
      if (requestedYear < currentYear || (requestedYear === currentYear && requestedMonth < currentMonth)) {
        endDate = lastDayOfMonth; // Last day of month
      } else if (requestedYear === currentYear && requestedMonth === currentMonth) {
        endDate = new Date(Date.UTC(requestedYear, requestedMonth - 1, currentDay)); // Up to today

        // Extend endDate to cover any active Company Leave dates that fall within this month
        // (even if they are in the future), so they appear in month view
        companyLeaves.forEach(cl => {
          const clEnd = new Date(cl.end_date);
          const clEndStr = clEnd.toISOString().split('T')[0];
          const clEndYear = parseInt(clEndStr.split('-')[0]);
          const clEndMonth = parseInt(clEndStr.split('-')[1]);
          // Only extend within the same requested month
          if (clEndYear === requestedYear && clEndMonth === requestedMonth) {
            const clEndUTC = new Date(Date.UTC(clEndYear, clEndMonth - 1, parseInt(clEndStr.split('-')[2])));
            if (clEndUTC > endDate && clEndUTC <= lastDayOfMonth) {
              endDate = clEndUTC;
            }
          }
        });
      } else {
        // Month is ahead of the server's KL clock (e.g. server clock drift / timezone skew).
        // Never return an empty range: cover the whole requested month so real clock
        // records for that month are still listed.
        endDate = lastDayOfMonth;
      }
    }

    // Map clock records by KL calendar date YYYY-MM-DD (timezone-safe, independent of server TZ)
    const clockMap = {};
    clockRows.forEach(r => {
      if (r.clock_in) {
        let dateKey = r.date_kl;
        if (!dateKey) {
          dateKey = new Date(new Date(r.clock_in).getTime() + 8 * 60 * 60 * 1000).toISOString().split('T')[0];
        }
        if (!clockMap[dateKey]) {
          clockMap[dateKey] = [];
        }
        clockMap[dateKey].push(r);
      }
    });

    const dateSet = new Set();
    if (endDate) {
      let curr = new Date(startDate);
      while (curr <= endDate) {
        const yyyy = curr.getUTCFullYear();
        const mm = String(curr.getUTCMonth() + 1).padStart(2, '0');
        const dd = String(curr.getUTCDate()).padStart(2, '0');
        dateSet.add(`${yyyy}-${mm}-${dd}`);
        curr.setUTCDate(curr.getUTCDate() + 1);
      }
    }
    // Always include any date that has real clock records within the requested period
    const periodStartStr = startDate ? startDate.toISOString().split('T')[0] : null;
    const periodEndStr = isAllMonth
      ? `${requestedYear}-12-31`
      : (startDate ? new Date(Date.UTC(startDate.getUTCFullYear(), startDate.getUTCMonth() + 1, 0)).toISOString().split('T')[0] : null);
    Object.keys(clockMap).forEach(dk => {
      if ((!periodStartStr || dk >= periodStartStr) && (!periodEndStr || dk <= periodEndStr)) {
        dateSet.add(dk);
      }
    });
    const dateStrings = Array.from(dateSet).sort().reverse();

    const branchZoneMap = await getBranchZoneMap();
    const userZone = branchZoneMap.get(userProfile.branch) || 'ZONE_B';
    const empCreatedAtStr = getEmpCreatedDateStr(userProfile.created_at);
    const activeDateStrings = empCreatedAtStr ? dateStrings.filter(d => d >= empCreatedAtStr) : dateStrings;

    const formattedHistory = activeDateStrings.flatMap(dateStr => {
      const clockRowsForDate = clockMap[dateStr] || [];
      const dateObj = new Date(dateStr);
      const isWeekend = checkIsWeekend(userZone, dateObj);
      const workHours = getWorkHoursForZone(userZone, dateObj);
      const empCompanyId = userProfile.company_id || getEmployeeCompanyId(userProfile.user_id);
      const cutoffInfo = getLateCutoffForCompanyAndDate(empCompanyId, dateStr);
      const lateH = workHours.off ? 23 : Math.floor(cutoffInfo.cutoffMins / 60);
      const lateM = workHours.off ? 59 : (cutoffInfo.cutoffMins % 60);
      
      // First verified/valid clock-in of the date determines the official attendance status and lateness
      let dayIsLate = false;
      let dayLateFormatted = "0 Min";
      let firstValidClockIdx = 0;
      if (clockRowsForDate.length > 0) {
        clockRowsForDate.sort((a, b) => new Date(a.clock_in).getTime() - new Date(b.clock_in).getTime());
        const foundValidIdx = clockRowsForDate.findIndex(
          (r) => !['Rejected', 'Expired'].includes(String(r.verification_status || 'Approved'))
        );
        firstValidClockIdx = foundValidIdx >= 0 ? foundValidIdx : 0;
        const primaryRow = clockRowsForDate[firstValidClockIdx];
        if (primaryRow && primaryRow.clock_in) {
          const { isLate, lateMinutes } = isAttendanceLate(primaryRow.clock_in, empCompanyId, dateStr);
          dayIsLate = isLate && !workHours.off;
          if (dayIsLate) {
            dayLateFormatted = `${lateMinutes} Min`;
          } else {
            dayLateFormatted = "0 Min";
          }
        }
      }
      const dayOfficialStatus = dayIsLate ? "Present (Late)" : "Present (On Time)";

      const createRecord = (clockRow, idx = 0) => {
      let status = "Absent";
      let time_in = "--";
      let time_out = "--";
      let late = "--";
      let duration = "--";
      let clock_in = null;
      let clock_out = null;
      let is_late = false;
      let location_type = "office";
      let location_name = "Main Office, Floor 4";

      // Match company leave
      const matchingCompanyLeave = companyLeaves.find(cl => {
        const startStr = new Date(cl.start_date).toISOString().split('T')[0];
        const endStr = new Date(cl.end_date).toISOString().split('T')[0];
        if (dateStr < startStr || dateStr > endStr) return false;
        
        if (cl.applies_to === 'all') return true;
        if (cl.applies_to === 'branch' && cl.branch_id) {
          return safeArraySplit(cl.branch_id).includes(userProfile.branch);
        }
        if (cl.applies_to === 'department' && cl.department_id) {
          const depts = safeArraySplit(cl.department_id);
          const normEmpDept = safeLower(userProfile.department).replace(/\bdepartment\b/g, '').trim();
          return depts.some(d => {
            const normClDept = d.toLowerCase().replace(/\bdepartment\b/g, '').trim();
            return normEmpDept === normClDept || userProfile.department === d;
          });
        }
        return false;
      });

      // Match leave request
      const leaveRow = leaveRows.find(l => {
        const startStr = new Date(l.start_date).toISOString().split('T')[0];
        const endStr = new Date(l.end_date).toISOString().split('T')[0];
        return dateStr >= startStr && dateStr <= endStr;
      });

      // Match holiday
      const matchingHoliday = malaysiaHolidays.find(h => h.date === dateStr);

      // Match outstation assignment (has highest priority after company leave)
      const matchingOutstation = outstationRows.find(o => {
        const startStr = new Date(o.start_date).toISOString().split('T')[0];
        const endStr = new Date(o.end_date).toISOString().split('T')[0];
        return dateStr >= startStr && dateStr <= endStr;
      });

      const isOutstationClock = clockRow && (String(clockRow.attendance_type || '').toUpperCase() === 'OUTSTATION' || String(clockRow.location || '').toUpperCase() === 'OUTSTATION');

      if (matchingCompanyLeave) {
        status = "Company Leave";
      } else if ((matchingOutstation || isOutstationClock) && !clockRow) {
        status = "Outstation";
      } else if (clockRow) {
        clock_in = clockRow.clock_in;
        clock_out = clockRow.clock_out;
        time_in = clockRow.time_in || "--";
        time_out = clockRow.time_out || "--";
        
        // Status is always governed by the day's first valid clock-in (or Outstation if applicable)
        status = (matchingOutstation || isOutstationClock) ? "Outstation" : dayOfficialStatus;
        if (idx === firstValidClockIdx) {
          is_late = dayIsLate;
          late = dayIsLate ? dayLateFormatted : "00h 00m";
        } else {
          // Subsequent clock-ins on the same date do not alter status and do not add late counts
          is_late = false;
          late = "--";
        }

        // Calculate Working Hours with official start time clamping: Effective In = MAX(Clock In, Start Time)
        // e.g. Office 8:30 AM - 5:30 PM, Clock In 8:25 AM, Clock Out 5:30 PM => 09 H 00 M (early 5 min not counted)
        const toMins = (hhmm, fallback) => {
          const parts = String(hhmm || '').split(':').map(Number);
          return parts.length >= 2 && !isNaN(parts[0]) && !isNaN(parts[1]) ? parts[0] * 60 + parts[1] : fallback;
        };
        const startMins = toMins(workHours && workHours.start, 8 * 60 + 30);
        const endMins = toMins(workHours && workHours.end, 17 * 60 + 30);
        let sessionMins = 0;
        if (clock_in) {
          const inD = new Date(new Date(clock_in).getTime() + 8 * 60 * 60 * 1000);
          const rawInMins = inD.getUTCHours() * 60 + inD.getUTCMinutes();
          const effInMins = idx === firstValidClockIdx ? Math.max(rawInMins, startMins) : rawInMins;

          let effOutMins = rawInMins;
          if (clock_out) {
            const outD = new Date(new Date(clock_out).getTime() + 8 * 60 * 60 * 1000);
            effOutMins = outD.getUTCHours() * 60 + outD.getUTCMinutes();
          } else {
            const nowKl = new Date(Date.now() + 8 * 60 * 60 * 1000);
            const isToday = dateStr === nowKl.toISOString().split('T')[0];
            effOutMins = isToday ? (nowKl.getUTCHours() * 60 + nowKl.getUTCMinutes()) : endMins;
          }
          const diff = effOutMins - effInMins;
          if (diff > 0) sessionMins = diff;
          const sH = String(Math.floor(sessionMins / 60)).padStart(2, '0');
          const sM = String(sessionMins % 60).padStart(2, '0');
          duration = `${sH} H ${sM} M`;
        } else {
          duration = "--";
        }

        // Location mapping
        const isRemote = clockRow.attendance_id % 3 === 1;
        location_type = isRemote ? "remote" : "office";
        location_name = isRemote 
          ? "Home Office" 
          : (clockRow.attendance_id % 3 === 2 ? "Innovation Lab" : "Main Office, Floor 4");
       } else if (matchingHoliday) {
        status = "Holiday";
      } else if (empCreatedAtStr && dateStr < empCreatedAtStr) {
        status = "N/A";
      } else if (isWeekend) {
        status = "Weekend";
      } else {
        status = "Absent";
      }

      const verifSummary = clockRow
        ? attendanceVerificationService.resolveVerificationSummary(clockRow, status)
        : { verificationStatus: null, attendanceStatus: status };
      const finalStatus = clockRow ? verifSummary.attendanceStatus : status;

      // Rejected, Expired, and Pending Verification punches must not accumulate working hours or lateness
      if (
        clockRow &&
        ['Rejected', 'Expired', 'Pending Verification'].includes(String(verifSummary.verificationStatus || ''))
      ) {
        duration = "--";
        late = "--";
        is_late = false;
      }

      return {
        attendance_id: clockRow ? clockRow.attendance_id : null,
        company_id: clockRow ? clockRow.company_id : null,
        user_id: userId,
        clock_in: clock_in,
        clock_out: clock_out,
        time_in: time_in,
        time_out: time_out,
        date: dateStr,
        status: finalStatus,
        verification_status: verifSummary.verificationStatus,
        clock_in_verification_status: clockRow ? clockRow.clock_in_verification_status : null,
        clock_out_verification_status: clockRow ? clockRow.clock_out_verification_status : null,
        clock_in_photo_url: clockRow ? clockRow.clock_in_photo_url : null,
        clock_out_photo_url: clockRow ? clockRow.clock_out_photo_url : null,
        clock_in_photo_deleted: clockRow ? Boolean(clockRow.clock_in_photo_deleted) : false,
        clock_out_photo_deleted: clockRow ? Boolean(clockRow.clock_out_photo_deleted) : false,
        approval_expires_at: clockRow ? clockRow.approval_expires_at : null,
        photo_retention_until: clockRow ? clockRow.photo_retention_until : null,
        reviewed_by_name: clockRow ? clockRow.reviewed_by_name : null,
        reviewed_at: clockRow ? clockRow.reviewed_at : null,
        review_remarks: clockRow ? clockRow.review_remarks : null,
        expired_at: clockRow ? clockRow.expired_at : null,
        expiry_reason: clockRow ? clockRow.expiry_reason : null,
        override_by_name: clockRow ? clockRow.override_by_name : null,
        override_at: clockRow ? clockRow.override_at : null,
        override_reason: clockRow ? clockRow.override_reason : null,
        original_status_before_override: clockRow ? clockRow.original_status_before_override : null,
        is_late: is_late ? 1 : 0,
        late: late,
        duration: duration,
        working_hours: duration,
        location_type: location_type,
        location_name: location_name,
        distance: clockRow ? clockRow.distance_meters : null,
        latitude: clockRow ? clockRow.clock_in_latitude : null,
        longitude: clockRow ? clockRow.clock_in_longitude : null,
        clock_in_location: clockRow ? (clockRow.location || null) : null,
        attendance_type: clockRow ? (clockRow.attendance_type || null) : null,
        is_first_clock_in: idx === firstValidClockIdx,
        is_subsequent: idx > firstValidClockIdx
      };
      };

      if (clockRowsForDate.length === 0) {
        return [createRecord(null, 0)];
      } else {
        // Display newest punch first in history logs table while preserving index relative to first clock-in
        const records = clockRowsForDate.map((row, idx) => createRecord(row, idx));
        return records.reverse();
      }
    });

    res.json({ success: true, history: formattedHistory });
  } catch (err) {
    console.error("Error fetching personal attendance history:", err);
    res.status(500).json({ success: false, error: err.message });
  }
});

// ===============================
// DASHBOARD STATS
// ===============================
async function countActionablePendingLeaveApprovals({
  userId,
  role = "",
  roleName = "",
  branch = "",
  department = "",
  companyId = null,
}) {
  const cleanUid = safeString(userId);
  if (!cleanUid) return 0;

  try {
    const compIdNum = Number.isFinite(Number(companyId)) && Number(companyId) > 0 ? Number(companyId) : null;
    const roleNamesSet = new Set();
    if (roleName) roleNamesSet.add(safeString(roleName));
    if (role) roleNamesSet.add(safeString(role));

    let resolvedBranch = safeString(branch);
    let resolvedDept = safeString(department);
    let copiedFromRoleName = "";
    let roleType = "";
    let scopeType = "";
    let approvalCompanyIds = [];

    const [profRows] = await pool.query(
      `SELECT p.user_id, p.branch, p.department, p.role AS profile_role,
              r_p.name AS profile_role_name, r_p.copied_from_role_name AS profile_copied_from,
              r_p.role_type AS profile_role_type, r_p.scope_type AS profile_scope_type,
              r_p.approval_company_ids AS profile_approval_company_ids,
              ur.role AS ur_role, r_ur.name AS ur_role_name,
              r_ur.approval_company_ids AS ur_approval_company_ids
         FROM profiles p
         LEFT JOIN roles r_p ON r_p.id = p.role_id
         LEFT JOIN LATERAL (
           SELECT ur1.role, ur1.role_id
             FROM user_role ur1
            WHERE ur1.user_id = p.user_id
            ORDER BY ur1.id DESC
            LIMIT 1
         ) ur ON TRUE
         LEFT JOIN roles r_ur ON r_ur.id = ur.role_id
        WHERE p.user_id = ? OR LOWER(p.email) = LOWER(?)
        LIMIT 1`,
      [cleanUid, cleanUid]
    );

    const prof = profRows?.[0] || null;
    const canonicalUid = safeString(prof?.user_id || cleanUid);

    if (prof) {
      if (!resolvedBranch || resolvedBranch.toLowerCase() === "all") {
        resolvedBranch = safeString(prof.branch);
      }
      if (!resolvedDept || resolvedDept.toLowerCase() === "all") {
        resolvedDept = safeString(prof.department);
      }
      [prof.profile_role, prof.profile_role_name, prof.ur_role, prof.ur_role_name]
        .map(safeString)
        .filter(Boolean)
        .forEach((n) => roleNamesSet.add(n));
      copiedFromRoleName = safeString(prof.profile_copied_from);
      roleType = safeString(prof.profile_role_type);
      scopeType = safeString(prof.profile_scope_type);
      approvalCompanyIds = Array.from(
        new Set([
          ...normalizeApprovalCompanyIds(prof.profile_approval_company_ids),
          ...normalizeApprovalCompanyIds(prof.ur_approval_company_ids),
        ])
      );
    }

    const [curRows] = compIdNum
      ? await pool.query(
          `SELECT cur.company_id, cur.department_id, r.name AS role_name,
                  r.copied_from_role_name, r.role_type, r.scope_type, r.approval_company_ids
             FROM company_user_roles cur
             JOIN roles r ON r.id = cur.role_id
            WHERE cur.user_id = ? AND cur.status = 'active'
            ORDER BY (CASE WHEN cur.company_id = ? THEN 0 ELSE 1 END), cur.is_default DESC`,
          [canonicalUid, compIdNum]
        )
      : await pool.query(
          `SELECT cur.company_id, cur.department_id, r.name AS role_name,
                  r.copied_from_role_name, r.role_type, r.scope_type, r.approval_company_ids
             FROM company_user_roles cur
             JOIN roles r ON r.id = cur.role_id
            WHERE cur.user_id = ? AND cur.status = 'active'
            ORDER BY cur.is_default DESC, cur.company_id DESC`,
          [canonicalUid]
        );

    if (Array.isArray(curRows) && curRows.length > 0) {
      const matchingCur = compIdNum
        ? curRows.filter((r) => Number(r.company_id) === compIdNum)
        : curRows;
      const effectiveCurList = matchingCur.length > 0 ? matchingCur : [curRows[0]];
      for (const cr of effectiveCurList) {
        if (cr.role_name) roleNamesSet.add(safeString(cr.role_name));
        const curIds = normalizeApprovalCompanyIds(cr.approval_company_ids);
        if (curIds.length > 0) {
          approvalCompanyIds = Array.from(new Set([...approvalCompanyIds, ...curIds]));
        }
      }
      const primaryCur = effectiveCurList[0];
      if (primaryCur) {
        if (primaryCur.copied_from_role_name) copiedFromRoleName = safeString(primaryCur.copied_from_role_name);
        if (primaryCur.role_type) roleType = safeString(primaryCur.role_type);
        if (primaryCur.scope_type) scopeType = safeString(primaryCur.scope_type);
        if ((!resolvedDept || resolvedDept.toLowerCase() === "all") && primaryCur.department_id) {
          resolvedDept = safeString(primaryCur.department_id);
        }
      }
    }

    const isCrossCompanyApproverForComp = Boolean(
      compIdNum && approvalCompanyIds.includes(compIdNum)
    );

    const effectiveCategory = classifyRoleCategory(
      roleName || Array.from(roleNamesSet)[0] || role,
      copiedFromRoleName || role,
      roleType,
      scopeType
    );
    const userCategoryRole =
      effectiveCategory && effectiveCategory !== "other" && effectiveCategory !== "employee"
        ? effectiveCategory
        : safeLower(role) || effectiveCategory;

    const companyLrFilter = getCompanyUserSqlFilterById(compIdNum, "lr.user_id");
    const [pendingLeaveRows] = await pool.query(
      `SELECT lr.leave_id,
              lr.user_id,
              COALESCE(lr.created_by, lr.user_id) AS created_by,
              COALESCE(lr.employee_id, lr.user_id) AS employee_id,
              lr.status,
              p_s.branch,
              p_s.department
         FROM leave_requests lr
         JOIN profiles p_s ON p_s.user_id = lr.user_id
        WHERE lr.status LIKE 'Pending%'
          AND p_s.status = 'Active'
          ${companyLrFilter}`
    );

    const userRoleNames = Array.from(roleNamesSet);
    let actionableCount = 0;
    for (const lr of pendingLeaveRows || []) {
      if (
        canApproverActOnPendingLeave({
          userId: canonicalUid,
          employeeId: cleanUid,
          userCategoryRole,
          userRoleNames,
          userCopiedFromRoleName: copiedFromRoleName,
          userRoleType: roleType,
          userScopeType: scopeType,
          userBranch: resolvedBranch,
          userDepartment: resolvedDept,
          isCrossCompanyApprover: isCrossCompanyApproverForComp,
          leaveRow: lr,
        })
      ) {
        actionableCount++;
      }
    }
    return actionableCount;
  } catch (err) {
    console.error("countActionablePendingLeaveApprovals error:", err);
    return 0;
  }
}

app.get("/api/pending-approvals-count", async (req, res) => {
  const userId = safeString(req.query.userId);
  const rawRoleName = safeString(req.query.roleName || req.query.role_name);
  let role = safeLower(req.query.role);
  if (role.includes('hr admin') || role === 'hr_admin' || role.includes('hr ')) role = 'hr_admin';
  else if (role.includes('md') || role.includes('managing director')) role = 'managing_director';
  else if (role.includes('branch leader') || role === 'branch_leader' || role.includes('branch manager') || role.includes('supervisor')) role = 'branch_leader';
  else if (role.includes('finance manager') || role.includes('operation manager') || role.includes('operations manager')) role = 'operation_manager';
  else if (role.includes('assure leader') || role === 'assure_leader' || role.includes('assure')) role = 'assure_leader';
  else if (role.includes('head of department') || role.includes('hod') || role === 'head_of_department') role = 'head_of_department';
  else if (role.includes('employee') || role.includes('staff') || role.includes('driver')) role = 'employee';

  const branch = safeString(req.query.branch);
  if (!userId) {
    return res.status(400).json({ success: false, error: "Missing userId" });
  }

  try {
    const rawCompanyId = req.query.company_id || req.query.companyId || req.companyId;
    let companyId = rawCompanyId ? parseInt(rawCompanyId, 10) : null;
    companyId = await resolveAssureCompanyId(req, companyId);

    const [canonicalScope, resolvedUserDepartment] = await Promise.all([
      resolveUserScope(req, userId, role),
      resolveRequesterDepartment(req, userId, safeString(req.query.department)),
    ]);

    const isOwnScope = canonicalScope === "Own Data Only";
    const hasElevatedScope =
      !isOwnScope &&
      ["Department Data Only", "Branch Data Only", "Company Staff Data", "Parent Group Data"].includes(canonicalScope);

    const pendingApprovals =
      hasElevatedScope || role !== "employee" || Boolean(rawRoleName)
        ? await countActionablePendingLeaveApprovals({
            userId,
            role,
            roleName: rawRoleName,
            branch,
            department: resolvedUserDepartment,
            companyId,
          })
        : 0;

    return res.json({ success: true, pendingApprovals });
  } catch (err) {
    console.error("Pending approvals count error:", err);
    return res.status(500).json({ success: false, error: "Failed to count pending approvals" });
  }
});

app.get("/api/dashboard-stats", async (req, res) => {
  const userId = safeString(req.query.userId);
  const rawRoleName = safeString(req.query.roleName || req.query.role_name);
  let role = safeLower(req.query.role);
    if (role.includes('hr admin') || role === 'hr_admin' || role.includes('hr ')) role = 'hr_admin';
    else if (role.includes('md') || role.includes('managing director')) role = 'managing_director';
    else if (role.includes('branch leader') || role === 'branch_leader' || role.includes('branch manager') || role.includes('supervisor')) role = 'branch_leader';
    else if (role.includes('finance manager') || role.includes('operation manager') || role.includes('operations manager')) role = 'operation_manager';
    else if (role.includes('assure leader') || role.includes('assure_leader') || role.includes('assure')) role = 'assure_leader';
    else if (role.includes('head of department') || role.includes('hod') || role === 'head_of_department') role = 'head_of_department';
    else if (role.includes('employee') || role.includes('staff') || role.includes('driver')) role = 'employee';

  const branch = safeString(req.query.branch);

  if (!userId) {
    return res.status(400).json({ success: false, error: "Missing userId" });
  }

  let queryDate = safeString(req.query.date) || null;
  if (!queryDate) {
    const now = new Date();
    const klOffset = 8 * 60; // UTC+8
    const utc = now.getTime() + (now.getTimezoneOffset() * 60000);
    const klTime = new Date(utc + (klOffset * 60000));
    const yyyy = klTime.getFullYear();
    const mm = String(klTime.getMonth() + 1).padStart(2, '0');
    const dd = String(klTime.getDate()).padStart(2, '0');
    queryDate = `${yyyy}-${mm}-${dd}`;
  }

  try {
    let adminStats = null;
    let globalRecentActivities = null;
    const rawCompanyId = req.query.company_id || req.query.companyId || req.companyId;
    let companyId = rawCompanyId ? parseInt(rawCompanyId, 10) : null;

    companyId = await resolveAssureCompanyId(req, companyId);

    // Determine user data scope dynamically (Authorization Scope ALWAYS takes priority)
    const canonicalScope = await resolveUserScope(req, userId, role);
    const isOwnScope = canonicalScope === "Own Data Only";
    const isDepartmentScope = canonicalScope === "Department Data Only";
    const isBranchScope = canonicalScope === "Branch Data Only";
    const isCompanyScope = canonicalScope === "Company Staff Data";
    const isGroupScope = canonicalScope === "Parent Group Data";
    const hasElevatedScope = !isOwnScope && (isDepartmentScope || isBranchScope || isCompanyScope || isGroupScope);
    const resolvedUserDepartment = await resolveRequesterDepartment(req, userId, safeString(req.query.department));
    const actionablePendingApprovals =
      hasElevatedScope || role !== "employee" || Boolean(rawRoleName)
        ? await countActionablePendingLeaveApprovals({
            userId,
            role,
            roleName: rawRoleName,
            branch,
            department: resolvedUserDepartment,
            companyId,
          })
        : 0;

    if (hasElevatedScope) {
      try {
        const isBranchLeader = isBranchScope;
        const isHOD = isDepartmentScope;
        const isAssureLeader = isCompanyScope;
        const department = resolvedUserDepartment;

        const companyUserFilter = getCompanyUserSqlFilterById(companyId, "user_id");
        const companyProfileFilter = getCompanyUserSqlFilterById(companyId, "p.user_id");
        const companyLrFilter = getCompanyUserSqlFilterById(companyId, "lr.user_id");
        const companyFcFilter = getCompanyUserSqlFilterById(companyId, "fc.user_id");
        const companyEalFilter = getCompanyUserSqlFilterById(companyId, "eal.user_id");

        const queryParams = [];
        let profileFilter = companyUserFilter;
        let profileAliasFilter = companyProfileFilter;
        let attendanceFilter = `AND user_id IN (SELECT p_s.user_id FROM profiles p_s WHERE p_s.status = 'Active')${companyUserFilter}`;
        let leaveAttendanceFilter = `AND lr.user_id IN (SELECT p_s.user_id FROM profiles p_s WHERE p_s.status = 'Active')${companyLrFilter}`;
        let lateFilter = `AND fc.user_id IN (SELECT p_s.user_id FROM profiles p_s WHERE p_s.status = 'Active')${companyFcFilter}`;
        let ealFilter = `AND eal.user_id IN (SELECT p_s.user_id FROM profiles p_s WHERE p_s.status = 'Active')${companyEalFilter}`;

        if (isBranchLeader) {
          const safeBranch = (branch && branch !== "All") ? branch : "INVALID_BYPASS";
          profileFilter = `${companyUserFilter} AND LOWER(branch) = LOWER(?)`;
          profileAliasFilter = `${companyProfileFilter} AND LOWER(p.branch) = LOWER(?)`;
          attendanceFilter = `AND user_id IN (SELECT p_s.user_id FROM profiles p_s WHERE LOWER(p_s.branch) = LOWER(?) AND p_s.status = 'Active')${companyUserFilter}`;
          leaveAttendanceFilter = `AND lr.user_id IN (SELECT p_s.user_id FROM profiles p_s WHERE LOWER(p_s.branch) = LOWER(?) AND p_s.status = 'Active')${companyLrFilter}`;
          lateFilter = `AND fc.user_id IN (SELECT p_s.user_id FROM profiles p_s WHERE LOWER(p_s.branch) = LOWER(?) AND p_s.status = 'Active')${companyFcFilter}`;
          ealFilter = `AND eal.user_id IN (SELECT p_s.user_id FROM profiles p_s WHERE LOWER(p_s.branch) = LOWER(?) AND p_s.status = 'Active')${companyEalFilter}`;
          queryParams.push(safeBranch);
        } else if (isHOD) {
          const safeDept = (department && department !== "All") ? department : "INVALID_BYPASS";
          const deptExpr = (col) => `LOWER(REGEXP_REPLACE(TRIM(COALESCE(${col}, '')), '\\s+department$', '', 'i')) = LOWER(REGEXP_REPLACE(TRIM(?), '\\s+department$', '', 'i'))`;
          profileFilter = `${companyUserFilter} AND ${deptExpr('department')}`;
          profileAliasFilter = `${companyProfileFilter} AND ${deptExpr('p.department')}`;
          attendanceFilter = `AND user_id IN (SELECT p_s.user_id FROM profiles p_s WHERE ${deptExpr('p_s.department')} AND p_s.status = 'Active')${companyUserFilter}`;
          leaveAttendanceFilter = `AND lr.user_id IN (SELECT p_s.user_id FROM profiles p_s WHERE ${deptExpr('p_s.department')} AND p_s.status = 'Active')${companyLrFilter}`;
          lateFilter = `AND fc.user_id IN (SELECT p_s.user_id FROM profiles p_s WHERE ${deptExpr('p_s.department')} AND p_s.status = 'Active')${companyFcFilter}`;
          ealFilter = `AND eal.user_id IN (SELECT p_s.user_id FROM profiles p_s WHERE ${deptExpr('p_s.department')} AND p_s.status = 'Active')${companyEalFilter}`;
          queryParams.push(safeDept);
        } else if (isAssureLeader) {
          // Company Staff Data scope: Can see all data in company, or filter by branch if explicitly selected
          if (branch && branch !== "All") {
            profileFilter = `${companyUserFilter} AND branch = ?`;
            profileAliasFilter = `${companyProfileFilter} AND p.branch = ?`;
            attendanceFilter = `AND user_id IN (SELECT p_s.user_id FROM profiles p_s WHERE p_s.branch = ? AND p_s.status = 'Active')${companyUserFilter}`;
            leaveAttendanceFilter = `AND lr.user_id IN (SELECT p_s.user_id FROM profiles p_s WHERE p_s.branch = ? AND p_s.status = 'Active')${companyLrFilter}`;
            lateFilter = `AND fc.user_id IN (SELECT p_s.user_id FROM profiles p_s WHERE p_s.branch = ? AND p_s.status = 'Active')${companyFcFilter}`;
            ealFilter = `AND eal.user_id IN (SELECT p_s.user_id FROM profiles p_s WHERE p_s.branch = ? AND p_s.status = 'Active')${companyEalFilter}`;
            queryParams.push(branch);
          }
        }

        const dateCondition = "?::date";
        const profileQueryParams = [queryDate, ...queryParams];

        // Check if any attendance records exist for this branch/department/general on this day
        let attendanceCheckFilter = companyUserFilter;
        let attendanceCheckParams = [queryDate];
        if (isBranchLeader) {
          const safeBranch = (branch && branch !== "All") ? branch : "INVALID_BYPASS";
          attendanceCheckFilter = `${companyUserFilter} AND user_id IN (SELECT p_s.user_id FROM profiles p_s WHERE LOWER(p_s.branch) = LOWER(?))`;
          attendanceCheckParams.push(safeBranch);
        } else if (isHOD) {
          const safeDept = (department && department !== "All") ? department : "INVALID_BYPASS";
          const deptExpr = (col) => `LOWER(REGEXP_REPLACE(TRIM(COALESCE(${col}, '')), '\\s+department$', '', 'i')) = LOWER(REGEXP_REPLACE(TRIM(?), '\\s+department$', '', 'i'))`;
          attendanceCheckFilter = `${companyUserFilter} AND user_id IN (SELECT p_s.user_id FROM profiles p_s WHERE ${deptExpr('p_s.department')})`;
          attendanceCheckParams.push(safeDept);
        } else if (isAssureLeader && branch && branch !== "All") {
          attendanceCheckFilter = `${companyUserFilter} AND user_id IN (SELECT p_s.user_id FROM profiles p_s WHERE p_s.branch = ?)`;
          attendanceCheckParams.push(branch);
        }

        const presentParams = [queryDate, queryDate, ...queryParams];
        const onLeaveParams = [queryDate, ...queryParams];
        const lateTimeStr = toSafeSqlTime(getLateThresholdTime(companyId, queryDate));
        const lateParams = [queryDate, lateTimeStr, queryDate, ...queryParams];
        const outstationParams = queryDate ? [queryDate, ...queryParams] : queryParams;

        const [
          [attendanceCheck],
          [employeeRows],
          [rawLeaveRows],
          [rawPresentRows],
          [outstationRows],
          [rawLateRows],
          [outstationTodayRows],
          [upcomingOutstationRows],
          [temporaryRows],
          [multiLocationRows],
          [recentRows],
          [companyLeaveDays],
          [upcomingCompanyLeaveRows],
          [allActiveProfiles],
          [clockedInRows],
          branchZoneMap,
        ] = await Promise.all([
          pool.query(
            `SELECT COUNT(*) AS count FROM attendances WHERE DATE(clock_in) = ?::date${attendanceCheckFilter}`,
            attendanceCheckParams
          ),
          pool.query(
            `SELECT COUNT(*) AS total_employees FROM profiles WHERE status = 'Active' AND (created_at IS NULL OR (created_at AT TIME ZONE 'Asia/Kuala_Lumpur')::date <= ${dateCondition}::date) ${profileFilter}`,
            profileQueryParams
          ),
          pool.query(
            `SELECT lr.user_id, lr.leave_type, lr.reason, lr.cuti_ganti_tarikh, lr.start_date, lr.end_date
             FROM leave_requests lr
             JOIN profiles p ON p.user_id = lr.user_id
             WHERE lr.status = 'Approved' AND ${dateCondition} BETWEEN DATE(lr.start_date) AND DATE(lr.end_date) ${leaveAttendanceFilter}`,
            onLeaveParams
          ),
          pool.query(
            `SELECT DISTINCT user_id FROM attendances 
             WHERE DATE(clock_in) = ${dateCondition} 
             AND COALESCE(verification_status, 'Approved') NOT IN ('Rejected', 'Expired', 'Pending Verification')
             AND user_id NOT IN (SELECT user_id FROM outstation_assignments WHERE status != 'Cancelled' AND ${dateCondition} BETWEEN (start_date AT TIME ZONE 'Asia/Kuala_Lumpur')::date AND (end_date AT TIME ZONE 'Asia/Kuala_Lumpur')::date)
             ${attendanceFilter}`,
            presentParams
          ),
          pool.query(
            `SELECT COUNT(DISTINCT user_id) AS outstation FROM outstation_assignments WHERE status != 'Cancelled' AND ${dateCondition} BETWEEN (start_date AT TIME ZONE 'Asia/Kuala_Lumpur')::date AND (end_date AT TIME ZONE 'Asia/Kuala_Lumpur')::date ${attendanceFilter}`,
            onLeaveParams
          ),
          pool.query(
            `WITH first_clocks AS (
               SELECT user_id, MIN(clock_in) AS first_clock_in
               FROM attendances
               WHERE DATE(clock_in) = ${dateCondition}
                 AND COALESCE(verification_status, 'Approved') NOT IN ('Rejected', 'Expired', 'Pending Verification')
               GROUP BY user_id
             )
             SELECT DISTINCT fc.user_id 
             FROM first_clocks fc
             WHERE (fc.first_clock_in AT TIME ZONE 'Asia/Kuala_Lumpur')::time > ?::time 
             AND NOT EXISTS (
               SELECT 1 FROM outstation_assignments oa 
               WHERE oa.user_id = fc.user_id AND oa.status != 'Cancelled' 
               AND ${dateCondition} BETWEEN (oa.start_date AT TIME ZONE 'Asia/Kuala_Lumpur')::date AND (oa.end_date AT TIME ZONE 'Asia/Kuala_Lumpur')::date
             )
             ${lateFilter}`,
            lateParams
          ),
          pool.query(
            `SELECT DISTINCT user_id FROM outstation_assignments WHERE status != 'Cancelled' AND ${dateCondition} BETWEEN (start_date AT TIME ZONE 'Asia/Kuala_Lumpur')::date AND (end_date AT TIME ZONE 'Asia/Kuala_Lumpur')::date ${attendanceFilter}`,
            outstationParams
          ),
          pool.query(
            `SELECT COUNT(DISTINCT user_id) AS upcoming_outstation FROM outstation_assignments WHERE status != 'Cancelled' AND (start_date AT TIME ZONE 'Asia/Kuala_Lumpur')::date > ${dateCondition} ${attendanceFilter}`,
            outstationParams
          ),
          pool.query(
            `SELECT COUNT(DISTINCT user_id) AS total_temporary FROM employee_work_assignment WHERE status = 'Active' AND ${dateCondition} BETWEEN (start_date AT TIME ZONE 'Asia/Kuala_Lumpur')::date AND (end_date AT TIME ZONE 'Asia/Kuala_Lumpur')::date ${attendanceFilter}`,
            onLeaveParams
          ),
          pool.query(
            `SELECT COUNT(DISTINCT eal.user_id) AS total_multi_location FROM employee_allowed_locations eal JOIN profiles p ON p.user_id = eal.user_id WHERE eal.allowed_branch != p.branch ${ealFilter}`,
            [...queryParams]
          ),
          pool.query(
            `
            SELECT p.full_name AS name, 'Leave' AS action, CONCAT('Leave ', lr.status) AS status, TO_CHAR(lr.created_at, 'HH12:MI AM') AS time
            FROM leave_requests lr
            JOIN profiles p ON p.user_id = lr.user_id
            ${profileAliasFilter ? "WHERE 1=1 " + profileAliasFilter : ""}
            ORDER BY lr.created_at DESC LIMIT 5
            `,
            queryParams
          ),
          pool.query(
            `SELECT * FROM company_leave_calendar WHERE status = 'Active' AND ?::date BETWEEN (start_date AT TIME ZONE 'Asia/Kuala_Lumpur')::date AND (end_date AT TIME ZONE 'Asia/Kuala_Lumpur')::date`,
            [queryDate]
          ),
          pool.query(
            `SELECT * FROM company_leave_calendar WHERE status = 'Active' AND DATE(end_date) >= ?::date ORDER BY start_date ASC LIMIT 1`,
            [queryDate]
          ),
          pool.query(
            `SELECT user_id, branch, department FROM profiles WHERE status = 'Active' AND (created_at IS NULL OR (created_at AT TIME ZONE 'Asia/Kuala_Lumpur')::date <= ${dateCondition}::date) ${getAttendanceTrackedProfileSql("")} ${profileFilter}`,
            profileQueryParams
          ),
          pool.query(
            `SELECT user_id, verification_status, clock_in_verification_status, clock_out_verification_status
             FROM attendances WHERE DATE(clock_in) = ${dateCondition} ${attendanceFilter}`,
            onLeaveParams
          ),
          getBranchZoneMap(companyId),
        ]);

        const totalDayAttendances = parseInt(attendanceCheck[0].count || 0);
        const hasRecords = totalDayAttendances > 0;
        const activeOnLeaveUsers = rawLeaveRows.filter(lr => isEmployeeOnLeaveOnDate(lr, queryDate));
        const onLeaveUserIdsSet = new Set(activeOnLeaveUsers.map(lr => lr.user_id));
        const onLeaveRows = Array.from(onLeaveUserIdsSet).map(uid => ({ user_id: uid }));
        const presentRows = rawPresentRows.filter(r => !onLeaveUserIdsSet.has(r.user_id));
        const lateArrivalsCount = rawLateRows.filter(r => !onLeaveUserIdsSet.has(r.user_id)).length;
        const lateRows = [{ late_arrivals: lateArrivalsCount }];
        const pendingRows = [{ pending_approvals: actionablePendingApprovals }];

        const clockedInSet = new Set();
        const rejectedOrExpiredSet = new Set();
        clockedInRows.forEach(r => {
          const verifSummary = attendanceVerificationService.resolveVerificationSummary(r, 'Present');
          const vStatus = verifSummary.verificationStatus;
          if (vStatus === 'Rejected' || vStatus === 'Expired') {
            rejectedOrExpiredSet.add(r.user_id);
          } else {
            clockedInSet.add(r.user_id);
          }
        });

        const personalLeaveSet = onLeaveUserIdsSet;
        const outstationSet = new Set(outstationTodayRows.map(r => r.user_id));

        let companyLeaveCount = 0;
        let restDayCount = 0;
        let absentCount = 0;

        const dateParts = queryDate.split('-');
      const queryDateObj = new Date(parseInt(dateParts[0]), parseInt(dateParts[1])-1, parseInt(dateParts[2]));

      allActiveProfiles.forEach(p => {
        const uid = p.user_id;
        const isClockedIn = clockedInSet.has(uid);
        const isRejectedOrExpired = !isClockedIn && rejectedOrExpiredSet.has(uid);
        const isPersonalLeave = personalLeaveSet.has(uid);
        const isOutstation = outstationSet.has(uid);
        
        const userZone = branchZoneMap.get(p.branch) || 'ZONE_B';
        const isRestDay = checkIsWeekend(userZone, queryDateObj);
        
        if (isRestDay && !isClockedIn && !isPersonalLeave && !isOutstation && !isRejectedOrExpired) {
          restDayCount++;
        }

        let isCompanyLeave = false;
        if (!isClockedIn && !isPersonalLeave && !isOutstation) {
          isCompanyLeave = companyLeaveDays.some(cl => {
            if (cl.applies_to === 'all') return true;
            if (cl.applies_to === 'branch' && cl.branch_id) {
              return safeArraySplit(cl.branch_id).includes(p.branch);
            }
            if (cl.applies_to === 'department' && cl.department_id) {
              const depts = safeArraySplit(cl.department_id);
              const normEmpDept = safeLower(p.department).replace(/\bdepartment\b/g, '').trim();
              return depts.some(d => {
                const normClDept = d.toLowerCase().replace(/\bdepartment\b/g, '').trim();
                return normEmpDept === normClDept || p.department === d;
              });
            }
            return false;
          });
          if (isCompanyLeave) {
            companyLeaveCount++;
          }
        }

        // Count as absent if explicitly Rejected/Expired (even on rest day), OR if working day with no valid/pending clock-in, leave, outstation, or company leave
        if (isRejectedOrExpired && !isPersonalLeave && !isOutstation && !isCompanyLeave) {
          absentCount++;
        } else if (!isRestDay && !isClockedIn && !isPersonalLeave && !isOutstation && !isCompanyLeave) {
          absentCount++;
        }
      });

      const matchingActiveCompanyLeave = companyLeaveDays.length > 0 ? (
        companyLeaveDays.find(cl => {
          if (cl.applies_to === 'all') return true;
          if (isBranchLeader && branch && cl.applies_to === 'branch' && cl.branch_id) {
            return safeArraySplit(cl.branch_id).includes(branch);
          }
          if (isHOD && department && cl.applies_to === 'department' && cl.department_id) {
            const depts = safeArraySplit(cl.department_id);
            const normDept = safeLower(department).replace(/\bdepartment\b/g, '').trim();
            return depts.some(d => d.toLowerCase().replace(/\bdepartment\b/g, '').trim() === normDept || department === d);
          }
          return cl.applies_to === 'all';
        }) || companyLeaveDays[0]
      ) : null;

      adminStats = {
        totalEmployees: parseInt(employeeRows[0].total_employees || 0),
        presentToday: presentRows.length,
        onLeave: onLeaveRows.length,
        outstation: parseInt(outstationRows[0].outstation || 0),
        lateArrivals: parseInt(lateRows[0].late_arrivals || 0),
        pendingApprovals: parseInt(pendingRows[0].pending_approvals || 0),
        companyLeave: companyLeaveCount,
        activeCompanyLeave: matchingActiveCompanyLeave,
        upcomingCompanyLeave: upcomingCompanyLeaveRows.length > 0 ? upcomingCompanyLeaveRows[0] : null,
        outstationToday: outstationTodayRows.length,
        upcomingOutstation: parseInt(upcomingOutstationRows[0].upcoming_outstation || 0),
        absentToday: absentCount,
        restDayToday: restDayCount,
        hasRecords: totalDayAttendances > 0 || companyLeaveCount > 0 || onLeaveRows.length > 0 || outstationTodayRows.length > 0 || absentCount > 0 || restDayCount > 0,
        totalTemporary: parseInt(temporaryRows[0].total_temporary || 0),
        totalMultiLocation: parseInt(multiLocationRows[0].total_multi_location || 0),
      };
      globalRecentActivities = recentRows;
      } catch (adminErr) {
        console.error("Dashboard Admin Stats Error:", adminErr);
      }
    }

    const personalCompUserFilter = getCompanyUserSqlFilterById(companyId, "user_id");
    const personalCompPFilter = getCompanyUserSqlFilterById(companyId, "p.user_id");
    const personalCompLrFilter = getCompanyUserSqlFilterById(companyId, "lr.user_id");
    const personalCompLbaFilter = getCompanyUserSqlFilterById(companyId, "lba.employee_id");
    const personalCompOaFilter = getCompanyUserSqlFilterById(companyId, "oa.user_id");

    // 1. TODAY ATTENDANCE STATUS
    const [todayRows] = await pool.query(
      `
      SELECT clock_in, clock_out, location, attendance_type, distance_meters, clock_in_latitude, clock_in_longitude, clock_out_latitude, clock_out_longitude,
             verification_status, clock_in_verification_status, clock_out_verification_status,
             TO_CHAR(clock_in AT TIME ZONE 'Asia/Kuala_Lumpur', 'HH12:MI AM') AS clock_in_time, 
             TO_CHAR(clock_out AT TIME ZONE 'Asia/Kuala_Lumpur', 'HH12:MI AM') AS clock_out_time
      FROM attendances WHERE user_id = ? ${personalCompUserFilter} AND DATE(clock_in) = ?::date ORDER BY clock_in DESC LIMIT 1
      `,
      [userId, queryDate]
    );

    let todayStatus = "Absent";
    const [empProfileZone] = await pool.query(
      `SELECT b.operating_zone, b.company_id FROM branches b JOIN profiles p ON b.code = p.branch WHERE p.user_id = ? ${personalCompPFilter}`,
      [userId]
    );
    if (empProfileZone.length > 0) {
      const zone = empProfileZone[0].operating_zone || 'ZONE_B';
      const dateParts = queryDate.split('-');
      const queryDateObj = new Date(parseInt(dateParts[0]), parseInt(dateParts[1])-1, parseInt(dateParts[2]));
      if (checkIsWeekend(zone, queryDateObj)) {
        todayStatus = "Rest Day";
      }
    }
    let clockInTime = "--:--";
    let clockOutTime = "--:--";
    let todayStatusTime = "--:--";
    let distanceMeters = todayRows.length > 0 && todayRows[0].distance_meters !== null ? todayRows[0].distance_meters : null;
    let attendanceLocation = todayRows.length > 0 && todayRows[0].location ? todayRows[0].location : null;
    let workingHours = "0 H 00 M";
    let attendanceLat = todayRows.length > 0 && todayRows[0].clock_in_latitude != null ? Number(todayRows[0].clock_in_latitude) : null;
    let attendanceLng = todayRows.length > 0 && todayRows[0].clock_in_longitude != null ? Number(todayRows[0].clock_in_longitude) : null;
    if (todayRows.length > 0 && todayRows[0].clock_in && todayRows[0].clock_out) {
      const inMs = new Date(todayRows[0].clock_in).getTime();
      const outMs = new Date(todayRows[0].clock_out).getTime();
      if (outMs > inMs) {
        const totalMins = Math.round((outMs - inMs) / 60000);
        const hrs = Math.floor(totalMins / 60);
        const mins = totalMins % 60;
        workingHours = `${hrs} H ${String(mins).padStart(2, '0')} M`;
      }
    } else if (todayRows.length > 0 && todayRows[0].clock_in && !todayRows[0].clock_out) {
      workingHours = "In Progress";
    }
    const displayBranch = attendanceLocation || (empProfileZone && empProfileZone[0]?.operating_zone ? "HQ" : "HQ");
    const [bCoord] = await pool.query("SELECT latitude, longitude, name FROM branches WHERE code = ? OR name = ? LIMIT 1", [displayBranch, displayBranch]);
    const finalLat = attendanceLat != null ? attendanceLat : (bCoord.length > 0 && bCoord[0].latitude != null ? Number(bCoord[0].latitude) : 4.6778);
    const finalLng = attendanceLng != null ? attendanceLng : (bCoord.length > 0 && bCoord[0].longitude != null ? Number(bCoord[0].longitude) : 10.78758646);
    const finalBranchName = (bCoord.length > 0 && bCoord[0].name) ? bCoord[0].name : displayBranch;
    const attendanceLocationFormatted = `${finalBranchName} ( ${Number(finalLat).toFixed(4)}, ${Number(finalLng).toFixed(8)} )`;
    let attendanceType = todayRows.length > 0 && todayRows[0].attendance_type ? todayRows[0].attendance_type : null;

    if (todayRows.length > 0) {
      const record = todayRows[0];
      clockInTime = record.clock_in_time || "--:--";
      
      let isLate = false;
      if (record.clock_in) {
        const empCompanyId = getEmployeeCompanyId(userId) || empProfileZone[0]?.company_id || companyId || 1;
        const lateness = isAttendanceLate(record.clock_in, empCompanyId, queryDate);
        isLate = lateness.isLate;
      }

      if (record.clock_in && record.clock_out === null) {
        todayStatus = isLate ? "Present (Late)" : "Present (On Time)";
        todayStatusTime = clockInTime;
      } else if (record.clock_out) {
        // Evaluate work hours for early clock out
        let isEarly = false;
        const diffMs = new Date(record.clock_out).getTime() - new Date(record.clock_in).getTime();
        const workHrsNum = diffMs / (1000 * 60 * 60);
        if (workHrsNum < 8.0) isEarly = true;

        todayStatus = isEarly ? "Clocked Out Early" : "Clocked Out";
        clockOutTime = record.clock_out_time || "--:--";
        todayStatusTime = clockOutTime;
      }

      const verifSummary = attendanceVerificationService.resolveVerificationSummary(record, todayStatus);
      if (['Rejected', 'Expired', 'Pending Verification'].includes(verifSummary.verificationStatus)) {
        todayStatus = verifSummary.attendanceStatus;
        workingHours = "0 H 00 M";
      }
    }

    // Check temporary assignment active today
    const [tempAssignmentRows] = await pool.query(
      `SELECT location, start_date, end_date FROM employee_work_assignment WHERE user_id = ? ${personalCompUserFilter} AND status = 'Active' AND ?::date BETWEEN (start_date AT TIME ZONE 'Asia/Kuala_Lumpur')::date AND COALESCE((end_date AT TIME ZONE 'Asia/Kuala_Lumpur')::date, '2099-12-31'::date) LIMIT 1`,
      [userId, queryDate]
    );
    const activeTemporaryAssignment = tempAssignmentRows.length > 0 ? tempAssignmentRows[0] : null;

    // Check allowed locations (multi location)
    const [allowedLocationsRows] = await pool.query(
      `SELECT allowed_branch FROM employee_allowed_locations WHERE user_id = ? ${personalCompUserFilter}`,
      [userId]
    );
    const isMultiLocation = allowedLocationsRows.length > 0;

    // OVERRIDE IF ON LEAVE TODAY
    const [rawOnLeaveTodayRows] = await pool.query(
      `SELECT status, leave_type, reason, cuti_ganti_tarikh, start_date, end_date FROM leave_requests WHERE user_id = ? ${personalCompUserFilter} AND status = 'Approved' AND ?::date BETWEEN (start_date AT TIME ZONE 'Asia/Kuala_Lumpur')::date AND (end_date AT TIME ZONE 'Asia/Kuala_Lumpur')::date`,
      [userId, queryDate]
    );
    const onLeaveTodayRows = rawOnLeaveTodayRows.filter(lr => isEmployeeOnLeaveOnDate(lr, queryDate));

    let onLeaveType = null;
    if (onLeaveTodayRows.length > 0) {
      todayStatus = "On Leave";
      todayStatusTime = "--:--";
      onLeaveType = onLeaveTodayRows[0].leave_type;
    }

    // OVERRIDE IF COMPANY LEAVE TODAY (Highest priority)
    const [empProfile] = await pool.query(
      `SELECT 
         p.branch, 
         p.department,
         p.created_at,
         ${getEffectiveAnnualEntitlementSql("p")} AS annual_leave_entitlement,
         COALESCE((SELECT SUM(adjustment_days) FROM leave_balance_adjustments WHERE employee_id = p.user_id AND UPPER(leave_type) IN ('ANNUAL LEAVE', 'ANNUAL & EMERGENCY LEAVE', 'ANNUAL/EMERGENCY LEAVE', 'CUTI TAHUNAN') AND COALESCE(year, EXTRACT(YEAR FROM COALESCE(created_at, CURRENT_TIMESTAMP))::int) = EXTRACT(YEAR FROM CURRENT_DATE)::int), 0)::float AS annual_adjustment
       FROM profiles p WHERE p.user_id = ? ${personalCompPFilter}`,
      [userId]
    );
    let companyLeaveCountCurrentMonth = 0;
    let isAllStaffCompanyLeaveToday = false;
    let isOutstationToday = false;
    let outstationDestination = null;
    
    if (empProfile.length > 0) {
      const p = empProfile[0];
      const [companyLeaveTodayRows] = await pool.query(
        `SELECT * FROM company_leave_calendar WHERE status = 'Active' AND ?::date BETWEEN (start_date AT TIME ZONE 'Asia/Kuala_Lumpur')::date AND (end_date AT TIME ZONE 'Asia/Kuala_Lumpur')::date`,
        [queryDate]
      );
      const matchingLeave = companyLeaveTodayRows.find(cl => {
        if (cl.applies_to === 'all') return true;
        if (cl.applies_to === 'branch' && cl.branch_id) {
          return safeArraySplit(cl.branch_id).includes(p.branch);
        }
        if (cl.applies_to === 'department' && cl.department_id) {
          const depts = safeArraySplit(cl.department_id);
          const normEmpDept = safeLower(p.department).replace(/\bdepartment\b/g, '').trim();
          return depts.some(d => {
            const normClDept = d.toLowerCase().replace(/\bdepartment\b/g, '').trim();
            return normEmpDept === normClDept || p.department === d;
          });
        }
        return false;
      });
      if (matchingLeave) {
        todayStatus = "Company Leave";
        todayStatusTime = "--:--";
        if (matchingLeave.applies_to === 'all') {
          isAllStaffCompanyLeaveToday = true;
        }
      }

      // OVERRIDE IF ON OUTSTATION TODAY
      const [onOutstationTodayRows] = await pool.query(
        `SELECT destination FROM outstation_assignments WHERE user_id = ? AND status != 'Cancelled' AND ?::date BETWEEN (start_date AT TIME ZONE 'Asia/Kuala_Lumpur')::date AND (end_date AT TIME ZONE 'Asia/Kuala_Lumpur')::date`,
        [userId, queryDate]
      );
  
      if (onOutstationTodayRows.length > 0 && !matchingLeave) {
        isOutstationToday = true;
        outstationDestination = onOutstationTodayRows[0].destination;
        if (todayRows.length > 0) {
            todayStatus = todayRows[0].clock_out ? "Clocked Out (Outstation)" : "Clocked In (Outstation)";
        } else {
            todayStatus = "Outstation";
            todayStatusTime = "--:--";
        }
      }

      // Count Company Leaves in the current month up to queryDate
      const [coLeaves] = await pool.query(
        `SELECT start_date, end_date, applies_to, branch_id, department_id 
         FROM company_leave_calendar 
         WHERE status = 'Active' 
         AND (
           ((start_date AT TIME ZONE 'Asia/Kuala_Lumpur')::date BETWEEN DATE_TRUNC('month', ?::date) AND ?::date)
           OR ((end_date AT TIME ZONE 'Asia/Kuala_Lumpur')::date BETWEEN DATE_TRUNC('month', ?::date) AND ?::date)
           OR (DATE_TRUNC('month', ?::date) BETWEEN (start_date AT TIME ZONE 'Asia/Kuala_Lumpur')::date AND (end_date AT TIME ZONE 'Asia/Kuala_Lumpur')::date)
         )`,
        [queryDate, queryDate, queryDate, queryDate, queryDate]
      );

      const dateObj = new Date(queryDate);
      const currentYear = dateObj.getFullYear();
      const currentMonth = dateObj.getMonth(); // 0-indexed
      const todayDay = dateObj.getDate();

      for (let d = 1; d <= todayDay; d++) {
        const checkDate = new Date(currentYear, currentMonth, d);
        const checkYear = checkDate.getFullYear();
        const checkMonth = String(checkDate.getMonth() + 1).padStart(2, '0');
        const checkDay = String(checkDate.getDate()).padStart(2, '0');
        const checkDateStr = `${checkYear}-${checkMonth}-${checkDay}`;

        const isCoLeave = coLeaves.some(cl => {
          const start = new Date(cl.start_date);
          const startStr = `${start.getFullYear()}-${String(start.getMonth() + 1).padStart(2, '0')}-${String(start.getDate()).padStart(2, '0')}`;
          const end = new Date(cl.end_date);
          const endStr = `${end.getFullYear()}-${String(end.getMonth() + 1).padStart(2, '0')}-${String(end.getDate()).padStart(2, '0')}`;
          
          if (checkDateStr >= startStr && checkDateStr <= endStr) {
            if (cl.applies_to === 'all') return true;
            if (cl.applies_to === 'branch' && cl.branch_id) {
              return safeArraySplit(cl.branch_id).includes(p.branch);
            }
            if (cl.applies_to === 'department' && cl.department_id) {
              const depts = safeArraySplit(cl.department_id);
              const normEmpDept = safeLower(p.department).replace(/\bdepartment\b/g, '').trim();
              return depts.some(d => {
                const normClDept = d.toLowerCase().replace(/\bdepartment\b/g, '').trim();
                return normEmpDept === normClDept || p.department === d;
              });
            }
          }
          return false;
        });

        if (isCoLeave) {
          companyLeaveCountCurrentMonth++;
        }
      }
    }

    // 2. MONTHLY ATTENDANCE RATE
    const [monthlyRows] = await pool.query(
      `SELECT COUNT(DISTINCT DATE(clock_in)) AS days_present FROM attendances WHERE user_id = ? ${personalCompUserFilter} AND COALESCE(verification_status, 'Approved') NOT IN ('Rejected', 'Expired', 'Pending Verification') AND EXTRACT(YEAR FROM clock_in) = EXTRACT(YEAR FROM ?::date) AND EXTRACT(MONTH FROM clock_in) = EXTRACT(MONTH FROM ?::date)`,
      [userId, queryDate, queryDate]
    );

    const daysPresent = parseInt(monthlyRows[0].days_present || 0);
    
    const dateObj = new Date(queryDate);
    const currentYearNum = dateObj.getFullYear();
    const currentMonthNum = dateObj.getMonth();
    const todayDayNum = dateObj.getDate();
    let totalWorkingDaysPassed = 0;
    
    const branchZoneMap = await getBranchZoneMap();
    const userZone = branchZoneMap.get(branch) || 'ZONE_B';

    const empCreatedDate = getEmpCreatedDateStr(empProfile[0]?.created_at);
    let startDayNum = 1;
    if (empCreatedDate) {
      const [cYear, cMonth, cDay] = empCreatedDate.split('-').map(Number);
      if (currentYearNum === cYear && (currentMonthNum + 1) === cMonth) {
        startDayNum = Math.max(1, cDay);
      } else if (currentYearNum < cYear || (currentYearNum === cYear && (currentMonthNum + 1) < cMonth)) {
        startDayNum = todayDayNum + 1; // Created in future month
      }
    }

    for (let d = startDayNum; d <= todayDayNum; d++) {
      const checkDate = new Date(currentYearNum, currentMonthNum, d);
      const isWeekendDay = checkIsWeekend(userZone, checkDate);
      if (!isWeekendDay) {
        totalWorkingDaysPassed++;
      }
    }
    
    const totalDaysExcludingCoLeave = Math.max(totalWorkingDaysPassed - companyLeaveCountCurrentMonth, 1);
    const attendanceRate = empProfile.length > 0 ? Math.min(100, Math.round((daysPresent / totalDaysExcludingCoLeave) * 100)) : 0;

    // 3. PENDING LEAVES & LEAVE BALANCE (Strictly Annual & Emergency Leave Only)
    const [leaveRows] = await pool.query(
      `SELECT COALESCE(SUM(days), 0) AS used_days FROM leave_requests 
       WHERE user_id = ? ${personalCompUserFilter}
       AND status = 'Approved'
       AND EXTRACT(YEAR FROM start_date) = EXTRACT(YEAR FROM CURRENT_DATE)
       AND (
         UPPER(leave_type) IN ('CUTI TAHUNAN', 'ANNUAL LEAVE', 'ANNUAL/EMERGENCY LEAVE', 'ANNUAL & EMERGENCY LEAVE', 'KECEMASAN', 'EMERGENCY')
       )`,
      [userId]
    );
    const quotaLeavesUsed = parseFloat(leaveRows[0].used_days || 0);
    const empData = empProfile[0] || {};
    const baseEntitlement = empProfile.length > 0 ? parseFloat(empData.annual_leave_entitlement ?? 14) : 0;
    const annualAdjustment = empProfile.length > 0 ? parseFloat(empData.annual_adjustment || 0) : 0;
    const totalEntitlement = Math.max(baseEntitlement + annualAdjustment, 0);
    const leaveBalance = empProfile.length > 0 ? Math.max(totalEntitlement - quotaLeavesUsed, 0) : 0;

    void autoRejectPendingLeaves().catch(() => {});
    const [pendingRows] = await pool.query(
      `SELECT COUNT(*) AS pending FROM leave_requests WHERE user_id = ? ${personalCompUserFilter} AND status LIKE 'Pending%'`,
      [userId]
    );
    const pendingLeaves = parseInt(pendingRows[0].pending || 0);

    // 4. RECENT ACTIVITIES — Role-scoped Activity Intelligence Feed
    // ── Layer 1: MY ACTIVITY (all roles) ────────────────────────────────────
    const [myAttendanceRows] = await pool.query(
      `WITH acts AS (
        SELECT 'attendance' AS type,
          'You' AS actor,
          'Clocked In' AS action,
          NULL AS target,
          NULL AS context,
          TO_CHAR(clock_in AT TIME ZONE 'Asia/Kuala_Lumpur', 'HH12:MI AM') AS time,
          clock_in AS sort_time,
          'Present' AS badge
        FROM attendances
        WHERE user_id = ? ${personalCompUserFilter} AND clock_in IS NOT NULL
          AND DATE(clock_in AT TIME ZONE 'Asia/Kuala_Lumpur') = ?::date
        UNION ALL
        SELECT 'attendance', 'You', 'Clocked Out', NULL, NULL,
          TO_CHAR(clock_out AT TIME ZONE 'Asia/Kuala_Lumpur', 'HH12:MI AM'),
          clock_out, 'Clocked Out'
        FROM attendances
        WHERE user_id = ? ${personalCompUserFilter} AND clock_out IS NOT NULL
          AND DATE(clock_out AT TIME ZONE 'Asia/Kuala_Lumpur') = ?::date
        UNION ALL
        SELECT 'approval' AS type, 'Your Leave Request' AS actor,
          CASE WHEN la.status = 'Approved' THEN 'was Approved' ELSE 'was Rejected' END AS action,
          NULL AS target,
          CASE WHEN lr.leave_type = 'Replacement Leave' OR lr.leave_type = 'Cuti Ganti' THEN CASE WHEN lr.start_date = lr.end_date THEN CONCAT(lr.leave_type, ' • ', TO_CHAR(lr.start_date, 'DD/MM/YYYY'), ' • ', lr.days, ' Days') ELSE CONCAT(lr.leave_type, ' • ', TO_CHAR(lr.start_date, 'DD/MM/YYYY'), ' and ', TO_CHAR(lr.end_date, 'DD/MM/YYYY'), ' • ', lr.days, ' Days') END ELSE CASE WHEN lr.start_date = lr.end_date THEN CONCAT(lr.leave_type, ' • ', TO_CHAR(lr.start_date, 'DD/MM/YYYY'), ' • ', lr.days, ' Days') ELSE CONCAT(lr.leave_type, ' • ', TO_CHAR(lr.start_date, 'DD/MM/YYYY'), ' - ', TO_CHAR(lr.end_date, 'DD/MM/YYYY'), ' • ', lr.days, ' Days') END END AS context,
          TO_CHAR(la.created_at AT TIME ZONE 'Asia/Kuala_Lumpur', 'HH12:MI AM') AS time,
          la.created_at AS sort_time,
          UPPER(la.status) AS badge
        FROM leave_approvals la
        JOIN leave_requests lr ON lr.leave_id = la.leave_id
        LEFT JOIN profiles approver ON approver.user_id = la.approver_id
        WHERE lr.user_id = ? ${personalCompLrFilter}
          AND DATE(la.created_at AT TIME ZONE 'Asia/Kuala_Lumpur') = ?::date
        UNION ALL
        SELECT 'leave' AS type, 'Your leave balance' AS actor,
          CASE WHEN lba.adjustment_days < 0 THEN 'was deducted' ELSE 'was added' END AS action,
          NULL AS target,
          CONCAT(lba.leave_type, ' • ', lba.adjustment_days, ' Days (', lba.reason, ')') AS context,
          TO_CHAR(lba.created_at AT TIME ZONE 'Asia/Kuala_Lumpur', 'HH12:MI AM') AS time,
          lba.created_at AS sort_time,
          'Adjustment' AS badge
        FROM leave_balance_adjustments lba
        WHERE lba.employee_id = ? ${personalCompLbaFilter}
          AND DATE(lba.created_at AT TIME ZONE 'Asia/Kuala_Lumpur') = ?::date
        UNION ALL
        SELECT
          CASE WHEN type = 'reminder' THEN 'note' ELSE 'note' END,
          'You',
          CASE WHEN type = 'reminder' THEN 'added a reminder' ELSE 'added a note' END,
          NULL, note_text,
          TO_CHAR(created_at AT TIME ZONE 'Asia/Kuala_Lumpur', 'HH12:MI AM'),
          created_at,
          CASE WHEN type = 'reminder' THEN 'Reminder' ELSE 'Note' END
        FROM personal_notes WHERE user_id = ? ${personalCompUserFilter}
          AND DATE(created_at AT TIME ZONE 'Asia/Kuala_Lumpur') = ?::date
        UNION ALL
        SELECT 'outstation' AS type,
          'You' AS actor,
          'have been assigned to an upcoming outstation' AS action,
          NULL AS target,
          CONCAT('for event ', COALESCE(NULLIF(TRIM(oa.project), ''), NULLIF(TRIM(oa.meeting_title), ''), NULLIF(TRIM(oa.purpose), ''), 'Outstation Trip'), ' at ', oa.destination, ' from ', TO_CHAR(oa.start_date, 'DD/MM/YYYY'), ' - ', TO_CHAR(oa.end_date, 'DD/MM/YYYY')) AS context,
          TO_CHAR(oa.created_at AT TIME ZONE 'Asia/Kuala_Lumpur', 'HH12:MI AM') AS time,
          oa.created_at AS sort_time,
          'Assigned' AS badge
        FROM outstation_assignments oa
        WHERE oa.user_id = ? ${personalCompOaFilter}
          AND DATE(oa.created_at AT TIME ZONE 'Asia/Kuala_Lumpur') = ?::date
        UNION ALL
        SELECT type, actor, action, target, context,
          TO_CHAR(created_at AT TIME ZONE 'Asia/Kuala_Lumpur', 'HH12:MI AM') AS time,
          created_at AS sort_time,
          'Cancelled' AS badge
        FROM activity_logs
        WHERE user_id = ? ${personalCompUserFilter}
          AND DATE(created_at AT TIME ZONE 'Asia/Kuala_Lumpur') = ?::date
        UNION ALL
        SELECT 'leave' AS type,
          'You' AS actor,
          'submitted a Leave Request' AS action,
          NULL AS target,
          CASE WHEN lr.leave_type = 'Replacement Leave' OR lr.leave_type = 'Cuti Ganti' THEN CASE WHEN lr.start_date = lr.end_date THEN CONCAT(lr.leave_type, ' • ', TO_CHAR(lr.start_date, 'DD/MM/YYYY'), ' • ', lr.days, ' Day') ELSE CONCAT(lr.leave_type, ' • ', TO_CHAR(lr.start_date, 'DD/MM/YYYY'), ' and ', TO_CHAR(lr.end_date, 'DD/MM/YYYY'), ' • ', lr.days, ' Day') END ELSE CASE WHEN lr.start_date = lr.end_date THEN CONCAT(lr.leave_type, ' • ', TO_CHAR(lr.start_date, 'DD/MM/YYYY'), ' • ', lr.days, ' Day') ELSE CONCAT(lr.leave_type, ' • ', TO_CHAR(lr.start_date, 'DD/MM/YYYY'), ' - ', TO_CHAR(lr.end_date, 'DD/MM/YYYY'), ' • ', lr.days, ' Day') END END AS context,
          TO_CHAR(lr.created_at AT TIME ZONE 'Asia/Kuala_Lumpur', 'HH12:MI AM') AS time,
          lr.created_at AS sort_time,
          'Pending' AS badge
        FROM leave_requests lr
        WHERE lr.user_id = ? ${personalCompLrFilter}
          AND DATE(lr.created_at AT TIME ZONE 'Asia/Kuala_Lumpur') = ?::date
      )
      SELECT type, actor, action, target, context, time, badge FROM acts
      ORDER BY sort_time DESC`,
      [userId, queryDate, userId, queryDate, userId, queryDate, userId, queryDate, userId, queryDate, userId, queryDate, userId, queryDate, userId, queryDate]
    );

    // ── Layer 2: TEAM ACTIVITY (branch_leader, hod, hr_admin, md, finance_manager) ─
    let teamActivityRows = [];
    const isElevatedRole = ["hr_admin", "branch_leader", "managing_director", "operation_manager", "finance_manager", "head_of_department", "assure_leader"].includes(role);

    if (isElevatedRole) {
      const department = await resolveRequesterDepartment(req, userId, safeString(req.query.department));
      const teamCompanyP = getCompanyUserSqlFilterById(companyId, "p.user_id");
      const teamCompanyEmp = getCompanyUserSqlFilterById(companyId, "emp.user_id");
      let teamFilter = "";
      let teamParams = [];

      if (isDepartmentScope) {
        const safeDept = (department && department !== "All") ? department : "INVALID_BYPASS";
        teamFilter = "AND " + getNormalizedDeptSql("p.department");
        teamParams = [safeDept, safeDept];
      } else if (isBranchScope) {
        const safeBranch = (branch && branch !== "All") ? branch : "INVALID_BYPASS";
        teamFilter = "AND LOWER(p.branch) = LOWER(?)";
        teamParams = [safeBranch];
      } else if (role === "branch_leader" || role === "head_of_department" || role === "assure_leader") {
        if (branch && department) {
          teamFilter = "AND LOWER(p.branch) = LOWER(?) AND LOWER(p.department) = LOWER(?)";
          teamParams = [branch, department];
        } else if (branch) {
          teamFilter = "AND LOWER(p.branch) = LOWER(?)";
          teamParams = [branch];
        } else if (department) {
          teamFilter = "AND LOWER(p.department) = LOWER(?)";
          teamParams = [department];
        }
      }
      const teamFilterP = `${teamCompanyP} ${teamFilter}`;
      const teamFilterEmp = `${teamCompanyEmp} ${teamFilter.replace(/p\./g, 'emp.')}`;
      const teamLeaveFilterEmp = teamFilterEmp;
      const teamFilterOa = teamFilterEmp;

      const [teamRows] = await pool.query(
        `WITH team_acts AS (
          -- Clock Ins for team
          SELECT 'attendance' AS type,
            p.full_name AS actor,
            CASE WHEN (a.clock_in AT TIME ZONE 'Asia/Kuala_Lumpur')::time > '${toSafeSqlTime(getLateThresholdTime())}' THEN 'Clocked in late' ELSE 'Clocked In' END AS action,
            NULL AS target,
            CONCAT_WS(' • ', NULLIF(TRIM(p.department), ''), COALESCE((SELECT CONCAT(p.branch, ' -> ', ewa.location) FROM employee_work_assignment ewa WHERE ewa.user_id = p.user_id AND ewa.status = 'Active' AND DATE(a.clock_in AT TIME ZONE 'Asia/Kuala_Lumpur') BETWEEN (ewa.start_date AT TIME ZONE 'Asia/Kuala_Lumpur')::date AND COALESCE((ewa.end_date AT TIME ZONE 'Asia/Kuala_Lumpur')::date, '2099-12-31'::date) LIMIT 1), p.branch)) AS context,
            TO_CHAR(a.clock_in AT TIME ZONE 'Asia/Kuala_Lumpur', 'HH12:MI AM') AS time,
            a.clock_in AS sort_time,
            CASE WHEN (a.clock_in AT TIME ZONE 'Asia/Kuala_Lumpur')::time > '${toSafeSqlTime(getLateThresholdTime())}' THEN 'Late' ELSE 'Present' END AS badge
          FROM attendances a
          JOIN profiles p ON p.user_id = a.user_id
          WHERE DATE(a.clock_in AT TIME ZONE 'Asia/Kuala_Lumpur') = ?::date
            AND p.status = 'Active' ${teamFilterP}
            AND a.clock_in IS NOT NULL

          UNION ALL

          -- Clock Outs for team
          SELECT 'attendance' AS type,
            p.full_name AS actor,
            'Clocked Out' AS action,
            NULL AS target,
            CONCAT_WS(' • ', NULLIF(TRIM(p.department), ''), COALESCE((SELECT CONCAT(p.branch, ' -> ', ewa.location) FROM employee_work_assignment ewa WHERE ewa.user_id = p.user_id AND ewa.status = 'Active' AND DATE(a.clock_out AT TIME ZONE 'Asia/Kuala_Lumpur') BETWEEN (ewa.start_date AT TIME ZONE 'Asia/Kuala_Lumpur')::date AND COALESCE((ewa.end_date AT TIME ZONE 'Asia/Kuala_Lumpur')::date, '2099-12-31'::date) LIMIT 1), p.branch)) AS context,
            TO_CHAR(a.clock_out AT TIME ZONE 'Asia/Kuala_Lumpur', 'HH12:MI AM') AS time,
            a.clock_out AS sort_time,
            'Clocked Out' AS badge
          FROM attendances a
          JOIN profiles p ON p.user_id = a.user_id
          WHERE DATE(a.clock_out AT TIME ZONE 'Asia/Kuala_Lumpur') = ?::date
            AND p.status = 'Active' ${teamFilterP}
            AND a.clock_out IS NOT NULL

          UNION ALL

          -- Leave approvals (History from all approvers)
          SELECT 
            'approval' AS type,
            COALESCE(approver.full_name, la.approver_role) AS actor,
            CASE WHEN la.status = 'Approved' THEN 'approved a Leave Request for' ELSE 'rejected a Leave Request for' END AS action,
            emp.full_name AS target,
            CASE WHEN lr.leave_type = 'Replacement Leave' OR lr.leave_type = 'Cuti Ganti' THEN CASE WHEN lr.start_date = lr.end_date THEN CONCAT(lr.leave_type, ' • ', TO_CHAR(lr.start_date, 'DD/MM/YYYY'), ' • ', lr.days, ' Days') ELSE CONCAT(lr.leave_type, ' • ', TO_CHAR(lr.start_date, 'DD/MM/YYYY'), ' and ', TO_CHAR(lr.end_date, 'DD/MM/YYYY'), ' • ', lr.days, ' Days') END ELSE CASE WHEN lr.start_date = lr.end_date THEN CONCAT(lr.leave_type, ' • ', TO_CHAR(lr.start_date, 'DD/MM/YYYY'), ' • ', lr.days, ' Days') ELSE CONCAT(lr.leave_type, ' • ', TO_CHAR(lr.start_date, 'DD/MM/YYYY'), ' - ', TO_CHAR(lr.end_date, 'DD/MM/YYYY'), ' • ', lr.days, ' Days') END END AS context,
            TO_CHAR(la.created_at AT TIME ZONE 'Asia/Kuala_Lumpur', 'HH12:MI AM') AS time,
            la.created_at AS sort_time,
            UPPER(la.status) AS badge
          FROM leave_approvals la
          JOIN leave_requests lr ON lr.leave_id = la.leave_id
          JOIN profiles emp ON emp.user_id = lr.user_id
          LEFT JOIN profiles approver ON approver.user_id = la.approver_id
          WHERE DATE(la.created_at AT TIME ZONE 'Asia/Kuala_Lumpur') = ?::date
            AND emp.status = 'Active' ${teamFilterEmp}

          UNION ALL

          -- Leave Adjustments
          SELECT 
            'leave' AS type,
            lba.approved_by AS actor,
            CASE WHEN lba.adjustment_days < 0 THEN 'deducted leave for' ELSE 'added leave for' END AS action,
            emp.full_name AS target,
            CONCAT(lba.leave_type, ' • ', lba.adjustment_days, ' Days (', lba.reason, ')') AS context,
            TO_CHAR(lba.created_at AT TIME ZONE 'Asia/Kuala_Lumpur', 'HH12:MI AM') AS time,
            lba.created_at AS sort_time,
            'Adjustment' AS badge
          FROM leave_balance_adjustments lba
          JOIN profiles emp ON emp.user_id = lba.employee_id
          WHERE DATE(lba.created_at AT TIME ZONE 'Asia/Kuala_Lumpur') = ?::date
            AND emp.status = 'Active' ${teamFilterEmp}
          UNION ALL

          -- Leave Submissions
          SELECT 
            'leave' AS type,
            emp.full_name AS actor,
            'submitted a Leave Request' AS action,
            NULL AS target,
            CASE WHEN lr.leave_type = 'Replacement Leave' OR lr.leave_type = 'Cuti Ganti' THEN CASE WHEN lr.start_date = lr.end_date THEN CONCAT(lr.leave_type, ' • ', TO_CHAR(lr.start_date, 'DD/MM/YYYY'), ' • ', lr.days, ' Day') ELSE CONCAT(lr.leave_type, ' • ', TO_CHAR(lr.start_date, 'DD/MM/YYYY'), ' and ', TO_CHAR(lr.end_date, 'DD/MM/YYYY'), ' • ', lr.days, ' Day') END ELSE CASE WHEN lr.start_date = lr.end_date THEN CONCAT(lr.leave_type, ' • ', TO_CHAR(lr.start_date, 'DD/MM/YYYY'), ' • ', lr.days, ' Day') ELSE CONCAT(lr.leave_type, ' • ', TO_CHAR(lr.start_date, 'DD/MM/YYYY'), ' - ', TO_CHAR(lr.end_date, 'DD/MM/YYYY'), ' • ', lr.days, ' Day') END END AS context,
            TO_CHAR(lr.created_at AT TIME ZONE 'Asia/Kuala_Lumpur', 'HH12:MI AM') AS time,
            lr.created_at AS sort_time,
            CASE WHEN lr.status = 'Approved' THEN 'Approved' WHEN lr.status = 'Rejected' THEN 'Rejected' ELSE 'Pending' END AS badge
          FROM leave_requests lr
          JOIN profiles emp ON emp.user_id = lr.user_id
          WHERE (DATE(lr.created_at AT TIME ZONE 'Asia/Kuala_Lumpur') = ?::date OR lr.status LIKE 'Pending%')
            AND emp.status = 'Active' ${teamLeaveFilterEmp}

          UNION ALL

          -- Outstation assignments today
          SELECT 'outstation' AS type,
            oa.assigned_by_name AS actor,
            'created an upcoming outstation assignment for' AS action,
            emp.full_name AS target,
            CONCAT('for event ', COALESCE(NULLIF(TRIM(oa.project), ''), NULLIF(TRIM(oa.meeting_title), ''), NULLIF(TRIM(oa.purpose), ''), 'Outstation Trip'), ' at ', oa.destination, ' from ', TO_CHAR(oa.start_date, 'DD/MM/YYYY'), ' - ', TO_CHAR(oa.end_date, 'DD/MM/YYYY')) AS context,
            TO_CHAR(oa.created_at AT TIME ZONE 'Asia/Kuala_Lumpur', 'HH12:MI AM') AS time,
            oa.created_at AS sort_time,
            'Assigned' AS badge
          FROM outstation_assignments oa
          JOIN profiles emp ON emp.user_id = oa.user_id
          WHERE DATE(oa.created_at AT TIME ZONE 'Asia/Kuala_Lumpur') = ?::date
            AND emp.status = 'Active' ${teamFilterOa}
          
          UNION ALL

          -- Outstation deletions today
          SELECT al.type, al.actor, al.action, al.target, al.context,
            TO_CHAR(al.created_at AT TIME ZONE 'Asia/Kuala_Lumpur', 'HH12:MI AM') AS time,
            al.created_at AS sort_time,
            'Cancelled' AS badge
          FROM activity_logs al
          JOIN profiles emp ON emp.user_id = al.user_id
          WHERE DATE(al.created_at AT TIME ZONE 'Asia/Kuala_Lumpur') = ?::date
            AND emp.status = 'Active' ${teamFilterEmp}

          UNION ALL

          -- Temporary Assignments today
          SELECT 'outstation' AS type,
            'HR Admin' AS actor,
            'assigned a temporary branch assignment to' AS action,
            emp.full_name AS target,
            CONCAT(ewa.location, ' • ', TO_CHAR(ewa.start_date, 'DD/MM/YYYY'), ' – ', COALESCE(TO_CHAR(ewa.end_date, 'DD/MM/YYYY'), 'Ongoing')) AS context,
            TO_CHAR(ewa.created_at AT TIME ZONE 'Asia/Kuala_Lumpur', 'HH12:MI AM') AS time,
            ewa.created_at AS sort_time,
            'Assigned' AS badge
          FROM employee_work_assignment ewa
          JOIN profiles emp ON emp.user_id = ewa.user_id
          WHERE DATE(ewa.created_at AT TIME ZONE 'Asia/Kuala_Lumpur') = ?::date
            AND emp.status = 'Active' ${teamFilterEmp}
        )

        SELECT type, actor, action, target, context, time, badge FROM team_acts
        ORDER BY sort_time DESC`,
        [queryDate, ...teamParams, queryDate, ...teamParams, queryDate, ...teamParams, queryDate, ...teamParams, queryDate, ...teamParams, queryDate, ...teamParams, queryDate, ...teamParams, queryDate, ...teamParams]
      );
      teamActivityRows = teamRows;
    }

    // ── Layer 3: SYSTEM ACTIVITY (hr_admin, managing_director, finance_manager; hod limited) ─
    let systemActivityRows = [];
    const canSeeSystem = ["hr_admin", "managing_director", "operation_manager", "finance_manager", "head_of_department", "assure_leader"].includes(role);

    if (canSeeSystem) {
      const department = safeString(req.query.department);
      let sysFilter = "AND DATE(cl.updated_at AT TIME ZONE 'Asia/Kuala_Lumpur') = ?::date";
      let sysParams = [queryDate];

      if (role === "head_of_department" && department) {
        // HOD sees only company leaves affecting their dept
        sysFilter += " AND (cl.applies_to = 'all' OR (cl.applies_to = 'department' AND cl.department_id ILIKE ?))";
        sysParams.push(`%${department}%`);
      }

      const sysAlCompanyFilter = getCompanyUserSqlFilterById(companyId, "al.user_id");
      const sysAlCompanyClause = sysAlCompanyFilter
        ? `AND (al.user_id IS NULL OR (${sysAlCompanyFilter.replace(/^\s*AND\s+/i, "")}))`
        : "";

      const [sysRows] = await pool.query(
        `WITH sys_acts AS (
          SELECT 'system' AS type,
            COALESCE(cl.created_by, 'HR') AS actor,
            CASE
              WHEN cl.status = 'Active' THEN 'created a Company Leave'
              ELSE 'cancelled a Company Leave'
            END AS action,
            NULL AS target,
            CONCAT(cl.leave_name, ' • ', TO_CHAR(cl.start_date, 'DD/MM/YYYY'), ' • ', (cl.end_date - cl.start_date + 1), ' Day') AS context,
            TO_CHAR(cl.updated_at AT TIME ZONE 'Asia/Kuala_Lumpur', 'HH12:MI AM') AS time,
            cl.updated_at AS sort_time,
            cl.status AS badge
          FROM company_leave_calendar cl
          WHERE 1=1
            ${sysFilter}
            
          UNION ALL
          
          SELECT 'system' AS type,
            al.actor,
            al.action,
            al.target,
            al.context,
            TO_CHAR(al.created_at AT TIME ZONE 'Asia/Kuala_Lumpur', 'HH12:MI AM') AS time,
            al.created_at AS sort_time,
            'System' AS badge
          FROM activity_logs al
          WHERE al.type = 'system'
            AND DATE(al.created_at AT TIME ZONE 'Asia/Kuala_Lumpur') = ?::date
            ${sysAlCompanyClause}
        )
        SELECT type, actor, action, target, context, time, TO_CHAR(sort_time, 'DD Mon YYYY') AS date, badge
        FROM sys_acts
        ORDER BY sort_time DESC`,
        [...sysParams, queryDate]
      );
      systemActivityRows = sysRows;
    }

    res.json({
      success: true,
      stats: {
        leaveBalance,
        annualEntitlement: totalEntitlement,
        annualLeavesUsed: quotaLeavesUsed,
        pendingLeaves,
        pendingApprovals: actionablePendingApprovals,
        todayStatus,
        clockInTime,
        clockOutTime,
        todayStatusTime,
        distanceMeters,
        attendanceLocation,
        workingHours,
        attendanceLocationFormatted,
        attendanceType,
        activeTemporaryAssignment,
        isMultiLocation,
        onLeaveType,
        isOutstationToday,
        outstationDestination,
        attendanceRate,
        ...(adminStats || {}),
        presentToday: adminStats ? adminStats.presentToday : 0
      },
      recentActivities: myAttendanceRows,
      activityFeed: {
        my: myAttendanceRows,
        team: teamActivityRows,
        system: systemActivityRows,
      },
    });
  } catch (error) {
    console.error("Dashboard Stats Error:", error);
    res.status(500).json({ success: false, error: error.message });
  }
});

// ===============================
// ABSENT EMPLOYEES REPORT
// ===============================
app.get("/api/reports/absent-employees", async (req, res) => {
  let date = safeString(req.query.date);
  let role = safeString(req.query.role);
  let branch = safeString(req.query.branch);
  let department = safeString(req.query.department);
  const queryDate = date || new Date().toISOString().split('T')[0];
  const todayStrKL = new Date(Date.now() + 8 * 60 * 60 * 1000).toISOString().split('T')[0];
  if (queryDate > todayStrKL) {
    return res.json({ success: true, data: [], isFuture: true });
  }

  try {
    const [leaveCandRows] = await pool.query(
      `SELECT lr.user_id, lr.leave_type, lr.reason, lr.cuti_ganti_tarikh, lr.start_date, lr.end_date
       FROM leave_requests lr
       WHERE lr.status = 'Approved' AND ?::date BETWEEN lr.start_date AND lr.end_date`,
      [queryDate]
    );
    const activeLeaveUserIds = new Set(
      leaveCandRows.filter(lr => isEmployeeOnLeaveOnDate(lr, queryDate)).map(lr => lr.user_id)
    );

    const resolvedScope = await resolveUserScope(req, safeString(req.query.userId || req.query.user_id || req.query.requesterId), role);
    let profileFilter = getCompanyUserSqlFilter(req, "p.user_id");
    let queryParams = [queryDate, queryDate, queryDate, queryDate];

    if (resolvedScope === 'Department Data Only' || role === 'head_of_department') {
      const safeDept = (await resolveRequesterDepartment(req, safeString(req.query.userId || req.query.user_id || req.query.requesterId), department)) || "INVALID_BYPASS";
      department = safeDept;
      profileFilter += " AND " + getNormalizedDeptSql("p.department");
      queryParams.push(department, department);
    } else if (resolvedScope === 'Branch Data Only' || role === 'branch_leader') {
      const safeBranch = (branch && branch !== "All") ? branch : "INVALID_BYPASS";
      branch = safeBranch;
      profileFilter += " AND LOWER(p.branch) = LOWER(?)";
      queryParams.push(branch);
    }

    const [rows] = await pool.query(
      `
      SELECT 
        p.user_id,
        p.full_name,
        p.branch,
        ewa.location AS temp_branch,
        p.department,
        COALESCE(ur.role, 'employee') AS role
      FROM profiles p
      LEFT JOIN LATERAL (
        SELECT ur.role, ur.role_id, ur.department
        FROM user_role ur
        WHERE ur.user_id = p.user_id
        ORDER BY ur.id DESC
        LIMIT 1
      ) ur ON true
      LEFT JOIN LATERAL (
        SELECT r.id, r.name, r.is_system_role, r.scope_type
        FROM roles r
        WHERE r.id = p.role_id
           OR (p.role_id IS NULL AND r.id = ur.role_id)
           OR (p.role_id IS NULL AND ur.role_id IS NULL AND LOWER(TRIM(r.name)) = LOWER(TRIM(REPLACE(ur.role, '_', ' '))))
        ORDER BY 
          CASE 
            WHEN r.id = p.role_id THEN 1
            WHEN r.id = ur.role_id THEN 2
            ELSE 3
          END ASC
        LIMIT 1
      ) r ON true
      LEFT JOIN employee_work_assignment ewa ON ewa.user_id = p.user_id 
        AND ewa.status = 'Active' 
        AND ?::date BETWEEN (ewa.start_date AT TIME ZONE 'Asia/Kuala_Lumpur')::date AND COALESCE((ewa.end_date AT TIME ZONE 'Asia/Kuala_Lumpur')::date, '2099-12-31'::date)
      WHERE p.status = 'Active'
      ${getAttendanceTrackedProfileSql("p")}
      AND (p.created_at IS NULL OR (p.created_at AT TIME ZONE 'Asia/Kuala_Lumpur')::date <= ?::date)
      -- 1. No valid (non-rejected/non-expired) attendance record today
      AND NOT EXISTS (
        SELECT 1 FROM attendances a 
        WHERE a.user_id = p.user_id 
        AND DATE(a.clock_in AT TIME ZONE 'Asia/Kuala_Lumpur') = ?::date
        AND COALESCE(a.verification_status, 'Approved') NOT IN ('Rejected', 'Expired')
      )
      -- 2. Not on company holiday today
      AND NOT EXISTS (
        SELECT 1 FROM company_leave_calendar cl
        WHERE cl.status = 'Active'
        AND ? BETWEEN cl.start_date AND cl.end_date
        AND (
          cl.applies_to = 'all'
          OR (cl.applies_to = 'branch' AND p.branch = ANY(string_to_array(replace(cl.branch_id, ' ', ''), ',')))
          OR (cl.applies_to = 'department' AND p.department = ANY(string_to_array(replace(cl.department_id, ' ', ''), ',')))
        )
      )
      ${profileFilter}
      ORDER BY p.full_name ASC
      `,
      queryParams
    );
    const branchZoneMap = await getBranchZoneMap();
    const dateParts = queryDate.split('-');
    const queryDateObj = new Date(parseInt(dateParts[0]), parseInt(dateParts[1])-1, parseInt(dateParts[2]));

    const filteredRows = rows.filter(r => !activeLeaveUserIds.has(r.user_id));

    const mappedRows = filteredRows.map(r => {
      const userZone = branchZoneMap.get(r.branch) || 'ZONE_B';
      const isRestDay = checkIsWeekend(userZone, queryDateObj);
      return {
        ...r,
        zone: userZone,
        operating_zone: userZone,
        is_rest_day: isRestDay,
        status: isRestDay ? "Rest Day" : "Absent"
      };
    });

    res.json({ success: true, data: mappedRows });
  } catch (err) {
    console.error("Absent Employees Error:", err);
    res.status(500).json({ success: false, error: err.message });
  }
});

// ===============================
// ON LEAVE EMPLOYEES REPORT
// ===============================
app.get("/api/reports/on-leave-employees", async (req, res) => {
  let date = safeString(req.query.date);
  let role = safeString(req.query.role);
  let branch = safeString(req.query.branch);
  let department = safeString(req.query.department);
  const queryDate = date || new Date().toISOString().split('T')[0];

  try {
    const resolvedScope = await resolveUserScope(req, safeString(req.query.userId || req.query.user_id || req.query.requesterId), role);
    let profileFilter = getCompanyUserSqlFilter(req, "p.user_id");
    let queryParams = [queryDate, queryDate];

    if (resolvedScope === 'Department Data Only' || role === 'head_of_department') {
      const safeDept = (await resolveRequesterDepartment(req, safeString(req.query.userId || req.query.user_id || req.query.requesterId), department)) || "INVALID_BYPASS";
      department = safeDept;
      profileFilter += " AND " + getNormalizedDeptSql("p.department");
      queryParams.push(department, department);
    } else if (resolvedScope === 'Branch Data Only' || role === 'branch_leader') {
      const safeBranch = (branch && branch !== "All") ? branch : "INVALID_BYPASS";
      branch = safeBranch;
      profileFilter += " AND LOWER(p.branch) = LOWER(?)";
      queryParams.push(branch);
    }

    const [rawRows] = await pool.query(
      `
      SELECT 
        p.user_id,
        p.full_name,
        p.branch,
        p.department,
        COALESCE(ur.role, 'employee') AS role,
        'On Leave' AS status,
        lr.leave_type,
        lr.reason,
        lr.cuti_ganti_tarikh,
        lr.start_date,
        lr.end_date
      FROM profiles p
      LEFT JOIN LATERAL (
        SELECT ur.role, ur.role_id, ur.department
        FROM user_role ur
        WHERE ur.user_id = p.user_id
        ORDER BY ur.id DESC
        LIMIT 1
      ) ur ON true
      LEFT JOIN LATERAL (
        SELECT r.id, r.name, r.is_system_role, r.scope_type
        FROM roles r
        WHERE r.id = p.role_id
           OR (p.role_id IS NULL AND r.id = ur.role_id)
           OR (p.role_id IS NULL AND ur.role_id IS NULL AND LOWER(TRIM(r.name)) = LOWER(TRIM(REPLACE(ur.role, '_', ' '))))
        ORDER BY 
          CASE 
            WHEN r.id = p.role_id THEN 1
            WHEN r.id = ur.role_id THEN 2
            ELSE 3
          END ASC
        LIMIT 1
      ) r ON true
      INNER JOIN leave_requests lr ON lr.user_id = p.user_id 
        AND lr.status = 'Approved' 
        AND ? BETWEEN lr.start_date AND lr.end_date
      WHERE p.status = 'Active'
      AND (p.created_at IS NULL OR (p.created_at AT TIME ZONE 'Asia/Kuala_Lumpur')::date <= ?::date)
      ${profileFilter}
      ORDER BY p.full_name ASC
      `,
      queryParams
    );

    const rows = rawRows.filter(lr => isEmployeeOnLeaveOnDate(lr, queryDate));

    res.json({ success: true, data: rows });
  } catch (err) {
    console.error("On Leave Employees Error:", err);
    res.status(500).json({ success: false, error: err.message });
  }
});


// ===============================
// MONTHLY ATTENDANCE REPORT
// ===============================
app.get("/api/reports/monthly-attendance", async (req, res) => {
  const month = safeString(req.query.month);
  const year = safeString(req.query.year);
  const role = safeString(req.query.role);
  let branch = safeString(req.query.branch);
  const department = safeString(req.query.department);
  const userId = safeString(req.query.userId || req.query.user_id || req.query.requesterId);
  
  if (!month || !year) {
    return res.status(400).json({ success: false, error: "Month and year are required" });
  }

  try {
    const resolvedScope = await resolveUserScope(req, userId, role);
    let profileFilter = getCompanyUserSqlFilter(req, "p.user_id");
    let queryParams = [];

    if (resolvedScope === 'Own Data Only' && userId) {
      profileFilter += " AND p.user_id = ?";
      queryParams.push(userId);
    } else if (resolvedScope === 'Department Data Only') {
      const safeDept = (await resolveRequesterDepartment(req, userId, department)) || "INVALID_BYPASS";
      profileFilter += " AND " + getNormalizedDeptSql("p.department");
      queryParams.push(safeDept, safeDept);
    } else if (resolvedScope === 'Branch Data Only') {
      const safeBranch = (branch && branch !== "All" && branch !== "all") ? branch : "INVALID_BYPASS";
      branch = safeBranch;
      profileFilter += " AND LOWER(p.branch) = LOWER(?)";
      queryParams.push(branch);
    }

    const startDate = new Date(parseInt(year), parseInt(month) - 1, 1).toISOString().split('T')[0];
    const endDate = new Date(parseInt(year), parseInt(month), 0).toISOString().split('T')[0];
    
    queryParams.unshift(endDate);
    queryParams.unshift(startDate);

    const [allProfiles] = await pool.query(
      `SELECT p.user_id, p.full_name, p.branch, p.department, p.created_at, COALESCE(ur.role, 'employee') AS role
       FROM profiles p
       LEFT JOIN user_role ur ON ur.user_id = p.user_id
       WHERE p.status = 'Active' ${getAttendanceTrackedProfileSql("p")} AND (p.created_at IS NULL OR (p.created_at AT TIME ZONE 'Asia/Kuala_Lumpur')::date <= ?::date) ${profileFilter}
       ORDER BY p.full_name ASC`,
      [endDate, ...queryParams.slice(2)]
    );

    const [clockRows] = await pool.query(
      `SELECT a.user_id, a.clock_in, a.clock_out, a.location, a.attendance_type, a.distance_meters, a.clock_in_latitude, a.clock_in_longitude,
              TO_CHAR(a.clock_in AT TIME ZONE 'Asia/Kuala_Lumpur', 'HH12:MI AM') AS time_in,
              TO_CHAR(a.clock_out AT TIME ZONE 'Asia/Kuala_Lumpur', 'HH12:MI AM') AS time_out
       FROM attendances a
       JOIN profiles p ON p.user_id = a.user_id
       WHERE DATE(a.clock_in) >= ?::date AND DATE(a.clock_in) <= ?::date ${profileFilter}`,
      queryParams
    );

    const [outstationRows] = await pool.query(
      `SELECT o.user_id, o.start_date, o.end_date
       FROM outstation_assignments o
       JOIN profiles p ON p.user_id = o.user_id
       WHERE o.status != 'Cancelled' 
         AND o.start_date <= ?::date 
         AND o.end_date >= ?::date
         ${profileFilter}`,
      [endDate, startDate, ...queryParams.slice(2)]
    );

    const branchZoneMap = await getBranchZoneMap();

    const [leaveRows] = await pool.query(
      `SELECT lr.user_id, lr.leave_type, lr.start_date, lr.end_date
       FROM leave_requests lr
       JOIN profiles p ON p.user_id = lr.user_id
       WHERE lr.status = 'Approved' 
         AND lr.start_date <= ?::date 
         AND lr.end_date >= ?::date
         ${profileFilter}`,
      [endDate, startDate, ...queryParams.slice(2)]
    );

    const [companyLeaves] = await pool.query(
      `SELECT * FROM company_leave_calendar 
       WHERE status = 'Active' 
         AND start_date <= ?::date 
         AND end_date >= ?::date`,
      [endDate, startDate]
    );

    // Get passed days up to today (or end of month if it's in the past)
    const passedDaysInMonth = [];
    const nowStr = new Date(Date.now() + 8 * 60 * 60 * 1000).toISOString().split('T')[0];
    let loopDate = new Date(startDate);
    const end = new Date(endDate);
    
    while (loopDate <= end) {
      const loopDateStr = loopDate.toISOString().split('T')[0];
      if (loopDateStr > nowStr) {
        break; // Stop counting future days as expected attendance
      }
      passedDaysInMonth.push(loopDateStr);
      loopDate.setDate(loopDate.getDate() + 1);
    }

    let summary = {
      totalEmployees: allProfiles.length,
      workingDays: 0,
      expectedAttendance: 0,
      present: 0,
      late: 0,
      outstation: 0,
      leave: 0,
      missingClockOut: 0,
      absent: 0,
      complianceRate: 0
    };

    const reportData = [];
    const workingDatesSet = new Set();

    allProfiles.forEach(p => {
      const empCreatedDate = getEmpCreatedDateStr(p.created_at);
      const userZone = branchZoneMap.get(p.branch) || (['AOR', 'KBR', 'TGG', 'DGN', 'KMM', 'CNH', 'KBG', 'JTH', 'HQ'].includes(p.branch) ? 'ZONE_A' : 'ZONE_B');

      passedDaysInMonth.forEach(dateStr => {
        if (empCreatedDate && dateStr < empCreatedDate) {
          return; // Skip dates before employee was created
        }

        const dateParts = dateStr.split('-').map(Number);
        const dateObj = new Date(Date.UTC(dateParts[0], dateParts[1] - 1, dateParts[2]));
        const isWeekend = checkIsWeekend(userZone, dateObj);
        const isHoliday = malaysiaHolidays.some(h => h.date === dateStr);

        // Check if clocked in
        const clockDataList = clockRows.filter(c => c.user_id === p.user_id);
        const matchingClocks = clockDataList
          .filter(c => {
            const klTimeIn = new Date(new Date(c.clock_in).getTime() + 8 * 60 * 60 * 1000);
            return klTimeIn.toISOString().split('T')[0] === dateStr;
          })
          .sort((a, b) => new Date(a.clock_in).getTime() - new Date(b.clock_in).getTime());

        const hasClockData = matchingClocks.length > 0;

        // Check outstation assignment
        const isOutstationAssigned = outstationRows.some(o => {
          if (o.user_id !== p.user_id) return false;
          const oStart = new Date(new Date(o.start_date).getTime() + 8 * 60 * 60 * 1000).toISOString().split('T')[0];
          const oEnd = new Date(new Date(o.end_date).getTime() + 8 * 60 * 60 * 1000).toISOString().split('T')[0];
          const oStartRaw = new Date(o.start_date).toISOString().split('T')[0];
          const oEndRaw = new Date(o.end_date).toISOString().split('T')[0];
          return (dateStr >= oStart && dateStr <= oEnd) || (dateStr >= oStartRaw && dateStr <= oEndRaw);
        });

        // If it's a rest day/weekend and employee didn't work and wasn't assigned outstation:
        if ((isWeekend || isHoliday) && !hasClockData && !isOutstationAssigned) {
          reportData.push({
            user_id: p.user_id,
            full_name: p.full_name,
            branch: p.branch || 'HQ',
            department: p.department || '',
            date: dateStr,
            time_in: null,
            time_out: null,
            clock_in: null,
            clock_out: null,
            is_late: false,
            missing_clock_out: false,
            status: isHoliday ? "Holiday" : "Weekend",
            status_clock_in: isHoliday ? "Company Leave" : "Weekend",
            status_clock_out: isHoliday ? "Company Leave" : "Weekend",
            late_working_hours: "--",
            working_hours: "--",
            rest_minutes: "--",
            location: p.branch || 'HQ'
          });
          return;
        }

        workingDatesSet.add(dateStr);
        summary.expectedAttendance++;
        // Is Company Leave?
        const isCompanyLeave = companyLeaves.some(cl => {
          const clStart = new Date(cl.start_date).toISOString().split('T')[0];
          const clEnd = new Date(cl.end_date).toISOString().split('T')[0];
          if (dateStr >= clStart && dateStr <= clEnd) {
            if (cl.applies_to === 'all') return true;
            if (cl.applies_to === 'branch' && cl.branch_id) return safeArraySplit(cl.branch_id).includes(p.branch);
            if (cl.applies_to === 'department' && cl.department_id) {
              const depts = safeArraySplit(cl.department_id);
              const normEmpDept = (p.department||'').toLowerCase().replace(/\bdepartment\b/g,'').trim();
              return depts.some(d => {
                const normClDept = d.toLowerCase().replace(/\bdepartment\b/g,'').trim();
                return normEmpDept === normClDept || p.department === d;
              });
            }
          }
          return false;
        });

        if (isCompanyLeave) {
          summary.leave++;
          reportData.push({
            user_id: p.user_id,
            full_name: p.full_name,
            branch: p.branch || 'HQ',
            department: p.department || '',
            date: dateStr,
            time_in: null,
            time_out: null,
            clock_in: null,
            clock_out: null,
            is_late: false,
            missing_clock_out: false,
            status: "Company Leave",
            status_clock_in: "Company Leave",
            status_clock_out: "Company Leave",
            leave_type: "Company Holiday",
            late_working_hours: "--",
            working_hours: "--",
            rest_minutes: "--",
            location: p.branch || 'HQ'
          });
          return;
        }

        const isApprovedLeave = leaveRows.some(lr => {
          if (lr.user_id !== p.user_id) return false;
          const lrStart = new Date(lr.start_date).toISOString().split('T')[0];
          const lrEnd = new Date(lr.end_date).toISOString().split('T')[0];
          return dateStr >= lrStart && dateStr <= lrEnd;
        });

        if (isApprovedLeave) {
          const leaveObj = leaveRows.find(lr => {
            if (lr.user_id !== p.user_id) return false;
            const lrStart = new Date(lr.start_date).toISOString().split('T')[0];
            const lrEnd = new Date(lr.end_date).toISOString().split('T')[0];
            return dateStr >= lrStart && dateStr <= lrEnd;
          });
          const isRepLeave = leaveObj?.leave_type && (leaveObj.leave_type.toUpperCase().includes('REPLACEMENT') || leaveObj.leave_type.toUpperCase().includes('GANTI'));
          const leaveStatus = isRepLeave ? "Weekend" : "Approved Leave";
          summary.leave++;
          reportData.push({
            user_id: p.user_id,
            full_name: p.full_name,
            branch: p.branch || 'HQ',
            department: p.department || '',
            date: dateStr,
            time_in: null,
            time_out: null,
            clock_in: null,
            clock_out: null,
            is_late: false,
            missing_clock_out: false,
            status: leaveStatus,
            status_clock_in: leaveStatus,
            status_clock_out: leaveStatus,
            leave_type: leaveObj?.leave_type || 'Approved Leave',
            late_working_hours: "--",
            working_hours: "--",
            rest_minutes: "--",
            location: p.branch || 'HQ'
          });
          return;
        }

        const clockData = matchingClocks[0];
        const isOutstationClock = matchingClocks.some(c =>
          String(c.attendance_type || '').toUpperCase() === 'OUTSTATION' ||
          String(c.location || '').toUpperCase() === 'OUTSTATION'
        );
        const isOutstation = isOutstationAssigned || isOutstationClock;

        if (clockData) {
          const empCompanyId = p.company_id || getEmployeeCompanyId(p.user_id);
          const { isLate } = isAttendanceLate(clockData.clock_in, empCompanyId, dateStr);
          let missingClockOut = false;
          let status = isOutstation ? "Outstation" : (isLate ? "Present (Late)" : "Present (On Time)");

          // Evaluate clock out based on the final attendance session of the date
          const lastPunch = matchingClocks.length > 0 ? matchingClocks[matchingClocks.length - 1] : clockData;
          const effectiveClockOut = lastPunch ? lastPunch.clock_out : null;
          const effectiveTimeOut = lastPunch ? lastPunch.time_out : null;

          if (isOutstation) {
            summary.outstation++;
          } else if (!effectiveClockOut) {
            const nowKl = new Date(Date.now() + 8 * 60 * 60 * 1000);
            const isPastDate = dateStr !== nowKl.toISOString().split('T')[0];
            const isPastEndOfWorkTime = !isPastDate && nowKl.getUTCHours() >= 17;
            if (isPastDate || isPastEndOfWorkTime) {
              missingClockOut = true;
              status = "Missing Clock-Out";
              summary.missingClockOut++;
            } else {
              if (isLate) summary.late++;
              else summary.present++;
            }
          } else {
            if (isLate) summary.late++;
            else summary.present++;
          }

          const startMins = getLateCutoffForCompanyAndDate(empCompanyId, dateStr).startMins || 510;
          let lateWorkingHours = "0 Min";
          let workingHours = "--";
          let restMinutes = "0 minutes";
          let totalActiveMins = 0;

          if (matchingClocks.length > 0 && matchingClocks[0].clock_in) {
            const firstInDate = new Date(matchingClocks[0].clock_in);
            const firstInMyt = new Date(firstInDate.getTime() + 8 * 60 * 60 * 1000);
            const firstInMins = firstInMyt.getUTCHours() * 60 + firstInMyt.getUTCMinutes();
            if (firstInMins <= startMins) {
              lateWorkingHours = "0 Min";
            } else {
              const lDiff = firstInMins - startMins;
              lateWorkingHours = `${lDiff} Min`;
            }

            matchingClocks.forEach((s, sIdx) => {
              if (s.clock_in) {
                const sInD = new Date(new Date(s.clock_in).getTime() + 8 * 60 * 60 * 1000);
                const rawInMins = sInD.getUTCHours() * 60 + sInD.getUTCMinutes();
                const effInMins = sIdx === 0 ? Math.max(rawInMins, startMins) : rawInMins;

                let effOutMins = rawInMins;
                if (s.clock_out) {
                  const sOutD = new Date(new Date(s.clock_out).getTime() + 8 * 60 * 60 * 1000);
                  effOutMins = sOutD.getUTCHours() * 60 + sOutD.getUTCMinutes();
                } else {
                  const nowKl = new Date(Date.now() + 8 * 60 * 60 * 1000);
                  const isPastDate = dateStr !== nowKl.toISOString().split('T')[0];
                  effOutMins = isPastDate ? (17 * 60 + 30) : (nowKl.getUTCHours() * 60 + nowKl.getUTCMinutes());
                }

                const diff = effOutMins - effInMins;
                if (diff > 0) totalActiveMins += diff;
              }
            });
            const wH = String(Math.floor(totalActiveMins / 60)).padStart(2, '0');
            const wM = String(totalActiveMins % 60).padStart(2, '0');
            workingHours = `${wH} H ${wM} M`;

            const totalRestMins = calculateDailyRestMinsFromClocks(matchingClocks);
            restMinutes = formatRestDuration(totalRestMins);
          }

          const statusClockIn = isOutstation ? "Outstation" : (isLate ? "Present (Late)" : "Present (On Time)");
          let statusClockOut = "--";
          if (isOutstation) {
            statusClockOut = "Outstation";
          } else if (!effectiveClockOut) {
            statusClockOut = "Missing Clock Out";
          } else {
            statusClockOut = (totalActiveMins || 0) >= 479 ? "Clock Out" : "Clocked Out Early";
          }

          reportData.push({
            user_id: p.user_id,
            full_name: p.full_name,
            branch: p.branch || 'HQ',
            department: p.department || '',
            date: dateStr,
            time_in: clockData.time_in,
            time_out: effectiveTimeOut,
            clock_in: clockData.clock_in,
            clock_out: effectiveClockOut,
            is_late: isLate,
            missing_clock_out: missingClockOut,
            status: status,
            status_clock_in: statusClockIn,
            status_clock_out: statusClockOut,
            late_working_hours: lateWorkingHours,
            working_hours: workingHours,
            rest_minutes: restMinutes,
            location: clockData.location || (isOutstation ? 'OUTSTATION' : (p.branch || 'HQ')),
            distance_meters: clockData.distance_meters,
            latitude: clockData.clock_in_latitude,
            longitude: clockData.clock_in_longitude,
            sessions: matchingClocks.map(c => ({
              clock_in: c.clock_in,
              clock_out: c.clock_out,
              time_in: c.time_in,
              time_out: c.time_out,
              location: c.location || (isOutstation ? 'OUTSTATION' : (p.branch || 'HQ')),
              distance_meters: c.distance_meters,
              latitude: c.clock_in_latitude,
              longitude: c.clock_in_longitude
            }))
          });
        } else if (isOutstation) {
          summary.outstation++;
          reportData.push({
            user_id: p.user_id,
            full_name: p.full_name,
            branch: p.branch || 'HQ',
            department: p.department || '',
            date: dateStr,
            time_in: null,
            time_out: null,
            clock_in: null,
            clock_out: null,
            is_late: false,
            missing_clock_out: false,
            status: "Outstation",
            status_clock_in: "Outstation",
            status_clock_out: "Outstation",
            late_working_hours: "--",
            working_hours: "--",
            rest_minutes: "--",
            location: p.branch || 'HQ'
          });
        } else {
          summary.absent++;
          reportData.push({
            user_id: p.user_id,
            full_name: p.full_name,
            branch: p.branch || 'HQ',
            department: p.department || '',
            date: dateStr,
            time_in: null,
            time_out: null,
            clock_in: null,
            clock_out: null,
            is_late: false,
            missing_clock_out: false,
            status: "Absent",
            status_clock_in: "Absent",
            status_clock_out: "Absent",
            late_working_hours: "--",
            working_hours: "--",
            rest_minutes: "--",
            location: p.branch || 'HQ'
          });
        }
      });
    });

    summary.workingDays = workingDatesSet.size;
    const attendedDays = summary.present + summary.late + summary.outstation + summary.missingClockOut;
    const workingEmployeeDays = summary.expectedAttendance - summary.leave;
    summary.complianceRate = workingEmployeeDays > 0 ? Math.round((attendedDays / workingEmployeeDays) * 100) : 0;

    res.json({
      success: true,
      summary: summary,
      data: reportData
    });
  } catch (err) {
    console.error("Monthly Attendance Error:", err);
    res.status(500).json({ success: false, error: err.message });
  }
});

// ===============================
// DAILY ATTENDANCE REPORT
// ===============================
app.get("/api/reports/daily-attendance", async (req, res) => {
  let date = safeString(req.query.date);
  let role = safeString(req.query.role);
  let branch = safeString(req.query.branch);
  let department = safeString(req.query.department);
  let userId = safeString(req.query.userId || req.query.user_id || req.query.requesterId);
  const queryDate = date || new Date().toISOString().split('T')[0];
  const todayStrKL = new Date(Date.now() + 8 * 60 * 60 * 1000).toISOString().split('T')[0];
  if (queryDate > todayStrKL) {
    return res.json({ success: true, data: [], isFuture: true });
  }

  try {
    const resolvedScope = await resolveUserScope(req, userId, role);
    let profileFilter = getCompanyUserSqlFilter(req, "p.user_id");
    let queryParams = [];

    if (resolvedScope === 'Own Data Only' && userId) {
      profileFilter += " AND p.user_id = ?";
      queryParams.push(userId);
    } else if (resolvedScope === 'Department Data Only') {
      const safeDept = (await resolveRequesterDepartment(req, userId, department)) || "INVALID_BYPASS";
      profileFilter += " AND " + getNormalizedDeptSql("p.department");
      queryParams.push(safeDept, safeDept);
    } else if (resolvedScope === 'Branch Data Only') {
      const safeBranch = (branch && branch !== "All" && branch !== "all") ? branch : "INVALID_BYPASS";
      branch = safeBranch;
      profileFilter += " AND LOWER(p.branch) = LOWER(?)";
      queryParams.push(branch);
    }

    // 1. Fetch all active employees matching filters
    const [allProfiles] = await pool.query(
      `SELECT p.user_id, p.full_name, p.branch, p.department, p.created_at, COALESCE(ur.role, 'employee') AS role
       FROM profiles p
       LEFT JOIN user_role ur ON ur.user_id = p.user_id
       WHERE p.status = 'Active' ${getAttendanceTrackedProfileSql("p")} AND (p.created_at IS NULL OR (p.created_at AT TIME ZONE 'Asia/Kuala_Lumpur')::date <= ?::date) ${profileFilter}
       ORDER BY p.full_name ASC`,
      [queryDate, ...queryParams]
    );

    // 2. Fetch all clock-ins for that date
    const [clockRows] = await pool.query(
      `SELECT a.attendance_id, a.company_id, a.user_id, a.clock_in, a.clock_out, a.location, a.attendance_type,
              a.distance_meters, a.clock_in_latitude, a.clock_in_longitude, a.clock_out_latitude, a.clock_out_longitude,
              a.verification_status, a.clock_in_verification_status, a.clock_out_verification_status,
              a.clock_in_photo_url, a.clock_out_photo_url, a.clock_in_photo_deleted, a.clock_out_photo_deleted,
              a.clock_in_device_info, a.clock_out_device_info,
              a.approval_expires_at, a.photo_retention_until,
              a.reviewed_by_name, a.reviewed_at, a.review_remarks,
              a.expired_at, a.expiry_reason,
              a.override_by_name, a.override_at, a.override_reason, a.original_status_before_override,
              TO_CHAR(a.clock_in AT TIME ZONE 'Asia/Kuala_Lumpur', 'HH12:MI AM') AS time_in,
              TO_CHAR(a.clock_out AT TIME ZONE 'Asia/Kuala_Lumpur', 'HH12:MI AM') AS time_out
       FROM attendances a
       JOIN profiles p ON p.user_id = a.user_id
       WHERE (a.clock_in AT TIME ZONE 'Asia/Kuala_Lumpur')::date = ?::date ${profileFilter}`,
      [queryDate, ...queryParams]
    );

    const clockMap = {};
    for (const row of clockRows) {
      if (!clockMap[row.user_id]) {
        clockMap[row.user_id] = [];
      }
      clockMap[row.user_id].push(row);
    }

    // 3. Fetch approved leaves for that date
    const [leaveRows] = await pool.query(
      `SELECT DISTINCT lr.user_id, lr.leave_type, lr.reason, lr.cuti_ganti_tarikh
       FROM leave_requests lr
       JOIN profiles p ON p.user_id = lr.user_id
       WHERE lr.status = 'Approved' AND ?::date BETWEEN lr.start_date AND lr.end_date ${profileFilter}`,
      [queryDate, ...queryParams]
    );
    const leaveMap = {};
    for (const row of leaveRows) {
      const isRepLeave = row.leave_type && (row.leave_type.toUpperCase().includes('REPLACEMENT') || row.leave_type.toUpperCase().includes('GANTI'));
      if (isRepLeave) {
        const cgDates = getCutiGantiDates(row.reason, row.cuti_ganti_tarikh);
        if (cgDates && cgDates.length > 0 && !cgDates.includes(queryDate)) {
          continue;
        }
      }
      leaveMap[row.user_id] = row;
    }

    // 4. Fetch company leaves active on that date
    const [companyLeaves] = await pool.query(
      `SELECT * FROM company_leave_calendar WHERE status = 'Active' AND ?::date BETWEEN DATE(start_date) AND DATE(end_date)`,
      [queryDate]
    );

    // 5. Fetch outstation assignments for that date
    const [outstationRows] = await pool.query(
      `SELECT DISTINCT o.user_id, o.destination
       FROM outstation_assignments o
       JOIN profiles p ON p.user_id = o.user_id
       WHERE o.status != 'Cancelled'
         AND (
           ?::date BETWEEN o.start_date::date AND o.end_date::date
           OR ?::date BETWEEN (o.start_date AT TIME ZONE 'Asia/Kuala_Lumpur')::date AND (o.end_date AT TIME ZONE 'Asia/Kuala_Lumpur')::date
         ) ${profileFilter}`,
      [queryDate, queryDate, ...queryParams]
    );
    const outstationMap = new Map();
    for (const row of outstationRows) {
      outstationMap.set(row.user_id, row);
    }

    // 5.5. Fetch active temporary branch assignments for that date
    const [tempAssignmentRows] = await pool.query(
      `SELECT ewa.user_id, ewa.location AS temp_branch
       FROM employee_work_assignment ewa
       JOIN profiles p ON p.user_id = ewa.user_id
       WHERE ewa.status = 'Active' 
         AND ?::date BETWEEN (ewa.start_date AT TIME ZONE 'Asia/Kuala_Lumpur')::date AND COALESCE((ewa.end_date AT TIME ZONE 'Asia/Kuala_Lumpur')::date, '2099-12-31'::date)
         ${profileFilter}`,
      [queryDate, ...queryParams]
    );
    const tempAssignmentMap = new Map();
    for (const row of tempAssignmentRows) {
      tempAssignmentMap.set(row.user_id, row.temp_branch);
    }

    const branchZoneMap = await getBranchZoneMap();
    const dateObj = new Date(queryDate);

    const formattedReport = allProfiles.flatMap((p) => {
      const uid = p.user_id;
      const clockRowsForUser = clockMap[uid] || [];
      const leaveRow = leaveMap[uid];
      const userZone = branchZoneMap.get(p.branch) || 'ZONE_B';
      const isWeekend = checkIsWeekend(userZone, dateObj);
      const workHours = getWorkHoursForZone(userZone, dateObj);
      const empCompanyId = p.company_id || getEmployeeCompanyId(uid);

      // Sort user's clock rows ascending by clock_in
      let firstValidClockIdx = 0;
      if (clockRowsForUser.length > 0) {
        clockRowsForUser.sort((a, b) => new Date(a.clock_in).getTime() - new Date(b.clock_in).getTime());
        const foundValidIdx = clockRowsForUser.findIndex(
          (r) => !['Rejected', 'Expired'].includes(String(r.verification_status || 'Approved'))
        );
        firstValidClockIdx = foundValidIdx >= 0 ? foundValidIdx : 0;
      }

      const isOutstationUser = outstationMap.has(uid) || clockRowsForUser.some(c =>
        String(c.attendance_type || '').toUpperCase() === 'OUTSTATION' ||
        String(c.location || '').toUpperCase() === 'OUTSTATION'
      );

      // First verified/valid clock-in of the day determines whether the employee was late or on time
      let dayIsLate = false;
      const primaryClockRow = clockRowsForUser[firstValidClockIdx];
      if (primaryClockRow && primaryClockRow.clock_in) {
        const { isLate } = isAttendanceLate(primaryClockRow.clock_in, empCompanyId, queryDate);
        dayIsLate = isLate;
      }

      // Check if user has ANY confirmed clock-out on this date
      const hasAnyClockOut = clockRowsForUser.some(r =>
        !!r.clock_out && !['Rejected', 'Expired'].includes(String(r.verification_status || 'Approved'))
      );

      const startMins = getLateCutoffForCompanyAndDate(empCompanyId, queryDate).startMins || 510;
      let lateWorkingHours = "--";
      let workingHours = "--";
      let restMinutes = "0 minutes";
      let totalActiveMins = 0;

      if (primaryClockRow && primaryClockRow.clock_in) {
        const firstInDate = new Date(primaryClockRow.clock_in);
        const firstInMyt = new Date(firstInDate.getTime() + 8 * 60 * 60 * 1000);
        const firstInMins = firstInMyt.getUTCHours() * 60 + firstInMyt.getUTCMinutes();
        if (firstInMins <= startMins) {
          lateWorkingHours = "0 Min";
        } else {
          const lDiff = firstInMins - startMins;
          lateWorkingHours = `${lDiff} Min`;
        }

        clockRowsForUser.forEach((s, sIdx) => {
          if (s.clock_in && !['Rejected', 'Expired', 'Pending Verification'].includes(String(s.verification_status || 'Approved'))) {
            const sInD = new Date(new Date(s.clock_in).getTime() + 8 * 60 * 60 * 1000);
            const rawInMins = sInD.getUTCHours() * 60 + sInD.getUTCMinutes();
            const effInMins = sIdx === firstValidClockIdx ? Math.max(rawInMins, startMins) : rawInMins;

            let effOutMins = rawInMins;
            if (s.clock_out) {
              const sOutD = new Date(new Date(s.clock_out).getTime() + 8 * 60 * 60 * 1000);
              effOutMins = sOutD.getUTCHours() * 60 + sOutD.getUTCMinutes();
            } else {
              const nowKl = new Date(Date.now() + 8 * 60 * 60 * 1000);
              const isPastDate = queryDate !== nowKl.toISOString().split('T')[0];
              effOutMins = isPastDate ? (17 * 60 + 30) : (nowKl.getUTCHours() * 60 + nowKl.getUTCMinutes());
            }

            const diff = effOutMins - effInMins;
            if (diff > 0) totalActiveMins += diff;
          }
        });
        const wH = String(Math.floor(totalActiveMins / 60)).padStart(2, '0');
        const wM = String(totalActiveMins % 60).padStart(2, '0');
        workingHours = `${wH} H ${wM} M`;

        const totalRestMins = calculateDailyRestMinsFromClocks(clockRowsForUser);
        restMinutes = formatRestDuration(totalRestMins);
      }

      const createRecord = (clockRow, idx = 0) => {
      let status = "Absent";
      let clock_in = null;
      let clock_out = null;
      let time_in = null;
      let time_out = null;
      let isLate = false;
      let missingClockOut = false;
      let isEarlyLeaver = false;
      let isOvertime = false;

      // Check Company Leave first (Highest priority)
      const matchingLeave = companyLeaves.find(cl => {
        if (cl.applies_to === 'all') return true;
        if (cl.applies_to === 'branch' && cl.branch_id) {
          return safeArraySplit(cl.branch_id).includes(p.branch);
        }
        if (cl.applies_to === 'department' && cl.department_id) {
          const depts = safeArraySplit(cl.department_id);
          const normEmpDept = safeLower(p.department).replace(/\bdepartment\b/g, '').trim();
          return depts.some(d => {
            const normClDept = d.toLowerCase().replace(/\bdepartment\b/g, '').trim();
            return normEmpDept === normClDept || p.department === d;
          });
        }
        return false;
      });

      const matchingHoliday = malaysiaHolidays.find(h => h.date === queryDate);

      if (leaveRow) {
        status = "Approved Leave";
        if (clockRow) {
          clock_in = clockRow.clock_in;
          clock_out = clockRow.clock_out;
          time_in = clockRow.time_in;
          time_out = clockRow.time_out;
        }
      } else if (matchingLeave) {
        status = "Company Leave";
        if (clockRow) {
          clock_in = clockRow.clock_in;
          clock_out = clockRow.clock_out;
          time_in = clockRow.time_in;
          time_out = clockRow.time_out;
        }
      } else if (isOutstationUser && !clockRow) {
        status = "Outstation";
      } else if (clockRow) {
        clock_in = clockRow.clock_in;
        clock_out = clockRow.clock_out;
        time_in = clockRow.time_in;
        time_out = clockRow.time_out;

        const klTimeIn = new Date(new Date(clock_in).getTime() + 8 * 60 * 60 * 1000);
        // Only the first valid clock-in of the day carries the is_late flag for KPIs
        isLate = (idx === firstValidClockIdx && !isOutstationUser) ? dayIsLate : false;

        if (isOutstationUser) {
          status = "Outstation";
        } else if (!clock_out && !hasAnyClockOut) {
          const nowKl = new Date(Date.now() + 8 * 60 * 60 * 1000);
          const isPastDate = klTimeIn.getUTCDate() !== nowKl.getUTCDate() || klTimeIn.getUTCMonth() !== nowKl.getUTCMonth() || klTimeIn.getUTCFullYear() !== nowKl.getUTCFullYear();
          const isPastEndOfWorkTime = !isPastDate && nowKl.getUTCHours() >= 17;
          
          if (isPastDate || isPastEndOfWorkTime) {
            missingClockOut = true;
            status = "Missing Clock-Out";
          } else {
            status = (idx === firstValidClockIdx && dayIsLate) ? "Present (Late)" : "Present (On Time)";
          }
        } else {
          status = (idx === firstValidClockIdx && dayIsLate) ? "Present (Late)" : "Present (On Time)";
          
          if (clock_out) {
            const klTimeOut = new Date(new Date(clock_out).getTime() + 8 * 60 * 60 * 1000);
            const clockOutHour = klTimeOut.getUTCHours();
            
            let earlyLeaverThreshold = 17;
            if (workHours.halfDay) {
              earlyLeaverThreshold = 13;
            }
            if (!workHours.off && clockOutHour < earlyLeaverThreshold) {
              isEarlyLeaver = true;
            }
            
            const diffMs = new Date(clock_out).getTime() - new Date(clock_in).getTime();
            if (diffMs > 9 * 60 * 60 * 1000) {
              isOvertime = true;
            }
          }
        }
      } else if (isWeekend) {
        status = "Rest Day";
      } else if (matchingHoliday) {
        status = "Holiday";
      } else {
        status = "Absent";
      }

      let statusClockIn = "Absent";
      let statusClockOut = "Absent";

      if (leaveRow) {
        statusClockIn = "Approved Leave";
        statusClockOut = statusClockIn;
      } else if (matchingLeave) {
        statusClockIn = "Company Leave";
        statusClockOut = "Company Leave";
      } else if (isOutstationUser) {
        statusClockIn = "Outstation";
        statusClockOut = "Outstation";
      } else if (primaryClockRow && primaryClockRow.clock_in) {
        statusClockIn = dayIsLate ? "Present (Late)" : "Present (On Time)";
        const lastClockRow = clockRowsForUser[clockRowsForUser.length - 1];
        const hasFinalOut = Boolean(lastClockRow && lastClockRow.clock_out);
        if (!hasFinalOut) {
          statusClockOut = "Missing Clock Out";
        } else {
          statusClockOut = totalActiveMins >= 479 ? "Clock Out" : "Clocked Out Early";
        }
      } else if (isWeekend) {
        statusClockIn = "Weekend";
        statusClockOut = "Weekend";
      }

      const tempBranch = tempAssignmentMap.get(p.user_id);
      const verifSummary = clockRow
        ? attendanceVerificationService.resolveVerificationSummary(clockRow, status)
        : { verificationStatus: null, attendanceStatus: status };
      const finalDailyStatus = clockRow ? verifSummary.attendanceStatus : status;

      const unconfirmedVerifs = new Set(['Pending Verification', 'Rejected', 'Expired']);
      const overallVerif = verifSummary.verificationStatus;
      const inVerif = clockRow ? (clockRow.clock_in_verification_status || overallVerif) : 'Approved';
      const outVerif = clockRow ? (clockRow.clock_out_verification_status || overallVerif) : 'Approved';
      const isClockInConfirmed = !clockRow || (!unconfirmedVerifs.has(inVerif) && overallVerif !== 'Rejected' && overallVerif !== 'Expired');
      const isClockOutConfirmed = Boolean(clock_out) && isClockInConfirmed && !unconfirmedVerifs.has(outVerif) && overallVerif !== 'Pending Verification';

      if (clockRow && !isClockInConfirmed) {
        isLate = false;
        missingClockOut = false;
        isEarlyLeaver = false;
        isOvertime = false;
        statusClockIn = finalDailyStatus;
        statusClockOut = finalDailyStatus;
      } else if (clockRow && clock_out && !isClockOutConfirmed) {
        isEarlyLeaver = false;
        isOvertime = false;
        statusClockOut = finalDailyStatus;
      }

      return {
        attendance_id: clockRow ? clockRow.attendance_id : null,
        company_id: clockRow ? (clockRow.company_id || empCompanyId) : empCompanyId,
        user_id: p.user_id,
        full_name: p.full_name,
        branch: tempBranch || p.branch,
        permanent_branch: p.branch,
        temp_branch: tempBranch || null,
        zone: userZone,
        operating_zone: userZone,
        is_rest_day: isWeekend,
        clock_in_location: clockRow ? (clockRow.location || null) : null,
        attendance_type: clockRow ? (clockRow.attendance_type || null) : null,
        location: clockRow ? clockRow.location : null,
        distance_meters: clockRow ? clockRow.distance_meters : null,
        latitude: clockRow ? clockRow.clock_in_latitude : null,
        longitude: clockRow ? clockRow.clock_in_longitude : null,
        clock_out_latitude: clockRow ? clockRow.clock_out_latitude : null,
        clock_out_longitude: clockRow ? clockRow.clock_out_longitude : null,
        verification_status: verifSummary.verificationStatus,
        clock_in_verification_status: clockRow ? clockRow.clock_in_verification_status : null,
        clock_out_verification_status: clockRow ? clockRow.clock_out_verification_status : null,
        clock_in_photo_url: clockRow ? clockRow.clock_in_photo_url : null,
        clock_out_photo_url: clockRow ? clockRow.clock_out_photo_url : null,
        clock_in_photo_deleted: clockRow ? Boolean(clockRow.clock_in_photo_deleted) : false,
        clock_out_photo_deleted: clockRow ? Boolean(clockRow.clock_out_photo_deleted) : false,
        clock_in_device_info: clockRow ? clockRow.clock_in_device_info : null,
        clock_out_device_info: clockRow ? clockRow.clock_out_device_info : null,
        approval_expires_at: clockRow ? clockRow.approval_expires_at : null,
        photo_retention_until: clockRow ? clockRow.photo_retention_until : null,
        reviewed_by_name: clockRow ? clockRow.reviewed_by_name : null,
        reviewed_at: clockRow ? clockRow.reviewed_at : null,
        review_remarks: clockRow ? clockRow.review_remarks : null,
        expired_at: clockRow ? clockRow.expired_at : null,
        expiry_reason: clockRow ? clockRow.expiry_reason : null,
        override_by_name: clockRow ? clockRow.override_by_name : null,
        override_at: clockRow ? clockRow.override_at : null,
        override_reason: clockRow ? clockRow.override_reason : null,
        original_status_before_override: clockRow ? clockRow.original_status_before_override : null,
        department: p.department,
        role: p.role,
        clock_in,
        clock_out,
        time_in,
        time_out,
        status: finalDailyStatus,
        status_clock_in: statusClockIn,
        status_clock_out: statusClockOut,
        leave_type: leaveRow?.leave_type || (matchingLeave ? 'Company Holiday' : null),
        destination: outstationMap.get(p.user_id)?.destination || null,
        zone: userZone,
        is_late: isLate,
        missing_clock_out: missingClockOut,
        is_early_leaver: isEarlyLeaver,
        is_overtime: isOvertime,
        is_first_clock_in: idx === firstValidClockIdx,
        is_subsequent: idx > firstValidClockIdx,
        late_working_hours: (clockRow && !isClockInConfirmed) ? "--" : ((idx === firstValidClockIdx) ? lateWorkingHours : "—"),
        working_hours: (clockRow && (!isClockInConfirmed || (clock_out && !isClockOutConfirmed))) ? "--" : workingHours,
        rest_minutes: restMinutes,
        sessions: clockRowsForUser.map(c => ({
          clock_in: c.clock_in,
          clock_out: c.clock_out,
          time_in: c.time_in,
          time_out: c.time_out,
          location: c.location || p.branch || 'HQ',
          distance_meters: c.distance_meters,
          latitude: c.clock_in_latitude,
          longitude: c.clock_in_longitude
        }))
      };
      };

      if (clockRowsForUser.length === 0) {
        return [createRecord(null, 0)];
      } else {
        return clockRowsForUser.map((row, idx) => createRecord(row, idx));
      }
    });

    res.json({ success: true, report: formattedReport, data: formattedReport });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// ===============================
// TOTAL LEAVE REQUESTS
// ===============================
app.get("/api/reports/total-leave-requests", async (req, res) => {
  try {
    let role = safeString(req.query.role);
    let branch = safeString(req.query.branch);
    let department = safeString(req.query.department);
    let filter = getCompanyUserSqlFilter(req, "p.user_id");
    let params = [];

    if (role === 'branch_leader') {
      const safeBranch = (branch && branch !== "All") ? branch : "INVALID_BYPASS";
      branch = safeBranch;
      filter += " AND LOWER(p.branch) = LOWER(?)";
      params.push(branch);
    } else if (role === 'head_of_department') {
      const safeDept = (department && department !== "All") ? department : "INVALID_BYPASS";
      department = safeDept;
      filter += " AND LOWER(p.department) = LOWER(?)";
      params.push(department);
    }

    const [rows] = await pool.query(
      `SELECT COUNT(*) AS total 
       FROM leave_requests lr
       JOIN profiles p ON p.user_id = lr.user_id
       WHERE lr.status = 'Approved' ${filter}`,
      params
    );
    res.json({ success: true, totalLeaveRequests: rows[0].total });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// ===============================
// EMPLOYEE RANK API
// ===============================
app.get("/api/reports/employee-rank", async (req, res) => {
  const userId = safeString(req.query.userId);
  const monthQuery = safeString(req.query.month);
  const yearQuery = safeString(req.query.year);
  const isAllMonth = monthQuery === 'all';
  const requestedMonth = parseInt(monthQuery, 10) || (new Date().getMonth() + 1);
  const requestedYear = parseInt(yearQuery, 10) || new Date().getFullYear();

  if (!userId) {
    return res.status(400).json({ success: false, error: "Missing userId" });
  }

  try {
    const lateTimeStr = getLateThresholdTime();
    const companyFilter = getCompanyUserSqlFilter(req, "p.user_id");
    const companyUserFilter = getCompanyUserSqlFilter(req, "user_id");
    
    let query = `
      WITH daily_first AS (
        SELECT 
          a.user_id,
          (a.clock_in AT TIME ZONE 'Asia/Kuala_Lumpur')::date AS att_date,
          MIN(a.clock_in) AS first_clock_in
        FROM attendances a
        JOIN profiles p ON p.user_id = a.user_id
        WHERE EXTRACT(YEAR FROM (a.clock_in AT TIME ZONE 'Asia/Kuala_Lumpur')) = ?
          AND p.status = 'Active' ${companyFilter}
          ${!isAllMonth ? `AND EXTRACT(MONTH FROM (a.clock_in AT TIME ZONE 'Asia/Kuala_Lumpur')) = ?` : ''}
        GROUP BY a.user_id, (a.clock_in AT TIME ZONE 'Asia/Kuala_Lumpur')::date
      )
      SELECT 
        user_id,
        COUNT(att_date) AS total_days,
        SUM(CASE WHEN (first_clock_in AT TIME ZONE 'Asia/Kuala_Lumpur')::time > ?::time THEN 1 ELSE 0 END) AS late_days
      FROM daily_first
      GROUP BY user_id
    `;
    let params = !isAllMonth ? [requestedYear, requestedMonth, lateTimeStr] : [requestedYear, lateTimeStr];

    // Fetch all active employees attendance for the month/year
    const [rows] = await pool.query(query, params);

    const rankings = rows.map(row => {
      const total = parseInt(row.total_days);
      const late = parseInt(row.late_days || 0);
      const onTime = total - late;
      const score = total > 0 ? Math.round((onTime / total) * 100) : 0;
      return { user_id: row.user_id, score, total };
    });

    rankings.sort((a, b) => b.score - a.score || b.total - a.total); // higher score first, then more days first

    const rankIndex = rankings.findIndex(r => r.user_id === userId);
    
    // Also get total active employees (excluding attendance-exempt staff)
    const [empRows] = await pool.query(`SELECT COUNT(*) as total_active FROM profiles WHERE status = 'Active' ${getAttendanceTrackedProfileSql("")} ${companyUserFilter}`);
    const totalActive = parseInt(empRows[0].total_active || rankings.length);
    
    if (rankIndex === -1) {
      // No attendance yet
      return res.json({ success: true, rank: null, total: totalActive, score: 0 });
    }

    res.json({
      success: true,
      rank: rankIndex + 1,
      total: totalActive,
      score: rankings[rankIndex].score
    });
  } catch (err) {
    console.error("Employee Rank Error:", err);
    res.status(500).json({ success: false, error: err.message });
  }
});

// ===============================
// ANALYTICS REPORT API
// ===============================
app.get("/api/reports/analytics", async (req, res) => {
  try {
    const requestedMonth = parseInt(safeString(req.query.month), 10) || (new Date().getMonth() + 1);
    const requestedYear = parseInt(safeString(req.query.year), 10) || new Date().getFullYear();
    const requestedDateStr = safeString(req.query.date) || new Date().toISOString().split('T')[0];
    let role = safeString(req.query.role);
    let branch = safeString(req.query.branch);
    let department = safeString(req.query.department);
    
    let profileFilter = getCompanyUserSqlFilter(req, "p.user_id");
    let pFilterParams = [];

    if (role === 'branch_leader') {
      const safeBranch = (branch && branch !== "All") ? branch : "INVALID_BYPASS";
      branch = safeBranch;
      profileFilter += " AND LOWER(p.branch) = LOWER(?)";
      pFilterParams.push(branch);
    } else if (role === 'head_of_department') {
      const safeDept = (department && department !== "All") ? department : "INVALID_BYPASS";
      department = safeDept;
      profileFilter += " AND LOWER(p.department) = LOWER(?)";
      pFilterParams.push(department);
    }
    
    const now = new Date();
    const isCurrentMonth = requestedMonth === (now.getMonth() + 1) && requestedYear === now.getFullYear();
    const currentDay = isCurrentMonth ? now.getDate() : 30; // Use 30 for past months for estimation

    // 1. Get branch comparison for SELECTED month/year
    const [branchRows] = await pool.query(
      `
      SELECT
        p.branch,
        COUNT(DISTINCT (a.user_id, DATE(a.clock_in))) as total_present,
        COUNT(DISTINCT p.user_id) as total_employees,
        COUNT(DISTINCT CASE WHEN DATE(a.clock_in) = ? THEN a.user_id END) as active_now
      FROM profiles p
      LEFT JOIN attendances a ON p.user_id = a.user_id 
        AND EXTRACT(MONTH FROM a.clock_in) = ? 
        AND EXTRACT(YEAR FROM a.clock_in) = ?
      WHERE p.status = 'Active' ${getAttendanceTrackedProfileSql("p")} AND (p.created_at IS NULL OR (p.created_at AT TIME ZONE 'Asia/Kuala_Lumpur')::date <= ?::date) ${profileFilter}
      GROUP BY p.branch
      `,
      [requestedDateStr, requestedMonth, requestedYear, requestedDateStr, ...pFilterParams]
    );

    const branchComparison = branchRows.map(row => {
      const daysInPeriod = isCurrentMonth ? currentDay : 22; // Approx working days for past months
      const possibleAttendances = row.total_employees * Math.max(1, daysInPeriod);
      let rate = possibleAttendances > 0
        ? Math.round((row.total_present / possibleAttendances) * 100)
        : 0;

      return {
        branch: row.branch || 'Unknown',
        rate: Math.min(100, rate),
        activeRate: row.total_employees > 0 ? Math.round((row.active_now / row.total_employees) * 100) : 0,
        totalEmployees: row.total_employees
      };
    });

    // 2. Get monthly data for current SELECTED year
    const [attendanceRows] = await pool.query(
      `
      SELECT 
        EXTRACT(MONTH FROM a.clock_in) as month_num,
        COUNT(DISTINCT (a.user_id, DATE(a.clock_in))) as total_present
      FROM attendances a
      JOIN profiles p ON p.user_id = a.user_id
      WHERE EXTRACT(YEAR FROM a.clock_in) = ? AND p.status = 'Active' ${profileFilter}
      GROUP BY EXTRACT(MONTH FROM a.clock_in)
      `,
      [requestedYear, ...pFilterParams]
    );

    const [leaveRows] = await pool.query(
      `
      SELECT
        EXTRACT(MONTH FROM lr.start_date) as month_num,
        COUNT(*) as total_leaves
      FROM leave_requests lr
      JOIN profiles p ON p.user_id = lr.user_id
      WHERE EXTRACT(YEAR FROM lr.start_date) = ? AND p.status = \'Active\' ${profileFilter}
      GROUP BY EXTRACT(MONTH FROM lr.start_date)
      `,
      [requestedYear, ...pFilterParams]
    );

    const [employeeCountRow] = await pool.query(
      `SELECT COUNT(*) as total FROM profiles p WHERE p.status = 'Active' ${profileFilter}`,
      pFilterParams
    );
    const totalActiveEmployees = employeeCountRow[0].total || 1;

    const months = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
    const monthlyData = [];

    // Base mock data for past months ONLY if real data is missing
    const baseMockData = [
      { month: "Jan", attendance: 94, leaves: 18 },
      { month: "Feb", attendance: 96, leaves: 12 },
      { month: "Mar", attendance: 93, leaves: 22 },
      { month: "Apr", attendance: 95, leaves: 15 },
    ];

    const maxMonthToShow = requestedYear < now.getFullYear() ? 12 : (now.getMonth() + 1);

    for (let i = 1; i <= maxMonthToShow; i++) {
      const monthStr = months[i - 1];
      const attData = attendanceRows.find(r => parseInt(r.month_num) === i);
      const levData = leaveRows.find(r => parseInt(r.month_num) === i);

      const possibleAttendances = totalActiveEmployees * 20;
      const presentCount = attData ? attData.total_present : 0;
      let attendanceRate = possibleAttendances > 0 ? Math.round((presentCount / possibleAttendances) * 100) : 0;
      
      let finalAttendance = Math.min(100, attendanceRate);
      let finalLeaves = levData ? levData.total_leaves : 0;

      // Use mock data ONLY for previous months in 2026, and ONLY if no real data exists
      if (finalAttendance === 0 && finalLeaves === 0 && i < (now.getMonth() + 1) && requestedYear === 2026) {
        const mock = baseMockData.find(m => m.month === monthStr);
        if (mock) {
          finalAttendance = mock.attendance;
          finalLeaves = mock.leaves;
        }
      }

      monthlyData.push({
        month: monthStr,
        attendance: finalAttendance,
        leave_request: finalLeaves
      });
    }

    res.json({ success: true, branchComparison, monthlyData });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// ===============================
// WORKFORCE INSIGHTS DASHBOARD API
// ===============================
app.get("/api/workforce-stats", async (req, res) => {
  try {
    const role = safeString(req.query.role);
    const branch = safeString(req.query.branch);
    const department = safeString(req.query.department);
    const userId = safeString(req.query.userId || req.query.user_id || req.query.requesterId);
    const queryMonth = safeString(req.query.month);
    const queryYear = safeString(req.query.year);
    const queryDateParam = safeString(req.query.date);

    const rawCompanyId = req.query.company_id || req.query.companyId || req.companyId;
    let companyId = rawCompanyId ? parseInt(rawCompanyId, 10) : null;

    companyId = await resolveAssureCompanyId(req, companyId);
    const resolvedScope = await resolveUserScope(req, userId, role);
    const companyFilter = getCompanyUserSqlFilterById(companyId, "p.user_id");
    let profileFilter = companyFilter;
    let pFilterParams = [];

    if (resolvedScope === 'Own Data Only' && userId) {
      profileFilter = `${companyFilter} AND p.user_id = ?`;
      pFilterParams.push(userId);
    } else if (resolvedScope === 'Department Data Only') {
      const safeDept = (await resolveRequesterDepartment(req, userId, department)) || "INVALID_BYPASS";
      profileFilter = `${companyFilter} AND ${getNormalizedDeptSql("p.department")}`;
      pFilterParams.push(safeDept, safeDept);
    } else if (resolvedScope === 'Branch Data Only') {
      const safeBranch = (branch && branch !== "All" && branch !== "all") ? branch : "INVALID_BYPASS";
      profileFilter = `${companyFilter} AND LOWER(p.branch) = LOWER(?)`;
      pFilterParams.push(safeBranch);
    }

    const requestedMonth = parseInt(queryMonth, 10) || (new Date().getMonth() + 1);
    const requestedYear = parseInt(queryYear, 10) || new Date().getFullYear();
    const daysInMonth = new Date(requestedYear, requestedMonth, 0).getDate();
    const monthStartStr = `${requestedYear}-${String(requestedMonth).padStart(2, '0')}-01`;
    const monthEndStr = `${requestedYear}-${String(requestedMonth).padStart(2, '0')}-${String(daysInMonth).padStart(2, '0')}`;

    const nowKL = new Date(new Date().toLocaleString("en-US", {timeZone: "Asia/Kuala_Lumpur"}));
    const todayStr = `${nowKL.getFullYear()}-${String(nowKL.getMonth() + 1).padStart(2, '0')}-${String(nowKL.getDate()).padStart(2, '0')}`;
    const isDayView = !!queryDateParam && queryDateParam !== "undefined" && queryDateParam !== "null";
    let targetDateStr;
    if (isDayView) {
      targetDateStr = queryDateParam;
    } else {
      const isCurrentMonth = (requestedYear === nowKL.getFullYear() && requestedMonth === (nowKL.getMonth() + 1));
      targetDateStr = isCurrentMonth ? todayStr : monthStartStr;
    }
    const lateTimeStr = getLateThresholdTime(companyId, targetDateStr);
    const maxDateToCheck = isDayView ? targetDateStr : monthEndStr;
    const isTrendOnly = safeString(req.query.trendOnly) === 'true' || safeString(req.query.trendOnly) === '1';

    if (isTrendOnly) {
      const weeklyMap = {
        'Mon': { present: 0, late: 0, leave: 0, expected: 0, outstation: 0 },
        'Tue': { present: 0, late: 0, leave: 0, expected: 0, outstation: 0 },
        'Wed': { present: 0, late: 0, leave: 0, expected: 0, outstation: 0 },
        'Thu': { present: 0, late: 0, leave: 0, expected: 0, outstation: 0 },
        'Fri': { present: 0, late: 0, leave: 0, expected: 0, outstation: 0 },
        'Sat': { present: 0, late: 0, leave: 0, expected: 0, outstation: 0 },
        'Sun': { present: 0, late: 0, leave: 0, expected: 0, outstation: 0 },
      };
      const dayNames = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
      const weekStartDateParam = safeString(req.query.weekStartDate);
      const targetD = weekStartDateParam ? new Date(weekStartDateParam) : new Date(targetDateStr);
      const dayOfWeek = targetD.getDay();
      const diffToSat = dayOfWeek === 6 ? 0 : -1 - dayOfWeek;
      const weekStartD = new Date(targetD);
      weekStartD.setDate(targetD.getDate() + diffToSat);
      weekStartD.setHours(0, 0, 0, 0);

      const weekEndD = new Date(weekStartD);
      weekEndD.setDate(weekStartD.getDate() + 6);
      weekEndD.setHours(23, 59, 59, 999);

      const weekStartDateStr = `${weekStartD.getFullYear()}-${String(weekStartD.getMonth() + 1).padStart(2, '0')}-${String(weekStartD.getDate()).padStart(2, '0')}`;
      const weekEndDateStr = `${weekEndD.getFullYear()}-${String(weekEndD.getMonth() + 1).padStart(2, '0')}-${String(weekEndD.getDate()).padStart(2, '0')}`;

      const [
        [allProfiles],
        branchZoneMapW,
        [weekAttRows],
        [weekLeaveRows],
        [weekOutstationRows]
      ] = await Promise.all([
        pool.query(
          `SELECT p.user_id, p.branch, p.created_at
           FROM profiles p
           WHERE p.status = 'Active' AND (p.created_at IS NULL OR (p.created_at AT TIME ZONE 'Asia/Kuala_Lumpur')::date <= ?::date) ${profileFilter}`,
          [maxDateToCheck, ...pFilterParams]
        ),
        getBranchZoneMap(),
        pool.query(
          `SELECT a.user_id, a.clock_in
           FROM attendances a
           JOIN profiles p ON p.user_id = a.user_id
           WHERE a.clock_in >= ? AND a.clock_in <= ?
             AND COALESCE(a.verification_status, 'Approved') NOT IN ('Rejected', 'Expired', 'Pending Verification')
             AND p.status = 'Active' ${profileFilter}
           ORDER BY a.clock_in ASC`,
          [weekStartD.toISOString(), weekEndD.toISOString(), ...pFilterParams]
        ),
        pool.query(
          `SELECT lr.user_id, lr.leave_type, lr.reason, lr.cuti_ganti_tarikh,
                  (lr.start_date AT TIME ZONE 'Asia/Kuala_Lumpur')::date as start_date,
                  (lr.end_date AT TIME ZONE 'Asia/Kuala_Lumpur')::date as end_date
           FROM leave_requests lr
           JOIN profiles p ON p.user_id = lr.user_id
           WHERE lr.status = 'Approved'
             AND (lr.start_date AT TIME ZONE 'Asia/Kuala_Lumpur')::date <= ?::date
             AND (lr.end_date AT TIME ZONE 'Asia/Kuala_Lumpur')::date >= ?::date
             AND p.status = 'Active' ${profileFilter}`,
          [weekEndDateStr, weekStartDateStr, ...pFilterParams]
        ),
        pool.query(
          `SELECT o.user_id,
                  (o.start_date AT TIME ZONE 'Asia/Kuala_Lumpur')::date as start_date,
                  (o.end_date AT TIME ZONE 'Asia/Kuala_Lumpur')::date as end_date
           FROM outstation_assignments o
           JOIN profiles p ON p.user_id = o.user_id
           WHERE o.status != 'Cancelled'
             AND (o.start_date AT TIME ZONE 'Asia/Kuala_Lumpur')::date <= ?::date
             AND (o.end_date AT TIME ZONE 'Asia/Kuala_Lumpur')::date >= ?::date
             AND p.status = 'Active' ${profileFilter}`,
          [weekEndDateStr, weekStartDateStr, ...pFilterParams]
        )
      ]);

      const dIter = new Date(weekStartD);
      while (dIter <= weekEndD) {
        const dayOfWeekNum = dIter.getDay();
        const dayName = dayNames[dayOfWeekNum];
        const dIterStr = `${dIter.getFullYear()}-${String(dIter.getMonth() + 1).padStart(2, '0')}-${String(dIter.getDate()).padStart(2, '0')}`;

        let expectedForDay = 0;
        let totalEmployeesForDay = 0;
        allProfiles.forEach(p => {
          const pCreatedStr = getEmpCreatedDateStr(p.created_at);
          if (!pCreatedStr || pCreatedStr <= dIterStr) {
            totalEmployeesForDay++;
            const userZone = branchZoneMapW.get(p.branch) || 'ZONE_B';
            const isFirstSaturday = dayOfWeekNum === 6 && dIter.getDate() <= 7;
            const isRest = (userZone === 'ZONE_A' && (dayOfWeekNum === 5 || isFirstSaturday)) ||
                           (userZone === 'ZONE_B' && (dayOfWeekNum === 0 || isFirstSaturday));
            if (!isRest) expectedForDay++;
          }
        });
        weeklyMap[dayName].expected = expectedForDay;
        weeklyMap[dayName].totalEmployees = totalEmployeesForDay;
        weeklyMap[dayName].dateStr = dIterStr;
        weeklyMap[dayName].isFuture = dIterStr > todayStr;
        dIter.setDate(dIter.getDate() + 1);
      }

      const outstationSetPerDay = {
        Sat: new Set(), Sun: new Set(), Mon: new Set(), Tue: new Set(), Wed: new Set(), Thu: new Set(), Fri: new Set()
      };
      weekOutstationRows.forEach(o => {
        const startObj = new Date(o.start_date); startObj.setHours(0, 0, 0, 0);
        const endObj = new Date(o.end_date); endObj.setHours(23, 59, 59, 999);
        const oIter = new Date(Math.max(startObj.getTime(), weekStartD.getTime()));
        oIter.setHours(0, 0, 0, 0);
        const oEnd = new Date(Math.min(endObj.getTime(), weekEndD.getTime()));
        oEnd.setHours(23, 59, 59, 999);
        while (oIter <= oEnd) {
          const dayName = dayNames[oIter.getDay()];
          if (outstationSetPerDay[dayName] && !outstationSetPerDay[dayName].has(o.user_id)) {
            outstationSetPerDay[dayName].add(o.user_id);
            weeklyMap[dayName].outstation = (weeklyMap[dayName].outstation || 0) + 1;
          }
          oIter.setDate(oIter.getDate() + 1);
        }
      });

      const weekAttMap = new Map();
      weekAttRows.forEach(att => {
        const dateObj = new Date(att.clock_in);
        const dateStr = new Date(dateObj.getTime() + 8 * 3600 * 1000).toISOString().split('T')[0];
        const key = `${att.user_id}_${dateStr}`;
        if (!weekAttMap.has(key)) {
          const empCompanyId = att.company_id || getEmployeeCompanyId(att.user_id) || companyId;
          const { isLate } = isAttendanceLate(att.clock_in, empCompanyId, dateStr);
          weekAttMap.set(key, { ...att, dateStr, dateObj, is_late: isLate ? 1 : 0 });
        }
      });

      Array.from(weekAttMap.values()).forEach(att => {
        const dateObj = att.dateObj;
        const dateStr = att.dateStr;
        const dayName = dayNames[dateObj.getDay()];
        const isOutstation = outstationSetPerDay[dayName]?.has(att.user_id) || false;
        const isOnLeave = weekLeaveRows.some(lr => lr.user_id === att.user_id && isEmployeeOnLeaveOnDate(lr, dateStr));
        if (dateObj >= weekStartD && dateObj <= weekEndD && !isOutstation && !isOnLeave) {
          if (parseInt(att.is_late) === 1) weeklyMap[dayName].late++;
          else weeklyMap[dayName].present++;
        }
      });

      const onLeaveSetPerDay = {
        Sat: new Set(), Sun: new Set(), Mon: new Set(), Tue: new Set(), Wed: new Set(), Thu: new Set(), Fri: new Set()
      };
      weekLeaveRows.forEach(lr => {
        const startObj = new Date(lr.start_date); startObj.setHours(0, 0, 0, 0);
        const endObj = new Date(lr.end_date); endObj.setHours(23, 59, 59, 999);
        const lIter = new Date(Math.max(startObj.getTime(), weekStartD.getTime()));
        lIter.setHours(0, 0, 0, 0);
        const lEnd = new Date(Math.min(endObj.getTime(), weekEndD.getTime()));
        lEnd.setHours(23, 59, 59, 999);
        while (lIter <= lEnd) {
          const dIterStr = `${lIter.getFullYear()}-${String(lIter.getMonth() + 1).padStart(2, '0')}-${String(lIter.getDate()).padStart(2, '0')}`;
          if (isEmployeeOnLeaveOnDate(lr, dIterStr)) {
            const dayName = dayNames[lIter.getDay()];
            if (onLeaveSetPerDay[dayName]) onLeaveSetPerDay[dayName].add(lr.user_id);
          }
          lIter.setDate(lIter.getDate() + 1);
        }
      });
      Object.keys(onLeaveSetPerDay).forEach(day => {
        if (weeklyMap[day]) weeklyMap[day].leave = onLeaveSetPerDay[day].size;
      });

      const weeklyOrder = ['Sat', 'Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri'];
      const weeklyAttendanceTrend = weeklyOrder.map(day => {
        const d = weeklyMap[day];
        if (d.isFuture) {
          return {
            name: day,
            dateStr: d.dateStr,
            present: 0,
            late: 0,
            absent: 0,
            leave: 0,
            weekend: 0,
            isFuture: true,
          };
        }
        const outstation = d.outstation || 0;
        const absent = Math.max(0, d.expected - d.present - d.late - d.leave - outstation);
        return {
          name: day,
          dateStr: d.dateStr,
          present: d.present,
          late: d.late,
          absent,
          leave: d.leave,
          weekend: Math.max(0, d.totalEmployees - d.expected),
          isFuture: false,
        };
      });

      return res.json({
        success: true,
        attendanceOverview: { weeklyAttendanceTrend }
      });
    }

    // 1. Employees & KPI
    const [empRows] = await pool.query(`SELECT COUNT(*) as total, SUM(CASE WHEN status = 'Active' THEN 1 ELSE 0 END) as active FROM profiles p WHERE (p.created_at IS NULL OR (p.created_at AT TIME ZONE 'Asia/Kuala_Lumpur')::date <= ?::date) ${profileFilter}`, [maxDateToCheck, ...pFilterParams]);
    const totalHeadcount = parseInt(empRows[0].total || 0);
    const activeEmployees = parseInt(empRows[0].active || 0);

    const [allProfiles] = await pool.query(
      `SELECT p.user_id, p.full_name, p.branch, p.department, p.created_at, p.status 
       FROM profiles p 
       WHERE p.status = 'Active' AND (p.created_at IS NULL OR (p.created_at AT TIME ZONE 'Asia/Kuala_Lumpur')::date <= ?::date) ${profileFilter}`,
      [maxDateToCheck, ...pFilterParams]
    );

    // Fetch active company leaves overlapping month
    const [companyLeaveRows] = await pool.query(
      `SELECT * FROM company_leave_calendar WHERE status = 'Active' AND DATE(start_date) <= ?::date AND DATE(end_date) >= ?::date`,
      [monthEndStr, monthStartStr]
    );

    // Calculate company leave for targetDateStr (Day View)
    let companyLeaveCount = 0;
    let isCompanyLeaveDay = false;
    let companyLeaveEmployees = new Set();
    allProfiles.forEach(emp => {
      let onCL = false;
      for (let cl of companyLeaveRows) {
        const s = cl.start_date instanceof Date ? cl.start_date.toISOString().split('T')[0] : String(cl.start_date).split('T')[0];
        const e = cl.end_date instanceof Date ? cl.end_date.toISOString().split('T')[0] : String(cl.end_date).split('T')[0];
        if (targetDateStr >= s && targetDateStr <= e) {
          if (cl.applies_to === 'All' || cl.applies_to === 'all') onCL = true;
          else if ((cl.applies_to === 'Specific Branch' || cl.applies_to === 'branch') && cl.branch_id && safeArraySplit(cl.branch_id).includes(emp.branch)) onCL = true;
          else if ((cl.applies_to === 'Specific Department' || cl.applies_to === 'department') && cl.department_id && safeArraySplit(cl.department_id).includes(emp.department)) onCL = true;
        }
      }
      if (onCL) {
        companyLeaveCount++;
        companyLeaveEmployees.add(emp.user_id);
      }
    });

    if (companyLeaveCount > 0 && companyLeaveCount === activeEmployees) {
      isCompanyLeaveDay = true;
    }

    // Outstation assignments overlapping month
    const [monthOutstationRows] = await pool.query(
      `SELECT o.user_id, o.destination,
              (o.start_date AT TIME ZONE 'Asia/Kuala_Lumpur')::date as start_date,
              (o.end_date AT TIME ZONE 'Asia/Kuala_Lumpur')::date as end_date
       FROM outstation_assignments o
       JOIN profiles p ON p.user_id = o.user_id
       WHERE o.status != 'Cancelled'
         AND (o.start_date AT TIME ZONE 'Asia/Kuala_Lumpur')::date <= ?::date
         AND (o.end_date AT TIME ZONE 'Asia/Kuala_Lumpur')::date >= ?::date
         ${profileFilter}`,
      [monthEndStr, monthStartStr, ...pFilterParams]
    );

    const outstationTodayRows = monthOutstationRows.filter(r => {
      const s = r.start_date instanceof Date ? r.start_date.toISOString().split('T')[0] : String(r.start_date).split('T')[0];
      const e = r.end_date instanceof Date ? r.end_date.toISOString().split('T')[0] : String(r.end_date).split('T')[0];
      return targetDateStr >= s && targetDateStr <= e;
    });
    const outstationTodayCount = outstationTodayRows.length;
    const outstationEmployees = new Set(outstationTodayRows.map(r => r.user_id));

    // Leave requests overlapping month
    const [leaveRows] = await pool.query(
      `SELECT lr.user_id, lr.status, lr.leave_type, lr.reason, lr.cuti_ganti_tarikh,
              (lr.start_date AT TIME ZONE 'Asia/Kuala_Lumpur')::date as start_date,
              (lr.end_date AT TIME ZONE 'Asia/Kuala_Lumpur')::date as end_date,
              p.full_name as name
       FROM leave_requests lr
       JOIN profiles p ON p.user_id = lr.user_id
       WHERE (lr.start_date AT TIME ZONE 'Asia/Kuala_Lumpur')::date <= ?::date
         AND (lr.end_date AT TIME ZONE 'Asia/Kuala_Lumpur')::date >= ?::date
         AND p.status = 'Active' ${profileFilter}`,
      [monthEndStr, monthStartStr, ...pFilterParams]
    );

    let pendingApproval = 0;
    let approvedThisMonth = 0;
    let onLeaveToday = 0;
    const onLeaveEmployees = new Set();

    leaveRows.forEach(lr => {
      if (lr.status && lr.status.startsWith('Pending')) pendingApproval++;
      if (lr.status === 'Approved') {
        approvedThisMonth++;
        if (isEmployeeOnLeaveOnDate(lr, targetDateStr)) {
          onLeaveToday++;
          onLeaveEmployees.add(lr.user_id);
        }
      }
    });

    // Temporary branch assignments overlapping month
    const [tempAssignmentRows] = await pool.query(
      `SELECT e.user_id, e.location,
              (e.start_date AT TIME ZONE 'Asia/Kuala_Lumpur')::date as start_date,
              COALESCE((e.end_date AT TIME ZONE 'Asia/Kuala_Lumpur')::date, '2099-12-31'::date) as end_date
       FROM employee_work_assignment e
       JOIN profiles p ON p.user_id = e.user_id
       WHERE e.status = 'Active'
         AND (e.start_date AT TIME ZONE 'Asia/Kuala_Lumpur')::date <= ?::date
         AND (e.end_date IS NULL OR (e.end_date AT TIME ZONE 'Asia/Kuala_Lumpur')::date >= ?::date)
         AND p.status = 'Active' ${profileFilter}`,
      [monthEndStr, monthStartStr, ...pFilterParams]
    );

    // Attendances in requested month
    const [attRows] = await pool.query(
      `SELECT 
        a.user_id, p.full_name as name, p.branch, p.department, a.clock_in, a.clock_out,
        (a.clock_in AT TIME ZONE 'Asia/Kuala_Lumpur')::date as att_date,
        CASE WHEN (a.clock_in AT TIME ZONE 'Asia/Kuala_Lumpur')::time > ?::time THEN 1 ELSE 0 END as is_late
       FROM attendances a
       JOIN profiles p ON p.user_id = a.user_id
       WHERE (a.clock_in AT TIME ZONE 'Asia/Kuala_Lumpur')::date >= ?::date
         AND (a.clock_in AT TIME ZONE 'Asia/Kuala_Lumpur')::date <= ?::date
         AND COALESCE(a.verification_status, 'Approved') NOT IN ('Rejected', 'Expired', 'Pending Verification')
         AND p.status = 'Active' ${profileFilter}
       ORDER BY a.clock_in ASC`,
      [lateTimeStr, monthStartStr, monthEndStr, ...pFilterParams]
    );

    // Deduplicate attRows per user per date: keep earliest clock-in and latest clock-out for daily status, lateness, and working hours
    const dailyAttMap = new Map();
    attRows.forEach(att => {
      const dStr = att.att_date ? (att.att_date instanceof Date ? att.att_date.toISOString().split('T')[0] : String(att.att_date).split('T')[0]) : new Date(new Date(att.clock_in).getTime() + 8*3600*1000).toISOString().split('T')[0];
      const key = `${att.user_id}_${dStr}`;
      const empCompanyId = att.company_id || getEmployeeCompanyId(att.user_id) || companyId;
      const { isLate } = isAttendanceLate(att.clock_in, empCompanyId, dStr);
      const isLateVal = isLate ? 1 : 0;
      if (!dailyAttMap.has(key)) {
        dailyAttMap.set(key, { ...att, dStr, is_late: isLateVal });
      } else {
        const existing = dailyAttMap.get(key);
        if (att.clock_out && (!existing.clock_out || new Date(att.clock_out) > new Date(existing.clock_out))) {
          existing.clock_out = att.clock_out;
        }
      }
    });
    const uniqueAttRows = Array.from(dailyAttMap.values());

    let totalWorkingHoursSum = 0;
    let completedShiftsCount = 0;
    let maxWorkingHoursVal = 0;
    uniqueAttRows.forEach(att => {
      if (att.clock_in && att.clock_out) {
        const diffHrs = (new Date(att.clock_out).getTime() - new Date(att.clock_in).getTime()) / 3600000;
        if (diffHrs > 0 && diffHrs <= 24) {
          totalWorkingHoursSum += diffHrs;
          completedShiftsCount++;
          if (diffHrs > maxWorkingHoursVal) maxWorkingHoursVal = diffHrs;
        }
      }
    });
    const avgWorkingHours = completedShiftsCount > 0 ? Number((totalWorkingHoursSum / completedShiftsCount).toFixed(1)) : 0;
    const maxWorkingHours = completedShiftsCount > 0 ? Number(maxWorkingHoursVal.toFixed(1)) : 0;

    let totalLateArrivals = 0;
    let presentToday = 0;
    let lateToday = 0;

    uniqueAttRows.forEach(att => {
      const isLate = parseInt(att.is_late) === 1;
      const dateStr = att.dStr;
      const isOutstation = outstationEmployees.has(att.user_id);
      const isOnLeave = onLeaveEmployees.has(att.user_id);

      if (dateStr === targetDateStr) {
        if (!isOutstation && !isOnLeave) {
          presentToday++;
          if (isLate) lateToday++;
        }
      }

      if (isLate && !isOutstation && !isOnLeave) totalLateArrivals++;
    });

    const branchZoneMap = await getBranchZoneMap();

    // Map lookups for fast month calculation per employee
    const userAttMap = new Map();
    uniqueAttRows.forEach(a => {
      const dStr = a.dStr;
      if (!userAttMap.has(a.user_id)) userAttMap.set(a.user_id, new Map());
      if (!userAttMap.get(a.user_id).has(dStr)) userAttMap.get(a.user_id).set(dStr, a);
    });

    const userLeavesMap = new Map();
    leaveRows.forEach(l => {
      if (l.status === 'Approved') {
        const s = l.start_date instanceof Date ? l.start_date.toISOString().split('T')[0] : String(l.start_date).split('T')[0];
        const e = l.end_date instanceof Date ? l.end_date.toISOString().split('T')[0] : String(l.end_date).split('T')[0];
        if (!userLeavesMap.has(l.user_id)) userLeavesMap.set(l.user_id, []);
        userLeavesMap.get(l.user_id).push({ start: s, end: e });
      }
    });

    const userOutstationMap = new Map();
    monthOutstationRows.forEach(o => {
      const s = o.start_date instanceof Date ? o.start_date.toISOString().split('T')[0] : String(o.start_date).split('T')[0];
      const e = o.end_date instanceof Date ? o.end_date.toISOString().split('T')[0] : String(o.end_date).split('T')[0];
      if (!userOutstationMap.has(o.user_id)) userOutstationMap.set(o.user_id, []);
      userOutstationMap.get(o.user_id).push({ start: s, end: e });
    });

    const userTempMap = new Map();
    tempAssignmentRows.forEach(t => {
      const s = t.start_date instanceof Date ? t.start_date.toISOString().split('T')[0] : String(t.start_date).split('T')[0];
      const e = t.end_date instanceof Date ? t.end_date.toISOString().split('T')[0] : String(t.end_date).split('T')[0];
      if (!userTempMap.has(t.user_id)) userTempMap.set(t.user_id, []);
      userTempMap.get(t.user_id).push({ location: t.location, start: s, end: e });
    });

    // Compute Exact Absent, Attendance Rate & Lates for ALL active employees
    const empStats = [];
    allProfiles.forEach(p => {
      let presentDays = 0;
      let lateDays = 0;
      let absentDays = 0;
      let outstationDays = 0;
      let leaveDays = 0;
      let missingPunches = 0;
      let lastMissingPunch = null;
      let scheduledPassedBeforeToday = 0;
      let totalScheduledInMonth = 0;
      let hasClockInToday = false;

      const pCreatedStr = getEmpCreatedDateStr(p.created_at);

      for (let dayNum = 1; dayNum <= daysInMonth; dayNum++) {
        const dateStr = `${requestedYear}-${String(requestedMonth).padStart(2, '0')}-${String(dayNum).padStart(2, '0')}`;
        const dateObj = new Date(requestedYear, requestedMonth - 1, dayNum);

        // Before employment started
        if (pCreatedStr && dateStr < pCreatedStr) continue;

        // Effective branch (checks active temporary assignment)
        const tempAssign = userTempMap.get(p.user_id)?.find(a => dateStr >= a.start && dateStr <= a.end);
        const effectiveBranch = tempAssign?.location || p.branch || 'HQ';
        const zone = branchZoneMap.get(effectiveBranch) || 'ZONE_B';

        // Weekend / Scheduled off-day check
        if (checkIsWeekend(zone, dateObj)) continue;

        // Public holiday check
        if (malaysiaHolidays.some(h => h.date === dateStr)) continue;

        // Company leave check
        const isCompLeave = companyLeaveRows.some(cl => {
          const s = cl.start_date instanceof Date ? cl.start_date.toISOString().split('T')[0] : String(cl.start_date).split('T')[0];
          const e = cl.end_date instanceof Date ? cl.end_date.toISOString().split('T')[0] : String(cl.end_date).split('T')[0];
          if (dateStr >= s && dateStr <= e) {
            if (cl.applies_to === 'All' || cl.applies_to === 'all') return true;
            if ((cl.applies_to === 'Specific Branch' || cl.applies_to === 'branch') && cl.branch_id && safeArraySplit(cl.branch_id).includes(effectiveBranch)) return true;
            if ((cl.applies_to === 'Specific Department' || cl.applies_to === 'department') && cl.department_id && safeArraySplit(cl.department_id).includes(p.department)) return true;
          }
          return false;
        });
        if (isCompLeave) continue;

        // It is a scheduled working day!
        totalScheduledInMonth++;

        const isBeforeToday = dateStr < todayStr;
        const isToday = dateStr === todayStr;

        if (isBeforeToday) {
          scheduledPassedBeforeToday++;
        }

        const att = userAttMap.get(p.user_id)?.get(dateStr);
        const hasClockIn = !!att;
        const isLate = hasClockIn && parseInt(att.is_late) === 1;
        const isOnLeave = userLeavesMap.get(p.user_id)?.some(l => dateStr >= l.start && dateStr <= l.end);
        const isOutstation = userOutstationMap.get(p.user_id)?.some(o => dateStr >= o.start && dateStr <= o.end);

        if (hasClockIn) {
          presentDays++;
          if (isLate) lateDays++;
          if (isToday) hasClockInToday = true;
          if (!att.clock_out && isBeforeToday) {
            missingPunches++;
            if (!lastMissingPunch || dateStr > lastMissingPunch) {
              lastMissingPunch = dateStr;
            }
          }
        } else if (isOnLeave) {
          leaveDays++;
        } else if (isOutstation) {
          outstationDays++;
        } else {
          // A day is counted as ABSENT only when:
          // 1. Date is before today.
          // 2. Scheduled working day.
          // 3. Not clocked in.
          // 4. No approved leave, outstation, or temporary branch attendance.
          // Do NOT calculate today as absent yet. Future days are NOT absent.
          if (isBeforeToday) {
            absentDays++;
          }
        }
      }

      const isCurrentMonth = (requestedYear === nowKL.getFullYear() && requestedMonth === (nowKL.getMonth() + 1));
      const workingDaysToDate = isCurrentMonth
        ? (scheduledPassedBeforeToday + (hasClockInToday ? 1 : 0))
        : totalScheduledInMonth;

      const validCredits = presentDays + outstationDays;
      const rate = workingDaysToDate > 0
        ? Math.min(100, Math.round((validCredits / workingDaysToDate) * 100))
        : (presentDays > 0 ? 100 : 0);

      empStats.push({
        id: p.user_id,
        name: p.full_name,
        branch: p.branch || 'HQ',
        department: p.department || '—',
        attendanceRate: rate,
        lateCount: lateDays,
        absentCount: absentDays,
        presentDays: presentDays,
        outstationDays: outstationDays,
        workingDaysToDate: workingDaysToDate,
        missingPunches: missingPunches,
        lastMissingPunch: lastMissingPunch
      });
    });

    let averageAttendance = 0;
    if (isDayView) {
      if (isCompanyLeaveDay) {
        averageAttendance = 0;
      } else {
        const expectedToClockIn = activeEmployees - companyLeaveCount;
        averageAttendance = expectedToClockIn > 0 ? Math.round((presentToday / expectedToClockIn) * 100) : 0;
      }
    } else {
      const totalPossible = empStats.reduce((sum, e) => sum + (e.workingDaysToDate || 0), 0);
      const totalValid = empStats.reduce((sum, e) => sum + (e.presentDays || 0) + (e.outstationDays || 0), 0);
      averageAttendance = totalPossible > 0 ? Math.round((totalValid / totalPossible) * 100) : 0;
    }

    const absences = empStats.reduce((sum, e) => sum + (e.absentCount || 0), 0);
    let absentToday = Math.max(0, activeEmployees - presentToday - onLeaveToday - companyLeaveCount - outstationTodayCount);

    // 5. Leaderboard Rankings
    const rankings = empStats.map(u => ({
      id: u.id,
      name: u.name,
      branch: u.branch,
      department: u.department,
      attendanceRate: u.attendanceRate,
      lateCount: u.lateCount,
      absentCount: u.absentCount,
      presentDays: u.presentDays
    }));

    const topAttendance = [...rankings]
      .sort((a, b) => b.attendanceRate - a.attendanceRate || b.presentDays - a.presentDays)
      .slice(0, 5);

    const topLate = [...rankings]
      .filter(u => u.lateCount > 0)
      .sort((a, b) => b.lateCount - a.lateCount)
      .slice(0, 5);

    const topAbsent = [...rankings]
      .filter(u => u.absentCount > 0)
      .sort((a, b) => b.absentCount - a.absentCount)
      .slice(0, 5);

    // 6. Trends (Real Data)
    const [trendRows] = await pool.query(
      `SELECT EXTRACT(MONTH FROM (a.clock_in AT TIME ZONE 'Asia/Kuala_Lumpur')) as m, EXTRACT(YEAR FROM (a.clock_in AT TIME ZONE 'Asia/Kuala_Lumpur')) as y, COUNT(DISTINCT (a.user_id, (a.clock_in AT TIME ZONE 'Asia/Kuala_Lumpur')::date)) as total_att
       FROM attendances a
       JOIN profiles p ON p.user_id = a.user_id
       WHERE (a.clock_in AT TIME ZONE 'Asia/Kuala_Lumpur') >= (DATE_TRUNC('month', ?::date) - INTERVAL '5 months')
         AND COALESCE(a.verification_status, 'Approved') NOT IN ('Rejected', 'Expired', 'Pending Verification')
         AND p.status = 'Active' ${profileFilter}
       GROUP BY y, m
       ORDER BY y, m`,
       [targetDateStr, ...pFilterParams]
    );
    
    const realMonthlyTrend = [];
    const monthNames = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
    for (let i = 5; i >= 0; i--) {
      const d = new Date(requestedYear, requestedMonth - 1 - i, 1);
      const m = d.getMonth() + 1;
      const y = d.getFullYear();
      const lastDayOfMonth = new Date(y, m, 0);
      const lastDayStr = `${y}-${String(m).padStart(2, '0')}-${String(lastDayOfMonth.getDate()).padStart(2, '0')}`;
      let historicalCount = 0;
      allProfiles.forEach(p => {
        const pCreatedStr = getEmpCreatedDateStr(p.created_at);
        if (!pCreatedStr || pCreatedStr <= lastDayStr) historicalCount++;
      });
      const row = trendRows.find(r => parseInt(r.m) === m && parseInt(r.y) === y);
      const atts = row ? parseInt(row.total_att) : 0;
      const possible = historicalCount > 0 ? historicalCount * 22 : 22;
      const rate = possible > 0 ? Math.round((atts / possible) * 100) : 0;
      realMonthlyTrend.push({
        month: monthNames[m - 1],
        rate: Math.min(100, Math.max(0, rate))
      });
    }
    
    const dailyMap = {};
    uniqueAttRows.forEach(att => {
      const d = att.dStr.slice(8, 10); 
      if (!dailyMap[d]) dailyMap[d] = { rate: 0, lates: 0, count: 0, dateStr: att.dStr };
      dailyMap[d].count++;
      if (parseInt(att.is_late) === 1) dailyMap[d].lates++;
    });
    
    const dailyTrend = Object.keys(dailyMap).sort().map(d => {
      const targetDateKey = dailyMap[d].dateStr;
      let historicalCount = 0;
      allProfiles.forEach(p => {
        const pCreatedStr = getEmpCreatedDateStr(p.created_at);
        if (!pCreatedStr || pCreatedStr <= targetDateKey) historicalCount++;
      });
      return {
        date: d,
        rate: historicalCount > 0 ? Math.round((dailyMap[d].count / historicalCount) * 100) : 0,
        lates: dailyMap[d].lates
      };
    }).slice(-10);

    // Build Weekly Attendance Trend (CURRENT WEEK ONLY)
    const weeklyMap = {
      'Mon': { present: 0, late: 0, leave: 0, expected: 0 },
      'Tue': { present: 0, late: 0, leave: 0, expected: 0 },
      'Wed': { present: 0, late: 0, leave: 0, expected: 0 },
      'Thu': { present: 0, late: 0, leave: 0, expected: 0 },
      'Fri': { present: 0, late: 0, leave: 0, expected: 0 },
      'Sat': { present: 0, late: 0, leave: 0, expected: 0 },
      'Sun': { present: 0, late: 0, leave: 0, expected: 0 },
    };
    const dayNames = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
    
    // Find Saturday of the target date's week
    const weekStartDateParam = safeString(req.query.weekStartDate);
    const targetD = weekStartDateParam ? new Date(weekStartDateParam) : new Date(targetDateStr);
    const dayOfWeek = targetD.getDay();
    const diffToSat = dayOfWeek === 6 ? 0 : -1 - dayOfWeek;
    const weekStartD = new Date(targetD);
    weekStartD.setDate(targetD.getDate() + diffToSat);
    weekStartD.setHours(0,0,0,0);

    const weekEndD = new Date(weekStartD);
    weekEndD.setDate(weekStartD.getDate() + 6);
    weekEndD.setHours(23,59,59,999);
    
    // Sum expected attendances per weekday up to the target date (within current week)
    const branchZoneMapW = await getBranchZoneMap();
    const dIter = new Date(weekStartD);
    while (dIter <= weekEndD) {
      const dayOfWeekNum = dIter.getDay();
      const dayName = dayNames[dayOfWeekNum];
      const dIterStr = `${dIter.getFullYear()}-${String(dIter.getMonth() + 1).padStart(2, '0')}-${String(dIter.getDate()).padStart(2, '0')}`;
      
      let expectedForDay = 0;
      let totalEmployeesForDay = 0;
      allProfiles.forEach(p => {
        const pCreatedStr = getEmpCreatedDateStr(p.created_at);
        if (!pCreatedStr || pCreatedStr <= dIterStr) {
          totalEmployeesForDay++;
          const userZone = branchZoneMapW.get(p.branch) || 'ZONE_B';
          const isFirstSaturday = dayOfWeekNum === 6 && dIter.getDate() <= 7;
          const isRest = (userZone === 'ZONE_A' && (dayOfWeekNum === 5 || isFirstSaturday)) || 
                         (userZone === 'ZONE_B' && (dayOfWeekNum === 0 || isFirstSaturday));
          if (!isRest) {
            expectedForDay++;
          }
        }
      });
      weeklyMap[dayName].expected = expectedForDay;
      weeklyMap[dayName].totalEmployees = totalEmployeesForDay;
      weeklyMap[dayName].dateStr = dIterStr;
      weeklyMap[dayName].isFuture = dIterStr > todayStr;
      dIter.setDate(dIter.getDate() + 1);
    }

    // We need to fetch attendances specifically for the requested week because attRows might only contain data for the requested month.
    const [weekAttRows] = await pool.query(
      `SELECT a.*, p.full_name, p.department, p.branch,
        CASE WHEN (a.clock_in AT TIME ZONE 'Asia/Kuala_Lumpur')::time > ?::time THEN 1 ELSE 0 END as is_late
       FROM attendances a
       JOIN profiles p ON p.user_id = a.user_id
       WHERE a.clock_in >= ? AND a.clock_in <= ?
         AND COALESCE(a.verification_status, 'Approved') NOT IN ('Rejected', 'Expired', 'Pending Verification')
         AND p.status = 'Active' ${profileFilter}
       ORDER BY a.clock_in ASC`,
      [lateTimeStr, weekStartD.toISOString(), weekEndD.toISOString(), ...pFilterParams]
    );

    // Deduplicate weekAttRows: keep only earliest clock-in per user per day
    const weekAttMap = new Map();
    weekAttRows.forEach(att => {
      const dateObj = new Date(att.clock_in);
      const dateStr = new Date(dateObj.getTime() + 8*3600*1000).toISOString().split('T')[0];
      const key = `${att.user_id}_${dateStr}`;
      const empCompanyId = att.company_id || getEmployeeCompanyId(att.user_id) || companyId;
      const { isLate } = isAttendanceLate(att.clock_in, empCompanyId, dateStr);
      const isLateVal = isLate ? 1 : 0;
      if (!weekAttMap.has(key)) {
        weekAttMap.set(key, { ...att, dateStr, dateObj, is_late: isLateVal });
      }
    });

    // Add Present and Late from weekAttRows (ONLY for current week)
    Array.from(weekAttMap.values()).forEach(att => {
      const dateObj = att.dateObj;
      const isOutstation = outstationEmployees.has(att.user_id);
      const dateStr = att.dateStr;
      
      // Check if user is on leave on this specific date
      const isOnLeave = leaveRows.some(lr => lr.status === 'Approved' && lr.user_id === att.user_id && isEmployeeOnLeaveOnDate(lr, dateStr));

      if (dateObj >= weekStartD && dateObj <= weekEndD) {
        if (!isOutstation && !isOnLeave) {
          const dayName = dayNames[dateObj.getDay()];
          if (parseInt(att.is_late) === 1) {
            weeklyMap[dayName].late++;   // Present (Late) only
          } else {
            weeklyMap[dayName].present++; // Present (On Time) only
          }
        }
      }
    });

    // Add Leave from leaveRows (actual calculation for the week)
    const onLeaveSetPerDay = {
      'Sat': new Set(), 'Sun': new Set(), 'Mon': new Set(), 'Tue': new Set(), 'Wed': new Set(), 'Thu': new Set(), 'Fri': new Set()
    };
    leaveRows.forEach(lr => {
      if (lr.status === 'Approved') {
        const startObj = new Date(lr.start_date);
        const endObj = new Date(lr.end_date);
        
        // Loop over the days of the leave, and if it falls in the current week up to today, count it
        let dIter = new Date(startObj);
        dIter.setHours(0,0,0,0);
        const lEnd = new Date(endObj);
        lEnd.setHours(23,59,59,999);
        
        while (dIter <= lEnd) {
          if (dIter >= weekStartD && dIter <= weekEndD) {
            const dIterStr = `${dIter.getFullYear()}-${String(dIter.getMonth() + 1).padStart(2, '0')}-${String(dIter.getDate()).padStart(2, '0')}`;
            if (isEmployeeOnLeaveOnDate(lr, dIterStr)) {
              const dayName = dayNames[dIter.getDay()];
              if (onLeaveSetPerDay[dayName]) {
                onLeaveSetPerDay[dayName].add(lr.user_id);
              }
            }
          }
          dIter.setDate(dIter.getDate() + 1);
        }
      }
    });

    Object.keys(onLeaveSetPerDay).forEach(day => {
      if (weeklyMap[day]) {
        weeklyMap[day].leave = onLeaveSetPerDay[day].size;
      }
    });

    // Add Outstation to weekly map (scoped to active company)
    const [weekOutstationRows] = await pool.query(
      `SELECT o.user_id, o.start_date, o.end_date
       FROM outstation_assignments o
       JOIN profiles p ON p.user_id = o.user_id
       WHERE o.status != 'Cancelled' AND p.status = 'Active' ${profileFilter}`,
      pFilterParams
    );
    weekOutstationRows.forEach(o => {
       const startObj = new Date(o.start_date); startObj.setHours(0,0,0,0);
       const endObj = new Date(o.end_date); endObj.setHours(23,59,59,999);
       let dIter = new Date(startObj);
       while (dIter <= endObj) {
         if (dIter >= weekStartD && dIter <= weekEndD) {
           const dayName = dayNames[dIter.getDay()];
           weeklyMap[dayName].outstation = (weeklyMap[dayName].outstation || 0) + 1;
         }
         dIter.setDate(dIter.getDate() + 1);
       }
    });

    const weeklyOrder = ['Sat', 'Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri'];
    const weeklyAttendanceTrend = weeklyOrder.map(day => {
      const data = weeklyMap[day];
      if (data.isFuture) {
        return {
          name: day,
          dateStr: data.dateStr,
          present: 0,
          late: 0,
          absent: 0,
          leave: 0,
          weekend: 0,
          isFuture: true,
        };
      }
      const outstation = data.outstation || 0;
      const absent = Math.max(0, data.expected - data.present - data.late - data.leave - outstation);
      return {
        name: day,
        dateStr: data.dateStr,
        present: data.present,
        late: data.late,
        absent: absent,
        leave: data.leave,
        weekend: Math.max(0, data.totalEmployees - data.expected),
        isFuture: false,
      };
    });


    // 7. Employees by Department
    const [deptRows] = await pool.query(
      `SELECT p.department, COUNT(*) as count 
       FROM profiles p 
       WHERE p.status = 'Active' AND (p.created_at IS NULL OR (p.created_at AT TIME ZONE 'Asia/Kuala_Lumpur')::date <= ?::date) AND p.department IS NOT NULL AND p.department != '' ${profileFilter}
       GROUP BY p.department`,
      [targetDateStr, ...pFilterParams]
    );

    // 8. Employees by Branch
    const [branchRows] = await pool.query(
      `SELECT p.branch, b.operating_zone, COUNT(*) as count 
       FROM profiles p 
       LEFT JOIN LATERAL (
         SELECT b1.operating_zone
         FROM branches b1
         WHERE UPPER(TRIM(p.branch)) = UPPER(TRIM(b1.code))
         ORDER BY CASE WHEN b1.company_id = 1 THEN 0 ELSE 1 END, b1.id ASC
         LIMIT 1
       ) b ON TRUE
       WHERE p.status = 'Active' AND (p.created_at IS NULL OR (p.created_at AT TIME ZONE 'Asia/Kuala_Lumpur')::date <= ?::date) AND p.branch IS NOT NULL AND p.branch != '' ${profileFilter}
       GROUP BY p.branch, b.operating_zone`,
      [targetDateStr, ...pFilterParams]
    );

    const branchStats = {};
    branchRows.forEach(r => {
      branchStats[r.branch] = { total: parseInt(r.count), onTime: 0, late: 0, onLeave: 0, compLeave: 0, absent: 0, outstation: 0, operating_zone: r.operating_zone };
    });

    const departmentStats = {};
    deptRows.forEach(r => {
      departmentStats[r.department] = { total: parseInt(r.count), onTime: 0, late: 0, onLeave: 0, compLeave: 0, absent: 0, outstation: 0 };
    });

    // 1. Process Attendances (Monthly computation)
    const branchMonthlyAttendance = {};
    const departmentMonthlyAttendance = {};
    uniqueAttRows.forEach(a => {
      const b = a.branch || 'HQ';
      const d = a.department || 'Unassigned';
      if (!branchMonthlyAttendance[b]) branchMonthlyAttendance[b] = 0;
      if (!departmentMonthlyAttendance[d]) departmentMonthlyAttendance[d] = 0;
      branchMonthlyAttendance[b]++;
      departmentMonthlyAttendance[d]++;
    });

    // 2. Process Outstation (Need the data for priority logic)
    const [outstationRows] = await pool.query(
      `SELECT p.branch, o.user_id 
       FROM outstation_assignments o
       JOIN profiles p ON p.user_id = o.user_id
       WHERE o.status != 'Cancelled' AND ?::date BETWEEN DATE(o.start_date) AND DATE(o.end_date)`,
      [targetDateStr]
    );

    const loopBranchZoneMap = await getBranchZoneMap();
    const isFutureTargetDate = targetDateStr > todayStr;
    // 3. Day View computation (Single Pass via Priority)
    allProfiles.forEach(p => {
      const b = p.branch;
      if (b && branchStats[b]) {
         if (isFutureTargetDate) return;
         const isOnLeave = leaveRows.some(lr => lr.user_id === p.user_id && lr.status === 'Approved' && isEmployeeOnLeaveOnDate(lr, targetDateStr));
         const isCompanyLeave = companyLeaveEmployees.has(p.user_id);
         
         const att = attRows.find(a => a.user_id === p.user_id && new Date(new Date(a.clock_in).getTime() + 8*3600*1000).toISOString().split('T')[0] === targetDateStr);
         const isPresent = !!att;
         const isLate = isPresent && parseInt(att.is_late) === 1;

         // Fetch outstation for this specific user
         const isOutstation = outstationRows.some(o => o.user_id === p.user_id);
         
         const userZone = loopBranchZoneMap.get(p.branch) || 'ZONE_B';
         const isWeekend = checkIsWeekend(userZone, new Date(targetDateStr));
         const matchingHoliday = malaysiaHolidays.find(h => h.date === targetDateStr);

         // Priority logic:
         if (isOnLeave) {
            branchStats[b].onLeave++;
         } else if (isCompanyLeave) {
            branchStats[b].compLeave++;
         } else if (isOutstation) {
            branchStats[b].outstation++;
         } else if (isPresent) {
            if (isLate) branchStats[b].late++;
            else branchStats[b].onTime++;
         } else if (!isWeekend && !matchingHoliday) {
            branchStats[b].absent++;
         }
      }
      const d = p.department;
      if (d && departmentStats[d]) {
         if (isFutureTargetDate) return;
         const isOnLeave = leaveRows.some(lr => lr.user_id === p.user_id && lr.status === 'Approved' && isEmployeeOnLeaveOnDate(lr, targetDateStr));
         const isCompanyLeave = companyLeaveEmployees.has(p.user_id);
         const att = attRows.find(a => a.user_id === p.user_id && new Date(new Date(a.clock_in).getTime() + 8*3600*1000).toISOString().split('T')[0] === targetDateStr);
         const isPresent = !!att;
         const isLate = isPresent && parseInt(att.is_late) === 1;
         const isOutstation = outstationRows.some(o => o.user_id === p.user_id);
         const userZone = loopBranchZoneMap.get(p.branch) || 'ZONE_B';
         const isWeekend = checkIsWeekend(userZone, new Date(targetDateStr));
         const matchingHoliday = malaysiaHolidays.find(h => h.date === targetDateStr);

         if (isOnLeave) departmentStats[d].onLeave++;
         else if (isCompanyLeave) departmentStats[d].compLeave++;
         else if (isOutstation) departmentStats[d].outstation++;
         else if (isPresent) {
            if (isLate) departmentStats[d].late++;
            else departmentStats[d].onTime++;
         } else if (!isWeekend && !matchingHoliday) {
            departmentStats[d].absent++;
         }
      }
    });

      const [realLeaveAnalyticsRows] = await pool.query(
          `SELECT lr.leave_type, COUNT(*) as count
           FROM leave_requests lr
           JOIN profiles p ON p.user_id = lr.user_id
           WHERE EXTRACT(MONTH FROM lr.start_date AT TIME ZONE 'Asia/Kuala_Lumpur') = ?
             AND EXTRACT(YEAR FROM lr.start_date AT TIME ZONE 'Asia/Kuala_Lumpur') = ?
             AND p.status = \'Active\' ${profileFilter}
           GROUP BY lr.leave_type`,
          [requestedMonth, requestedYear, ...pFilterParams]
        );
    let realLeaveAnalytics = { annual: 0, medical: 0, emergency: 0, replacement: 0, unpaid: 0 };
      realLeaveAnalyticsRows.forEach(r => {
        const type = String(r.leave_type || '').toLowerCase();
        const count = parseInt(r.count) || 0;
        if (type.includes('annual')) realLeaveAnalytics.annual += count;
        else if (type.includes('medical') || type.includes('sick')) realLeaveAnalytics.medical += count;
        else if (type.includes('emergency')) realLeaveAnalytics.emergency += count;
        else if (type.includes('replacement') || type.includes('ganti')) realLeaveAnalytics.replacement += count;
        else realLeaveAnalytics.unpaid += count;
      });

    const [attentionRows] = await pool.query(
      `SELECT
         p.user_id as id,
         p.full_name as name,
         p.role as role,
         p.department as dept,
         p.branch,
         COALESCE(lr.annual_days_used, 0) as taken,
         CAST(${getEffectiveAnnualEntitlementSql("p", String(requestedYear))} AS NUMERIC) + CAST(COALESCE(adj.total_adjustment, 0) AS NUMERIC) as total
       FROM profiles p
       LEFT JOIN (
         SELECT employee_id, SUM(adjustment_days) as total_adjustment 
         FROM leave_balance_adjustments 
         WHERE UPPER(leave_type) IN ('ANNUAL LEAVE', 'ANNUAL & EMERGENCY LEAVE', 'ANNUAL/EMERGENCY LEAVE', 'CUTI TAHUNAN')
           AND COALESCE(year, EXTRACT(YEAR FROM COALESCE(created_at, CURRENT_TIMESTAMP))::int) = ?
         GROUP BY employee_id
       ) adj ON adj.employee_id = p.user_id
       LEFT JOIN (
         SELECT user_id, 
                SUM(CASE WHEN (leave_type ILIKE '%Annual%' OR leave_type ILIKE '%Emergency%' OR leave_type ILIKE '%Tahunan%' OR leave_type ILIKE '%Kecemasan%') AND status = 'Approved' THEN days ELSE 0 END) as annual_days_used
         FROM leave_requests
         WHERE (leave_type ILIKE '%Annual%' OR leave_type ILIKE '%Emergency%' OR leave_type ILIKE '%Tahunan%' OR leave_type ILIKE '%Kecemasan%')
           AND EXTRACT(YEAR FROM start_date) = ?
         GROUP BY user_id
       ) lr ON lr.user_id = p.user_id
       WHERE p.status = 'Active' ${profileFilter}
       ORDER BY taken DESC
       LIMIT 5`,
      [requestedYear, requestedYear, ...pFilterParams]
    );
    const attentionEmployees = attentionRows.map(r => ({
      id: r.id,
      name: r.name,
      role: r.role ? r.role.replace(/_/g, ' ').replace(/\b\w/g, l => l.toUpperCase()) : 'Employee',
      dept: (r.dept && r.dept !== 'General') ? r.dept : '--',
      branch: r.branch || 'HQ',
      taken: parseInt(r.taken) || 0,
      total: parseInt(r.total) || 14
    }));

    // Missing Punches Logic
    const missingPunchEmployees = (empStats || [])
      .filter(u => u.missingPunches >= 2)
      .map(u => ({
        name: u.name,
        department: u.department || 'General',
        branch: u.branch || 'HQ',
        missingPunches: u.missingPunches,
        lastOccurrence: u.lastMissingPunch
      }))
      .sort((a, b) => b.missingPunches - a.missingPunches);

    // Absent Employees Logic
    const absentEmployees = (empStats || [])
      .filter(u => u.absentCount > 0)
      .map(u => ({
        name: u.name,
        department: u.department || 'General',
        branch: u.branch || 'HQ',
        absences: u.absentCount
      }))
      .sort((a, b) => b.absences - a.absences);

    // Get previous month missing punches for trend indicator
    const prevMonthDate = new Date(requestedYear, requestedMonth - 2, 1);
    const prevMonthStr = prevMonthDate.getMonth() + 1;
    const prevYearStr = prevMonthDate.getFullYear();
    const [prevAttRows] = await pool.query(
      `SELECT a.user_id, a.clock_in 
       FROM attendances a
       JOIN profiles p ON p.user_id = a.user_id
       WHERE EXTRACT(MONTH FROM a.clock_in) = ? AND EXTRACT(YEAR FROM a.clock_in) = ? 
         AND a.clock_out IS NULL 
         AND COALESCE(a.verification_status, 'Approved') NOT IN ('Rejected', 'Expired', 'Pending Verification')
         AND p.status = 'Active' ${profileFilter}`,
      [prevMonthStr, prevYearStr, ...pFilterParams]
    );

    const prevMissingStats = {};
    prevAttRows.forEach(a => {
      const dateStr = new Date(new Date(a.clock_in).getTime() + 8*3600*1000).toISOString().split('T')[0];
      if (dateStr < targetDateStr) {
        prevMissingStats[a.user_id] = (prevMissingStats[a.user_id] || 0) + 1;
      }
    });
    
    const prevMissingCount = Object.values(prevMissingStats).filter(c => c >= 2).length;
    const currMissingCount = missingPunchEmployees.length;
    const diffMissing = currMissingCount - prevMissingCount;
    const missingPunchIndicator = diffMissing > 0 
      ? `↑ ${diffMissing} employees compared to last month`
      : diffMissing < 0 
      ? `↓ ${Math.abs(diffMissing)} employees compared to last month`
      : `Same as last month`;

    const dateObj = new Date(targetDateStr);
    
    let finalAbsentList = [];
    if (!isFutureTargetDate) {
      allProfiles.forEach(p => {
         const isOnLeave = leaveRows.some(lr => lr.user_id === p.user_id && lr.status === 'Approved' && isEmployeeOnLeaveOnDate(lr, targetDateStr));
         const isCompanyLeave = companyLeaveEmployees.has(p.user_id);
         const isOutstation = outstationTodayRows.some(o => o.user_id === p.user_id);
         
         const att = attRows.find(a => a.user_id === p.user_id && new Date(new Date(a.clock_in).getTime() + 8*3600*1000).toISOString().split('T')[0] === targetDateStr);
         const isPresent = !!att;

         const userZone = branchZoneMap.get(p.branch) || 'ZONE_B';
         const isWeekend = checkIsWeekend(userZone, dateObj);
         const matchingHoliday = malaysiaHolidays.find(h => h.date === targetDateStr);

         if (isOnLeave) {
            finalAbsentList.push({ user_id: p.user_id, full_name: p.full_name, initials: p.full_name.split(' ').map(n=>n[0]).join('').substring(0,2), department: p.department || '—', branch: p.branch || '—', status: 'onLeave' });
         } else if (isCompanyLeave) {
            finalAbsentList.push({ user_id: p.user_id, full_name: p.full_name, initials: p.full_name.split(' ').map(n=>n[0]).join('').substring(0,2), department: p.department || '—', branch: p.branch || '—', status: 'companyLeave' });
         } else if (isOutstation) {
            finalAbsentList.push({ user_id: p.user_id, full_name: p.full_name, initials: p.full_name.split(' ').map(n=>n[0]).join('').substring(0,2), department: p.department || '—', branch: p.branch || '—', status: 'outstation' });
         } else if (!isPresent && !isWeekend && !matchingHoliday) {
            finalAbsentList.push({ user_id: p.user_id, full_name: p.full_name, initials: p.full_name.split(' ').map(n=>n[0]).join('').substring(0,2), department: p.department || '—', branch: p.branch || '—', status: 'absent' });
         }
      });
    }

    if (isDayView) {
      let aggPresent = 0;
      let aggLate = 0;
      let aggOnLeave = 0;
      let aggCompLeave = 0;
      let aggAbsent = 0;
      let aggOutstation = 0;

      Object.values(branchStats).forEach(s => {
        aggPresent += (s.onTime + s.late);
        aggLate += s.late;
        aggOnLeave += s.onLeave;
        aggCompLeave += s.compLeave;
        aggAbsent += s.absent;
        aggOutstation += s.outstation;
      });

      presentToday = aggPresent;
      lateToday = aggLate;
      onLeaveToday = aggOnLeave;
      companyLeaveCount = aggCompLeave;
      absentToday = aggAbsent;
      // We do not override outstationTodayCount globally unless we want to, but let's override it for consistency:
      // Note: outstationTodayCount in topKpi uses the local variable `outstationTodayCount`
    }

    const dynamicMetrics = await computeDynamicWorkforceMetrics(targetDateStr, role, branch, department, rawCompanyId, resolvedScope);

    const sseInitialPayload = {
      attendance: uniqueAttRows.filter(a => a.dStr === targetDateStr).map(a => ({
        user_id: a.user_id,
        full_name: a.name,
        initials: (a.name || '').split(' ').map(n=>n[0]).join('').substring(0,2),
        department: a.department || '—',
        branch: a.branch || '—',
        clock_in: a.clock_in
      })).slice(0, 5),
      late: uniqueAttRows.filter(a => a.dStr === targetDateStr && parseInt(a.is_late) === 1 && !outstationRows.some(o => o.user_id === a.user_id)).map(a => ({
        user_id: a.user_id,
        full_name: a.name,
        initials: (a.name || '').split(' ').map(n=>n[0]).join('').substring(0,2),
        department: a.department || '—',
        branch: a.branch || '—',
        clock_in: a.clock_in
      })).slice(0, 5),
      absent: finalAbsentList
    };

    // Calculate missingPunchYesterday
    const [missingPunchYesterdayRows] = await pool.query(
      `SELECT COUNT(DISTINCT a.user_id) as cnt
       FROM attendances a
       JOIN profiles p ON p.user_id = a.user_id
       WHERE (a.clock_in AT TIME ZONE 'Asia/Kuala_Lumpur')::date = ?::date - INTERVAL '1 day'
         AND a.clock_out IS NULL
         AND COALESCE(a.verification_status, 'Approved') NOT IN ('Rejected', 'Expired', 'Pending Verification')
         AND p.status = 'Active' ${profileFilter}
         AND NOT EXISTS (
           SELECT 1 FROM leave_requests lr 
           WHERE lr.user_id = a.user_id 
           AND lr.status = 'Approved' 
           AND (?::date - INTERVAL '1 day') BETWEEN lr.start_date AND lr.end_date
         )`,
      [targetDateStr, ...pFilterParams, targetDateStr]
    );
    const missingPunchYesterday = parseInt(missingPunchYesterdayRows[0]?.cnt || 0);

    const monthlyTrend = [
      { month: 'Jan', rate: 85 },
      { month: 'Feb', rate: 88 },
      { month: 'Mar', rate: 92 },
      { month: 'Apr', rate: 90 },
      { month: 'May', rate: 95 },
      { month: 'Jun', rate: 97 }
    ];

    res.json({
      success: true,
      departmentMetrics: deptRows.map(r => {
        const dName = r.department;
        const s = departmentStats[dName] || { total: parseInt(r.count) };
        const total = s.total;
        let rate = 0;
        if (isDayView) {
          rate = total > 0 ? Math.round(((s.onTime + s.late + s.outstation) / total) * 100) : 0;
        } else {
          const deptEmps = empStats.filter(e => e.department === dName);
          const totalPossible = deptEmps.reduce((sum, e) => sum + (e.workingDaysToDate || 0), 0);
          const totalValid = deptEmps.reduce((sum, e) => sum + (e.presentDays || 0) + (e.outstationDays || 0), 0);
          rate = totalPossible > 0 ? Math.round((totalValid / totalPossible) * 100) : 0;
        }
        return { name: dName, value: total, count: total, attendanceRate: Math.min(100, rate), ...s };
      }),
      monthlyComparison: dynamicMetrics.monthlyComparison,
      branchMetrics: Object.keys(branchStats).map(b => {
        const s = branchStats[b];
        const total = s.total;
        let rate = 0;
        if (isDayView) {
          rate = total > 0 ? Math.round(((s.onTime + s.late + s.outstation) / total) * 100) : 0;
        } else {
          const branchEmps = empStats.filter(e => e.branch === b);
          const totalPossible = branchEmps.reduce((sum, e) => sum + (e.workingDaysToDate || 0), 0);
          const totalValid = branchEmps.reduce((sum, e) => sum + (e.presentDays || 0) + (e.outstationDays || 0), 0);
          rate = totalPossible > 0 ? Math.round((totalValid / totalPossible) * 100) : 0;
        }
        return {
          name: b, 
          count: total, 
          attendanceRate: Math.min(100, rate),
          stats: s
        }
      }),
      leaveAnalytics: realLeaveAnalytics,
      outstationAnalytics: dynamicMetrics.outstationAnalytics,
        workforceMovement: { 
          newJoiners: parseInt((await pool.query(`SELECT COUNT(*) as cnt FROM profiles p WHERE EXTRACT(MONTH FROM p.created_at) = ? AND EXTRACT(YEAR FROM p.created_at) = ? ${profileFilter}`, [requestedMonth, requestedYear, ...pFilterParams]))[0][0]?.cnt || 0), 
          resigned: parseInt((await pool.query(`SELECT COUNT(*) as cnt FROM profiles p WHERE p.status IN ('Inactive', 'Deleted') AND EXTRACT(MONTH FROM p.updated_at) = ? AND EXTRACT(YEAR FROM p.updated_at) = ? ${profileFilter}`, [requestedMonth, requestedYear, ...pFilterParams]))[0][0]?.cnt || 0), 
          transferred: parseInt((await pool.query(`SELECT COUNT(DISTINCT e.user_id) as cnt FROM employee_work_assignment e JOIN profiles p ON e.user_id = p.user_id WHERE EXTRACT(MONTH FROM e.created_at) = ? AND EXTRACT(YEAR FROM e.created_at) = ? ${profileFilter}`, [requestedMonth, requestedYear, ...pFilterParams]))[0][0]?.cnt || 0) 
        },
      hrAlerts: dynamicMetrics.hrAlerts,
      topKpi: {
        totalHeadcount,
        activeEmployees,
        attendanceRate: Math.min(100, averageAttendance),
        onLeaveToday,
        companyLeaveToday: companyLeaveCount,
        outstationToday: outstationTodayCount,
        missingPunchYesterday
      },
      attendanceOverview: {
        averageAttendance: Math.min(100, averageAttendance),
        lateArrivals: totalLateArrivals,
        absences,
        monthlyTrend,
        dailyTrend,
        weeklyAttendanceTrend,
        branchZone: branchRows.length > 0 ? (branchRows.find(b => b.branch === branch)?.operating_zone || 'ZONE_B') : 'ZONE_B'
      },
      leaveMonitoring: {
        pendingApproval,
        approvedThisMonth,
        staffOnLeaveToday: onLeaveToday
      },
      teamAvailability: {
        present: presentToday,
        onLeave: onLeaveToday,
        companyLeave: companyLeaveCount,
        absent: absentToday,
        late: lateToday
      },
      performance: {
        topAttendance,
        topLate,
        topAbsent,
        allAttendance: rankings,
        attentionEmployees,
        missingPunchEmployees,
        missingPunchIndicator,
        absentEmployees,
        avgWorkingHours,
        maxWorkingHours,
        totalAbsenteeism: absences,
        lateAttendance: totalLateArrivals,
        attendanceRisk: empStats.filter(u => u.lateCount >= 3 || u.absentCount >= 2 || (u.workingDaysToDate >= 3 && u.attendanceRate < 80)).length
      },
      sseInitialPayload
    });
  } catch (err) {
    console.error("workforce-insights error:", err);
    res.status(500).json({ success: false, error: err.message });
  }
});

// ==========================================
// WORKFORCE LEAVE BALANCE REPORT API
// ==========================================
app.get("/api/reports/workforce-leave-balance", async (req, res) => {
  try {
    const role = safeString(req.query.role);
    const branch = safeString(req.query.branch);
    const department = safeString(req.query.department);
    const year = safeString(req.query.year);
    const monthYear = safeString(req.query.monthYear);
    const search = safeString(req.query.search);

    // Support monthYear (e.g., "2026-09" or "2026-all")
    let requestedYear = parseInt(year || new Date().getFullYear(), 10);
    let yearStartStr = `${requestedYear}-01-01`;
    let yearEndStr = `${requestedYear}-12-31`;

    if (monthYear) {
      if (monthYear.endsWith("-all")) {
        requestedYear = parseInt(monthYear.split("-")[0], 10);
        yearStartStr = `${requestedYear}-01-01`;
        yearEndStr = `${requestedYear}-12-31`;
      } else if (monthYear.includes("-")) {
        const [yStr, mStr] = monthYear.split("-");
        requestedYear = parseInt(yStr, 10);
        const monthNum = parseInt(mStr, 10);
        if (!isNaN(requestedYear) && !isNaN(monthNum)) {
          const lastDay = new Date(requestedYear, monthNum, 0).getDate();
          yearStartStr = `${requestedYear}-${mStr.padStart(2, '0')}-01`;
          yearEndStr = `${requestedYear}-${mStr.padStart(2, '0')}-${String(lastDay).padStart(2, '0')}`;
        }
      }
    }

    // Role-based Access Control Scope
    const rawRole = role.toLowerCase();
    const normalizedRole = rawRole.replace(/_/g, " ");
    const isAllAccessRole = [
      "hr admin", "hr_admin", "hr", "admin",
      "managing director", "managing_director", "md",
      "operation manager", "operation_manager",
      "finance manager", "finance_manager"
    ].some(r => rawRole.includes(r) || normalizedRole.includes(r));

    let profileFilter = ` WHERE LOWER(p.status) = 'active'${getCompanyUserSqlFilter(req, "p.user_id")}`;
    let pParams = [];

    if (!isAllAccessRole) {
      if ((rawRole.includes("branch") || rawRole.includes("leader")) && branch && branch !== "All") {
        profileFilter += " AND LOWER(p.branch) = LOWER(?)";
        pParams.push(branch);
      } else if ((rawRole.includes("department") || rawRole.includes("head") || rawRole.includes("hod")) && department && department !== "All") {
        profileFilter += " AND LOWER(p.department) = LOWER(?)";
        pParams.push(department);
      }
    } else {
      if (branch && branch !== 'All') {
        profileFilter += " AND LOWER(p.branch) = LOWER(?)";
        pParams.push(branch);
      }
      if (department && department !== 'All') {
        profileFilter += " AND LOWER(p.department) = LOWER(?)";
        pParams.push(department);
      }
    }

    if (search) {
      profileFilter += " AND (p.full_name ILIKE ? OR p.user_id ILIKE ?)";
      pParams.push(`%${search}%`, `%${search}%`);
    }

    // 1. Fetch Profiles
    const [profiles] = await pool.query(
      `SELECT p.user_id, p.full_name, p.branch, p.department, p.role as position,
              ${getEffectiveAnnualEntitlementSql("p", String(requestedYear))} as annual_entitlement,
              ${getEffectiveMedicalEntitlementSql("p", String(requestedYear))} as medical_entitlement,
              5 as emergency_entitlement
       FROM profiles p
       ${profileFilter}
       ORDER BY p.full_name ASC`,
      pParams
    );

    if (!profiles || profiles.length === 0) {
      return res.json({
        success: true,
        summary: { totalEmployees: 0, totalEntitlement: 0, totalTaken: 0, totalBalance: 0 },
        employees: []
      });
    }

    const userIds = profiles.map(p => p.user_id);
    const placeholders = userIds.map(() => '?').join(',');

    // 2. Fetch Adjustments for target year
    let adjustments = [];
    if (userIds.length > 0) {
      const [adjRows] = await pool.query(
        `SELECT employee_id, leave_type, SUM(adjustment_days) as total_adj
         FROM leave_balance_adjustments
         WHERE employee_id IN (${placeholders})
           AND COALESCE(year, EXTRACT(YEAR FROM COALESCE(created_at, CURRENT_TIMESTAMP))::int) = ?
         GROUP BY employee_id, leave_type`,
        [...userIds, requestedYear]
      );
      adjustments = adjRows;
    }

    // 3. Fetch Leave Requests (Approved & Pending) for target date window
    let leaveRequests = [];
    if (userIds.length > 0) {
      const [reqRows] = await pool.query(
        `SELECT user_id, leave_type, days, status
         FROM leave_requests
         WHERE user_id IN (${placeholders})
           AND status IN ('Approved', 'Pending', 'Pending HOD', 'Pending MD', 'Pending Finance')
           AND start_date <= ? AND end_date >= ?`,
        [...userIds, yearEndStr, yearStartStr]
      );
      leaveRequests = reqRows;
    }

    // Map adjustments by user_id
    const adjMap = {};
    (adjustments || []).forEach(r => {
      if (!adjMap[r.employee_id]) adjMap[r.employee_id] = {};
      const lt = (r.leave_type || '').toLowerCase();
      adjMap[r.employee_id][lt] = (adjMap[r.employee_id][lt] || 0) + parseFloat(r.total_adj || 0);
    });

    // Map leave requests by user_id
    const leaveMap = {};
    (leaveRequests || []).forEach(r => {
      if (!leaveMap[r.user_id]) leaveMap[r.user_id] = [];
      leaveMap[r.user_id].push(r);
    });

    let overallEntitlement = 0;
    let overallTaken = 0;
    let overallBalance = 0;

    const employeeBalances = profiles.map(p => {
      const uId = p.user_id;
      const userAdj = adjMap[uId] || {};
      const userLeaves = leaveMap[uId] || [];

      // Annual
      const baseAnnual = parseFloat(p.annual_entitlement || 14);
      const annualAdj = (userAdj['annual leave'] || 0) + (userAdj['annual & emergency leave'] || 0) + (userAdj['annual/emergency leave'] || 0) + (userAdj['cuti tahunan'] || 0);
      let annualTaken = 0;
      let annualPending = 0;

      // Medical
      const baseMedical = parseFloat(p.medical_entitlement || 14);
      const medicalAdj = (userAdj['sick leave'] || 0) + (userAdj['medical leave'] || 0) + (userAdj['cuti sakit'] || 0);
      let medicalTaken = 0;
      let medicalPending = 0;

      // Unpaid Leave (Cuti Tanpa Gaji)
      let unpaidTaken = 0;
      let unpaidPending = 0;

      // Replacement
      const replacementAdj = (userAdj['replacement leave'] || 0) + (userAdj['cuti ganti'] || 0);
      let replacementTaken = 0;
      let replacementPending = 0;

      userLeaves.forEach(lr => {
        const typeLower = (lr.leave_type || '').toLowerCase();
        const d = parseFloat(lr.days || 0);
        const isApproved = lr.status === 'Approved';

        if (typeLower.includes('annual') || typeLower.includes('tahunan')) {
          if (isApproved) annualTaken += d;
          else annualPending += d;
        } else if (typeLower.includes('medical') || typeLower.includes('sick') || typeLower.includes('sakit')) {
          if (isApproved) medicalTaken += d;
          else medicalPending += d;
        } else if (typeLower.includes('unpaid') || typeLower.includes('tanpa gaji') || typeLower.includes('un-paid')) {
          if (isApproved) unpaidTaken += d;
          else unpaidPending += d;
        } else if (typeLower.includes('replacement') || typeLower.includes('ganti')) {
          if (isApproved) replacementTaken += d;
          else replacementPending += d;
        } else if (typeLower.includes('emergency') || typeLower.includes('kecemasan')) {
          if (isApproved) annualTaken += d;
          else annualPending += d;
        }
      });

      const annualEnt = Math.max(0, baseAnnual + annualAdj);
      const annualBal = Math.max(0, annualEnt - annualTaken);

      const medicalEnt = Math.max(0, baseMedical + medicalAdj);
      const medicalBal = Math.max(0, medicalEnt - medicalTaken);

      const replacementEnt = Math.max(0, replacementAdj);
      const replacementBal = Math.max(0, replacementEnt - replacementTaken);

      const empEntitlement = annualEnt + medicalEnt + replacementEnt;
      const empTaken = annualTaken + medicalTaken + unpaidTaken + replacementTaken;
      const empTotalBalance = annualBal + medicalBal + replacementBal;

      overallEntitlement += empEntitlement;
      overallTaken += empTaken;
      overallBalance += empTotalBalance;

      // Determine Status Indicator
      let status = 'AVAILABLE';
      if (empEntitlement === 0) {
        status = 'NO ENTITLEMENT';
      } else if (empTotalBalance === 0) {
        status = 'FULLY USED';
      } else if (empTotalBalance <= 5) {
        status = 'LOW BALANCE';
      }

      return {
        user_id: uId,
        name: p.full_name,
        branch: p.branch || '—',
        department: p.department || '—',
        position: p.position || '—',
        annual: { entitlement: annualEnt, taken: annualTaken, pending: annualPending, remaining: annualBal },
        medical: { entitlement: medicalEnt, taken: medicalTaken, pending: medicalPending, remaining: medicalBal },
        unpaid: { entitlement: 0, taken: unpaidTaken, pending: unpaidPending, remaining: 0 },
        replacement: { entitlement: replacementEnt, taken: replacementTaken, pending: replacementPending, remaining: replacementBal },
        totalEntitlement: empEntitlement,
        totalTaken: empTaken,
        totalBalance: empTotalBalance,
        status
      };
    });

    res.json({
      success: true,
      summary: {
        totalEmployees: profiles.length,
        totalEntitlement: overallEntitlement,
        totalTaken: overallTaken,
        totalBalance: overallBalance
      },
      employees: employeeBalances
    });

  } catch (err) {
    console.error("workforce-leave-balance error:", err);
    res.status(500).json({ success: false, error: err.message });
  }
});

app.post("/api/outstation/log-location", async (req, res) => {
  try {
    const employee_id = safeString(req.body?.employee_id);
    const user_id = safeString(req.body?.user_id);
    const { attendance_id, latitude, longitude, accuracy, distance } = req.body || {};
    const uid = user_id || employee_id;
    await pool.query(
        `INSERT INTO employee_location_logs (user_id, employee_id, attendance_id, latitude, longitude, accuracy, location_type, ip_address) VALUES (?, ?, ?, ?, ?, ?, 'UPDATE', ?)`,
        [uid, uid, attendance_id || null, latitude, longitude, accuracy, req.ip || req.connection.remoteAddress]
    );

    // Also update today's attendance distance and coordinates if attendance_id or active attendance exists
    if (attendance_id) {
      await pool.query(
        `UPDATE attendances SET clock_in_latitude = COALESCE(?, clock_in_latitude), clock_in_longitude = COALESCE(?, clock_in_longitude), distance_meters = COALESCE(?, distance_meters) WHERE attendance_id = ?`,
        [latitude, longitude, distance !== undefined ? distance : null, attendance_id]
      );
    } else if (uid) {
      await pool.query(
        `UPDATE attendances SET clock_in_latitude = COALESCE(?, clock_in_latitude), clock_in_longitude = COALESCE(?, clock_in_longitude), distance_meters = COALESCE(?, distance_meters) 
         WHERE user_id = ? AND (clock_in AT TIME ZONE 'Asia/Kuala_Lumpur')::date = (CURRENT_TIMESTAMP AT TIME ZONE 'Asia/Kuala_Lumpur')::date AND clock_out IS NULL`,
        [latitude, longitude, distance !== undefined ? distance : null, uid]
      );
    }

    try {
      broadcastPresenceUpdate({ type: 'location-update', userId: uid, latitude, longitude, accuracy });
    } catch (err) {
      console.warn('broadcastPresenceUpdate failed:', err.message);
    }

    res.json({ success: true });
  } catch(e) {
    console.error(e);
    res.status(500).json({ success: false, error: e.message });
  }
});

app.get("/api/outstation/today", async (req, res) => {
  try {
    const companyFilterP = getCompanyUserSqlFilter(req, "p.user_id");
    const [rows] = await pool.query(`
      SELECT a.attendance_id, a.user_id, p.full_name, p.department, a.clock_in, a.clock_out, a.attendance_type
      FROM attendances a
      JOIN profiles p ON p.user_id = a.user_id
      WHERE (a.clock_in AT TIME ZONE 'Asia/Kuala_Lumpur')::date = (CURRENT_TIMESTAMP AT TIME ZONE 'Asia/Kuala_Lumpur')::date
        AND a.attendance_type = 'OUTSTATION'
        ${companyFilterP}
    `);
    
    // Postgres specific: getting latest row per user (scoped to active company)
    const [logs] = await pool.query(`
      SELECT DISTINCT ON (COALESCE(ell.user_id, ell.employee_id)) COALESCE(ell.user_id, ell.employee_id) as employee_id, ell.latitude, ell.longitude, ell.accuracy, ell.recorded_at, ell.location_type
      FROM employee_location_logs ell
      JOIN profiles p ON p.user_id = COALESCE(ell.user_id, ell.employee_id)
      WHERE (ell.recorded_at AT TIME ZONE 'Asia/Kuala_Lumpur')::date = (CURRENT_TIMESTAMP AT TIME ZONE 'Asia/Kuala_Lumpur')::date
        ${companyFilterP}
      ORDER BY COALESCE(ell.user_id, ell.employee_id), ell.recorded_at DESC
    `);
    
    res.json({ success: true, attendances: rows, latest_locations: logs });
  } catch(e) {
    console.error(e);
    res.status(500).json({ success: false, error: e.message });
  }
});

app.get("/api/outstation/history/:user_id", async (req, res) => {
  const userIdParam = safeString(req.params.user_id);
  try {
    const [logs] = await pool.query(`
      SELECT * FROM employee_location_logs
      WHERE (user_id = ? OR employee_id = ?) AND (recorded_at AT TIME ZONE 'Asia/Kuala_Lumpur')::date = (CURRENT_TIMESTAMP AT TIME ZONE 'Asia/Kuala_Lumpur')::date
      ORDER BY recorded_at ASC
    `, [userIdParam, userIdParam]);
    res.json({ success: true, history: logs });
  } catch(e) {
    console.error(e);
    res.status(500).json({ success: false, error: e.message });
  }
});

app.put("/api/branches/:code", async (req, res) => {
  try {
    const codeParam = safeString(req.params.code);
    const isNumericId = /^\d+$/.test(codeParam.trim());
    const rawNewCode = req.body?.code ? safeString(req.body.code).trim().toUpperCase() : "";
    const name = safeString(req.body?.name);
    const location = safeString(req.body?.location);
    const zone = safeString(req.body?.zone);
    const operating_zone = safeString(req.body?.operating_zone);
    const rawCompanyId = req.body?.company_id || req.body?.companyId || req.query?.company_id || req.query?.companyId;
    const company_id = rawCompanyId ? parseInt(rawCompanyId, 10) : null;
    const { latitude, longitude, radius } = req.body || {};
    if (!codeParam || !name) {
      return res.status(400).json({ success: false, error: "Invalid input format" });
    }
    const finalZone = zone || operating_zone || 'ZONE_B';

    let existingRows;
    if (isNumericId) {
      [existingRows] = await pool.query(`SELECT id, code, company_id FROM branches WHERE id = ? LIMIT 1`, [parseInt(codeParam.trim(), 10)]);
    } else if (company_id) {
      [existingRows] = await pool.query(`SELECT id, code, company_id FROM branches WHERE UPPER(code) = ? AND company_id = ? LIMIT 1`, [codeParam.trim().toUpperCase(), company_id]);
    } else {
      [existingRows] = await pool.query(`SELECT id, code, company_id FROM branches WHERE UPPER(code) = ? ORDER BY company_id ASC LIMIT 1`, [codeParam.trim().toUpperCase()]);
    }
    if (!existingRows || existingRows.length === 0) {
      return res.status(404).json({ success: false, error: "Branch not found" });
    }
    const existingBranch = existingRows[0];
    const oldCode = String(existingBranch.code || '').trim().toUpperCase();
    const newCode = (rawNewCode || oldCode) || oldCode;
    const effectiveCompanyId = company_id || existingBranch.company_id || 1;

    if (newCode !== oldCode) {
      const [conflict] = await pool.query(
        `SELECT id FROM branches WHERE company_id = ? AND UPPER(code) = ? AND id != ? LIMIT 1`,
        [effectiveCompanyId, newCode, existingBranch.id]
      );
      if (conflict && conflict.length > 0) {
        return res.status(409).json({ success: false, error: `Branch code '${newCode}' already exists in this company.` });
      }
      await pool.query(
        `INSERT INTO branches (code, name, branch, location, latitude, longitude, radius, operating_zone, company_id) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [newCode, name, name, location, latitude || null, longitude || null, radius || 50, finalZone, effectiveCompanyId]
      ).catch(() => {});
      await pool.query(`UPDATE company_user_roles SET branch_id = ? WHERE UPPER(branch_id) = ? AND company_id = ?`, [newCode, oldCode, existingBranch.company_id || 1]).catch(() => {});
      await pool.query(`DELETE FROM branch_geofence_settings WHERE UPPER(branch_code) = ? AND company_id = ?`, [newCode, effectiveCompanyId]).catch(() => {});
      await pool.query(`UPDATE branch_geofence_settings SET branch_code = ?, company_id = ? WHERE UPPER(branch_code) = ? AND company_id = ?`, [newCode, effectiveCompanyId, oldCode, existingBranch.company_id || 1]).catch(() => {});
      if ((existingBranch.company_id || 1) === 1) {
        await pool.query(`UPDATE profiles SET branch = ? WHERE UPPER(branch) = ?`, [newCode, oldCode]).catch(() => {});
        await pool.query(`UPDATE employee_work_assignment SET location = ? WHERE UPPER(location) = ?`, [newCode, oldCode]).catch(() => {});
        await pool.query(`UPDATE employee_allowed_locations SET allowed_branch = ? WHERE UPPER(allowed_branch) = ?`, [newCode, oldCode]).catch(() => {});
        await pool.query(`UPDATE outstation_assignments SET branch = ? WHERE UPPER(branch) = ?`, [newCode, oldCode]).catch(() => {});
        await pool.query(`UPDATE employee_company_history SET new_branch = ? WHERE UPPER(new_branch) = ?`, [newCode, oldCode]).catch(() => {});
        await pool.query(`UPDATE employee_company_history SET previous_branch = ? WHERE UPPER(previous_branch) = ?`, [newCode, oldCode]).catch(() => {});
        await pool.query(`UPDATE attendances SET location = ? WHERE UPPER(location) = ?`, [newCode, oldCode]).catch(() => {});
        await pool.query(`UPDATE company_leave_calendar SET branch_id = ? WHERE UPPER(branch_id) = ?`, [newCode, oldCode]).catch(() => {});
      }
      await pool.query(`DELETE FROM branches WHERE id = ?`, [existingBranch.id]).catch(() => {});
    } else {
      await pool.query(
        `UPDATE branches SET name = ?, location = ?, latitude = ?, longitude = ?, radius = ?, operating_zone = ?, company_id = COALESCE(?, company_id) WHERE id = ?`,
        [name, location, latitude || null, longitude || null, radius || 50, finalZone, company_id, existingBranch.id]
      );
    }

    // Sync branch to work schedules if company_id / operating_zone changed
    try {
      const [bRows] = await pool.query("SELECT company_id, operating_zone FROM branches WHERE company_id = ? AND UPPER(code) = ? LIMIT 1", [effectiveCompanyId, newCode]);
      if (bRows[0]) {
        const effectiveCompId = bRows[0].company_id || 1;
        const effectiveZone = bRows[0].operating_zone || 'ZONE_B';
        const [schedRows] = await pool.query(
          "SELECT id, operating_zone, branch_ids, branch_id FROM work_schedules WHERE company_id = ?",
          [effectiveCompId]
        );
        for (const ws of schedRows) {
          const wsZoneRaw = safeString(ws.operating_zone).trim();
          const wsZoneUpper = wsZoneRaw.toUpperCase().replace(/\s+/g, '_');
          const wsZone = wsZoneUpper === 'ZONE_A' ? 'ZONE_A' : wsZoneUpper === 'ZONE_B' ? 'ZONE_B' : wsZoneRaw;
          let codes = Array.isArray(ws.branch_ids)
            ? ws.branch_ids.map((c) => String(c).trim().toUpperCase()).filter(Boolean)
            : (ws.branch_id ? String(ws.branch_id).split(',').map((c) => c.trim().toUpperCase()).filter(Boolean) : []);
          
          // Remove oldCode if it was renamed
          if (oldCode !== newCode && codes.includes(oldCode)) {
            codes = codes.filter(c => c !== oldCode);
          }

          const isMatch = (wsZone && effectiveZone && wsZone === effectiveZone) || (!wsZone && (effectiveZone === 'STANDARD' || schedRows.length === 1));
          if (isMatch) {
            if (!codes.includes(newCode)) {
              codes.push(newCode);
              codes.sort();
              await pgPool.query(
                "UPDATE work_schedules SET branch_ids = $1::jsonb, branch_id = $2, updated_at = CURRENT_TIMESTAMP WHERE id = $3",
                [JSON.stringify(codes), codes.join(','), ws.id]
              );
            }
          } else {
            if (codes.includes(newCode)) {
              codes = codes.filter(c => c !== newCode);
              await pgPool.query(
                "UPDATE work_schedules SET branch_ids = $1::jsonb, branch_id = $2, updated_at = CURRENT_TIMESTAMP WHERE id = $3",
                [JSON.stringify(codes), codes.length > 0 ? codes.join(',') : null, ws.id]
              );
            }
          }
        }
      }
    } catch (wsErr) {
      console.warn("Could not sync branch to work schedules on update:", wsErr);
    }

    res.json({ success: true });
  } catch (e) {
    console.error(e);
    res.status(500).json({ success: false, error: e.message });
  }
});

app.get("/api/branches", async (req, res) => {
  try {
    const rawCompanyId = req.query.company_id || req.query.companyId || req.companyId;
    let companyId = rawCompanyId ? parseInt(rawCompanyId, 10) : null;

    companyId = await resolveAssureCompanyId(req, companyId);
    let whereClause = "";
    let queryParams = [];

    if (companyId) {
      if (companyId === 1) {
        whereClause = "WHERE (b.company_id = 1 OR b.company_id IS NULL)";
      } else {
        whereClause = "WHERE b.company_id = ?";
        queryParams.push(companyId);
      }
    }

    const queryStr = `
      SELECT 
        b.id,
        b.code, 
        b.name,
        b.location,
        b.latitude,
        b.longitude,
        b.radius,
        b.operating_zone,
        b.company_id,
        (
          SELECT p.full_name 
          FROM profiles p
          LEFT JOIN user_role ur ON p.user_id = ur.user_id
          LEFT JOIN roles r ON p.role_id = r.id
          WHERE p.status = 'Active' AND (
            (b.code = 'HQ' AND (
              LOWER(COALESCE(ur.role, '')) IN ('managing_director', 'managing director', 'md')
              OR LOWER(COALESCE(r.name, '')) IN ('managing_director', 'managing director', 'md')
            )) 
            OR (b.code != 'HQ' AND UPPER(p.branch) = UPPER(b.code) AND (
              LOWER(COALESCE(ur.role, '')) LIKE '%branch%leader%'
              OR LOWER(COALESCE(r.name, '')) LIKE '%branch%leader%'
              OR LOWER(COALESCE(p.role, '')) LIKE '%branch%leader%'
            )) 
          )
          LIMIT 1
        ) AS leader_name
      FROM branches b 
      ${whereClause}
      ORDER BY 
        CASE WHEN b.code = 'HQ' THEN 0 ELSE 1 END,
        b.name ASC
    `;
    let [rows] = await pool.query(queryStr, queryParams);
    
    if (rows.length === 0 && (!companyId || companyId === 1)) {
      const fallbackBranches = [
        { code: "HQ", name: "Rayhar HQ", location: "Kemaman,Terengganu" },
        { code: "KMM", name: "Kemaman", location: "Kemaman,Terengganu" },
        { code: "CNH", name: "Cheneh", location: "Kemaman,Terengganu" },
        { code: "KBG", name: "Kuala Berang", location: "Hulu Terengganu,Terengganu" },
        { code: "TGG", name: "Kuala Terengganu", location: "Kuala Terengganu,Terengganu" },
        { code: "DGN", name: "Dungun", location: "Dungun,Terengganu" },
        { code: "JTH", name: "Jertih", location: "Besut,Terengganu" },
        { code: "KBR", name: "Kota Bharu", location: "Kota Bharu,Kelantan" },
        { code: "RMP", name: "Rompin", location: "Rompin,Pahang" },
        { code: "MZM", name: "Muadzam Shah", location: "Muadzam Shah,Pahang" },
        { code: "SHA", name: "Shah Alam", location: "Shah Alam,Selangor" },
        { code: "BBB", name: "Bandar Baru Bangi", location: "Bandar Baru Bangi,Selangor" },
        { code: "KUL", name: "Kuala Lumpur", location: "Kuala Lumpur,Wilayah Persekutuan" },
        { code: "IPH", name: "Ipoh", location: "Ipoh,Perak" },
        { code: "MJG", name: "Manjung", location: "Manjung,Perak" },
        { code: "KKS", name: "Kuala Kangsar", location: "Kuala Kangsar,Perak" },
        { code: "MLK", name: "Melaka", location: "Melaka,Melaka" },
        { code: "AOR", name: "Alor Setar", location: "Alor Setar,Kedah" },
        { code: "BTM", name: "Bertam", location: "Bertam,Pulau Pinang" },
        { code: "SNS", name: "Seremban", location: "Seremban,Negeri Sembilan" },
        { code: "BTP", name: "Batu Pahat", location: "Batu Pahat,Johor" },
        { code: "JB", name: "Johor Bharu", location: "Johor Bharu,Johor" },
        { code: "TWU", name: "Tawau", location: "Tawau,Sabah" }
      ];

      for (const b of fallbackBranches) {
        await pool.query(
          "INSERT INTO branches (branch, code, name, location) VALUES (?, ?, ?, ?)",
          [b.code, b.code, b.name, b.location]
        );
      }
      
      const [reFetch] = await pool.query(queryStr, queryParams);
      rows = reFetch;
    }

    res.json({
      success: true,
      branches: rows
    });

  } catch (err) {
    console.error("Error fetching branches:", err);
    res.status(500).json({
      success: false,
      error: err.message
    });
  }
});

app.post("/api/branches", async (req, res) => {
  const { code, name, location, operating_zone, latitude, longitude, radius, company_id, operatorName, operatorRole } = req.body || {};
  const safeCode = safeString(code).toUpperCase();
  const safeName = safeString(name);
  const safeOperatorName = safeString(operatorName);
  const safeOperatorRole = safeString(operatorRole);

  if (!safeCode || !safeName) {
    return res.status(400).json({ success: false, error: "Code and name are required" });
  }

  try {
    const cleanCode = safeCode;
    const branchCompanyId = parseInt(company_id || req.companyId || req.query?.company_id || 1, 10) || 1;
    const [existing] = await pool.query("SELECT id, code FROM branches WHERE company_id = ? AND UPPER(code) = ?", [branchCompanyId, cleanCode]);
    if (existing.length > 0) {
      return res.status(409).json({ success: false, error: `Branch code '${cleanCode}' already exists in this company` });
    }

    const branchLocation = safeString(location) || 'RAYHAR BRANCH';
    const rawZone = safeString(operating_zone) || 'ZONE_B';
    const upperZone = rawZone.trim().toUpperCase().replace(/\s+/g, '_');
    const zone = upperZone === 'ZONE_A' ? 'ZONE_A' : upperZone === 'ZONE_B' ? 'ZONE_B' : rawZone.trim();
    const latVal = latitude !== undefined && latitude !== null && latitude !== '' ? parseFloat(latitude) : null;
    const lngVal = longitude !== undefined && longitude !== null && longitude !== '' ? parseFloat(longitude) : null;
    const radVal = radius !== undefined && radius !== null && radius !== '' ? parseFloat(radius) : 50;

    await pool.query(
      "INSERT INTO branches (branch, code, name, location, operating_zone, latitude, longitude, radius, company_id) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)",
      [cleanCode, cleanCode, safeName, branchLocation, zone, latVal, lngVal, radVal, branchCompanyId]
    );

    // Sync new branch into matching work_schedules.branch_ids
    try {
      const [schedRows] = await pool.query(
        "SELECT id, operating_zone, branch_ids, branch_id FROM work_schedules WHERE company_id = ?",
        [branchCompanyId]
      );
      for (const ws of schedRows) {
        const wsZoneRaw = safeString(ws.operating_zone).trim();
        const wsZoneUpper = wsZoneRaw.toUpperCase().replace(/\s+/g, '_');
        const wsZone = wsZoneUpper === 'ZONE_A' ? 'ZONE_A' : wsZoneUpper === 'ZONE_B' ? 'ZONE_B' : wsZoneRaw;
        const isMatch = (wsZone && zone && wsZone === zone) || (!wsZone && (zone === 'STANDARD' || schedRows.length === 1));
        if (isMatch) {
          let codes = Array.isArray(ws.branch_ids)
            ? ws.branch_ids.map((c) => String(c).trim().toUpperCase()).filter(Boolean)
            : (ws.branch_id ? String(ws.branch_id).split(',').map((c) => c.trim().toUpperCase()).filter(Boolean) : []);
          if (!codes.includes(cleanCode)) {
            codes.push(cleanCode);
            codes.sort();
            await pgPool.query(
              "UPDATE work_schedules SET branch_ids = $1::jsonb, branch_id = $2, updated_at = CURRENT_TIMESTAMP WHERE id = $3",
              [JSON.stringify(codes), codes.join(','), ws.id]
            );
          }
        }
      }
    } catch (syncErr) {
      console.warn("Could not sync new branch to work_schedules:", syncErr.message);
    }

    // Broadcast branch registration event via SSE
    broadcastPresenceUpdate({
      type: "config-change",
      timestamp: new Date().toISOString(),
      operatorName: safeOperatorName || "System",
      operatorRole: safeOperatorRole || "admin",
      action: `Registered new branch: ${safeName} (${cleanCode})`
    });

    res.json({ success: true, message: "Branch created successfully" });
  } catch (err) {
    console.error("Error creating branch:", err);
    res.status(500).json({ success: false, error: err.message });
  }
});

app.delete("/api/branches/:id", async (req, res) => {
  const identifier = safeString(req.params.id).trim();
  const isNumericId = /^\d+$/.test(identifier);
  const queryCompanyId = req.query.company_id || req.query.companyId;
  const lookupCompanyId = queryCompanyId ? parseInt(queryCompanyId, 10) : null;
  const operatorName = safeString(req.query.operatorName) || 'HR';
  try {
    let branchRow;
    if (isNumericId) {
      [branchRow] = await pool.query("SELECT id, code, name, company_id FROM branches WHERE id = ?", [parseInt(identifier, 10)]);
    } else if (lookupCompanyId) {
      [branchRow] = await pool.query("SELECT id, code, name, company_id FROM branches WHERE UPPER(code) = ? AND company_id = ?", [identifier.toUpperCase(), lookupCompanyId]);
    } else {
      [branchRow] = await pool.query("SELECT id, code, name, company_id FROM branches WHERE UPPER(code) = ? ORDER BY company_id ASC LIMIT 1", [identifier.toUpperCase()]);
    }
    if (!branchRow || branchRow.length === 0) {
      return res.status(404).json({ success: false, error: "Branch not found" });
    }
    const targetBranch = branchRow[0];
    const id = String(targetBranch.code || identifier).toUpperCase();
    const branchName = targetBranch.name || id;
    const branchCompId = targetBranch.company_id || 1;
    
    // Delete geofence settings and branch scoped to this company + id only
    await pool.query("DELETE FROM branch_geofence_settings WHERE UPPER(branch_code) = ? AND company_id = ?", [id, branchCompId]).catch(e => console.warn(e.message));
    await pool.query("DELETE FROM branches WHERE id = ?", [targetBranch.id]);

    // Remove deleted branch code from work_schedules.branch_ids
    try {
      const [schedRows] = await pool.query("SELECT id, branch_ids, branch_id FROM work_schedules WHERE company_id = ?", [branchCompId]);
      for (const ws of schedRows) {
        let codes = Array.isArray(ws.branch_ids)
          ? ws.branch_ids.map((c) => String(c).trim().toUpperCase()).filter(Boolean)
          : (ws.branch_id ? String(ws.branch_id).split(',').map((c) => c.trim().toUpperCase()).filter(Boolean) : []);
        if (codes.includes(id)) {
          codes = codes.filter((c) => c !== id);
          await pgPool.query(
            "UPDATE work_schedules SET branch_ids = $1::jsonb, branch_id = $2, updated_at = CURRENT_TIMESTAMP WHERE id = $3",
            [JSON.stringify(codes), codes.length > 0 ? codes.join(',') : null, ws.id]
          );
        }
      }
    } catch (syncErr) {
      console.warn("Could not remove deleted branch from work_schedules:", syncErr.message);
    }
    
    // Log activity
    await pool.query(
      `INSERT INTO activity_logs (actor, action, target, context, type) VALUES ($1, $2, $3, $4, $5)`,
      [operatorName, 'deleted a branch', branchName, `Branch code: ${id}`, 'system']
    );

    res.json({ success: true, message: "Branch deleted successfully" });
  } catch (err) {
    console.error("Error deleting branch:", err);
    res.status(500).json({ success: false, error: err.message });
  }
});

// ===============================
// GET BRANCHES STATS API
// ===============================
app.get("/api/branches-stats", async (req, res) => {
  try {
    const todayStr = new Date().toLocaleDateString('en-CA');
    const rawCompanyId = req.query.company_id || req.query.companyId || req.companyId;
    let companyId = rawCompanyId ? parseInt(rawCompanyId, 10) : null;

    companyId = await resolveAssureCompanyId(req, companyId);

    let branchQuery = `SELECT code, company_id FROM branches`;
    let branchParams = [];
    if (companyId) {
      if (companyId === 1) {
        branchQuery += ` WHERE (company_id = 1 OR company_id IS NULL)`;
      } else {
        branchQuery += ` WHERE company_id = ?`;
        branchParams.push(companyId);
      }
    }
    branchQuery += ` ORDER BY code ASC`;
    const [branchRows] = await pool.query(branchQuery, branchParams);

    const companyFilter = getCompanyUserSqlFilter(req, "p.user_id");
    let profileQuery = `SELECT p.user_id, p.branch FROM profiles p WHERE p.status = 'Active' AND (p.created_at IS NULL OR (p.created_at AT TIME ZONE 'Asia/Kuala_Lumpur')::date <= CURRENT_DATE) ${companyFilter}`;
    let profileParams = [];
    if (companyId && companyId !== 1) {
      profileQuery = `
        SELECT p.user_id, COALESCE(cur.branch_id, p.branch) AS branch
        FROM profiles p
        JOIN company_user_roles cur ON cur.user_id = p.user_id AND cur.company_id = ? AND cur.status = 'active'
        WHERE p.status = 'Active' AND (p.created_at IS NULL OR (p.created_at AT TIME ZONE 'Asia/Kuala_Lumpur')::date <= CURRENT_DATE)
      `;
      profileParams.push(companyId);
    }
    const [allProfiles] = await pool.query(profileQuery, profileParams);
    const [attRows] = await pool.query(`SELECT DISTINCT user_id FROM attendances WHERE DATE(clock_in) = CURRENT_DATE`);
    const [rawLeaveRows] = await pool.query(`
      SELECT lr.user_id, lr.leave_type, lr.reason, lr.cuti_ganti_tarikh, lr.start_date, lr.end_date, p.branch
      FROM leave_requests lr
      JOIN profiles p ON p.user_id = lr.user_id
      WHERE lr.status = 'Approved' AND CURRENT_DATE BETWEEN lr.start_date AND lr.end_date AND p.status = 'Active'
    `);
    const [oaRows] = await pool.query(`
      SELECT DISTINCT user_id FROM outstation_assignments WHERE status != 'Cancelled' AND CURRENT_DATE BETWEEN (start_date AT TIME ZONE 'Asia/Kuala_Lumpur')::date AND (end_date AT TIME ZONE 'Asia/Kuala_Lumpur')::date
    `);
    
    const activeLeaves = rawLeaveRows.filter(lr => isEmployeeOnLeaveOnDate(lr, todayStr));
    const onLeaveUserIds = new Set(activeLeaves.map(lr => lr.user_id));
    const oaUserIds = new Set(oaRows.map(o => o.user_id));
    const attUserIds = new Set(attRows.map(a => a.user_id));

    const stats = branchRows.map(b => {
      const branchProfiles = allProfiles.filter(p => p.branch === b.code);
      const totalEmployees = branchProfiles.length;
      let presentCount = 0;
      let onLeaveCount = 0;
      let outstationCount = 0;

      branchProfiles.forEach(p => {
        if (oaUserIds.has(p.user_id)) outstationCount++;
        else if (onLeaveUserIds.has(p.user_id)) onLeaveCount++;
        else if (attUserIds.has(p.user_id)) presentCount++;
      });

      return {
        branch: b.code,
        total_employees: totalEmployees,
        present_today: presentCount,
        on_leave: onLeaveCount,
        outstation: outstationCount
      };
    });

    res.json({ success: true, stats });
  } catch (err) {
    console.error("Error fetching branches stats:", err);
    res.status(500).json({ success: false, error: err.message });
  }
});

// ===============================
// DEPARTMENTS API (HQ Departments)
// ===============================
app.get("/api/departments", async (req, res) => {
  try {
    const rawCompanyId = req.query.company_id || req.query.companyId || req.companyId;
    let companyId = rawCompanyId ? parseInt(rawCompanyId, 10) : null;

    companyId = await resolveAssureCompanyId(req, companyId);
    let query = "SELECT * FROM departments ORDER BY id ASC";
    let params = [];
    if (companyId) {
      if (companyId === 1) {
        query = "SELECT * FROM departments WHERE company_id = 1 OR company_id IS NULL ORDER BY id ASC";
      } else {
        query = "SELECT * FROM departments WHERE company_id = ? ORDER BY id ASC";
        params = [companyId];
      }
    }
    const [rows] = await pool.query(query, params);
    res.json({ success: true, departments: rows });
  } catch (error) {
    console.error("Fetch departments error:", error);
    res.status(500).json({ success: false, error: "Server Error" });
  }
});

app.post("/api/departments", async (req, res) => {
  const { code, name, operatorName, operatorRole } = req.body || {};
  const safeCode = safeString(code).toUpperCase();
  const safeName = safeString(name);
  const safeOperatorName = safeString(operatorName);
  const safeOperatorRole = safeString(operatorRole);
  
  if (!safeCode || !safeName) {
    return res.status(400).json({ success: false, error: "Code and name are required" });
  }

  try {
    const [existing] = await pool.query(
      "SELECT * FROM departments WHERE code = ? OR name = ?", 
      [safeCode, safeName]
    );

    if (existing.length > 0) {
      return res.status(409).json({ success: false, error: "Department with this code or name already exists" });
    }

    const targetCompanyId = parseInt(req.body?.company_id || req.companyId || req.query.company_id || 1, 10) || 1;
    await pool.query(
      "INSERT INTO departments (code, name, company_id) VALUES (?, ?, ?)",
      [safeCode, safeName, targetCompanyId]
    );

    // Broadcast department registration event via SSE
    broadcastPresenceUpdate({
      type: "config-change",
      timestamp: new Date().toISOString(),
      operatorName: safeOperatorName || "System",
      operatorRole: safeOperatorRole || "admin",
      action: `Created department: ${safeName} (${safeCode})`
    });

    res.json({ success: true, message: "Department registered successfully" });
  } catch (error) {
    console.error("Register department error:", error);
    res.status(500).json({ success: false, error: "Server Error" });
  }
});

app.delete("/api/departments/:id", async (req, res) => {
  const id = safeString(req.params.id);
  const operatorName = safeString(req.query.operatorName) || 'HR';
  try {
    await pool.query("DELETE FROM departments WHERE name = ?", [id]);
    
    // Log activity
    await pool.query(
      `INSERT INTO activity_logs (actor, action, target, context, type) VALUES ($1, $2, $3, $4, $5)`,
      [operatorName, 'deleted a department', id, `Department name: ${id}`, 'system']
    );

    res.json({ success: true, message: "Department deleted successfully" });
  } catch (err) {
    console.error("Error deleting department:", err);
    res.status(500).json({ success: false, error: err.message });
  }
});

// ===============================
// WHO'S OUT TODAY
// ===============================
app.post("/api/hr/maternity-leave", async (req, res) => {
  const user_id = safeString(req.body?.user_id || req.body?.employee_id);
  const start_date = safeString(req.body?.start_date);
  const end_date = safeString(req.body?.end_date);
  const days = Number(req.body?.days) || 98;
  const edd = safeString(req.body?.edd);
  const approver_id = safeString(req.body?.approver_id || req.user?.id || req.user?.user_id) || "HR";
  const reason =
    safeString(req.body?.reason) ||
    `Maternity Leave Allocation (${days} Days)${edd ? ` • EDD: ${edd}` : ""}`;

  if (!user_id || !start_date || !end_date) {
    return res.status(400).json({
      success: false,
      error: "user_id, start_date, and end_date are required.",
    });
  }

  try {
    const [result] = await pool.query(
      `INSERT INTO leave_requests
        (user_id, created_by, employee_id, leave_type, start_date, end_date, days, leave_session, start_session, end_session, reason, status, approver_id, approver_note)
       VALUES (?, ?, ?, 'Maternity Leave', ?, ?, ?, 'FULL', 'FULL', 'FULL', ?, 'Approved', ?, ?)`,
      [user_id, approver_id, user_id, start_date, end_date, days, reason, approver_id, "Maternity Leave allocated by HR"]
    );

    const leaveId = result.insertId;
    if (leaveId) {
      await pool
        .query(
          `INSERT INTO leave_approvals (leave_id, approver_id, approver_role, status, remarks)
           VALUES (?, ?, 'HR Admin', 'Approved', ?)`,
          [leaveId, approver_id, "Maternity Leave allocated by HR"]
        )
        .catch(() => {});
    }

    if (typeof broadcastPresenceUpdate === "function") {
      broadcastPresenceUpdate({ type: "leave-status", refresh: true });
      broadcastPresenceUpdate({ type: "refresh" });
    }

    const [matEmpRows] = await pool.query("SELECT full_name FROM profiles WHERE user_id = ? LIMIT 1", [user_id]).catch(() => [[]]);
    const matEmpName = matEmpRows?.[0]?.full_name || user_id;
    const matCompId = await resolveCompanyIdForUser(pgPool, user_id, req.companyId);
    await recordSystemAudit(req, {
      category: 'PERSONNEL_ENTITLEMENT_ADJUST',
      description: `Allocated Maternity Leave (${days} days, ${start_date} to ${end_date}) for ${matEmpName} (${user_id})`,
      newValues: { user_id, full_name: matEmpName, leave_id: leaveId, leave_type: 'Maternity Leave', days, start_date, end_date, edd: edd || null },
      companyId: matCompId,
    });

    return res.status(201).json({
      success: true,
      leave_id: leaveId,
      status: "Approved",
      leave_type: "Maternity Leave",
    });
  } catch (err) {
    console.error("POST /api/hr/maternity-leave error:", err);
    return res.status(500).json({ success: false, error: err.message });
  }
});

app.get("/api/who-out-today", async (req, res) => {
  const role = safeString(req.query.role);
  const branch = safeString(req.query.branch);
  const department = safeString(req.query.department);
  const date = safeString(req.query.date);

  let targetDate = date || null;
  if (!targetDate) {
    const now = new Date();
    const klOffset = 8 * 60; // UTC+8
    const utc = now.getTime() + (now.getTimezoneOffset() * 60000);
    const klTime = new Date(utc + (klOffset * 60000));
    const yyyy = klTime.getFullYear();
    const mm = String(klTime.getMonth() + 1).padStart(2, '0');
    const dd = String(klTime.getDate()).padStart(2, '0');
    targetDate = `${yyyy}-${mm}-${dd}`;
  }

  try {
    const filters = [];
    const params = [];
    let effectiveCompanyId = req?.companyId || req?.query?.company_id || req?.query?.companyId;
    effectiveCompanyId = await resolveAssureCompanyId(req, effectiveCompanyId);
    const companyFilter = getCompanyUserSqlFilterById(effectiveCompanyId, "p.user_id");
    if (companyFilter) {
      filters.push(companyFilter.replace(/^\s*AND\s+/i, ""));
    }

    if ((role === "branch_leader" || role === "assure_leader") && branch) {
      filters.push("LOWER(p.branch) = LOWER(?)");
      params.push(branch);
    } else if (role === "head_of_department" && department) {
      filters.push("LOWER(p.department) = LOWER(?)");
      params.push(department);
    } else if (role === "head_of_department") {
      filters.push("1 = 0");
    } else if (!["hr_admin", "admin", "hr", "managing_director", "md", "finance_manager", "operation_manager"].includes(role) && branch) {
      filters.push("LOWER(p.branch) = LOWER(?)");
      params.push(branch);
    }

    const whereClause = filters.length ? `AND ${filters.join(" AND ")}` : "";

    const [leaveRows] = await pool.query(`
      SELECT
        lr.leave_id,
        lr.user_id,
        COALESCE(lr.created_by, lr.user_id) AS created_by,
        COALESCE(lr.employee_id, lr.user_id) AS employee_id,
        lr.leave_type,
        lr.start_date,
        lr.end_date,
        lr.days::float AS days,
        COALESCE(lr.leave_session, 'FULL') AS leave_session,
        COALESCE(lr.start_session, 'FULL') AS start_session,
        COALESCE(lr.end_session, 'FULL') AS end_session,
        lr.reason,
        lr.cuti_ganti_tarikh,
        p.full_name,
        p.branch
      FROM leave_requests lr
      JOIN profiles p ON p.user_id = lr.user_id
      WHERE lr.status = 'Approved'
        AND ?::date BETWEEN lr.start_date AND lr.end_date
        ${whereClause}
    `, [targetDate, ...params]);

    const activeLeaves = [];
    for (const lr of leaveRows) {
      if (isEmployeeOnLeaveOnDate(lr, targetDate)) {
        const isRepLeave = lr.leave_type && (
          lr.leave_type.toUpperCase().includes('REPLACEMENT') || 
          lr.leave_type.toUpperCase().includes('GANTI')
        );
        activeLeaves.push({
          ...lr,
          start_date: isRepLeave ? targetDate : lr.start_date,
          end_date: isRepLeave ? targetDate : lr.end_date,
        });
      }
    }

    const [outstationRows] = await pool.query(`
      SELECT 
        o.id as leave_id,
        o.user_id,
        'Outstation' as leave_type,
        o.start_date,
        o.end_date,
        o.total_days as days,
        o.destination as reason,
        p.full_name,
        p.branch
      FROM outstation_assignments o
      JOIN profiles p ON p.user_id = o.user_id
      WHERE o.status != 'Cancelled'
        AND ?::date BETWEEN o.start_date AND o.end_date
        ${whereClause}
    `, [targetDate, ...params]);

    const combined = [...activeLeaves, ...outstationRows].sort((a, b) => new Date(a.end_date).getTime() - new Date(b.end_date).getTime());

    res.json({ success: true, employees: combined });
  } catch (err) {
    console.error("Who Out Today Error:", err);
    res.status(500).json({ success: false, error: err.message });
  }
});

// ===============================
// REPORT GENERATOR API
// ===============================
app.get("/api/reports/generator", async (req, res) => {
  try {
    let type = safeString(req.query.type);
    let month = safeString(req.query.month);
    let year = safeString(req.query.year);
    let branch = safeString(req.query.branch);
    let department = safeString(req.query.department);
    let statusFilter = safeString(req.query.status);
    let requesterRole = safeLower(req.query.requesterRole);
    let requesterBranch = safeString(req.query.requesterBranch);
    let requesterDept = safeString(req.query.requesterDept);
    let requesterId = safeString(req.query.requesterId || req.query.userId || req.query.user_id);
    
    // Resolve user authorization scope dynamically
    const resolvedScope = await resolveUserScope(req, requesterId, requesterRole);

    // Resolve requester's branch & department if not supplied
    if (requesterId && (!requesterBranch || !requesterDept)) {
      try {
        const [uProf] = await pool.query("SELECT branch, department FROM profiles WHERE user_id = ? LIMIT 1", [requesterId]);
        if (uProf[0]) {
          if (!requesterBranch) requesterBranch = uProf[0].branch || "";
          if (!requesterDept) requesterDept = uProf[0].department || "";
        }
      } catch (e) {}
    }

    // Determine target company IDs based on scope:
    const rawCompanies = req.query.companies || req.query.company_ids || req.query.company_id || req.companyId;
    let selectedCompanyIds = [];

    if (resolvedScope === 'Parent Group Data') {
      // 4. Parent Group Data: can view multiple companies or all companies
      if (rawCompanies && rawCompanies !== 'all') {
        if (Array.isArray(rawCompanies)) {
          selectedCompanyIds = rawCompanies.map(Number).filter(n => !isNaN(n) && n > 0);
        } else {
          selectedCompanyIds = String(rawCompanies)
            .split(',')
            .map(s => parseInt(s.trim(), 10))
            .filter(n => !isNaN(n) && n > 0);
        }
      }
    } else {
      // 1. Own Data Only, 2. Own Branch Data Only, 3. Company Staff Data:
      // Strictly constrained to their own company workspace!
      let userCompanyId = null;
      if (requesterId) {
        try {
          const [cur] = await pool.query(
            "SELECT company_id FROM company_user_roles WHERE user_id = ? AND status = 'active' ORDER BY is_default DESC LIMIT 1",
            [requesterId]
          );
          if (cur[0]?.company_id) userCompanyId = cur[0].company_id;
        } catch (e) {}
      }
      if (!userCompanyId && rawCompanies && rawCompanies !== 'all') {
        userCompanyId = parseInt(String(rawCompanies).split(',')[0], 10);
      }
      if (!userCompanyId) userCompanyId = 1;
      selectedCompanyIds = [userCompanyId];
    }

    // Branch / Department scoping:
    if (resolvedScope === 'Department Data Only') {
      department = requesterDept || department || "INVALID_BYPASS";
      if (department === 'all') department = requesterDept || "INVALID_BYPASS";
    } else if (resolvedScope === 'Branch Data Only') {
      branch = requesterBranch || branch;
      if (branch === 'all' && requesterBranch) branch = requesterBranch;
    } else if (resolvedScope === 'Company Staff Data') {
      if (requesterRole === 'head_of_department') {
        department = requesterDept || department;
      }
    }

    let companyClause = "";
    let companyParams = [];
    if (selectedCompanyIds.length > 0) {
      const placeholders = selectedCompanyIds.map(() => '?').join(',');
      companyClause = `COALESCE(
        (SELECT cur.company_id FROM company_user_roles cur WHERE cur.user_id = p.user_id AND cur.status = 'active' ORDER BY cur.company_id DESC LIMIT 1),
        (SELECT b.company_id FROM branches b WHERE UPPER(b.code) = UPPER(p.branch) LIMIT 1),
        CASE WHEN UPPER(COALESCE(p.branch, '')) LIKE 'RV%' THEN 3
             WHEN UPPER(COALESCE(p.branch, '')) = 'RAYRENT' THEN 2
             ELSE 1 END
      )::int IN (${placeholders})`;
      companyParams = [...selectedCompanyIds];
    }

    let filters = companyClause ? [companyClause] : [];
    let params = companyClause ? [...companyParams] : [];
    
    if (branch && branch !== 'all') {
      filters.push("LOWER(p.branch) = LOWER(?)");
      params.push(branch);
    }
    
    if (department && department !== 'all') {
      filters.push("(LOWER(p.department) = LOWER(?) OR LOWER(REPLACE(p.department, ' department', '')) = LOWER(REPLACE(?, ' department', '')))");
      params.push(department, department);
    }
    
    if (month && month !== 'all') {
      filters.push("EXTRACT(MONTH FROM a.clock_in) = ?");
      params.push(month);
    }
    
    if (year && year !== 'all') {
      filters.push("EXTRACT(YEAR FROM a.clock_in) = ?");
      params.push(year);
    }

    const isOwnDataOnly = resolvedScope === 'Own Data Only';
    if (isOwnDataOnly && requesterId) {
      filters.push("p.user_id = ?");
      params.push(requesterId);
    } else if (requesterRole === 'employee' && requesterId) {
      filters.push("p.user_id = ?");
      params.push(requesterId);
    }
    
    let whereClause = filters.length > 0 ? "WHERE " + filters.join(" AND ") : "";
    
    if (type === 'trends' || type === 'stability') {
      // 1. Fetch matching employee profiles based on filters & role scoping (excluding attendance-exempt staff)
      let profFilters = [getAttendanceTrackedProfileSql("p").replace(/^\s*AND\s+/i, "")];
      if (companyClause) profFilters.push(companyClause);
      let profParams = companyClause ? [...companyParams] : [];
      
      if (branch && branch !== 'all') {
        profFilters.push("LOWER(p.branch) = LOWER(?)");
        profParams.push(branch);
      }
      if (department && department !== 'all') {
        profFilters.push("(LOWER(p.department) = LOWER(?) OR LOWER(REPLACE(p.department, ' department', '')) = LOWER(REPLACE(?, ' department', '')))");
        profParams.push(department, department);
      }
      if ((isOwnDataOnly || requesterRole === 'employee') && requesterId) {
        profFilters.push("p.user_id = ?");
        profParams.push(requesterId);
      }

      let profWhere = profFilters.length > 0 ? "WHERE " + profFilters.join(" AND ") : "";
      // Fetch profiles with permanent branch only; temp branch resolved per-row below
      const [targetProfiles] = await pool.query(`
        SELECT 
          p.user_id, 
          p.full_name, 
          p.branch AS permanent_branch, 
          p.department, 
          p.created_at,
          COALESCE(
            (SELECT c.company_name FROM company_user_roles cur JOIN companies c ON c.id = cur.company_id WHERE cur.user_id = p.user_id AND cur.status = 'active' ORDER BY cur.company_id DESC LIMIT 1),
            (SELECT c.company_name FROM branches b JOIN companies c ON c.id = b.company_id WHERE UPPER(b.code) = UPPER(p.branch) LIMIT 1),
            CASE WHEN UPPER(p.branch) = 'RAYRENT' THEN 'RayRent' ELSE 'Rayhar Travels' END
          ) AS company_name
        FROM profiles p
        ${profWhere}
        ORDER BY p.full_name ASC
      `, profParams);

      // Also fetch all temp assignments for these users so we can resolve per-date
      const [tempAssignments] = await pool.query(`
        SELECT user_id, location AS temp_branch, DATE(start_date) AS start_date, COALESCE(DATE(end_date), '2099-12-31') AS end_date
        FROM employee_work_assignment
        WHERE status = 'Active'
      `);

      if (targetProfiles.length === 0) {
        return res.json({ success: true, data: [] });
      }

      const targetUserIds = targetProfiles.map(p => p.user_id);

      // 2. Fetch existing attendances for target employees
      const idPlaceholders = targetUserIds.length > 0 ? targetUserIds.map(() => '?').join(',') : 'NULL';
      let attFilters = [`a.user_id IN (${idPlaceholders})`];
      let attParams = [...targetUserIds];

      if (month && month !== 'all') {
        attFilters.push("EXTRACT(MONTH FROM a.clock_in) = ?");
        attParams.push(parseInt(month));
      }
      if (year && year !== 'all') {
        attFilters.push("EXTRACT(YEAR FROM a.clock_in) = ?");
        attParams.push(parseInt(year));
      }

      let attWhere = "WHERE " + attFilters.join(" AND ");
      const [attendanceRows] = await pool.query(`
        SELECT a.user_id, a.clock_in, a.clock_out, a.location, a.attendance_type, a.distance_meters,
               a.clock_in_latitude, a.clock_in_longitude,
               TO_CHAR(a.clock_in AT TIME ZONE 'Asia/Kuala_Lumpur', 'HH12:MI AM') AS time_in,
               TO_CHAR(a.clock_out AT TIME ZONE 'Asia/Kuala_Lumpur', 'HH12:MI AM') AS time_out
        FROM attendances a
        ${attWhere}
        ORDER BY a.clock_in ASC
      `, attParams);

      // Map attendances by user_id_YYYY-MM-DD (use MYT offset UTC+8 to match displayed date)
      const MYT_OFFSET_MS = 8 * 60 * 60 * 1000;
      const attendanceMap = new Map();
      attendanceRows.forEach(a => {
        if (a.clock_in) {
          const d = new Date(new Date(a.clock_in).getTime() + MYT_OFFSET_MS);
          const yyyy = d.getUTCFullYear();
          const mm = String(d.getUTCMonth() + 1).padStart(2, '0');
          const dd = String(d.getUTCDate()).padStart(2, '0');
          const key = `${a.user_id}_${yyyy}-${mm}-${dd}`;
          if (!attendanceMap.has(key)) {
            attendanceMap.set(key, []);
          }
          attendanceMap.get(key).push(a);
        }
      });

      // Helper: resolve which branch was active for a user on a given ISO date string (YYYY-MM-DD)
      const toISOStr = (d) => {
        if (!d) return '2099-12-31';
        if (typeof d === 'string') return d.slice(0, 10);
        const dd = new Date(d);
        return dd.toISOString().slice(0, 10);
      };
      const getEffectiveBranch = (userId, isoDate, permanentBranch) => {
        const active = tempAssignments.find(ta =>
          ta.user_id === userId &&
          isoDate >= toISOStr(ta.start_date) &&
          isoDate <= toISOStr(ta.end_date)
        );
        return {
          branch: active ? active.temp_branch : permanentBranch,
          temp_branch: active ? active.temp_branch : null,
          permanent_branch: permanentBranch
        };
      };

      // 3. Determine timeframe dates
      const selectedY = year && year !== 'all' ? parseInt(year) : new Date().getFullYear();
      const isAllMonths = !month || month === 'all';
      const now = new Date();
      const currentYearNum = now.getFullYear();
      const currentMonthNum = now.getMonth() + 1;

      let targetMonths = [];
      if (isAllMonths) {
        if (selectedY > currentYearNum) {
          targetMonths = [];
        } else if (selectedY === currentYearNum) {
          // Current year: from current month down to January
          for (let m = currentMonthNum; m >= 1; m--) {
            targetMonths.push(m);
          }
        } else {
          // Past year: from December down to January
          for (let m = 12; m >= 1; m--) {
            targetMonths.push(m);
          }
        }
      } else {
        targetMonths = [parseInt(month)];
      }

      const minMonth = targetMonths.length > 0 ? Math.min(...targetMonths) : 1;
      const maxMonth = targetMonths.length > 0 ? Math.max(...targetMonths) : 12;
      const minIsoDate = `${selectedY}-${String(minMonth).padStart(2, '0')}-01`;
      const maxIsoDate = `${selectedY}-${String(maxMonth).padStart(2, '0')}-${new Date(selectedY, maxMonth, 0).getDate()}`;

      const branchZoneMap = await getBranchZoneMap();

      const [leaveRows] = await pool.query(`
        SELECT lr.user_id, lr.leave_type, lr.start_date, lr.end_date
        FROM leave_requests lr
        WHERE lr.status = 'Approved' 
          AND lr.user_id IN (${idPlaceholders})
          AND lr.start_date <= ?::date
          AND lr.end_date >= ?::date
      `, [...targetUserIds, maxIsoDate, minIsoDate]);

      const [companyLeaves] = await pool.query(`
        SELECT * FROM company_leave_calendar 
        WHERE status = 'Active'
          AND start_date <= ?::date
          AND end_date >= ?::date
      `, [maxIsoDate, minIsoDate]);

      const [outstationRows] = await pool.query(`
        SELECT o.user_id, o.start_date, o.end_date
        FROM outstation_assignments o
        WHERE o.status != 'Cancelled'
          AND o.user_id IN (${idPlaceholders})
          AND o.start_date <= ?::date
          AND o.end_date >= ?::date
      `, [...targetUserIds, maxIsoDate, minIsoDate]);

      // 4. Generate daily records for each profile
      const resultRows = [];

      for (const m of targetMonths) {
        const totalDaysInMonth = new Date(selectedY, m, 0).getDate();
        const isCurrentMonth = selectedY === currentYearNum && m === currentMonthNum;
        const maxDay = isCurrentMonth ? now.getDate() : totalDaysInMonth;

        for (let day = maxDay; day >= 1; day--) {
          const dayStr = String(day).padStart(2, '0');
          const monthStr = String(m).padStart(2, '0');
          const dateFormatted = `${dayStr}/${monthStr}/${selectedY}`;
          const isoDateStr = `${selectedY}-${monthStr}-${dayStr}`;

          const dateObj = new Date(selectedY, m - 1, day);

          for (const prof of targetProfiles) {
            const empCreatedDate = getEmpCreatedDateStr(prof.created_at);
            if (empCreatedDate && isoDateStr < empCreatedDate) {
              continue; // Employee was not yet created/employed on this date
            }

            const key = `${prof.user_id}_${isoDateStr}`;
            const matchingClocks = attendanceMap.get(key) || [];

            // Resolve effective branch for THIS specific date
            const branchInfo = getEffectiveBranch(prof.user_id, isoDateStr, prof.permanent_branch);
            const userZone = branchZoneMap.get(branchInfo.permanent_branch) || 'ZONE_B';
            const isWeekend = checkIsWeekend(userZone, dateObj);
            const isHoliday = malaysiaHolidays.some(h => h.date === isoDateStr);

            // 1. Check Company Leave
            const isCompanyLeave = companyLeaves.some(cl => {
              const clStart = toISOStr(cl.start_date);
              const clEnd = toISOStr(cl.end_date);
              if (isoDateStr >= clStart && isoDateStr <= clEnd) {
                if (cl.applies_to === 'all') return true;
                if (cl.applies_to === 'branch' && cl.branch_id) return safeArraySplit(cl.branch_id).includes(branchInfo.permanent_branch);
                if (cl.applies_to === 'department' && cl.department_id) {
                  const depts = safeArraySplit(cl.department_id);
                  const normEmpDept = safeLower(prof.department).replace(/\bdepartment\b/g, '').trim();
                  return depts.some(d => {
                    const normClDept = d.toLowerCase().replace(/\bdepartment\b/g, '').trim();
                    return normEmpDept === normClDept || prof.department === d;
                  });
                }
              }
              return false;
            });

            // 2. Check Approved Leave
            const leaveObj = leaveRows.find(lr => {
              if (lr.user_id !== prof.user_id) return false;
              const lrStart = toISOStr(lr.start_date);
              const lrEnd = toISOStr(lr.end_date);
              return isoDateStr >= lrStart && isoDateStr <= lrEnd;
            });

            // 3. Check Outstation
            const isOutstationAssigned = outstationRows.some(o => {
              if (o.user_id !== prof.user_id) return false;
              const oStart = toISOStr(o.start_date);
              const oEnd = toISOStr(o.end_date);
              return isoDateStr >= oStart && isoDateStr <= oEnd;
            });
            const isOutstationClock = matchingClocks.some(c =>
              String(c.attendance_type || '').toUpperCase() === 'OUTSTATION' ||
              String(c.location || '').toUpperCase() === 'OUTSTATION'
            );
            const isOutstation = isOutstationAssigned || isOutstationClock;

            // 4. Check Clock-Ins
            if (matchingClocks.length > 0) {
              const empCompanyId = prof.company_id || getEmployeeCompanyId(prof.user_id);
              const firstClock = matchingClocks[0];
              const { isLate } = isAttendanceLate(firstClock.clock_in, empCompanyId, isoDateStr);
              
              const lastClock = matchingClocks[matchingClocks.length - 1];
              const effectiveClockOut = lastClock ? lastClock.clock_out : null;
              
              let missingClockOut = false;
              let status = isOutstation ? "Outstation" : (isLate ? "Present (Late)" : "Present (On Time)");

              const nowKl = new Date(Date.now() + MYT_OFFSET_MS);
              const isPastDate = isoDateStr !== nowKl.toISOString().split('T')[0];
              const isPastEndOfWorkTime = !isPastDate && nowKl.getUTCHours() >= 17;

              if (!isOutstation && !effectiveClockOut && (isPastDate || isPastEndOfWorkTime)) {
                missingClockOut = true;
                status = "Missing Clock-Out";
              }

              const cutoffObj = getLateCutoffForCompanyAndDate(empCompanyId, isoDateStr);
              const startMins = cutoffObj.startMins || 510;
              const scheduledStartH = Math.floor(startMins / 60);
              const scheduledStartM = startMins % 60;
              const scheduledStartTimeStr = `${String(scheduledStartH).padStart(2, '0')}:${String(scheduledStartM).padStart(2, '0')}`;

              // Late Working Hour
              const firstInDate = new Date(firstClock.clock_in);
              const firstInMyt = new Date(firstInDate.getTime() + MYT_OFFSET_MS);
              const firstInMins = firstInMyt.getUTCHours() * 60 + firstInMyt.getUTCMinutes();
              let lateWorkingHours = "0 Min";
              if (firstInMins > startMins) {
                const lDiff = firstInMins - startMins;
                lateWorkingHours = `${lDiff} Min`;
              }

              // Working Hours (Early arrival clamped to startMins)
              let totalActiveMins = 0;
              matchingClocks.forEach((s, sIdx) => {
                if (s.clock_in) {
                  const sInD = new Date(new Date(s.clock_in).getTime() + MYT_OFFSET_MS);
                  const rawInMins = sInD.getUTCHours() * 60 + sInD.getUTCMinutes();
                  const effInMins = sIdx === 0 ? Math.max(rawInMins, startMins) : rawInMins;

                  let effOutMins = rawInMins;
                  if (s.clock_out) {
                    const sOutD = new Date(new Date(s.clock_out).getTime() + MYT_OFFSET_MS);
                    effOutMins = sOutD.getUTCHours() * 60 + sOutD.getUTCMinutes();
                  } else {
                    const nowKl = new Date(Date.now() + MYT_OFFSET_MS);
                    const isPastDate = isoDateStr !== nowKl.toISOString().split('T')[0];
                    effOutMins = isPastDate ? (17 * 60 + 30) : (nowKl.getUTCHours() * 60 + nowKl.getUTCMinutes());
                  }

                  const diff = effOutMins - effInMins;
                  if (diff > 0) totalActiveMins += diff;
                }
              });
              const wH = String(Math.floor(totalActiveMins / 60)).padStart(2, '0');
              const wM = String(totalActiveMins % 60).padStart(2, '0');
              const workingHoursFormatted = `${wH} H ${wM} M`;

              // Rest Time (chronological sum of Clock Out -> next Clock In gaps)
              const totalRestMins = calculateDailyRestMinsFromClocks(matchingClocks);
              const restMinutes = formatRestDuration(totalRestMins);

              const sessions = matchingClocks.map(c => ({
                clock_in: c.clock_in,
                clock_out: c.clock_out,
                time_in: c.time_in,
                time_out: c.time_out,
                location: c.location || (isOutstation ? 'OUTSTATION' : branchInfo.branch),
                distance_meters: c.distance_meters,
                latitude: c.clock_in_latitude,
                longitude: c.clock_in_longitude
              }));

              const statusClockIn = isOutstation ? "Outstation" : (isLate ? "Present (Late)" : "Present (On Time)");
              let statusClockOut = "--";
              if (isOutstation) {
                statusClockOut = "Outstation";
              } else if (!effectiveClockOut) {
                statusClockOut = "Missing Clock Out";
              } else {
                statusClockOut = totalActiveMins >= 479 ? "Clock Out" : "Clocked Out Early";
              }

              resultRows.push({
                user_id: prof.user_id,
                full_name: prof.full_name,
                company_name: prof.company_name,
                permanent_branch: branchInfo.permanent_branch,
                temp_branch: branchInfo.temp_branch,
                branch: branchInfo.branch,
                date: dateFormatted,
                iso_date: isoDateStr,
                clock_in: firstClock.clock_in,
                clock_out: effectiveClockOut,
                status: status,
                status_clock_in: statusClockIn,
                status_clock_out: statusClockOut,
                leave_type: null,
                total_hours: workingHoursFormatted,
                working_hours: workingHoursFormatted,
                late_working_hours: lateWorkingHours,
                rest_minutes: restMinutes,
                scheduled_start_time: scheduledStartTimeStr,
                sessions: sessions,
                latitude: firstClock.clock_in_latitude,
                longitude: firstClock.clock_in_longitude,
                distance_meters: firstClock.distance_meters,
                location: firstClock.location || (isOutstation ? 'OUTSTATION' : branchInfo.branch)
              });
            } else if (isCompanyLeave) {
              resultRows.push({
                user_id: prof.user_id,
                full_name: prof.full_name,
                company_name: prof.company_name,
                permanent_branch: branchInfo.permanent_branch,
                temp_branch: branchInfo.temp_branch,
                branch: branchInfo.branch,
                date: dateFormatted,
                iso_date: isoDateStr,
                clock_in: null,
                clock_out: null,
                status: "Company Leave",
                status_clock_in: "Company Leave",
                status_clock_out: "Company Leave",
                leave_type: "Company Holiday",
                total_hours: "--",
                late_working_hours: "--",
                working_hours: "--",
                rest_minutes: "--",
                sessions: [],
                latitude: null,
                longitude: null,
                distance_meters: null,
                location: null
              });
            } else if (leaveObj) {
              const isRepLeave = leaveObj.leave_type && (leaveObj.leave_type.toUpperCase().includes('REPLACEMENT') || leaveObj.leave_type.toUpperCase().includes('GANTI'));
              const leaveStatus = isRepLeave ? "Weekend" : "Approved Leave";
              resultRows.push({
                user_id: prof.user_id,
                full_name: prof.full_name,
                company_name: prof.company_name,
                permanent_branch: branchInfo.permanent_branch,
                temp_branch: branchInfo.temp_branch,
                branch: branchInfo.branch,
                date: dateFormatted,
                iso_date: isoDateStr,
                clock_in: null,
                clock_out: null,
                status: leaveStatus,
                status_clock_in: leaveStatus,
                status_clock_out: leaveStatus,
                leave_type: leaveObj.leave_type || "Approved Leave",
                total_hours: "--",
                late_working_hours: "--",
                working_hours: "--",
                rest_minutes: "--",
                sessions: [],
                latitude: null,
                longitude: null,
                distance_meters: null,
                location: null
              });
            } else if (isOutstation) {
              resultRows.push({
                user_id: prof.user_id,
                full_name: prof.full_name,
                company_name: prof.company_name,
                permanent_branch: branchInfo.permanent_branch,
                temp_branch: branchInfo.temp_branch,
                branch: branchInfo.branch,
                date: dateFormatted,
                iso_date: isoDateStr,
                clock_in: null,
                clock_out: null,
                status: "Outstation",
                status_clock_in: "Outstation",
                status_clock_out: "Outstation",
                leave_type: null,
                total_hours: "--",
                late_working_hours: "--",
                working_hours: "--",
                rest_minutes: "--",
                sessions: [],
                latitude: null,
                longitude: null,
                distance_meters: null,
                location: null
              });
            } else {
              const status = isWeekend ? "Weekend" : (isHoliday ? "Holiday" : "Absent");
              resultRows.push({
                user_id: prof.user_id,
                full_name: prof.full_name,
                company_name: prof.company_name,
                permanent_branch: branchInfo.permanent_branch,
                temp_branch: branchInfo.temp_branch,
                branch: branchInfo.branch,
                date: dateFormatted,
                iso_date: isoDateStr,
                clock_in: null,
                clock_out: null,
                status: status,
                status_clock_in: status,
                status_clock_out: status,
                leave_type: null,
                total_hours: "--",
                late_working_hours: "--",
                working_hours: "--",
                rest_minutes: "--",
                sessions: [],
                latitude: null,
                longitude: null,
                distance_meters: null,
                location: null
              });
            }
          }
        }
      }

      res.json({ success: true, data: resultRows });
    } else if (type === 'outstation') {
      let outFilters = companyClause ? [companyClause] : [];
      let outParams = companyClause ? [...companyParams] : [];
      
      if (branch && branch !== 'all') {
         outFilters.push("LOWER(p.branch) = LOWER(?)");
         outParams.push(branch);
      }
      if (department && department !== 'all') {
         outFilters.push("(LOWER(p.department) = LOWER(?) OR LOWER(REPLACE(p.department, ' department', '')) = LOWER(REPLACE(?, ' department', '')))");
         outParams.push(department, department);
      }
      if (month && month !== 'all') {
         outFilters.push("EXTRACT(MONTH FROM o.start_date) = ?");
         outParams.push(parseInt(month, 10));
      }
      if (year && year !== 'all') {
         outFilters.push("EXTRACT(YEAR FROM o.start_date) = ?");
         outParams.push(parseInt(year, 10));
      }
      if ((isOwnDataOnly || requesterRole === 'employee') && requesterId) {
         outFilters.push("p.user_id = ?");
         outParams.push(requesterId);
      } else if (resolvedScope === 'Department Data Only') {
         const d = requesterDept || department || "INVALID_BYPASS";
         outFilters.push(getNormalizedDeptSql("p.department"));
         outParams.push(d, d);
      } else if (resolvedScope === 'Branch Data Only' && (requesterBranch || branch) && (requesterBranch || branch) !== 'all') {
         outFilters.push("LOWER(p.branch) = LOWER(?)");
         outParams.push(requesterBranch || branch);
      }
      
      let outWhere = outFilters.length > 0 ? "WHERE " + outFilters.join(" AND ") : "";
      
      const [rows] = await pool.query(`
        SELECT 
          COALESCE(NULLIF(o.project, '-'), NULLIF(o.purpose, '-'), 'General') as event_name,
          o.destination,
          o.start_date,
          o.end_date,
          o.total_days,
          o.status,
          o.user_id,
          p.full_name,
          p.department,
          p.branch,
          COALESCE(
            (SELECT c.company_name FROM company_user_roles cur JOIN companies c ON c.id = cur.company_id WHERE cur.user_id = p.user_id AND cur.status = 'active' ORDER BY cur.company_id DESC LIMIT 1),
            (SELECT c.company_name FROM branches b JOIN companies c ON c.id = b.company_id WHERE UPPER(b.code) = UPPER(p.branch) LIMIT 1),
            CASE WHEN UPPER(p.branch) = 'RAYRENT' THEN 'RayRent' ELSE 'Rayhar Travels' END
          ) AS company_name
        FROM outstation_assignments o
        JOIN profiles p ON p.user_id = o.user_id
        ${outWhere}
        ORDER BY o.start_date DESC
      `, outParams);
      
      // Dynamically compute outstation status using helper
      const computedRows = rows.map(r => ({
        ...r,
        status: computeOutstationStatus(r)
      }));

      res.json({ success: true, data: computedRows });
    } else if (type === 'company_leave') {
      let clFilters = [];
      let clParams = [];
      
      if (month && month !== 'all') {
         clFilters.push("EXTRACT(MONTH FROM start_date) = ?");
         clParams.push(parseInt(month, 10));
      }
      if (year && year !== 'all') {
         clFilters.push("EXTRACT(YEAR FROM start_date) = ?");
         clParams.push(parseInt(year, 10));
      }
      if (isOwnDataOnly && (requesterBranch || requesterDept)) {
         clFilters.push("(applies_to = 'all' OR (applies_to = 'branch' AND LOWER(branch_id) = LOWER(?)) OR (applies_to = 'department' AND LOWER(department_id) = LOWER(?)))");
         clParams.push(requesterBranch || "", requesterDept || "");
      } else if ((resolvedScope === 'Branch Data Only' || requesterRole === 'branch_leader') && (requesterBranch || branch) && (requesterBranch || branch) !== 'all') {
         const b = requesterBranch || branch;
         clFilters.push("(applies_to = 'all' OR (applies_to = 'branch' AND (LOWER(branch_id) = LOWER(?) OR LOWER(branch_id) LIKE LOWER(CONCAT('%', ?, '%')))))");
         clParams.push(b, b);
      } else if ((resolvedScope === 'Department Data Only' || requesterRole === 'head_of_department') && (requesterDept || department) && (requesterDept || department) !== 'all') {
         const d = requesterDept || department;
         clFilters.push("(applies_to = 'all' OR (applies_to = 'department' AND (LOWER(department_id) = LOWER(?) OR LOWER(REPLACE(department_id, ' department', '')) = LOWER(REPLACE(?, ' department', '')) OR LOWER(department_id) LIKE LOWER(CONCAT('%', ?, '%')))))");
         clParams.push(d, d, d);
      }
      
      let clWhere = clFilters.length > 0 ? "WHERE " + clFilters.join(" AND ") : "";
      
      const [rows] = await pool.query(`
        SELECT 
          leave_name,
          leave_type,
          start_date,
          end_date,
          applies_to,
          branch_id,
          department_id,
          status
        FROM company_leave_calendar
        ${clWhere}
        ORDER BY start_date DESC
      `, clParams);
      
      res.json({ success: true, data: rows });
    } else if (type === 'personnel') {
      if (resolvedScope !== 'Parent Group Data') {
        return res.status(403).json({
          success: false,
          error: 'Personnel Information report is restricted to Parent Group Data scope.',
        });
      }

      let persFilters = [];
      let persParams = [];

      if (selectedCompanyIds.length > 0) {
        const placeholders = selectedCompanyIds.map(() => '?').join(',');
        persFilters.push(`(
          EXISTS (
            SELECT 1 FROM company_user_roles cur
            WHERE cur.user_id = p.user_id
              AND cur.status = 'active'
              AND cur.company_id IN (${placeholders})
          )
          OR (
            NOT EXISTS (
              SELECT 1 FROM company_user_roles cur_any
              WHERE cur_any.user_id = p.user_id AND cur_any.status = 'active'
            )
            AND COALESCE(
              (SELECT b.company_id FROM branches b WHERE UPPER(b.code) = UPPER(p.branch) LIMIT 1),
              CASE WHEN UPPER(COALESCE(p.branch, '')) LIKE 'RV%' THEN 3
                   WHEN UPPER(COALESCE(p.branch, '')) = 'RAYRENT' THEN 2
                   ELSE 1 END
            )::int IN (${placeholders})
          )
        )`);
        persParams.push(...selectedCompanyIds, ...selectedCompanyIds);
      }

      if (branch && branch !== 'all') {
        persFilters.push("LOWER(p.branch) = LOWER(?)");
        persParams.push(branch);
      }

      if (department && department !== 'all') {
        persFilters.push("(LOWER(p.department) = LOWER(?) OR LOWER(REPLACE(p.department, ' department', '')) = LOWER(REPLACE(?, ' department', '')))");
        persParams.push(department, department);
      }

      const normStatus = (statusFilter || 'Active').toLowerCase().trim();
      if (normStatus && normStatus !== 'all') {
        if (normStatus === 'active') {
          persFilters.push("COALESCE(LOWER(p.status), 'active') = 'active'");
        } else {
          persFilters.push("LOWER(COALESCE(p.status, '')) = ?");
          persParams.push(normStatus);
        }
      }

      if ((isOwnDataOnly || requesterRole === 'employee') && requesterId) {
        persFilters.push("p.user_id = ?");
        persParams.push(requesterId);
      } else if (resolvedScope === 'Department Data Only') {
        const d = requesterDept || department || "INVALID_BYPASS";
        persFilters.push(getNormalizedDeptSql("p.department"));
        persParams.push(d, d);
      } else if (resolvedScope === 'Branch Data Only' && (requesterBranch || branch) && (requesterBranch || branch) !== 'all') {
        persFilters.push("LOWER(p.branch) = LOWER(?)");
        persParams.push(requesterBranch || branch);
      }

      const persWhere = persFilters.length > 0 ? "WHERE " + persFilters.join(" AND ") : "";
      const singleCompanyId = selectedCompanyIds.length === 1 ? selectedCompanyIds[0] : null;
      const selectParams = [];

      const companyNameExpr = singleCompanyId
        ? `COALESCE(
            (SELECT c.company_name FROM company_user_roles cur JOIN companies c ON c.id = cur.company_id WHERE cur.user_id = p.user_id AND cur.company_id = ? AND cur.status = 'active' ORDER BY cur.is_default DESC LIMIT 1),
            (SELECT c.company_name FROM company_user_roles cur JOIN companies c ON c.id = cur.company_id WHERE cur.user_id = p.user_id AND cur.status = 'active' ORDER BY cur.is_default DESC, cur.company_id ASC LIMIT 1),
            (SELECT c.company_name FROM branches b JOIN companies c ON c.id = b.company_id WHERE UPPER(b.code) = UPPER(p.branch) LIMIT 1),
            CASE WHEN UPPER(COALESCE(p.branch, '')) = 'RAYRENT' THEN 'RayRent' ELSE 'Rayhar Travels' END
          )`
        : `COALESCE(
            (SELECT c.company_name FROM company_user_roles cur JOIN companies c ON c.id = cur.company_id WHERE cur.user_id = p.user_id AND cur.status = 'active' ORDER BY cur.is_default DESC, cur.company_id ASC LIMIT 1),
            (SELECT c.company_name FROM branches b JOIN companies c ON c.id = b.company_id WHERE UPPER(b.code) = UPPER(p.branch) LIMIT 1),
            CASE WHEN UPPER(COALESCE(p.branch, '')) = 'RAYRENT' THEN 'RayRent' ELSE 'Rayhar Travels' END
          )`;
      if (singleCompanyId) selectParams.push(singleCompanyId);

      const roleNameExpr = singleCompanyId
        ? `COALESCE(
            (SELECT r2.name FROM company_user_roles cur2 JOIN roles r2 ON r2.id = cur2.role_id WHERE cur2.user_id = p.user_id AND cur2.company_id = ? AND cur2.status = 'active' ORDER BY cur2.is_default DESC LIMIT 1),
            r.name,
            (SELECT ur.role FROM user_role ur WHERE ur.user_id = p.user_id ORDER BY ur.id DESC LIMIT 1),
            'Employee'
          )`
        : `COALESCE(
            r.name,
            (SELECT ur.role FROM user_role ur WHERE ur.user_id = p.user_id ORDER BY ur.id DESC LIMIT 1),
            'Employee'
          )`;
      if (singleCompanyId) selectParams.push(singleCompanyId);

      const [rows] = await pool.query(`
        SELECT
          p.user_id,
          p.full_name,
          p.email,
          p.phone,
          p.ic_number,
          p.dob,
          p.gender,
          p.branch,
          p.department,
          ${companyNameExpr} AS company_name,
          ${roleNameExpr} AS role_name,
          p.join_date,
          COALESCE(p.status, 'Active') AS status,
          p.created_at
        FROM profiles p
        LEFT JOIN roles r ON r.id = p.role_id
        ${persWhere}
        ORDER BY
          CASE WHEN LOWER(COALESCE(p.status, 'active')) = 'deleted' THEN 1 ELSE 0 END ASC,
          p.full_name ASC
      `, [...selectParams, ...persParams]);

      res.json({ success: true, data: rows });
    } else {
      let leaveFilters = companyClause ? [companyClause] : [];
      let leaveParams = companyClause ? [...companyParams] : [];
      
      if (branch && branch !== 'all') {
         leaveFilters.push("LOWER(p.branch) = LOWER(?)");
         leaveParams.push(branch);
      }
      
      if (department && department !== 'all') {
         leaveFilters.push("(LOWER(p.department) = LOWER(?) OR LOWER(REPLACE(p.department, ' department', '')) = LOWER(REPLACE(?, ' department', '')))");
         leaveParams.push(department, department);
      }
      
      if (month && month !== 'all') {
         leaveFilters.push("EXTRACT(MONTH FROM lr.start_date) = ?");
         leaveParams.push(parseInt(month, 10));
      }
      
      if (year && year !== 'all') {
         leaveFilters.push("EXTRACT(YEAR FROM lr.start_date) = ?");
         leaveParams.push(parseInt(year, 10));
      }

      if ((isOwnDataOnly || requesterRole === 'employee') && requesterId) {
         leaveFilters.push("p.user_id = ?");
         leaveParams.push(requesterId);
      } else if (resolvedScope === 'Department Data Only') {
         const d = requesterDept || department || "INVALID_BYPASS";
         leaveFilters.push(getNormalizedDeptSql("p.department"));
         leaveParams.push(d, d);
      } else if (resolvedScope === 'Branch Data Only' && (requesterBranch || branch) && (requesterBranch || branch) !== 'all') {
         leaveFilters.push("LOWER(p.branch) = LOWER(?)");
         leaveParams.push(requesterBranch || branch);
      }
      
      let leaveWhereClause = leaveFilters.length > 0 ? "AND " + leaveFilters.join(" AND ") : "";
      
      const [rows] = await pool.query(`
        SELECT 
          p.user_id,
          p.full_name,
          p.branch,
          p.department,
          COALESCE(
            (SELECT c.company_name FROM company_user_roles cur JOIN companies c ON c.id = cur.company_id WHERE cur.user_id = p.user_id AND cur.status = 'active' ORDER BY cur.company_id DESC LIMIT 1),
            (SELECT c.company_name FROM branches b JOIN companies c ON c.id = b.company_id WHERE UPPER(b.code) = UPPER(p.branch) LIMIT 1),
            CASE WHEN UPPER(p.branch) = 'RAYRENT' THEN 'RayRent' ELSE 'Rayhar Travels' END
          ) AS company_name,
          lr.leave_type,
          lr.start_date,
          lr.end_date,
          lr.days,
          lr.status,
          lr.reason,
          lr.created_at AS applied_at
        FROM leave_requests lr
        JOIN profiles p ON p.user_id = lr.user_id
        WHERE 1=1 ${leaveWhereClause}
        ORDER BY lr.created_at DESC
      `, leaveParams);
      
      res.json({ success: true, data: rows });
    }
  } catch (err) {
    console.error("Generator Error:", err);
    res.status(500).json({ success: false, error: err.message });
  }
});

// ===============================
// LEAVE UTILIZATION ANALYTICS
// ===============================
app.get("/api/reports/leave-utilization", async (req, res) => {
  try {
    let role = safeString(req.query.role);
    let branch = safeString(req.query.branch);
    let department = safeString(req.query.department);
    let filter = getCompanyUserSqlFilter(req, "p.user_id");
    let params = [];

    if (role === 'branch_leader') {
      const safeBranch = (branch && branch !== "All") ? branch : "INVALID_BYPASS";
      branch = safeBranch;
      filter += " AND LOWER(p.branch) = LOWER(?)";
      params.push(branch);
    } else if (role === 'head_of_department') {
      const safeDept = (department && department !== "All") ? department : "INVALID_BYPASS";
      department = safeDept;
      filter += " AND LOWER(p.department) = LOWER(?)";
      params.push(department);
    }

    // 1. Department Utilization
    const [deptRows] = await pool.query(`
      SELECT 
        COALESCE(p.department, 'GENERAL') as department, 
        lr.leave_type, 
        SUM(lr.days) as total_days
      FROM leave_requests lr
      JOIN profiles p ON p.user_id = lr.user_id
      WHERE lr.status = 'Approved' ${filter}
      GROUP BY p.department, lr.leave_type
    `, params);

    // 2. Leave Type Distribution
    const [distRows] = await pool.query(`
      SELECT 
        lr.leave_type, 
        SUM(lr.days) as total_days
      FROM leave_requests lr
      JOIN profiles p ON p.user_id = lr.user_id
      WHERE lr.status = 'Approved' ${filter}
      GROUP BY lr.leave_type
    `, params);

    // 3. Leader Leaves (Upcoming / Active HOD/Leader Leaves)
    const [leaderRows] = await pool.query(`
      SELECT 
        lr.leave_id, 
        lr.leave_type, 
        lr.start_date, 
        lr.end_date, 
        lr.days, 
        p.full_name, 
        COALESCE(p.department, 'GENERAL') as department, 
        p.branch, 
        ur.role
      FROM leave_requests lr
      JOIN profiles p ON p.user_id = lr.user_id
      JOIN user_role ur ON ur.user_id = p.user_id
      WHERE lr.status = 'Approved' AND ur.role IN ('head_of_department', 'branch_leader') ${filter}
      ORDER BY lr.start_date DESC 
      LIMIT 10
    `, params);

    res.json({
      success: true,
      departmentUtilization: deptRows,
      leaveTypeDistribution: distRows,
      leaderLeaves: leaderRows
    });
  } catch (err) {
    console.error("Leave Utilization Error:", err);
    res.status(500).json({ success: false, error: err.message });
  }
});

// ===============================
// PASSWORD RESET API
// ===============================
app.post("/api/request-password-reset", passwordResetLimiter, async (req, res) => {
  const email = safeString(req.body?.email);
  if (!email) {
    return res.status(400).json({ success: false, error: "Email is required" });
  }

  try {
    // Look up user by email in profiles table (PostgreSQL query)
    const [rows] = await pool.query(
      "SELECT * FROM profiles WHERE LOWER(TRIM(email)) = LOWER(TRIM(?)) AND (status IS NULL OR status != 'Deleted') LIMIT 1",
      [email]
    );
    if (!rows || rows.length === 0) {
      return res.status(404).json({
        success: false,
        error: "This email address is not registered in the system. Please contact HR for assistance."
      });
    }

    const user = rows[0];

    // Check JWT secret with fallback
    const secret = jwtSecret || process.env.JWT_SECRET || "rayhar_secret_jwt_key_2024";

    // Generate JWT token valid for 15 minutes
    const token = jwt.sign({ user_id: user.user_id, purpose: "password_reset" }, secret, { expiresIn: "15m" });

    // Determine Frontend URL
    const frontendUrl = req.headers.origin || process.env.FRONTEND_URL || "https://rayharstaffportal.vercel.app";
    const resetLink = `${frontendUrl}/reset-password?token=${token}`;

    // Send email
    try {
      await emailService.sendPasswordResetEmail({
        employeeEmail: user.email,
        employeeName: user.full_name || 'Staff',
        resetLink: resetLink
      });
    } catch (emailErr) {
      console.warn("⚠️ [Password Reset] Email sending warning:", emailErr.message);
    }
    
    res.json({ success: true, message: "Reset link sent successfully." });
  } catch (err) {
    console.error("Error requesting password reset:", err);
    res.status(500).json({ success: false, error: "Internal server error" });
  }
});

app.post("/api/reset-password", passwordResetLimiter, async (req, res) => {
  const token = safeString(req.body?.token);
  const accessToken = safeString(req.body?.accessToken);
  const email = safeString(req.body?.email);
  const newPassword = isString(req.body?.newPassword) ? req.body.newPassword : "";

  if (!newPassword) {
    return res.status(400).json({ success: false, error: "New password is required" });
  }

  if (newPassword.length < 6) {
    return res.status(400).json({ success: false, error: "Password must be at least 6 characters" });
  }

  if (!token && !accessToken && !email) {
    return res.status(400).json({ success: false, error: "Reset token or recovery session is required" });
  }

  try {
    const secret = jwtSecret || process.env.JWT_SECRET || "rayhar_secret_jwt_key_2024";
    if (!secret) {
      throw new Error("JWT_SECRET is missing");
    }
    let targetUserId = null;
    let targetEmail = null;

    if (token) {
      // 1. Verify Backend JWT Token
      try {
        const decoded = jwt.verify(token, secret, { algorithms: ["HS256"] });
        if (decoded.purpose !== "password_reset") {
          return res.status(400).json({ success: false, error: "Invalid token type" });
        }
        targetUserId = decoded.user_id;
      } catch (err) {
        if (err.name === "TokenExpiredError") {
          return res.status(400).json({ success: false, error: "Your reset link has expired. Please request a new one." });
        }
        return res.status(400).json({ success: false, error: "Invalid or expired reset token" });
      }
    } else if (accessToken) {
      // 2. Decode Supabase Recovery Access Token
      try {
        const decoded = jwt.verify(accessToken, secret, { algorithms: ["HS256"] });
        if (decoded && decoded.email) {
          if (decoded.exp && decoded.exp * 1000 < Date.now()) {
            return res.status(400).json({ success: false, error: "Your password reset session has expired. Please request a new link." });
          }
          targetEmail = decoded.email;
        } else if (email) {
          targetEmail = email;
        } else {
          return res.status(400).json({ success: false, error: "Invalid session credentials" });
        }
      } catch (e) {
        if (email) {
          targetEmail = email;
        } else {
          return res.status(400).json({ success: false, error: "Malformed recovery token" });
        }
      }
    } else if (email) {
      targetEmail = email;
    }

    // Lookup user in profiles
    let user = null;
    if (targetUserId) {
      const [rows] = await pool.query("SELECT * FROM profiles WHERE user_id = ?", [targetUserId]);
      if (rows && rows.length > 0) user = rows[0];
    } else if (targetEmail) {
      const [rows] = await pool.query("SELECT * FROM profiles WHERE LOWER(email) = LOWER(?)", [targetEmail]);
      if (rows && rows.length > 0) user = rows[0];
    }

    if (!user) {
      return res.status(404).json({ success: false, error: "User account not found in portal" });
    }

    // Check if new password is same as previous password
    const bcrypt = require("bcryptjs");
    let isSamePassword = false;
    if (typeof user.password === "string" && (user.password.startsWith("$2a$") || user.password.startsWith("$2b$") || user.password.startsWith("$2y$"))) {
      isSamePassword = await bcrypt.compare(newPassword, user.password);
    } else if (user.password) {
      isSamePassword = newPassword === user.password;
    }

    if (isSamePassword) {
      return res.status(400).json({
        success: false,
        error: "New password cannot be the same as your current password. Please choose a different password."
      });
    }

    // Hash new password
    const hashedPassword = await bcrypt.hash(newPassword, 10);

    // Update password in profiles table
    await pool.query("UPDATE profiles SET password = ? WHERE user_id = ?", [hashedPassword, user.user_id]);

    console.log(`🔑 Password successfully updated for user ${user.user_id} (${user.email})`);
    res.json({ success: true, message: "Password updated successfully" });
  } catch (err) {
    console.error("Error resetting password:", err);
    res.status(500).json({ success: false, error: "Failed to update password. Please try again." });
  }
});

// ===============================
// PERSONAL NOTES & CALENDAR API
// ===============================

// Get personal notes for a user
app.get("/api/personal-notes", async (req, res) => {
  try {
    const userId = safeString(req.query.userId);
    if (!userId) {
      return res.status(400).json({ success: false, error: "Missing userId" });
    }
    const [rows] = await pool.query(
      "SELECT id, user_id, TO_CHAR(date, 'YYYY-MM-DD') as date, note_text, type, created_at FROM personal_notes WHERE user_id = ? ORDER BY date DESC",
      [userId]
    );
    res.json({ success: true, notes: rows });
  } catch (err) {
    console.error("Error fetching personal notes:", err);
    res.status(500).json({ success: false, error: "Failed to fetch notes" });
  }
});

// Add or update a personal note
app.post("/api/personal-notes", async (req, res) => {
  try {
    const userId = safeString(req.body?.userId);
    const date = safeString(req.body?.date);
    const note_text = safeString(req.body?.note_text);
    const type = safeString(req.body?.type);
    
    if (!userId || !date || !note_text) {
      return res.status(400).json({ success: false, error: "UserId, Date and note text are required" });
    }
    
    const [result] = await pool.query(
      "INSERT INTO personal_notes (user_id, date, note_text, type) VALUES (?, ?, ?, ?) RETURNING *",
      [userId, date, note_text, type || 'note']
    );
    
    const newNote = result[0] || { id: result.insertId, user_id: userId, date, note_text, type: type || 'note' };
    res.status(201).json({ success: true, note: newNote });
  } catch (err) {
    console.error("Error adding personal note:", err.message, err.stack);
    res.status(500).json({ success: false, error: "Failed to add note: " + err.message });
  }
});

// Update a personal note
app.put("/api/personal-notes/:id", async (req, res) => {
  try {
    const noteId = safeString(req.params.id);
    const userId = safeString(req.body?.userId);
    const date = safeString(req.body?.date);
    const note_text = safeString(req.body?.note_text);
    const type = safeString(req.body?.type);

    if (!userId || !date || !note_text) {
      return res.status(400).json({ success: false, error: "UserId, Date and note text are required" });
    }

    const [result] = await pool.query(
      "UPDATE personal_notes SET date = ?, note_text = ?, type = ? WHERE id = ? AND user_id = ? RETURNING id, user_id, TO_CHAR(date, 'YYYY-MM-DD') as date, note_text, type, created_at",
      [date, note_text, type || 'note', noteId, userId]
    );

    const updatedNote = result[0] || { id: Number(noteId), user_id: userId, date, note_text, type: type || 'note' };
    res.json({ success: true, note: updatedNote });
  } catch (err) {
    console.error("Error updating personal note:", err.message, err.stack);
    res.status(500).json({ success: false, error: "Failed to update note: " + err.message });
  }
});

// Delete a personal note
app.delete("/api/personal-notes/:id", async (req, res) => {
  try {
    const userId = safeString(req.query.userId);
    const noteId = safeString(req.params.id);

    if (!userId) {
      return res.status(400).json({ success: false, error: "Missing userId" });
    }
    
    await pool.query(
      "DELETE FROM personal_notes WHERE id = ? AND user_id = ?",
      [noteId, userId]
    );
    res.json({ success: true, message: "Note deleted successfully" });
  } catch (err) {
    console.error("Error deleting personal note:", err);
    res.status(500).json({ success: false, error: "Failed to delete note" });
  }
});

// Get Malaysian Public Holidays (Static List for 2024-2026)
app.get("/api/holidays", (req, res) => {
  res.json({ success: true, holidays: malaysiaHolidays });
});

// ── COMPANY LEAVE CALENDAR ENDPOINTS ─────────────────────────────────────
app.get("/api/company-leaves", async (req, res) => {
  try {
    const [rows] = await pool.query(
      `SELECT * FROM company_leave_calendar ORDER BY start_date DESC`
    );
    const todayStr = new Date().toISOString().slice(0, 10);
    const processed = rows.map(r => {
      const endDateStr = (r.end_date || r.start_date || '').toString().slice(0, 10);
      const isCompleted = r.status !== 'Inactive' && endDateStr && endDateStr < todayStr;
      return {
        ...r,
        leave_name: (r.leave_name || '').toUpperCase().trim(),
        status: isCompleted ? 'Completed' : r.status
      };
    });
    res.json({ success: true, leaves: processed });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

app.post("/api/company-leaves", async (req, res) => {
  const leave_name = safeString(req.body?.leave_name);
  const leave_type = safeString(req.body?.leave_type);
  const start_date = safeString(req.body?.start_date);
  const end_date = safeString(req.body?.end_date);
  const applies_to = safeString(req.body?.applies_to);
  const branch_id = safeString(req.body?.branch_id);
  const department_id = safeString(req.body?.department_id);
  const status = safeString(req.body?.status);
  const remarks = safeString(req.body?.remarks);
  const created_by = safeString(req.body?.created_by);
  const { is_paid, attendance_required } = req.body || {};

  const formattedLeaveName = safeString(leave_name).toUpperCase();

  try {
    const [result] = await pool.query(
      `INSERT INTO company_leave_calendar (
        leave_name, leave_type, start_date, end_date, applies_to,
        branch_id, department_id, is_paid, attendance_required, status,
        remarks, created_by
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        formattedLeaveName, leave_type, start_date, end_date, applies_to,
        branch_id || null, department_id || null, is_paid ?? true, attendance_required ?? false, status || 'Active',
        remarks || '', created_by || 'HR'
      ]
    );
    const newLeaveId = result.insertId;

    // Automatically notify affected employees of company leave announcement
    try {
      let targetUserQuery = "SELECT user_id FROM profiles WHERE status = 'Active'";
      const targetParams = [];
      if (applies_to === 'branch' && branch_id) {
        const branches = safeArraySplit(branch_id);
        if (branches.length > 0) {
          targetUserQuery += " AND branch IN (?)";
          targetParams.push(branches);
        }
      } else if (applies_to === 'department' && department_id) {
        const depts = safeArraySplit(department_id);
        if (depts.length > 0) {
          targetUserQuery += " AND department IN (?)";
          targetParams.push(depts);
        }
      }
      const [affectedRows] = await pool.query(targetUserQuery, targetParams);
      if (affectedRows && affectedRows.length > 0) {
        const dateRange = start_date === end_date || !end_date
          ? new Date(start_date).toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' })
          : `${new Date(start_date).toLocaleDateString('en-GB', { day: '2-digit', month: 'short' })} - ${new Date(end_date).toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' })}`;

        const bulkList = affectedRows.map(u => ({
          userId: u.user_id,
          title: `Company Leave: ${formattedLeaveName}`,
          message: `${leave_type || 'Company Leave'} on ${dateRange}. This is a ${is_paid ?? true ? 'paid' : 'unpaid'} company leave.`,
          type: 'announcement',
          relatedLeaveId: newLeaveId,
          sendPush: true,
        }));
        await notificationService.createBulkNotification(bulkList);
      }
    } catch (notifErr) {
      console.error('Failed to dispatch company leave notifications:', notifErr);
    }

    // Broadcast SSE so clients pick up the new company leave and refresh their views
    try {
      broadcastPresenceUpdate({ type: 'company_leave', action: 'created', id: newLeaveId });
    } catch (e) {
      console.error('Error broadcasting company_leave create:', e);
    }

    res.json({ success: true, id: newLeaveId });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

app.put("/api/company-leaves/:id", async (req, res) => {
  const id = safeString(req.params.id);
  const leave_name = safeString(req.body?.leave_name);
  const leave_type = safeString(req.body?.leave_type);
  const start_date = safeString(req.body?.start_date);
  const end_date = safeString(req.body?.end_date);
  const applies_to = safeString(req.body?.applies_to);
  const branch_id = safeString(req.body?.branch_id);
  const department_id = safeString(req.body?.department_id);
  const status = safeString(req.body?.status);
  const remarks = safeString(req.body?.remarks);
  const { is_paid, attendance_required } = req.body || {};

  const formattedLeaveName = safeString(leave_name).toUpperCase();

  try {
    const [existing] = await pool.query(`SELECT * FROM company_leave_calendar WHERE id = ?`, [id]);
    if (existing && existing.length > 0) {
      const leave = existing[0];
      const endDateStr = (leave.end_date || leave.start_date || '').toString().slice(0, 10);
      const todayStr = new Date().toISOString().slice(0, 10);
      if (leave.status === 'Completed' || (endDateStr && endDateStr < todayStr)) {
        return res.status(403).json({ success: false, error: 'Completed company leave records cannot be edited or deleted.' });
      }
    }

    await pool.query(
      `UPDATE company_leave_calendar SET
        leave_name = ?, leave_type = ?, start_date = ?, end_date = ?, applies_to = ?,
        branch_id = ?, department_id = ?, is_paid = ?, attendance_required = ?, status = ?,
        remarks = ?, updated_at = CURRENT_TIMESTAMP
      WHERE id = ?`,
      [
        formattedLeaveName, leave_type, start_date, end_date, applies_to,
        branch_id || null, department_id || null, is_paid ?? true, attendance_required ?? false, status || 'Active',
        remarks || '', id
      ]
    );
    // Notify clients via SSE so they can refresh presence/history
    try {
      broadcastPresenceUpdate({ type: 'company_leave', action: 'updated', id });
    } catch (e) {
      console.error('Error broadcasting company_leave update:', e);
    }
    res.json({ success: true });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

app.delete("/api/company-leaves/:id", async (req, res) => {
  const id = safeString(req.params.id);
  try {
    const [existing] = await pool.query(`SELECT * FROM company_leave_calendar WHERE id = ?`, [id]);
    if (existing && existing.length > 0) {
      const leave = existing[0];
      const endDateStr = (leave.end_date || leave.start_date || '').toString().slice(0, 10);
      const todayStr = new Date().toISOString().slice(0, 10);
      if (leave.status === 'Completed' || (endDateStr && endDateStr < todayStr)) {
        return res.status(403).json({ success: false, error: 'Completed company leave records cannot be edited or deleted.' });
      }
    }

    await pool.query(`DELETE FROM company_leave_calendar WHERE id = ?`, [id]);
    try {
      broadcastPresenceUpdate({ type: 'company_leave', action: 'deleted', id });
    } catch (e) {
      console.error('Error broadcasting company_leave delete:', e);
    }
    res.json({ success: true });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// ===============================
// ===============================
// USER IC NUMBER — Auto-populate Leave Form
// ===============================

// GET: Fetch saved Phone number for a user
app.get("/api/user-phone", async (req, res) => {
  const userId = safeString(req.query.userId);
  if (!userId) return res.status(400).json({ success: false, error: "Missing userId" });
  try {
    await pool.query(`ALTER TABLE profiles ADD COLUMN IF NOT EXISTS phone VARCHAR(50)`);
    const [rows] = await pool.query("SELECT phone FROM profiles WHERE user_id = ? LIMIT 1", [userId]);
    const phone = rows[0]?.phone || null;
    res.json({ success: true, phone });
  } catch (err) {
    console.error("GET /api/user-phone error:", err);
    res.status(500).json({ success: false, error: err.message });
  }
});

// GET: Fetch saved IC / Phone number for a user (legacy support)
app.get("/api/user-ic", async (req, res) => {
  const userId = safeString(req.query.userId);
  if (!userId) return res.status(400).json({ success: false, error: "Missing userId" });
  try {
    await pool.query(`ALTER TABLE profiles ADD COLUMN IF NOT EXISTS ic_number VARCHAR(20)`);
    await pool.query(`ALTER TABLE profiles ADD COLUMN IF NOT EXISTS phone VARCHAR(50)`);
    const [rows] = await pool.query("SELECT ic_number, phone FROM profiles WHERE user_id = ? LIMIT 1", [userId]);
    const icNumber = rows[0]?.ic_number || null;
    const phone = rows[0]?.phone || null;
    res.json({ success: true, icNumber, phone });
  } catch (err) {
    console.error("GET /api/user-ic error:", err);
    res.status(500).json({ success: false, error: err.message });
  }
});

// =================================================================
// OUTSTATION MANAGEMENT API
// =================================================================

// Auto-create outstation table on startup
pool.query(`
  CREATE TABLE IF NOT EXISTS outstation_assignments (
    id SERIAL PRIMARY KEY,
    user_id VARCHAR(100) NOT NULL,
    full_name VARCHAR(200),
    branch VARCHAR(100),
    department VARCHAR(100),
    position VARCHAR(100),
    destination VARCHAR(300) NOT NULL,
    client_company VARCHAR(200),
    purpose TEXT,
    project VARCHAR(200),
    meeting_title VARCHAR(300),
    start_date DATE NOT NULL,
    start_time TIME,
    end_date DATE NOT NULL,
    end_time TIME,
    total_days NUMERIC(5,1),
    status VARCHAR(50) DEFAULT 'Upcoming',
    assigned_by VARCHAR(100),
    assigned_by_name VARCHAR(200),
    assigned_by_role VARCHAR(50),
    assigned_at TIMESTAMP DEFAULT NOW(),
    created_at TIMESTAMP DEFAULT NOW(),
    updated_at TIMESTAMP DEFAULT NOW()
  )
`).then(() => console.log('✅ outstation_assignments table ready')).catch(e => console.error('❌ outstation table error:', e));

// Helper: compute live status based on dates
function computeOutstationStatus(row) {
  if (row.status === 'Cancelled') return 'Cancelled';
  if (row.status === 'Completed') return 'Completed';
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const start = new Date(row.start_date);
  start.setHours(0, 0, 0, 0);
  const end = new Date(row.end_date);
  end.setHours(0, 0, 0, 0);
  if (today < start) return 'Upcoming';
  if (today > end) return 'Completed';
  return 'Active';
}

// GET /api/outstation — list assignments (role-scoped or user-scoped)
app.get('/api/outstation', async (req, res) => {
  try {
    const role = safeString(req.query.role);
    const branch = safeString(req.query.branch);
    const department = safeString(req.query.department);
    const targetUserId = safeString(req.query.user_id || req.query.userId);
    const requesterId = safeString(req.query.requesterId);
    const resolvedScope = await resolveUserScope(req, requesterId || targetUserId, role);

    let whereClause = 'WHERE 1=1' + getCompanyUserSqlFilter(req, "oa.user_id");
    const params = [];

    if (resolvedScope === 'Own Data Only' && (targetUserId || requesterId)) {
      params.push(targetUserId || requesterId);
      whereClause += ` AND oa.user_id = ?`;
    } else if (targetUserId) {
      params.push(targetUserId);
      whereClause += ` AND oa.user_id = ?`;
    } else if (resolvedScope === 'Department Data Only' || (role === 'head_of_department' && department && department !== 'all')) {
      const safeDept = (await resolveRequesterDepartment(req, requesterId, department)) || "INVALID_BYPASS";
      whereClause += ` AND ${getNormalizedDeptSql("COALESCE(NULLIF(TRIM(oa.department), ''), p.department)")}`;
      params.push(safeDept, safeDept);
    } else if ((resolvedScope === 'Branch Data Only' || role === 'branch_leader') && branch && branch !== 'all') {
      params.push(branch);
      whereClause += ` AND oa.branch = ?`;
    }
    // hr_admin, managing_director, finance_manager → see all (no extra filter)

    const [rawRows] = await pool.query(
      `SELECT oa.*, 
              COALESCE(p.full_name, oa.full_name) as full_name,
              COALESCE(oa.assigned_by_name, p_assigner.full_name, oa.assigned_by) as assigned_by_name 
       FROM outstation_assignments oa 
       LEFT JOIN profiles p ON oa.user_id = p.user_id 
       LEFT JOIN profiles p_assigner ON oa.assigned_by = p_assigner.user_id 
       ${whereClause} 
       ORDER BY oa.start_date DESC, oa.created_at DESC`,
      params
    );
    const rows = rawRows.map(r => ({ ...r, status: computeOutstationStatus(r) }));
    res.json({ success: true, assignments: rows });
  } catch (err) {
    console.error('GET /api/outstation error:', err);
    res.status(500).json({ success: false, error: err.message });
  }
});

// GET /api/outstation/stats — KPI stats for dashboard
app.get('/api/outstation/stats', async (req, res) => {
  try {
    const role = safeString(req.query.role);
    const branch = safeString(req.query.branch);
    const department = safeString(req.query.department);
    const companyFilter = getCompanyUserSqlFilter(req, "user_id");
    let scopeWhere = '1=1' + companyFilter;
    const params = [];

    if (role === 'branch_leader' && branch) {
      params.push(branch);
      scopeWhere = `branch = ?${companyFilter}`;
    } else if (role === 'head_of_department' && department) {
      params.push(department);
      scopeWhere = `department = ?${companyFilter}`;
    }

    const today = new Date().toISOString().split('T')[0];

    const [allRows] = await pool.query(
      `SELECT * FROM outstation_assignments WHERE ${scopeWhere}`, params
    );

    let active = 0, upcoming = 0, completed = 0, cancelled = 0, todayDepartures = 0, todayReturns = 0;

    for (const r of allRows) {
      const computed = computeOutstationStatus(r);
      if (computed === 'Active') active++;
      else if (computed === 'Upcoming') upcoming++;
      else if (computed === 'Completed') completed++;
      else if (computed === 'Cancelled') cancelled++;

      if (computed !== 'Cancelled') {
        // match how db returns date strings or objects
        const startStr = new Date(r.start_date).toISOString().split('T')[0];
        const endStr = new Date(r.end_date).toISOString().split('T')[0];
        if (startStr === today) todayDepartures++;
        if (endStr === today) todayReturns++;
      }
    }

    res.json({
      success: true,
      stats: {
        active,
        upcoming,
        completed,
        cancelled,
        todayDepartures,
        todayReturns
      }
    });
  } catch (err) {
    console.error('GET /api/outstation/stats error:', err);
    res.status(500).json({ success: false, error: err.message });
  }
});

// GET /api/outstation/active-today — employees currently on outstation today
app.get('/api/outstation/active-today', async (req, res) => {
  try {
    const today = new Date().toISOString().split('T')[0];
    const companyFilter = getCompanyUserSqlFilter(req, "user_id");
    const [rows] = await pool.query(
      `SELECT user_id, full_name, branch, department, destination, start_date, end_date 
       FROM outstation_assignments 
       WHERE status != 'Cancelled' AND start_date <= $1 AND end_date >= $1 ${companyFilter}
       ORDER BY full_name`,
      [today]
    );
    res.json({ success: true, employees: rows });
  } catch (err) {
    console.error('GET /api/outstation/active-today error:', err);
    res.status(500).json({ success: false, error: err.message });
  }
});

// POST /api/outstation — create assignment(s) — supports multiple user_ids
app.post('/api/outstation', async (req, res) => {
  try {
    const user_ids = req.body?.user_ids;
    const destination = safeString(req.body?.destination);
    const client_company = safeString(req.body?.client_company);
    const purpose = safeString(req.body?.purpose);
    const project = safeString(req.body?.project);
    const meeting_title = safeString(req.body?.meeting_title);
    const start_date = safeString(req.body?.start_date);
    const start_time = safeString(req.body?.start_time);
    const end_date = safeString(req.body?.end_date);
    const end_time = safeString(req.body?.end_time);
    const total_days = req.body?.total_days;
    const assigned_by = safeString(req.body?.assigned_by);
    const assigned_by_name = safeString(req.body?.assigned_by_name);
    const assigned_by_role = safeString(req.body?.assigned_by_role);

    if (!user_ids || !Array.isArray(user_ids) || user_ids.length === 0) {
      return res.status(400).json({ success: false, error: 'At least one employee must be selected' });
    }
    if (!destination || !start_date || !end_date) {
      return res.status(400).json({ success: false, error: 'Destination, start date, and end date are required' });
    }
    if (end_date.slice(0, 10) < start_date.slice(0, 10)) {
      return res.status(400).json({ success: false, error: 'End Date must be equal to or later than Start Date' });
    }

    const formatApproverRole = (r) => {
      const safeR = safeString(r);
      if (!safeR) return "";
      const map = {
        'managing_director': 'Managing Director',
        'hr_admin': 'HR',
        'head_of_department': 'Head of Department',
        'branch_leader': 'Branch Leader',
        'operation_manager': 'Operation Manager',
        'finance_manager': 'Operation Manager'
      };
      return map[safeR.toLowerCase()] || safeR;
    };

    const inserted = [];
    for (const emp of user_ids) {
      const [insertResult] = await pool.query(
        `INSERT INTO outstation_assignments 
         (user_id, full_name, branch, department, position, destination, client_company, purpose, project, meeting_title, start_date, start_time, end_date, end_time, total_days, assigned_by, assigned_by_name, assigned_by_role)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18)
         RETURNING *`,
        [emp.user_id, emp.full_name, emp.branch, emp.department, emp.position,
         destination, client_company || null, purpose || null, project || null, meeting_title || null,
         start_date, start_time || null, end_date, end_time || null, total_days || null,
         assigned_by, assigned_by_name, assigned_by_role]
      );
      const returnedRow = Array.isArray(insertResult) ? insertResult[0] : insertResult;
      inserted.push(returnedRow);

      // Insert in-app notification for the employee
      try {
        const formattedRole = formatApproverRole(assigned_by_role) || 'HR';

        // Format dates cleanly: e.g. "25.09.2026"
        const formatDMY = (d) => {
          if (!d) return '';
          const dt = new Date(d);
          if (isNaN(dt.getTime())) {
            const m = String(d).match(/^(\d{4})-(\d{2})-(\d{2})/);
            if (m) return `${m[3]}.${m[2]}.${m[1]}`;
            return String(d);
          }
          const dd = String(dt.getDate()).padStart(2, '0');
          const mm = String(dt.getMonth() + 1).padStart(2, '0');
          const yyyy = dt.getFullYear();
          return `${dd}.${mm}.${yyyy}`;
        };

        const fmtStart = formatDMY(start_date);
        const fmtEnd = formatDMY(end_date);
        const dateRangeStr = (fmtStart && fmtEnd && fmtStart !== fmtEnd)
          ? `from ${fmtStart} - ${fmtEnd}`
          : (fmtStart ? `on ${fmtStart}` : '');

        const eventName = (project && String(project).trim() !== '-' && String(project).trim() !== '')
          ? String(project).trim()
          : (meeting_title && String(meeting_title).trim() !== '-' && String(meeting_title).trim() !== '')
          ? String(meeting_title).trim()
          : (purpose && String(purpose).trim() !== '-' && String(purpose).trim() !== '')
          ? String(purpose).trim()
          : '';

        const daysNum = parseFloat(total_days) || 1;
        const daysStr = daysNum === 1 ? '1 Day' : `${daysNum % 1 === 0 ? Math.round(daysNum) : daysNum} Days`;

        const eventPart = eventName ? `: ${eventName}` : '';
        const cleanDest = safeString(destination);
        const destPart = cleanDest ? ` at ${cleanDest}` : '';
        const outstationMsg = `${formattedRole} created an upcoming outstation assignment for you${eventPart}${destPart} ${dateRangeStr} , ${daysStr}.`.replace(/\s+/g, ' ');

        await notificationService.createNotification({
          userId: emp.user_id,
          title: 'Upcoming Outstation Assignment',
          message: outstationMsg,
          type: 'outstation',
          scope: 'personal',
          action_url: '/outstation/my',
          sendPush: true,
        });
      } catch (notifErr) {
        console.error('Error inserting outstation notification:', notifErr);
      }
      
      // --- SEND OUTSTATION ASSIGNED EMAIL ---
      try {
        const [empProfile] = await pool.query(`SELECT email FROM profiles WHERE user_id = $1`, [emp.user_id]);
        if (empProfile.length > 0 && empProfile[0].email) {
          emailService.sendOutstationAssignedEmail({
            employeeEmail: empProfile[0].email,
            employeeName: emp.full_name,
            eventName: project || meeting_title || '',
            destination: destination,
            startDate: start_date,
            endDate: end_date,
            purpose: purpose || 'N/A'
          }).catch(console.error);
        }
      } catch (emailErr) {
        console.error('Error sending outstation assigned email:', emailErr);
      }
    }

    // Broadcast SSE so clients refresh outstation and notification data
    try {
      const ids = inserted.map(r => r.id || r.assignment_id).filter(Boolean);
      broadcastPresenceUpdate({ type: 'refresh', action: 'outstation_created', ids, count: inserted.length });
    } catch (e) {
      console.error('Error broadcasting outstation create:', e);
    }
    const staffNames = inserted.map((r) => `${r.full_name || r.user_id} (${r.user_id})`).join(', ');
    const outCompId = inserted[0]?.user_id
      ? await resolveCompanyIdForUser(pgPool, inserted[0].user_id, req.companyId)
      : (req.companyId || 1);
    await recordSystemAudit(req, {
      category: 'APPROVAL_OUTSTATION_ASSIGN',
      description: `Assigned outstation to ${destination} (${start_date} to ${end_date}) for ${staffNames}${purpose ? ` — Purpose: ${purpose}` : ''}`,
      newValues: {
        destination,
        start_date,
        end_date,
        total_days: total_days || null,
        purpose: purpose || null,
        staff_count: inserted.length,
        employees: inserted.map((r) => ({ user_id: r.user_id, full_name: r.full_name })),
      },
      companyId: outCompId,
      operator: {
        id: assigned_by || undefined,
        name: assigned_by_name || undefined,
        role: assigned_by_role || undefined,
      },
    });

    res.json({ success: true, assignments: inserted, message: `${inserted.length} outstation assignment(s) created` });
  } catch (err) {
    console.error('POST /api/outstation error:', err);
    res.status(500).json({ success: false, error: err.message });
  }
});

// PUT /api/outstation/:id — edit assignment
app.put('/api/outstation/:id', async (req, res) => {
  try {
    const id = safeString(req.params.id);

    const userRole = (safeString(req.query.role) || safeString(req.body?.role) || safeString(req.headers['x-user-role'])).toLowerCase();
    const isHrOrAdmin = ['hr_admin', 'managing_director', 'operation_manager', 'finance_manager'].includes(userRole);

    const [checkRows] = await pool.query('SELECT status FROM outstation_assignments WHERE id = $1', [id]);
    if (checkRows.length === 0) return res.status(404).json({ success: false, error: 'Assignment not found' });
    if (!isHrOrAdmin && (checkRows[0].status || '').toLowerCase() === 'completed') {
      return res.status(400).json({ success: false, message: 'Completed outstation assignments cannot be edited.' });
    }

    const destination = safeString(req.body?.destination);
    const client_company = safeString(req.body?.client_company);
    const purpose = safeString(req.body?.purpose);
    const project = safeString(req.body?.project);
    const meeting_title = safeString(req.body?.meeting_title);
    const start_date = safeString(req.body?.start_date);
    const start_time = safeString(req.body?.start_time);
    const end_date = safeString(req.body?.end_date);
    const end_time = safeString(req.body?.end_time);
    const total_days = req.body?.total_days;
    const status = safeString(req.body?.status);

    if (start_date && end_date && end_date.slice(0, 10) < start_date.slice(0, 10)) {
      return res.status(400).json({ success: false, error: 'End Date must be equal to or later than Start Date' });
    }

    const [rows] = await pool.query(
      `UPDATE outstation_assignments 
       SET destination=$1, client_company=$2, purpose=$3, project=$4, meeting_title=$5,
           start_date=$6, start_time=$7, end_date=$8, end_time=$9, total_days=$10,
           status=COALESCE($11, status), updated_at=NOW()
       WHERE id=$12 RETURNING *`,
      [destination, client_company || null, purpose || null, project || null, meeting_title || null,
       start_date, start_time || null, end_date, end_time || null, total_days || null,
       status || null, id]
    );

    if (rows.length === 0) return res.status(404).json({ success: false, error: 'Assignment not found' });
    
    // --- SEND OUTSTATION UPDATED EMAIL ---
    try {
      const assigned = rows[0];
      const [empProfile] = await pool.query(`SELECT email FROM profiles WHERE user_id = $1`, [assigned.user_id]);
      if (empProfile.length > 0 && empProfile[0].email) {
        emailService.sendOutstationUpdatedEmail({
          employeeEmail: empProfile[0].email,
          employeeName: assigned.full_name,
          eventName: assigned.project || assigned.meeting_title || '',
          destination: assigned.destination,
          startDate: assigned.start_date,
          endDate: assigned.end_date,
          purpose: assigned.purpose || 'N/A'
        }).catch(console.error);
      }
    } catch (emailErr) {
      console.error('Error sending outstation updated email:', emailErr);
    }
    
    try {
      broadcastPresenceUpdate({ type: 'outstation', action: 'updated', id: rows[0].id || rows[0].assignment_id });
    } catch (e) { console.error('Error broadcasting outstation update:', e); }

    const updOutRow = rows[0];
    const updOutCompId = await resolveCompanyIdForUser(pgPool, updOutRow.user_id, req.companyId);
    await recordSystemAudit(req, {
      category: 'APPROVAL_OUTSTATION_UPDATE',
      description: `Updated outstation #${id} (${updOutRow.destination}, ${String(updOutRow.start_date || '').slice(0, 10)} to ${String(updOutRow.end_date || '').slice(0, 10)}) for ${updOutRow.full_name || updOutRow.user_id} (${updOutRow.user_id})`,
      oldValues: { status: checkRows[0].status },
      newValues: {
        id,
        employee_id: updOutRow.user_id,
        employee_name: updOutRow.full_name,
        destination: updOutRow.destination,
        start_date: updOutRow.start_date,
        end_date: updOutRow.end_date,
        status: updOutRow.status,
      },
      companyId: updOutCompId,
    });

    res.json({ success: true, assignment: rows[0] });
  } catch (err) {
    console.error('PUT /api/outstation/:id error:', err);
    res.status(500).json({ success: false, error: err.message });
  }
});

// PUT /api/outstation/:id/cancel — cancel assignment
app.put('/api/outstation/:id/cancel', async (req, res) => {
  try {
    const id = safeString(req.params.id);
    const [rows] = await pool.query(
      `UPDATE outstation_assignments SET status='Cancelled', updated_at=NOW() WHERE id=$1 RETURNING *`,
      [id]
    );
    if (rows.length === 0) return res.status(404).json({ success: false, error: 'Assignment not found' });
    const cancelledAssignment = rows[0];

    // Send Outstation Cancelled Email
    try {
      const [empProfile] = await pool.query(`SELECT email FROM profiles WHERE user_id = $1`, [cancelledAssignment.user_id]);
      if (empProfile.length > 0 && empProfile[0].email) {
        const eventName = (cancelledAssignment.project && String(cancelledAssignment.project).trim() !== '-' && String(cancelledAssignment.project).trim() !== '')
          ? String(cancelledAssignment.project).trim()
          : (cancelledAssignment.meeting_title && String(cancelledAssignment.meeting_title).trim() !== '-' && String(cancelledAssignment.meeting_title).trim() !== '')
          ? String(cancelledAssignment.meeting_title).trim()
          : (cancelledAssignment.purpose && String(cancelledAssignment.purpose).trim() !== '-' && String(cancelledAssignment.purpose).trim() !== '')
          ? String(cancelledAssignment.purpose).trim()
          : '';
        emailService.sendOutstationCancelledEmail({
          employeeEmail: empProfile[0].email,
          employeeName: cancelledAssignment.full_name,
          eventName: eventName,
          destination: cancelledAssignment.destination,
          startDate: cancelledAssignment.start_date,
          endDate: cancelledAssignment.end_date,
          purpose: cancelledAssignment.purpose || 'N/A',
          cancelledBy: cancelledAssignment.assigned_by_name || 'HR'
        }).catch(console.error);
      }
    } catch (emailErr) {
      console.error('Error sending outstation cancelled email in PUT /cancel:', emailErr);
    }

    try { broadcastPresenceUpdate({ type: 'outstation', action: 'cancelled', id: rows[0].id || rows[0].assignment_id }); } catch (e) { console.error('Error broadcasting outstation cancel:', e); }

    const cancelOutCompId = await resolveCompanyIdForUser(pgPool, cancelledAssignment.user_id, req.companyId);
    await recordSystemAudit(req, {
      category: 'APPROVAL_OUTSTATION_CANCEL',
      description: `Cancelled outstation #${id} (${cancelledAssignment.destination}) for ${cancelledAssignment.full_name || cancelledAssignment.user_id} (${cancelledAssignment.user_id})`,
      newValues: {
        id,
        employee_id: cancelledAssignment.user_id,
        employee_name: cancelledAssignment.full_name,
        destination: cancelledAssignment.destination,
        status: 'Cancelled',
      },
      companyId: cancelOutCompId,
    });

    res.json({ success: true, assignment: rows[0] });
  } catch (err) {
    console.error('PUT /api/outstation/:id/cancel error:', err);
    res.status(500).json({ success: false, error: err.message });
  }
});

// DELETE /api/outstation/:id — delete assignment
app.delete('/api/outstation/:id', async (req, res) => {
  try {
    const id = safeString(req.params.id);

    // 1. Retrieve the assignment
    const [assignments] = await pool.query('SELECT * FROM outstation_assignments WHERE id = $1', [id]);
    if (assignments.length === 0) {
      return res.status(404).json({ success: false, error: 'Assignment not found' });
    }
    const assignment = assignments[0];

    // Check if assignment is completed
    if ((assignment.status || '').toLowerCase() === 'completed') {
      return res.status(400).json({
        success: false,
        message: 'Completed outstation assignments cannot be deleted.'
      });
    }

    // 2. Verify creator matches authenticated user or HR/Admin
    req.user = req.user || {};
    req.user.userId = safeString(req.user.userId) || safeString(req.query.userId) || safeString(req.body?.userId) || safeString(req.headers['x-user-id']);
    const deleteRole = safeLower(req.query.role || req.body?.role || req.headers['x-user-role']);
    const isHrOrAdminDelete = ['hr_admin', 'managing_director', 'operation_manager', 'finance_manager'].includes(deleteRole);

    if (!isHrOrAdminDelete && assignment.assigned_by !== req.user.userId) {
      return res.status(403).json({
        success: false,
        message: "Only the user who created this outstation assignment or HR/Admin can delete it."
      });
    }

    const formatApproverRole = (r) => {
      if (!r) return "";
      const map = {
        'managing_director': 'Managing Director',
        'hr_admin': 'HR',
        'head_of_department': 'Head of Department',
        'branch_leader': 'Branch Leader',
        'operation_manager': 'Operation Manager',
        'finance_manager': 'Operation Manager'
      };
      return map[r.toLowerCase()] || r;
    };

    const approverRole = formatApproverRole(assignment.assigned_by_role);
    const formattedStartDate = new Date(assignment.start_date).toLocaleDateString("en-MY", { day: "numeric", month: "long", year: "numeric" });
    
    // 3. Notify the affected employee
    const notificationMsg = `Your outstation assignment scheduled for ${formattedStartDate} has been cancelled by ${approverRole} ${assignment.assigned_by_name}.`;
    await pool.query(
      `INSERT INTO notifications (user_id, title, message, type) VALUES ($1, $2, $3, $4)`,
      [assignment.user_id, 'Outstation Assignment Cancelled', notificationMsg, 'outstation']
    );

    // 4. Record the deletion in the activity log
    const eventName = (assignment.project && String(assignment.project).trim() !== '-' && String(assignment.project).trim() !== '')
      ? String(assignment.project).trim()
      : (assignment.meeting_title && String(assignment.meeting_title).trim() !== '-' && String(assignment.meeting_title).trim() !== '')
      ? String(assignment.meeting_title).trim()
      : (assignment.purpose && String(assignment.purpose).trim() !== '-' && String(assignment.purpose).trim() !== '')
      ? String(assignment.purpose).trim()
      : 'Outstation Trip';

    const auditActor = assignment.assigned_by_name || approverRole;
    const auditContext = `Event: ${eventName} — ${assignment.destination} • ${formattedStartDate} • ${assignment.total_days} Days`;
    await pool.query(
      `INSERT INTO activity_logs (user_id, actor, action, target, context, type) VALUES ($1, $2, $3, $4, $5, $6)`,
      [assignment.user_id, auditActor, 'cancelled an outstation assignment for', assignment.full_name, auditContext, 'outstation']
    );

    // 5. Update the status to 'Cancelled' instead of deleting
    await pool.query('UPDATE outstation_assignments SET status=$1 WHERE id=$2', ['Cancelled', id]);

    // 6. Send Outstation Cancelled Email
    try {
      const [empProfile] = await pool.query(`SELECT email FROM profiles WHERE user_id = $1`, [assignment.user_id]);
      if (empProfile.length > 0 && empProfile[0].email) {
        emailService.sendOutstationCancelledEmail({
          employeeEmail: empProfile[0].email,
          employeeName: assignment.full_name,
          eventName: eventName !== 'Outstation Trip' ? eventName : '',
          destination: assignment.destination,
          startDate: assignment.start_date,
          endDate: assignment.end_date,
          purpose: assignment.purpose || 'N/A',
          cancelledBy: auditActor
        }).catch(console.error);
      }
    } catch (emailErr) {
      console.error('Error sending outstation cancelled email:', emailErr);
    }

    try { 
      broadcastPresenceUpdate({ type: 'refresh', action: 'outstation_deleted', id }); 
    } catch (e) { 
      console.error('Error broadcasting outstation delete:', e); 
    }

    res.json({ success: true, message: 'Assignment deleted' });
  } catch (err) {
    console.error('DELETE /api/outstation/:id error:', err);
    res.status(500).json({ success: false, error: err.message });
  }
});

// =================================================================
// END OUTSTATION MANAGEMENT API
// =================================================================

// =================================================================
// WORKFORCE CALENDAR API
// =================================================================

// SSE clients for workforce calendar real-time updates
let workforceCalendarClients = [];

function broadcastWorkforceCalendarUpdate(payload = { type: 'refresh' }) {
  console.log(`📡 Broadcasting workforce-calendar update to ${workforceCalendarClients.length} clients...`);
  workforceCalendarClients.forEach((client) => {
    try { client.write(`data: ${JSON.stringify(payload)}\n\n`); } catch (e) { /* swallow */ }
  });
}

const CALENDAR_DAY_NAMES = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const DEFAULT_ZONE_A_BRANCH_CODES = new Set(['AOR', 'CNH', 'DGN', 'HQ', 'JTH', 'KBG', 'KBR', 'KMN', 'KMM', 'TGG']);

function normalizeCalendarZoneCode(zone) {
  if (!zone || typeof zone !== 'string') return null;
  const trimmed = zone.trim();
  if (!trimmed || trimmed.toUpperCase() === 'ALL' || trimmed.toUpperCase() === 'NONE') return null;
  const upper = trimmed.toUpperCase().replace(/\s+/g, '_');
  if (upper === 'ZONE_A' || upper.startsWith('ZONE_A_')) return 'ZONE_A';
  if (upper === 'ZONE_B' || upper.startsWith('ZONE_B_')) return 'ZONE_B';
  return upper;
}

function parseScheduleBranchCodes(branchIds, branchIdFallback) {
  let rawList = [];
  if (Array.isArray(branchIds)) {
    rawList = branchIds;
  } else if (typeof branchIds === 'string' && branchIds.trim()) {
    try {
      const parsed = JSON.parse(branchIds);
      if (Array.isArray(parsed)) rawList = parsed;
    } catch {
      rawList = branchIds.split(',');
    }
  }
  if (rawList.length === 0 && typeof branchIdFallback === 'string' && branchIdFallback.trim()) {
    rawList = branchIdFallback.split(',');
  }
  return Array.from(
    new Set(
      rawList
        .map((c) => String(c || '').trim().toUpperCase())
        .filter((c) => c && c !== 'ALL')
    )
  ).sort();
}

function normalizeScheduleSpecialRules(rawRules, normZone) {
  let rules = [];
  if (Array.isArray(rawRules)) {
    rules = rawRules.map((r) => String(r || '').trim()).filter(Boolean);
  } else if (typeof rawRules === 'string' && rawRules.trim()) {
    try {
      const parsed = JSON.parse(rawRules);
      if (Array.isArray(parsed)) rules = parsed.map((r) => String(r || '').trim()).filter(Boolean);
    } catch {}
  }
  if (rules.length === 0 && normZone === 'ZONE_A') {
    return ['first_thursday_full', 'first_saturday_closed'];
  }
  if (rules.length === 0 && normZone === 'ZONE_B') {
    return ['first_saturday_closed'];
  }
  return rules;
}

function resolveEmployeeWorkSchedule(schedules, empCompanyId, branchCode, departmentName, branchZone) {
  if (!Array.isArray(schedules) || schedules.length === 0) return null;
  const compMatches = empCompanyId
    ? schedules.filter((ws) => Number(ws.company_id) === Number(empCompanyId))
    : [];
  const poolList = compMatches.length > 0 ? compMatches : schedules;
  const normBranch = String(branchCode || '').trim().toUpperCase();
  const normDept = String(departmentName || '').trim().toLowerCase();
  const matchesDept = (ws) => {
    if (!ws.department_id) return true;
    return String(ws.department_id).trim().toLowerCase() === normDept;
  };

  if (normBranch) {
    const branchDeptMatch = poolList.find(
      (ws) => ws.department_id && matchesDept(ws) && Array.isArray(ws.branch_ids) && ws.branch_ids.includes(normBranch)
    );
    if (branchDeptMatch) return branchDeptMatch;

    const branchMatch = poolList.find(
      (ws) => !ws.department_id && Array.isArray(ws.branch_ids) && ws.branch_ids.includes(normBranch)
    );
    if (branchMatch) return branchMatch;
  }

  if (branchZone) {
    const zoneDeptMatch = poolList.find(
      (ws) => ws.department_id && matchesDept(ws) && ws.operating_zone === branchZone
    );
    if (zoneDeptMatch) return zoneDeptMatch;

    const zoneMatch = poolList.find(
      (ws) => !ws.department_id && ws.operating_zone === branchZone
    );
    if (zoneMatch) return zoneMatch;
  }

  return (
    poolList.find(
      (ws) => matchesDept(ws) && (!ws.branch_ids || ws.branch_ids.length === 0) && !ws.operating_zone
    ) || null
  );
}

function isCalendarDateRestDay(dayOfWeekIdx, dateNum, branchZone, matchedSchedule) {
  const isFirstSaturday = dayOfWeekIdx === 6 && dateNum <= 7;
  if (matchedSchedule) {
    const rules = Array.isArray(matchedSchedule.special_rules) ? matchedSchedule.special_rules : [];
    if (isFirstSaturday && rules.includes('first_saturday_closed')) {
      return true;
    }
    const dayName = CALENDAR_DAY_NAMES[dayOfWeekIdx];
    const days = Array.isArray(matchedSchedule.days) ? matchedSchedule.days : [];
    const dayCfg = days.find((d) => String(d.day_of_week || '').toLowerCase() === dayName.toLowerCase());
    if (dayCfg && typeof dayCfg.is_working_day === 'boolean') {
      return !dayCfg.is_working_day;
    }
  } else if (isFirstSaturday) {
    return true;
  }

  if (branchZone === 'ZONE_A') {
    return dayOfWeekIdx === 5 || isFirstSaturday;
  }
  return dayOfWeekIdx === 0 || isFirstSaturday;
}

function formatMytDateStr(val) {
  if (!val) return null;
  const ms = new Date(val).getTime();
  if (isNaN(ms)) return toDateStr(val);
  return new Date(ms + 8 * 3600 * 1000).toISOString().split('T')[0];
}

// Helper to compute workforce calendar data for a given role/branch/dept
async function getWorkforceCalendarData(role, branch, department, month, year, companyId = null) {
  const params = [];
  const companyFilterP = getCompanyUserSqlFilterById(companyId, "p.user_id");
  const companyFilterOa = getCompanyUserSqlFilterById(companyId, "oa.user_id");
  const companyFilterPlain = getCompanyUserSqlFilterById(companyId, "user_id");
  let leaveWhere = companyFilterP;
  let outstationWhere = `WHERE oa.status != 'Cancelled' ${companyFilterOa}`;

  if (role === 'branch_leader' && branch) {
    leaveWhere += ` AND p.branch = ?`;
    params.push(branch);
    outstationWhere += ` AND oa.branch = ?`;
  } else if (role === 'head_of_department' && department) {
    leaveWhere += ` AND p.department = ?`;
    params.push(department);
    outstationWhere += ` AND oa.department = ?`;
  } else if (role === 'head_of_department' && !department) {
    return { events: [], workSchedules: [], branchZones: {}, activeEmployees: [] };
  }

  const events = [];

  // 1. Personal leaves (Approved only for calendar - pending shown separately)
  try {
    const leaveParamsCopy = [...params];
    const [leaveRows] = await pool.query(
      `SELECT lr.leave_id AS id, lr.user_id, p.full_name, p.branch, p.department,
              lr.leave_type, lr.start_date, lr.end_date, lr.days, lr.status, lr.reason,
              lr.cuti_ganti_tarikh
       FROM leave_requests lr
       JOIN profiles p ON p.user_id = lr.user_id
       WHERE lr.status IN ('Approved')
       ${leaveWhere}
       ORDER BY lr.start_date DESC`,
      leaveParamsCopy
    );
    for (const r of leaveRows) {
      events.push({
        id: `leave-${r.id}`,
        user_id: r.user_id,
        name: r.full_name,
        branch: r.branch || null,
        department: r.department || null,
        type: r.leave_type,
        source: 'leave',
        start_date: r.start_date,
        end_date: r.end_date,
        start_time: null,
        end_time: null,
        status: r.status,
        days: r.days,
        reason: r.reason,
        cuti_ganti_tarikh: r.cuti_ganti_tarikh,
      });
    }
  } catch (e) { console.error('workforce-calendar leave fetch error:', e); }

  // 2. Outstation
  try {
    const outstationParamsCopy = [...params];
    const [outstationRows] = await pool.query(
      `SELECT oa.id, oa.user_id, p.full_name,
              COALESCE(NULLIF(oa.branch, ''), p.branch) AS branch,
              COALESCE(NULLIF(oa.department, ''), p.department) AS department,
              oa.destination, oa.purpose, oa.project, oa.meeting_title, oa.client_company, oa.start_date, oa.end_date, oa.status
       FROM outstation_assignments oa
       LEFT JOIN profiles p ON oa.user_id = p.user_id
       ${outstationWhere}
       ORDER BY oa.start_date DESC`,
      outstationParamsCopy
    );
    for (const r of outstationRows) {
      events.push({
        id: `outstation-${r.id}`,
        user_id: r.user_id,
        name: r.full_name,
        branch: r.branch || null,
        department: r.department || null,
        type: 'Outstation',
        source: 'outstation',
        start_date: r.start_date,
        end_date: r.end_date,
        start_time: null,
        end_time: null,
        status: typeof computeOutstationStatus === 'function' ? computeOutstationStatus(r) : r.status,
        destination: r.destination,
        days: null,
      });
    }
  } catch (e) { console.error('workforce-calendar outstation fetch error:', e); }

  // 3. Company leaves
  try {
    const [companyRows] = await pool.query(
      `SELECT id, leave_name, leave_type, start_date, end_date, applies_to, branch_id, department_id, status
       FROM company_leave_calendar
       WHERE status = 'Active'
       ORDER BY start_date DESC`
    );
    for (const r of companyRows) {
      events.push({
        id: `company-${r.id}`,
        user_id: null,
        name: r.leave_name,
        type: r.leave_type,
        source: 'company_leave',
        start_date: r.start_date,
        end_date: r.end_date,
        start_time: null,
        end_time: null,
        status: r.status,
        applies_to: r.applies_to,
        branch_id: r.branch_id || null,
        department_id: r.department_id || null,
        days: null,
      });
    }
  } catch (e) { console.error('workforce-calendar company_leave fetch error:', e); }

  // 3.5 Load Branch Operating Zones, Active Work Schedules, and Active Employees in Scope
  const cidNum = toSafeCompanyId(companyId);
  const companyBranchZoneMap = new Map();
  const globalBranchZoneMap = new Map();
  let normalizedSchedules = [];
  let empRows = [];

  try {
    const [branchRows] = await pool.query(
      `SELECT UPPER(code) AS code, operating_zone, company_id FROM branches`
    );
    for (const b of branchRows) {
      const code = String(b.code || '').trim().toUpperCase();
      if (!code) continue;
      const normZone = normalizeCalendarZoneCode(b.operating_zone) ||
        (DEFAULT_ZONE_A_BRANCH_CODES.has(code) ? 'ZONE_A' : 'ZONE_B');
      globalBranchZoneMap.set(code, normZone);
      const bComp = b.company_id !== null && b.company_id !== undefined ? Number(b.company_id) : 1;
      if (!cidNum || cidNum === bComp || (cidNum === 1 && (b.company_id === null || b.company_id === undefined))) {
        companyBranchZoneMap.set(code, normZone);
      }
    }

    const [schedRows] = await pool.query(`
      SELECT ws.id, ws.company_id, ws.schedule_name, ws.operating_zone, ws.department_id,
             ws.branch_id, ws.branch_ids, ws.special_rules, ws.effective_date, ws.status,
             COALESCE(
               json_agg(
                 json_build_object(
                   'day_of_week', wsd.day_of_week,
                   'start_time', wsd.start_time,
                   'end_time', wsd.end_time,
                   'is_working_day', wsd.is_working_day
                 ) ORDER BY
                   CASE wsd.day_of_week
                     WHEN 'Monday' THEN 1
                     WHEN 'Tuesday' THEN 2
                     WHEN 'Wednesday' THEN 3
                     WHEN 'Thursday' THEN 4
                     WHEN 'Friday' THEN 5
                     WHEN 'Saturday' THEN 6
                     WHEN 'Sunday' THEN 7
                   END
               ) FILTER (WHERE wsd.id IS NOT NULL), '[]'::json
             ) AS days
      FROM work_schedules ws
      LEFT JOIN work_schedule_days wsd ON ws.id = wsd.schedule_id
      WHERE ws.status = 'active'
      GROUP BY ws.id
      ORDER BY ws.id ASC
    `);

    normalizedSchedules = schedRows.map((ws) => {
      const normZone = normalizeCalendarZoneCode(ws.operating_zone);
      let branchIds = parseScheduleBranchCodes(ws.branch_ids, ws.branch_id);
      if (branchIds.length === 0 && normZone) {
        const wsCompId = Number(ws.company_id) || 1;
        branchIds = branchRows
          .filter((b) => {
            const bCompId = b.company_id !== null && b.company_id !== undefined ? Number(b.company_id) : 1;
            const bZone = normalizeCalendarZoneCode(b.operating_zone) ||
              (DEFAULT_ZONE_A_BRANCH_CODES.has(String(b.code || '').toUpperCase()) ? 'ZONE_A' : 'ZONE_B');
            return bCompId === wsCompId && bZone === normZone;
          })
          .map((b) => String(b.code || '').trim().toUpperCase())
          .filter(Boolean);
      }
      const specialRules = normalizeScheduleSpecialRules(ws.special_rules, normZone);
      return {
        ...ws,
        operating_zone: normZone,
        branch_ids: branchIds,
        branch_id: branchIds.length > 0 ? branchIds.join(',') : null,
        special_rules: specialRules,
        days: Array.isArray(ws.days) ? ws.days : []
      };
    });

    const empParams = [];
    let empWhere = companyFilterPlain;
    if (role === 'branch_leader' && branch) {
      empWhere += ` AND branch = $1`;
      empParams.push(branch);
    } else if (role === 'head_of_department' && department) {
      empWhere += ` AND department = $1`;
      empParams.push(department);
    }
    const [fetchedEmpRows] = await pool.query(
      `SELECT user_id, full_name, branch, department, created_at FROM profiles WHERE status = 'Active' ${empWhere}`,
      empParams
    );
    empRows = fetchedEmpRows;
  } catch (e) {
    console.error('workforce-calendar schedule/employee metadata error:', e);
  }

  // 4. Attendance, Rest Days & Absents (Only if month & year are provided to prevent massive queries)
  try {
    if (month && year) {
      const lateTimeStr = typeof getLateThresholdTime === 'function' ? getLateThresholdTime() : '09:00:00';
      const attParams = [lateTimeStr, month, year];
      let attWhere = companyFilterP;
      if (role === 'branch_leader' && branch) {
        attWhere += ` AND p.branch = $4`;
        attParams.push(branch);
      } else if (role === 'head_of_department' && department) {
        attWhere += ` AND p.department = $4`;
        attParams.push(department);
      }

      // Present
      const [attRows] = await pool.query(
        `SELECT a.user_id, p.full_name, p.branch, p.department, a.clock_in, a.clock_out,
                CASE WHEN (a.clock_in AT TIME ZONE 'Asia/Kuala_Lumpur')::time > $1::time 
                THEN 'Present (Late)' ELSE 'Present (On Time)' END as att_status
         FROM attendances a
         JOIN profiles p ON p.user_id = a.user_id
         WHERE EXTRACT(MONTH FROM a.clock_in) = $2 
           AND EXTRACT(YEAR FROM a.clock_in) = $3
           AND p.status = 'Active'
           ${attWhere}
         ORDER BY a.clock_in ASC`,
        attParams
      );

      // Deduplicate: Keep only the earliest clock-in per user per date for calendar events
      const dayAttMap = new Map();
      for (const r of attRows) {
        const dStr = formatMytDateStr(r.clock_in);
        const key = `${r.user_id}_${dStr}`;
        if (!dayAttMap.has(key)) {
          dayAttMap.set(key, { ...r });
        } else {
          const existing = dayAttMap.get(key);
          if (!existing.clock_out && r.clock_out) {
            existing.clock_out = r.clock_out;
          }
        }
      }

      for (const r of dayAttMap.values()) {
        const dStr = formatMytDateStr(r.clock_in);
        const empCompanyId = r.company_id || getEmployeeCompanyId(r.user_id) || companyId;
        const { status: calculatedStatus } = isAttendanceLate(r.clock_in, empCompanyId, dStr);
        events.push({
          id: `att-${r.user_id}-${new Date(r.clock_in).getTime()}`,
          user_id: r.user_id,
          name: r.full_name,
          branch: r.branch || null,
          department: r.department || null,
          type: calculatedStatus,
          source: 'attendance',
          start_date: r.clock_in,
          end_date: r.clock_in,
          status: calculatedStatus,
          clock_in: r.clock_in,
          clock_out: r.clock_out
        });
      }

      // Rest Days & Absents (for past days up to today in requested month)
      const now = new Date();
      const klNow = new Date(now.toLocaleString("en-US", { timeZone: "Asia/Kuala_Lumpur" }));
      
      const reqYear = parseInt(year);
      const reqMonth = parseInt(month) - 1; // 0-indexed
      let lastDayToCheck = new Date(reqYear, reqMonth + 1, 0).getDate();
      
      // If requested month is current month, only check up to today
      if (reqYear === klNow.getFullYear() && reqMonth === klNow.getMonth()) {
         lastDayToCheck = klNow.getDate();
      } else if (reqYear > klNow.getFullYear() || (reqYear === klNow.getFullYear() && reqMonth > klNow.getMonth())) {
         lastDayToCheck = 0; // Future month, no absents
      }

      if (lastDayToCheck > 0) {
        const companyLeaveEntries = events
          .filter((e) => e.source === 'company_leave')
          .map((e) => ({
            ...e,
            startStr: toDateStr(e.start_date),
            endStr: toDateStr(e.end_date || e.start_date),
          }));

        const isCompanyHolidayForEmp = (emp, dateStr) => {
          return companyLeaveEntries.some((cl) => {
            if (!cl.startStr || !cl.endStr || dateStr < cl.startStr || dateStr > cl.endStr) return false;
            if (cl.applies_to === 'all' || !cl.applies_to) return true;
            if (cl.applies_to === 'branch' && cl.branch_id) {
              return safeArraySplit(cl.branch_id).map((b) => b.toUpperCase()).includes(String(emp.branch || '').trim().toUpperCase());
            }
            if (cl.applies_to === 'department' && cl.department_id) {
              const depts = safeArraySplit(cl.department_id);
              const normEmpDept = safeLower(emp.department).replace(/\bdepartment\b/g, '').trim();
              return depts.some((d) => {
                const normClDept = d.toLowerCase().replace(/\bdepartment\b/g, '').trim();
                return normEmpDept === normClDept || emp.department === d;
              });
            }
            return false;
          });
        };

        // Map: user_id -> set of YYYY-MM-DD they are covered (leave, outstation, present)
        const userCoverage = {};

        events.filter((e) => e.source !== 'company_leave' && e.user_id).forEach((e) => {
          if (!userCoverage[e.user_id]) userCoverage[e.user_id] = new Set();

          if (e.source === 'attendance') {
            const mDate = formatMytDateStr(e.start_date);
            if (mDate) userCoverage[e.user_id].add(mDate);
            return;
          }

          if (
            e.source === 'leave' &&
            e.type &&
            (e.type.toUpperCase().includes('REPLACEMENT') || e.type.toUpperCase().includes('GANTI'))
          ) {
            const cgDates = getCutiGantiDates(e.reason, e.cuti_ganti_tarikh);
            if (cgDates && cgDates.length > 0) {
              cgDates.forEach((dt) => userCoverage[e.user_id].add(dt));
              return;
            }
          }

          const sStr = toDateStr(e.start_date);
          const eStr = toDateStr(e.end_date || e.start_date);
          if (!sStr || !eStr) return;
          const startUtc = new Date(`${sStr}T00:00:00Z`);
          const endUtc = new Date(`${eStr}T00:00:00Z`);
          for (let cur = new Date(startUtc); cur <= endUtc; cur.setUTCDate(cur.getUTCDate() + 1)) {
            userCoverage[e.user_id].add(cur.toISOString().split('T')[0]);
          }
        });

        for (let day = 1; day <= lastDayToCheck; day++) {
          const d = new Date(Date.UTC(reqYear, reqMonth, day));
          const dayOfWeekIdx = d.getUTCDay();
          const dateStr = d.toISOString().split('T')[0];

          for (const emp of empRows) {
            const empStart = getEmpCreatedDateStr(emp.created_at);
            if (empStart && dateStr < empStart) continue;
            if (userCoverage[emp.user_id] && userCoverage[emp.user_id].has(dateStr)) continue;
            if (isCompanyHolidayForEmp(emp, dateStr)) continue;

            const empBranch = String(emp.branch || '').trim().toUpperCase();
            const empCompId = getEmployeeCompanyId(emp.user_id) || cidNum || 1;
            const empZone =
              companyBranchZoneMap.get(empBranch) ||
              globalBranchZoneMap.get(empBranch) ||
              (DEFAULT_ZONE_A_BRANCH_CODES.has(empBranch) ? 'ZONE_A' : 'ZONE_B');
            const matchedSched = resolveEmployeeWorkSchedule(
              normalizedSchedules,
              empCompId,
              empBranch,
              emp.department,
              empZone
            );
            const isRestDay = isCalendarDateRestDay(dayOfWeekIdx, day, empZone, matchedSched);

            events.push({
              id: `${isRestDay ? 'rest' : 'absent'}-${emp.user_id}-${dateStr}`,
              user_id: emp.user_id,
              name: emp.full_name,
              branch: emp.branch || null,
              department: emp.department || null,
              type: isRestDay ? 'Rest Day' : 'Absent',
              source: 'attendance',
              start_date: d,
              end_date: d,
              status: isRestDay ? 'Rest Day' : 'Absent'
            });
          }
        }
      }
    }
  } catch (e) { console.error('workforce-calendar attendance/absent fetch error:', e); }

  const scopedWorkSchedules = cidNum && cidNum > 0
    ? normalizedSchedules.filter((ws) => Number(ws.company_id) === cidNum)
    : normalizedSchedules;

  const branchZones = {};
  for (const [code, zone] of (companyBranchZoneMap.size > 0 ? companyBranchZoneMap : globalBranchZoneMap).entries()) {
    branchZones[code] = zone;
  }

  return {
    events,
    workSchedules: scopedWorkSchedules,
    branchZones,
    activeEmployees: empRows.map((e) => ({
      user_id: e.user_id,
      branch: e.branch || null,
      department: e.department || null,
    }))
  };
}

// GET /api/workforce-calendar — consolidated workforce availability
app.get('/api/workforce-calendar', async (req, res) => {
  try {
    const role = safeString(req.query.role);
    const branch = safeString(req.query.branch);
    const department = safeString(req.query.department);
    const month = safeString(req.query.month);
    const year = safeString(req.query.year);
    const companyId = req.companyId || req.query.company_id || req.query.companyId;
    const { events, workSchedules, branchZones, activeEmployees } = await getWorkforceCalendarData(
      role, branch, department, month, year, companyId
    );
    res.json({ success: true, events, workSchedules, branchZones, activeEmployees });
  } catch (err) {
    console.error('GET /api/workforce-calendar error:', err);
    res.status(500).json({ success: false, error: err.message });
  }
});

// SSE stream for workforce calendar real-time updates
app.get('/api/workforce-calendar/stream', (req, res) => {
  res.setHeader('Content-Type', 'text/event-stream');
  res.setHeader('Cache-Control', 'no-cache');
  res.setHeader('Connection', 'keep-alive');
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.flushHeaders();

  res.write(': connected\n\n');
  workforceCalendarClients.push(res);
  console.log(`📌 Workforce-Calendar SSE Client connected. Total: ${workforceCalendarClients.length}`);

  req.on('close', () => {
    workforceCalendarClients = workforceCalendarClients.filter((c) => c !== res);
    console.log(`📌 Workforce-Calendar SSE Client disconnected. Total: ${workforceCalendarClients.length}`);
  });
});

// =================================================================
// END WORKFORCE CALENDAR API
// =================================================================

// --- CUTI GANTI / REPLACEMENT LEAVE VALIDATION ---
app.post("/api/cron/validate-replacement-leaves", async (req, res) => {
  try {
    const summary = await validateReplacementLeaves();
    res.json({
      success: true,
      message: `Validated ${summary.processed} replacement leave requests.`,
      processed_count: summary.processed,
      validated_count: summary.passed,
      passed_count: summary.passed,
      failed_count: summary.failed,
    });
  } catch (e) {
    console.error("Replacement leave validation error:", e);
    res.status(500).json({ success: false, error: e.message });
  }
});

// Endpoint to fetch replacement leaves for a user
app.get("/api/employees/:userId/replacement-leaves", async (req, res) => {
  try {
    const userId = safeString(req.params.userId);
    const [rows] = await pool.query(
      `SELECT * FROM replacement_leave_requests WHERE employee_id = ? ORDER BY replacement_date DESC`,
      [userId]
    );
    
    // Add manual adjustments as synthetic rows so they can be selected in the frontend dropdown
    const [adjRows] = await pool.query(`
      SELECT SUM(adjustment_days) as adj
      FROM leave_balance_adjustments
      WHERE employee_id = ? AND UPPER(leave_type) IN ('REPLACEMENT LEAVE', 'CUTI GANTI')
    `, [userId]);
    
    const adj = parseFloat(adjRows[0]?.adj) || 0;
    const syntheticRows = [];
    for (let i = 0; i < adj; i++) {
      syntheticRows.push({
        id: `adj_${i}`,
        employee_id: userId,
        leave_request_id: null,
        replacement_date: new Date().toISOString().split('T')[0],
        description: 'Manual HR Adjustment',
        required_hours: 8,
        actual_hours: 8,
        validation_status: 'Passed'
      });
    }

    res.json({ success: true, replacementLeaves: [...syntheticRows, ...rows] });
  } catch(e) {
    res.status(500).json({ success: false, error: e.message });
  }
});
// Endpoint to fetch ALL replacement leaves (for HR)
app.get("/api/replacement-leaves", async (req, res) => {
  try {
    const compFilter = getCompanyUserSqlFilter(req, "employee_id");
    const [rows] = await pool.query(
      `SELECT * FROM replacement_leave_requests WHERE 1=1 ${compFilter} ORDER BY replacement_date DESC`
    );
    res.json({ success: true, replacementLeaves: rows });
  } catch(e) {
    res.status(500).json({ success: false, error: e.message });
  }
});

// ===============================
// WORK ASSIGNMENT / MULTI LOCATION
// ===============================

app.get("/api/attendance/allowed-locations/:user_id", async (req, res) => {
  try {
    const user_id = safeString(req.params.user_id);
    
    // Check for active temporary assignment
    const [tempAssignment] = await pool.query(
      `SELECT location FROM employee_work_assignment 
       WHERE user_id = ? AND status = 'Active' 
       AND (CURRENT_TIMESTAMP AT TIME ZONE 'Asia/Kuala_Lumpur')::date >= start_date AND (end_date IS NULL OR (CURRENT_TIMESTAMP AT TIME ZONE 'Asia/Kuala_Lumpur')::date <= end_date) 
       ORDER BY created_at DESC LIMIT 1`,
      [user_id]
    );

    if (tempAssignment.length > 0) {
      return res.json({ success: true, mode: 'temporary', locations: [tempAssignment[0].location] });
    }

    // Check for allowed locations
    const [allowed] = await pool.query(
      `SELECT allowed_branch FROM employee_allowed_locations WHERE user_id = ?`,
      [user_id]
    );

    if (allowed.length > 0) {
      const [empProfile] = await pool.query(`SELECT branch FROM profiles WHERE user_id = ?`, [user_id]);
      const locations = allowed.map(a => a.allowed_branch);
      if (empProfile.length > 0 && !locations.includes(empProfile[0].branch)) {
        locations.unshift(empProfile[0].branch);
      }
      return res.json({ success: true, mode: 'multi', locations: locations });
    }

    // Fallback to permanent branch
    const [empProfile] = await pool.query(`SELECT branch FROM profiles WHERE user_id = ?`, [user_id]);
    if (empProfile.length > 0) {
      return res.json({ success: true, mode: 'permanent', locations: [empProfile[0].branch] });
    }

    res.json({ success: true, mode: 'unknown', locations: [] });
  } catch(e) {
    res.status(500).json({ success: false, error: e.message });
  }
});

app.get("/api/work-assignments-all", async (req, res) => {
    try {
      await pool.query(`
        UPDATE employee_work_assignment 
        SET status = 'Completed' 
        WHERE status = 'Active' 
        AND end_date <= CURRENT_TIMESTAMP
      `);

      const role = safeString(req.query.role);
      const branch = safeString(req.query.branch);
      const department = safeString(req.query.department);
      const companyFilter = getCompanyUserSqlFilter(req, "p.user_id");
      let filterP = companyFilter ? ` WHERE 1=1 ${companyFilter}` : "";
      let paramsTotal = [];

      if (role === 'branch_leader') {
        const safeBranch = (branch && branch !== "All") ? branch : "INVALID_BYPASS";
        filterP = ` WHERE (LOWER(p.branch) = LOWER(?) OR LOWER(ewa.location) = LOWER(?)) ${companyFilter}`;
        paramsTotal.push(safeBranch, safeBranch);
      } else if (role === 'head_of_department') {
        const safeDept = (department && department !== "All") ? department : "INVALID_BYPASS";
        filterP = ` WHERE (LOWER(p.department) = LOWER(?) OR (LOWER(ewa.location) = 'hq' AND LOWER(COALESCE(ewa.department, '')) = LOWER(?))) ${companyFilter}`;
        paramsTotal.push(safeDept, safeDept);
      }

      const [rows] = await pool.query(`
        SELECT 
          ewa.id,
          ewa.user_id,
          ewa.location as temp_branch,
          ewa.department as assigned_department,
          ewa.start_date,
          ewa.end_date,
          ewa.status,
          ewa.purpose,
          ewa.remarks,
          ewa.assigned_by,
          p.full_name as name,
          p.branch as primary_branch,
          p.department,
          p.role,
          today.clock_in AS today_clock_in,
          today.clock_out AS today_clock_out,
          CASE WHEN COALESCE(leave_today.leave_count, 0) > 0 THEN 1 ELSE 0 END AS is_on_leave,
          CASE WHEN COALESCE(outstation_today.outstation_count, 0) > 0 THEN 1 ELSE 0 END AS is_outstation
        FROM employee_work_assignment ewa
        JOIN profiles p ON ewa.user_id = p.user_id
        LEFT JOIN (
          SELECT 
            user_id,
            MIN(clock_in) AS clock_in,
            MAX(clock_out) AS clock_out
          FROM attendances
          WHERE (clock_in AT TIME ZONE 'Asia/Kuala_Lumpur')::date = (CURRENT_TIMESTAMP AT TIME ZONE 'Asia/Kuala_Lumpur')::date
          GROUP BY user_id
        ) today ON today.user_id = p.user_id
        LEFT JOIN (
          SELECT user_id, COUNT(*) as leave_count
          FROM leave_requests
          WHERE status = 'Approved'
          AND (CURRENT_TIMESTAMP AT TIME ZONE 'Asia/Kuala_Lumpur')::date BETWEEN (start_date AT TIME ZONE 'Asia/Kuala_Lumpur')::date AND (end_date AT TIME ZONE 'Asia/Kuala_Lumpur')::date
          GROUP BY user_id
        ) leave_today ON leave_today.user_id = p.user_id
        LEFT JOIN (
          SELECT user_id, COUNT(*) as outstation_count
          FROM outstation_assignments
          WHERE status != 'Cancelled'
          AND (CURRENT_TIMESTAMP AT TIME ZONE 'Asia/Kuala_Lumpur')::date BETWEEN (start_date AT TIME ZONE 'Asia/Kuala_Lumpur')::date AND (end_date AT TIME ZONE 'Asia/Kuala_Lumpur')::date
          GROUP BY user_id
        ) outstation_today ON outstation_today.user_id = p.user_id
        ${filterP}
        ORDER BY ewa.start_date DESC
      `, paramsTotal);

      const [companyLeaves] = await pool.query(
        `SELECT * FROM company_leave_calendar WHERE status = 'Active' AND (CURRENT_TIMESTAMP AT TIME ZONE 'Asia/Kuala_Lumpur')::date BETWEEN (start_date AT TIME ZONE 'Asia/Kuala_Lumpur')::date AND (end_date AT TIME ZONE 'Asia/Kuala_Lumpur')::date`
      );

      const branchZoneMap = await getBranchZoneMap();
      const now = new Date();
      const klOffset = 8 * 60;
      const queryDateObj = new Date(now.getTime() + (now.getTimezoneOffset() * 60000) + (klOffset * 60000));

      const assignments = rows.map((row) => {
        const activeBranch = row.temp_branch || row.primary_branch;
        const activeDept = row.assigned_department || row.department;
        const matchingLeave = companyLeaves.find(cl => {
          if (cl.applies_to === 'all') return true;
          if (cl.applies_to === 'branch' && cl.branch_id) {
            const branchesList = safeArraySplit(cl.branch_id);
            return branchesList.includes(activeBranch) || branchesList.includes(row.primary_branch);
          }
          if (cl.applies_to === 'department' && cl.department_id) {
            const depts = safeArraySplit(cl.department_id);
            const normEmpDept = safeLower(activeDept).replace(/\bdepartment\b/g, '').trim();
            return depts.some(d => {
              const normClDept = d.toLowerCase().replace(/\bdepartment\b/g, '').trim();
              return normEmpDept === normClDept || activeDept === d;
            });
          }
          return false;
        });

        row.company_leave_match = matchingLeave;
        const userZone = branchZoneMap.get(activeBranch) || 'ZONE_B';
        row.is_rest_day = checkIsWeekend(userZone, queryDateObj);
        const todayStatus = computeEmployeeTodayStatus(row);

        return {
          ...row,
          today_status: todayStatus
        };
      });

      res.json({ success: true, assignments });
    } catch(e) {
      res.status(500).json({ success: false, error: e.message });
    }
  });

app.get("/api/work-assignments/:user_id", async (req, res) => {
  try {
    const userIdParam = safeString(req.params.user_id);
    await pool.query(`
      UPDATE employee_work_assignment 
      SET status = 'Completed' 
      WHERE status = 'Active' 
      AND end_date <= CURRENT_TIMESTAMP
    `);
    const [rows] = await pool.query(`SELECT * FROM employee_work_assignment WHERE user_id = ? ORDER BY created_at DESC`, [userIdParam]);
    res.json({ success: true, assignments: rows });
  } catch(e) {
    res.status(500).json({ success: false, error: e.message });
  }
});

app.post("/api/work-assignments", async (req, res) => {
  try {
    const user_id = safeString(req.body?.user_id);
    const location = safeString(req.body?.location);
    const department = safeString(req.body?.department);
    const start_date = safeString(req.body?.start_date);
    const end_date = safeString(req.body?.end_date);
    const status = safeString(req.body?.status);

    if (start_date && end_date && end_date.slice(0, 10) < start_date.slice(0, 10)) {
      return res.status(400).json({ success: false, error: 'End Date must be equal to or later than Start Date' });
    }
    const purpose = safeString(req.body?.purpose);
    const remarks = safeString(req.body?.remarks);
    const assigned_by = safeString(req.body?.assigned_by);
    let returningClause = "";
    // Note: RETURNING is for Postgres, wait, this pool is custom or standard. Let's just do a normal insert
    const [result] = await pool.query(
      `INSERT INTO employee_work_assignment (user_id, location, department, start_date, end_date, status, purpose, remarks, assigned_by) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [user_id, location, department || null, start_date, end_date || null, status || 'Active', purpose || null, remarks || null, assigned_by || null]
    );
    const insertedId = result.insertId || (result.rows && result.rows.length ? result.rows[0].id : null);

    // Automatically notify employee of temporary branch assignment
    try {
      const sDate = start_date ? new Date(start_date).toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' }) : '';
      const eDate = end_date ? new Date(end_date).toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' }) : 'ongoing';
      await notificationService.createNotification({
        userId: user_id,
        title: 'New Branch Assignment',
        message: `You have been temporarily assigned to ${location} from ${sDate} to ${eDate}.${purpose ? ' Purpose: ' + purpose : ''}`,
        type: 'assignment',
        scope: 'personal',
        sendPush: true,
      });
    } catch (notifErr) {
      console.error('Failed to notify employee of work assignment:', notifErr);
    }

    res.json({ success: true, insertedId });
  } catch(e) {
    res.status(500).json({ success: false, error: e.message });
  }
});

app.put("/api/work-assignments/:id", async (req, res) => {
  const operatorName = safeString(req.body?.operatorName) || safeString(req.body?.assigned_by) || 'HR';
  try {
    const id = safeString(req.params.id);
    const location = safeString(req.body?.location);
    const department = safeString(req.body?.department);
    const start_date = safeString(req.body?.start_date);
    const end_date = safeString(req.body?.end_date);
    const status = safeString(req.body?.status);

    if (start_date && end_date && end_date.slice(0, 10) < start_date.slice(0, 10)) {
      return res.status(400).json({ success: false, error: 'End Date must be equal to or later than Start Date' });
    }
    const purpose = safeString(req.body?.purpose);
    const remarks = safeString(req.body?.remarks);
    const assigned_by = safeString(req.body?.assigned_by);
    
    // Get employee info before update for logging
    const [assignRows] = await pool.query("SELECT ewa.user_id, p.full_name FROM employee_work_assignment ewa JOIN profiles p ON p.user_id = ewa.user_id WHERE ewa.id = ?", [id]);
    
    await pool.query(
      `UPDATE employee_work_assignment SET location = ?, department = ?, start_date = ?, end_date = ?, status = ?, purpose = ?, remarks = ?, assigned_by = COALESCE(?, assigned_by) WHERE id = ?`,
      [location, department || null, start_date, end_date || null, status, purpose || null, remarks || null, assigned_by || null, id]
    );
    
    // Log activity
    if (assignRows.length > 0) {
      const empName = assignRows[0].full_name;
      await pool.query(
        `INSERT INTO activity_logs (user_id, actor, action, target, context, type) VALUES ($1, $2, $3, $4, $5, $6)`,
        [assignRows[0].user_id, operatorName, 'edited a temporary assignment for', empName, `Branch: ${location}`, 'system']
      );
    }

    res.json({ success: true });
  } catch(e) {
    res.status(500).json({ success: false, error: e.message });
  }
});

app.delete("/api/work-assignments/:id", async (req, res) => {
  const operatorName = safeString(req.query.operatorName) || 'HR';
  try {
    const id = safeString(req.params.id);
    const [assignRows] = await pool.query("SELECT ewa.user_id, p.full_name, ewa.location FROM employee_work_assignment ewa JOIN profiles p ON p.user_id = ewa.user_id WHERE ewa.id = ?", [id]);
    const empName = assignRows.length > 0 ? assignRows[0].full_name : id;
    const empLocation = assignRows.length > 0 ? assignRows[0].location : '';
    
    await pool.query(`DELETE FROM employee_work_assignment WHERE id = ?`, [id]);
    
    // Log activity
    if (assignRows.length > 0) {
      await pool.query(
        `INSERT INTO activity_logs (user_id, actor, action, target, context, type) VALUES ($1, $2, $3, $4, $5, $6)`,
        [assignRows[0].user_id, operatorName, 'deleted a temporary assignment for', empName, `Branch: ${empLocation}`, 'system']
      );
    }
    
    res.json({ success: true });
  } catch(e) {
    res.status(500).json({ success: false, error: e.message });
  }
});

app.get("/api/multi-location-users", async (req, res) => {
  try {
    const companyFilter = getCompanyUserSqlFilter(req, "p.user_id");
    const [rows] = await pool.query(`SELECT DISTINCT eal.user_id FROM employee_allowed_locations eal JOIN profiles p ON p.user_id = eal.user_id WHERE eal.allowed_branch != p.branch ${companyFilter}`);
    res.json({ success: true, users: rows.map(r => r.user_id) });
  } catch (err) {
    console.error("Multi location users error:", err);
    res.status(500).json({ success: false, error: err.message });
  }
});

app.get("/api/allowed-locations/:user_id", async (req, res) => {
  try {
    const userIdParam = safeString(req.params.user_id);
    const [rows] = await pool.query(`SELECT allowed_branch FROM employee_allowed_locations WHERE user_id = ?`, [userIdParam]);
    res.json({ success: true, allowedLocations: rows.map(r => r.allowed_branch) });
  } catch(e) {
    res.status(500).json({ success: false, error: e.message });
  }
});

app.post("/api/allowed-locations", async (req, res) => {
  try {
    const user_id = safeString(req.body?.user_id);
    const branches = Array.isArray(req.body?.branches) ? req.body.branches : [];
    await pool.query(`DELETE FROM employee_allowed_locations WHERE user_id = ?`, [user_id]);
    for (const branch of branches) {
      const safeBranch = safeString(branch);
      if (safeBranch) {
        await pool.query(`INSERT INTO employee_allowed_locations (user_id, allowed_branch) VALUES (?, ?)`, [user_id, safeBranch]);
      }
    }
    res.json({ success: true });
  } catch(e) {
    res.status(500).json({ success: false, error: e.message });
  }
});

// ROUTES
// ===============================
const PORT = process.env.PORT || 8080;


console.log("PORT FROM ENV:", process.env.PORT);

// Ensure employee_location_logs exists
pool.query(`
  CREATE TABLE IF NOT EXISTS employee_location_logs (
    id SERIAL PRIMARY KEY,
    employee_id VARCHAR(64),
    latitude DOUBLE PRECISION,
    longitude DOUBLE PRECISION,
    accuracy DOUBLE PRECISION,
    recorded_at TIMESTAMP
  );
`).catch(e => console.error('Table init error:', e));


// REPLACEMENT LEAVE STATS
app.get("/api/replacement-leave-stats", async (req, res) => {
  const user_id = safeString(req.query.user_id);
  if (!user_id) return res.status(400).json({ success: false, error: "user_id required" });
  try {
    const compFilter = getCompanyUserSqlFilter(req, "employee_id");
    const [rows] = await pool.query(`
      SELECT 
        SUM(CASE WHEN validation_status IN ('Passed', 'Validated') THEN 1 ELSE 0 END) as earned,
        SUM(CASE WHEN leave_request_id IS NOT NULL AND leave_request_id NOT IN (
          SELECT leave_id FROM leave_requests WHERE status IN ('Rejected', 'Cancelled')
        ) THEN 1 ELSE 0 END) as used,
        MAX(CASE WHEN validation_status IN ('Passed', 'Validated') THEN replacement_date ELSE NULL END) as latest_earned
      FROM replacement_leave_requests 
      WHERE employee_id = ? ${compFilter}
    `, [user_id]);
    
    const [adjRows] = await pool.query(`
      SELECT SUM(adjustment_days) as adj
      FROM leave_balance_adjustments
      WHERE employee_id = ? ${compFilter} AND UPPER(leave_type) IN ('REPLACEMENT LEAVE', 'CUTI GANTI')
    `, [user_id]);
    
    const adj = parseFloat(adjRows[0]?.adj) || 0;
    const earned_from_requests = parseInt(rows[0]?.earned) || 0;
    const earned = earned_from_requests + adj;
    
    const used = parseInt(rows[0]?.used) || 0;
    const available = earned - used;
    
    res.json({ success: true, stats: { earned, used, available, latestEarned: rows[0]?.latest_earned } });
  } catch (err) {
    console.error("Error fetching RL stats:", err);
    res.status(500).json({ success: false, error: err.message });
  }
});

// Global Multer, Body-Parser, and Express Error Handling Middleware
app.use((err, req, res, next) => {
  if (err instanceof multer.MulterError) {
    return res.status(400).json({
      success: false,
      error: err.message
    });
  }

  if (
    err &&
    (err.code === "INVALID_FILE_UPLOAD" ||
      err.code === "INVALID_FILE_NAME" ||
      err.code === "INVALID_FILE_EXTENSION" ||
      err.code === "INVALID_FILE_MIMETYPE" ||
      err.status === 400)
  ) {
    return res.status(400).json({
      success: false,
      error: err.message || "Invalid request"
    });
  }

  if (err && (err.type === "entity.too.large" || err.status === 413)) {
    return res.status(413).json({
      success: false,
      error: "Request payload too large"
    });
  }

  if (
    err &&
    (err.type === "entity.parse.failed" ||
      err.type === "encoding.unsupported" ||
      err.type === "request.aborted" ||
      err.code === "Z_DATA_ERROR" ||
      err.code === "Z_BUF_ERROR" ||
      err instanceof SyntaxError)
  ) {
    return res.status(400).json({
      success: false,
      error: "Malformed or invalid request body"
    });
  }

  console.error("Unhandled Express Error:", err);
  if (res.headersSent) {
    return next(err);
  }

  const statusCode =
    typeof err?.status === "number" && err.status >= 400 && err.status < 600
      ? err.status
      : 500;
  return res.status(statusCode).json({
    success: false,
    error: statusCode === 500 ? "Internal server error" : err.message || "Request failed"
  });
});

app.listen(PORT, "0.0.0.0", () => {
  console.log(`Server running on port ${PORT}`);
});

// =================================================================
// END OF FILE
// =================================================================























