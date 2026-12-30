import React, { act } from 'react';
import { createRoot, Root } from 'react-dom/client';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import {
  Tab1_SystemConfig,
  matchesCategoryFilter,
  getCategoryBadgeClass,
} from '@/modules/multi-company/modules/SettingsHub/tabs/Tab1_SystemConfig';
import { AuditLogItem } from '@/modules/multi-company/types/multiCompany.types';

(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;

const mockGetAuditLogs = vi.fn();

vi.mock('@/modules/multi-company/contexts/CompanyContext', () => ({
  useCompany: () => ({
    companies: [
      { id: 1, company_name: 'Rayhar Travels', company_type: 'main' },
      { id: 3, company_name: 'World Currency Sdn Bhd', company_type: 'subsidiary' },
    ],
    activeCompany: { id: 1, company_name: 'Rayhar Travels', company_type: 'main' },
  }),
}));

vi.mock('@/modules/multi-company/services/multiCompanyApi', () => ({
  multiCompanyApi: {
    getAuditLogs: (...args: any[]) => mockGetAuditLogs(...args),
  },
}));

describe('System Activity category matching and badge styling', () => {
  it('routes personnel categories accurately to the Personnel filter', () => {
    const personnelCategories = [
      'PERSONNEL_CREATE',
      'PERSONNEL_UPDATE',
      'PERSONNEL_DELETE',
      'PERSONNEL_STATUS_CHANGE',
      'PERSONNEL_ROLE_CHANGE',
      'PERSONNEL_HOD_TRANSFER',
      'PERSONNEL_ENTITLEMENT_ADJUST',
      'EMPLOYEE_TRANSFER',
      'WORKSPACE_ASSIGNMENT',
    ];

    for (const cat of personnelCategories) {
      expect(matchesCategoryFilter(cat, 'personnel')).toBe(true);
      expect(matchesCategoryFilter(cat, 'all')).toBe(true);
      expect(matchesCategoryFilter(cat, 'approvals')).toBe(false);
      expect(matchesCategoryFilter(cat, 'leave')).toBe(false);
    }
  });

  it('routes approval categories accurately to the Approvals filter without leaking into Leave & Workflows', () => {
    const approvalCategories = [
      'APPROVAL_LEAVE_APPROVED',
      'APPROVAL_LEAVE_REJECTED',
      'APPROVAL_LEAVE_STEP',
      'APPROVAL_HALF_DAY_VERIFY',
      'APPROVAL_ATTENDANCE_APPROVED',
      'APPROVAL_ATTENDANCE_REJECTED',
      'APPROVAL_ATTENDANCE_OVERRIDE',
      'APPROVAL_ATTENDANCE_ADJUST',
      'APPROVAL_REPLACEMENT_LEAVE',
      'APPROVAL_OUTSTATION_ASSIGN',
      'APPROVAL_OUTSTATION_UPDATE',
      'APPROVAL_OUTSTATION_CANCEL',
    ];

    for (const cat of approvalCategories) {
      expect(matchesCategoryFilter(cat, 'approvals')).toBe(true);
      expect(matchesCategoryFilter(cat, 'all')).toBe(true);
      expect(matchesCategoryFilter(cat, 'leave')).toBe(false);
      expect(matchesCategoryFilter(cat, 'personnel')).toBe(false);
    }
  });

  it('keeps leave settings and workflow updates under Leave & Workflows', () => {
    expect(matchesCategoryFilter('LEAVE_SETTINGS_UPDATE', 'leave')).toBe(true);
    expect(matchesCategoryFilter('LEAVE_WORKFLOW_UPDATE', 'leave')).toBe(true);
    expect(matchesCategoryFilter('ATTENDANCE_SETTINGS_UPDATE', 'leave')).toBe(true);
    expect(matchesCategoryFilter('LEAVE_WORKFLOW_UPDATE', 'approvals')).toBe(false);
  });

  it('applies distinct badge colors for approved, rejected/cancelled, and personnel logs', () => {
    expect(getCategoryBadgeClass('APPROVAL_LEAVE_APPROVED')).toContain('emerald');
    expect(getCategoryBadgeClass('APPROVAL_LEAVE_REJECTED')).toContain('rose');
    expect(getCategoryBadgeClass('APPROVAL_OUTSTATION_CANCEL')).toContain('rose');
    expect(getCategoryBadgeClass('PERSONNEL_CREATE')).toContain('sky');
    expect(getCategoryBadgeClass('PERSONNEL_DELETE')).toContain('rose');
    expect(getCategoryBadgeClass('EMPLOYEE_TRANSFER')).toContain('sky');
  });
});

describe('Tab1_SystemConfig UI filtering and empty state', () => {
  const sampleLogs: AuditLogItem[] = [
    {
      id: 1,
      operator_id: 'HR01',
      operator_name: 'Nurul Athirah',
      operator_role: 'hr_admin',
      company_id: 3,
      company_name: 'World Currency Sdn Bhd',
      action_category: 'PERSONNEL_CREATE',
      action_description: 'Created new staff Ahmad Ali (E120) — Role: Employee, Branch: HQ',
      old_values: null,
      new_values: { user_id: 'E120', full_name: 'Ahmad Ali' },
      ip_address: '127.0.0.1',
      created_at: '2026-12-30T08:00:00.000Z',
    },
    {
      id: 2,
      operator_id: 'HOD01',
      operator_name: 'Siti Aminah',
      operator_role: 'head_of_department',
      company_id: 3,
      company_name: 'World Currency Sdn Bhd',
      action_category: 'APPROVAL_LEAVE_APPROVED',
      action_description: 'Approved Annual Leave (2d) for Ahmad Ali (E120) — Status: Approved',
      old_values: { status: 'Pending HOD' },
      new_values: { status: 'Approved' },
      ip_address: '127.0.0.1',
      created_at: '2026-12-30T09:00:00.000Z',
    },
    {
      id: 3,
      operator_id: 'HR01',
      operator_name: 'Nurul Athirah',
      operator_role: 'hr_admin',
      company_id: 3,
      company_name: 'World Currency Sdn Bhd',
      action_category: 'ROLE_CREATE',
      action_description: 'Created role Branch Leader for company 3',
      old_values: null,
      new_values: { role_name: 'Branch Leader' },
      ip_address: '127.0.0.1',
      created_at: '2026-12-30T07:00:00.000Z',
    },
  ];

  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    mockGetAuditLogs.mockReset();
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(async () => {
    await act(async () => {
      root.unmount();
    });
    container.remove();
  });

  it('renders Personnel and Approvals filter pills and filters records accurately', async () => {
    mockGetAuditLogs.mockResolvedValue(sampleLogs);

    await act(async () => {
      root.render(<Tab1_SystemConfig />);
    });
    await act(async () => {
      await Promise.resolve();
    });

    expect(mockGetAuditLogs).toHaveBeenCalledWith('all', 500, undefined);
    expect(container.textContent).toContain('Created new staff Ahmad Ali');
    expect(container.textContent).toContain('Approved Annual Leave');

    const buttons = Array.from(container.querySelectorAll('button'));
    expect(buttons.some((b) => /Staff & Transfers/i.test(b.textContent || ''))).toBe(false);
    expect(buttons.some((b) => /IAM Roles/i.test(b.textContent || ''))).toBe(false);
    expect(buttons.some((b) => /^Roles$/i.test((b.textContent || '').trim()))).toBe(true);

    const personnelBtn = buttons.find((b) => /^Personnel$/i.test((b.textContent || '').trim()));
    const approvalsBtn = buttons.find((b) => /^Approvals$/i.test((b.textContent || '').trim()));
    expect(personnelBtn).toBeTruthy();
    expect(approvalsBtn).toBeTruthy();

    await act(async () => {
      personnelBtn!.click();
    });
    expect(container.textContent).toContain('Created new staff Ahmad Ali');
    expect(container.textContent).not.toContain('Approved Annual Leave');
    expect(container.textContent).not.toContain('Created role Branch Leader');

    await act(async () => {
      approvalsBtn!.click();
    });
    expect(container.textContent).toContain('Approved Annual Leave');
    expect(container.textContent).not.toContain('Created new staff Ahmad Ali');
  });

  it('shows a clean empty state with no hardcoded demo logs when API returns empty array', async () => {
    mockGetAuditLogs.mockResolvedValue([]);

    await act(async () => {
      root.render(<Tab1_SystemConfig />);
    });
    await act(async () => {
      await Promise.resolve();
    });

    expect(container.textContent).toContain('No matching activity records found for this scope.');
    expect(container.textContent).not.toContain('RayRent');
  });

  it('filters by selected month and full year via the custom MonthPicker and resets with All Months', async () => {
    mockGetAuditLogs.mockResolvedValue(sampleLogs);
    const currentYear = new Date().getFullYear();

    await act(async () => {
      root.render(<Tab1_SystemConfig />);
    });
    await act(async () => {
      await Promise.resolve();
    });

    // Trigger button should show "All Months" by default
    const pickerTrigger = Array.from(container.querySelectorAll('button')).find((b) =>
      /^All Months$/i.test((b.textContent || '').trim())
    );
    expect(pickerTrigger).toBeTruthy();

    // Open MonthPicker popover
    await act(async () => {
      pickerTrigger!.click();
    });

    // Select "Dec" from popover (rendered in portal under document.body)
    const decBtn = Array.from(document.body.querySelectorAll('button')).find((b) =>
      /^Dec$/i.test((b.textContent || '').trim())
    );
    expect(decBtn).toBeTruthy();
    await act(async () => {
      decBtn!.click();
    });
    await act(async () => {
      await Promise.resolve();
    });

    expect(mockGetAuditLogs).toHaveBeenLastCalledWith('all', 500, `${currentYear}-12`);

    // Select "This Year" from popover
    const thisYearBtn = Array.from(document.body.querySelectorAll('button')).find((b) =>
      /^This Year$/i.test((b.textContent || '').trim())
    );
    expect(thisYearBtn).toBeTruthy();
    await act(async () => {
      thisYearBtn!.click();
    });
    await act(async () => {
      await Promise.resolve();
    });

    expect(mockGetAuditLogs).toHaveBeenLastCalledWith('all', 500, `${currentYear}-all`);

    // Click All Months reset button beside MonthPicker
    const allMonthsBtn = Array.from(container.querySelectorAll('button')).find((b) =>
      /^All Months$/i.test((b.textContent || '').trim())
    );
    expect(allMonthsBtn).toBeTruthy();
    await act(async () => {
      allMonthsBtn!.click();
    });
    await act(async () => {
      await Promise.resolve();
    });

    expect(mockGetAuditLogs).toHaveBeenLastCalledWith('all', 500, undefined);
  });
});
