const KL_OFFSET_MS = 8 * 60 * 60 * 1000;

/**
 * Extract the calendar year from a DB DATE, ISO timestamp, or Date instance.
 */
function getRecordYear(value) {
  if (value === null || value === undefined || value === '') return null;
  if (value instanceof Date) {
    return Number.isNaN(value.getTime()) ? null : value.getFullYear();
  }
  const str = String(value).trim();
  if (!str.includes('T')) {
    const isoPrefixMatch = str.match(/^(\d{4})-\d{2}-\d{2}/);
    if (isoPrefixMatch) {
      return parseInt(isoPrefixMatch[1], 10);
    }
  }
  const parsed = new Date(str);
  if (Number.isNaN(parsed.getTime())) return null;
  const klDate = new Date(parsed.getTime() + KL_OFFSET_MS);
  return klDate.getUTCFullYear();
}

/**
 * Resolve requested month/year parameters in Asia/Kuala_Lumpur (UTC+8) time,
 * ensuring `month=all` stays scoped to `yearNum` and future periods are flagged.
 */
function resolveAnalyticsPeriod(monthParam, yearParam, now = new Date()) {
  const klNow = new Date(now.getTime() + KL_OFFSET_MS);
  const klCurrentYear = klNow.getUTCFullYear();
  const klCurrentMonthIdx = klNow.getUTCMonth();

  const rawYear = String(yearParam || '').trim();
  const parsedYear = rawYear && rawYear.toLowerCase() !== 'all' ? parseInt(rawYear, 10) : NaN;
  const yearNum = Number.isFinite(parsedYear) ? parsedYear : klCurrentYear;

  const rawMonth = String(monthParam || '').trim();
  let monthYearNum = yearNum;
  let monthIdx = klCurrentMonthIdx;

  if (rawMonth && rawMonth.toLowerCase() !== 'all') {
    const ymMatch = rawMonth.match(/^(\d{4})-(\d{1,2})$/);
    if (ymMatch) {
      monthYearNum = parseInt(ymMatch[1], 10);
      monthIdx = Math.min(11, Math.max(0, parseInt(ymMatch[2], 10) - 1));
    } else if (/^\d{1,2}$/.test(rawMonth)) {
      monthYearNum = yearNum;
      monthIdx = Math.min(11, Math.max(0, parseInt(rawMonth, 10) - 1));
    }
  }

  const targetMonthPrefix = `${monthYearNum}-${String(monthIdx + 1).padStart(2, '0')}`;
  const monthDate = new Date(`${targetMonthPrefix}-01T00:00:00Z`);

  const isFutureMonth =
    monthYearNum > klCurrentYear ||
    (monthYearNum === klCurrentYear && monthIdx > klCurrentMonthIdx);
  const isCurrentMonth =
    monthYearNum === klCurrentYear && monthIdx === klCurrentMonthIdx;
  const isFutureYear = yearNum > klCurrentYear;
  const isCurrentYear = yearNum === klCurrentYear;

  const yearsToFetch = Array.from(new Set([monthYearNum, yearNum]));

  return {
    yearNum,
    monthYearNum,
    monthIdx,
    targetMonthPrefix,
    monthDate,
    isFutureMonth,
    isCurrentMonth,
    isFutureYear,
    isCurrentYear,
    yearsToFetch,
  };
}

/**
 * Aggregate leave totals and application counts strictly for `yearNum`.
 */
function summarizeLeavesForYear(allLeaves, yearNum) {
  const yearLeaves = (Array.isArray(allLeaves) ? allLeaves : []).filter(
    (l) => getRecordYear(l?.start_date) === yearNum
  );
  const yearApprovedLeaves = yearLeaves.filter((l) => l.status === 'Approved');

  let annualTaken = 0;
  let sickTaken = 0;
  let unpaidTaken = 0;
  let emergencyTaken = 0;
  let replacementTaken = 0;

  for (const l of yearApprovedLeaves) {
    const days = parseFloat(l.days || 0);
    const lt = String(l.leave_type || '').toLowerCase();
    if (lt.includes('annual') || lt.includes('tahunan') || lt.includes('emergency') || lt.includes('kecemasan')) {
      annualTaken += days;
    } else if (lt.includes('medical') || lt.includes('sick') || lt.includes('mc')) {
      sickTaken += days;
    } else if (lt.includes('replacement') || lt.includes('cuti ganti') || lt.includes('ganti')) {
      replacementTaken += days;
    } else {
      unpaidTaken += days;
    }
    if (lt.includes('emergency') || lt.includes('kecemasan')) {
      emergencyTaken += days;
    }
  }

  let pendingLeaves = 0;
  let rejectedLeaves = 0;
  for (const l of yearLeaves) {
    if (l.status && String(l.status).startsWith('Pending')) pendingLeaves++;
    if (l.status === 'Rejected') rejectedLeaves++;
  }

  return {
    yearLeaves,
    yearApprovedLeaves,
    annualTaken,
    sickTaken,
    unpaidTaken,
    emergencyTaken,
    replacementTaken,
    pendingLeaves,
    rejectedLeaves,
    approvedApplications: yearApprovedLeaves.length,
  };
}

module.exports = {
  getRecordYear,
  resolveAnalyticsPeriod,
  summarizeLeavesForYear,
};
