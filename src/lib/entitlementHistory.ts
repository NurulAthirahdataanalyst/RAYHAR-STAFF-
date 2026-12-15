// ─── Types ────────────────────────────────────────────────────────────────────
export type ActionType =
  | 'Initial Allocation'
  | 'Carry Forward'
  | 'Manual Adjustment'
  | 'Additional Allocation'
  | 'Deduction'
  | 'Rollback'
  | 'Special Leave'
  | 'Maternity Leave'
  | 'OT Conversion'
  | 'Policy Update';

export interface EntitlementHistoryLog {
  history_id: string;
  reference_id: string;
  date: string;
  time: string;
  timestamp: string;
  created_at: string;
  employee_id: string;
  employee_name: string;
  branch: string;
  department: string;
  leave_type: string;
  action: string;
  action_type: ActionType;
  previous_balance: number;
  adjustment: number;
  new_balance: number;
  reason: string;
  remarks?: string;
  performed_by: string;
  performed_role: string;
  source_module: string;
}

export const ENTITLEMENT_HISTORY_KEY = 'leave_entitlement_history_v2';

let _seq = Math.floor(Math.random() * 900);
function nextSeq(): string {
  _seq = (_seq + 1) % 999999;
  return String(_seq).padStart(6, '0');
}

export function buildHistoryLog(params: {
  employee_id: string;
  employee_name: string;
  branch?: string;
  department?: string;
  leave_type: string;
  action: string;
  action_type: ActionType;
  previous_balance: number;
  adjustment: number;
  new_balance: number;
  reason: string;
  remarks?: string;
  performed_by: string;
  performed_role?: string;
  source_module: string;
}): EntitlementHistoryLog {
  const now = new Date();
  const dateStr = now.toISOString().split('T')[0].replace(/-/g, '');
  const seq = nextSeq();
  const randRef = String(Math.floor(Math.random() * 9000) + 1000);
  return {
    history_id: `LEH-${dateStr}-${seq}`,
    reference_id: `REF-${dateStr}-${randRef}`,
    date: now.toISOString().split('T')[0],
    time: now.toLocaleTimeString('en-MY', { hour: '2-digit', minute: '2-digit', hour12: true }),
    timestamp: now.toISOString(),
    created_at: now.toISOString(),
    branch: params.branch || 'HQ',
    department: params.department || '',
    performed_role: params.performed_role || 'HR Admin',
    remarks: params.remarks || '',
    ...params,
  };
}

export function appendHistoryLog(log: EntitlementHistoryLog): void {
  try {
    const saved = localStorage.getItem(ENTITLEMENT_HISTORY_KEY);
    const current: EntitlementHistoryLog[] = saved ? JSON.parse(saved) : [];
    localStorage.setItem(ENTITLEMENT_HISTORY_KEY, JSON.stringify([log, ...current]));
    window.dispatchEvent(new CustomEvent('entitlementHistoryUpdated'));
    // backward compat
    const legacyLog = {
      date: log.date, action: log.action, reference: log.reference_id,
      before: log.previous_balance, after: log.new_balance,
      performedBy: log.performed_by, leave: log.leave_type,
      employee: log.employee_name, type: log.action_type,
    };
    const oldSaved = localStorage.getItem('leave_balance_history_logs');
    const oldLogs = oldSaved ? JSON.parse(oldSaved) : [];
    localStorage.setItem('leave_balance_history_logs', JSON.stringify([legacyLog, ...oldLogs]));
  } catch (e) {
    console.error('entitlementHistory: append failed', e);
  }
}

const RESET_FLAG = 'leh_reset_v3';

export function clearAllEntitlementHistory(): void {
  try {
    localStorage.removeItem(ENTITLEMENT_HISTORY_KEY);
    localStorage.removeItem('leave_balance_history_logs');
    localStorage.setItem(RESET_FLAG, 'true');
    window.dispatchEvent(new CustomEvent('entitlementHistoryUpdated'));
  } catch (e) {
    console.error('entitlementHistory: clear failed', e);
  }
}

export function getHistoryLogs(): EntitlementHistoryLog[] {
  try {
    // One-time automatic purge of all legacy/historical test records from prior testing
    if (!localStorage.getItem(RESET_FLAG)) {
      localStorage.removeItem(ENTITLEMENT_HISTORY_KEY);
      localStorage.removeItem('leave_balance_history_logs');
      localStorage.setItem(RESET_FLAG, 'true');
      return [];
    }

    const saved = localStorage.getItem(ENTITLEMENT_HISTORY_KEY);
    if (!saved) return [];
    return JSON.parse(saved) as EntitlementHistoryLog[];
  } catch {
    return [];
  }
}

export function logLeaveAllocationChanges(params: {
  employee_id: string;
  employee_name: string;
  branch?: string;
  department?: string;
  performed_by: string;
  performed_role?: string;
  source_module: string;
  mode: 'edit' | 'initial';
  changes: Array<{
    leave_type: string;
    previous_balance: number;
    new_balance: number;
  }>;
}): void {
  const isInitial = params.mode === 'initial';
  let logged = false;

  for (const item of params.changes) {
    const prev = Number(Number(item.previous_balance || 0).toFixed(2));
    const next = Number(Number(item.new_balance || 0).toFixed(2));
    const delta = Number((next - prev).toFixed(2));

    if (isInitial ? next <= 0 : delta === 0) continue;

    appendHistoryLog(
      buildHistoryLog({
        employee_id: params.employee_id,
        employee_name: params.employee_name,
        branch: params.branch || 'HQ',
        department: params.department || '',
        leave_type: item.leave_type,
        action: isInitial
          ? `Initial Leave Allocation (${item.leave_type})`
          : `Leave Allocation Update (${item.leave_type})`,
        action_type: isInitial ? 'Initial Allocation' : 'Manual Adjustment',
        previous_balance: prev,
        adjustment: delta,
        new_balance: next,
        reason: isInitial
          ? `Initial leave allocation set during staff onboarding (${params.source_module})`
          : `Manual leave allocation updated in ${params.source_module}`,
        performed_by: params.performed_by,
        performed_role: params.performed_role || 'HR Admin',
        source_module: params.source_module,
      })
    );
    logged = true;
  }

  if (logged) {
    try {
      new BroadcastChannel('rayhar_leave_refresh').postMessage('refresh');
    } catch {
      // Ignore if BroadcastChannel is not supported
    }
  }
}
