import { escapeHtml, writePrintDocument } from "@/utils/security";

export interface OutstationPrintStaff {
  full_name: string;
  department?: string | null;
  branch?: string | null;
  user_id?: string | null;
  status?: string | null;
}

export interface OutstationPrintData {
  companyName?: string | null;
  eventName: string;
  destination: string;
  status: string;
  startDate: string;
  endDate: string;
  totalDays: number;
  purpose?: string | null;
  clientCompany?: string | null;
  assignedByName?: string | null;
  printedAt?: string;
  staff: OutstationPrintStaff[];
  includeSignOff?: boolean;
}

function formatPrintDate(dateStr?: string | null): string {
  if (!dateStr) return "—";
  const parsed = new Date(dateStr);
  if (Number.isNaN(parsed.getTime())) return String(dateStr).trim() || "—";
  return parsed
    .toLocaleDateString("en-MY", {
      day: "2-digit",
      month: "short",
      year: "numeric",
    })
    .toUpperCase();
}

export function resolveOutstationCompanyTitle(companyName?: string | null): string {
  const cleaned = String(companyName || "").trim();
  return (cleaned || "RAYHAR TRAVELS").toUpperCase();
}

export function buildOutstationAssignmentPrintHtml(data: OutstationPrintData): string {
  const companyTitle = resolveOutstationCompanyTitle(data.companyName);
  const eventName = String(data.eventName || "Outstation Trip").trim();
  const destination = String(data.destination || "—").trim();
  const status = String(data.status || "Active").trim();
  const startDateFormatted = formatPrintDate(data.startDate);
  const endDateFormatted = formatPrintDate(data.endDate);
  const totalDays = Math.max(0, Number(data.totalDays || 0));
  const totalDaysLabel = `${totalDays} ${totalDays === 1 ? "Day" : "Days"}`;
  const purpose = String(data.purpose || "").trim() || "—";
  const clientCompany = String(data.clientCompany || "").trim();
  const assignedBy = String(data.assignedByName || "").trim() || "Authorised Officer";
  const printedAt = data.printedAt || formatPrintDate(new Date().toISOString());
  const includeSignOff = data.includeSignOff !== false;

  const staffList = Array.isArray(data.staff) ? data.staff : [];
  const activeCount = staffList.filter(
    (s) => String(s.status || "").trim().toLowerCase() !== "cancelled"
  ).length;

  const staffRowsHtml =
    staffList.length > 0
      ? staffList
          .map((s, idx) => {
            const dept = String(s.department || "").trim() || "—";
            const branch = String(s.branch || "").trim() || "—";
            const rowStatus = String(s.status || status || "Active").trim();
            return `
              <tr>
                <td class="col-no">${idx + 1}</td>
                <td class="col-name">${escapeHtml(s.full_name || "—")}</td>
                <td class="col-dept">${escapeHtml(dept)}</td>
                <td class="col-branch">${escapeHtml(branch)}</td>
                <td class="col-status">${escapeHtml(rowStatus)}</td>
              </tr>
            `;
          })
          .join("")
      : `
          <tr>
            <td colspan="5" style="text-align:center;">No staff assigned</td>
          </tr>
        `;

  const clientRowHtml = clientCompany
    ? `
        <div class="kv-row kv-span-2">
          <span>Client / Company</span>
          <span>:</span>
          <span>${escapeHtml(clientCompany)}</span>
        </div>
      `
    : "";

  const signOffHtml = includeSignOff
    ? `
        <div class="signoff-grid">
          <div>
            <div class="signoff-label">Prepared / Assigned By,</div>
            <div class="signoff-line"></div>
            <div class="signoff-name">${escapeHtml(assignedBy)}</div>
            <div class="signoff-date">Date: ___________________</div>
          </div>
          <div>
            <div class="signoff-label">Verified / Approved By,</div>
            <div class="signoff-line"></div>
            <div class="signoff-name">Human Resources / Management</div>
            <div class="signoff-date">Date: ___________________</div>
          </div>
        </div>
      `
    : "";

  return `
    <html lang="en">
      <head>
        <meta charset="UTF-8" />
        <title>Outstation Assignment - ${escapeHtml(eventName)}</title>
        <style>
          @page {
            size: A4 portrait;
            margin: 0;
          }
          * {
            box-sizing: border-box;
          }
          html, body {
            margin: 0;
            padding: 0;
            background: #ffffff;
            color: #000000;
            font-family: Arial, Helvetica, "Liberation Sans", sans-serif;
            font-size: 10pt;
            font-weight: 400;
            line-height: 1.45;
            -webkit-print-color-adjust: exact;
            print-color-adjust: exact;
          }
          .outstation-slip {
            width: 210mm;
            max-width: 210mm;
            margin: 0 auto;
            padding: 10mm 14mm 8mm 14mm;
            background: #ffffff;
            color: #000000;
            page-break-inside: avoid;
            break-inside: avoid;
          }
          .doc-header {
            text-align: center;
            border-bottom: 2px solid #000000;
            padding-bottom: 3mm;
          }
          .doc-company {
            font-size: 16pt;
            font-weight: 700;
            letter-spacing: 0.05em;
            color: #000000;
            text-transform: uppercase;
            line-height: 1.2;
          }
          .doc-subtitle {
            font-size: 11pt;
            font-weight: 700;
            letter-spacing: 0.1em;
            color: #000000;
            text-transform: uppercase;
            margin-top: 1.2mm;
          }
          .section-trip {
            margin-top: 4.5mm;
          }
          .section-heading {
            font-size: 10.5pt;
            font-weight: 700;
            letter-spacing: 0.04em;
            color: #000000;
            text-transform: uppercase;
            margin-bottom: 2.2mm;
          }
          .kv-grid {
            display: grid;
            grid-template-columns: 1.25fr 0.75fr;
            column-gap: 8mm;
            row-gap: 1.8mm;
            font-size: 10pt;
            font-weight: 400;
            color: #000000;
          }
          .kv-row {
            display: grid;
            grid-template-columns: 31mm 3.5mm 1fr;
            align-items: start;
          }
          .kv-row-right {
            display: grid;
            grid-template-columns: 24mm 3.5mm 1fr;
            align-items: start;
          }
          .kv-span-2 {
            grid-column: span 2;
          }
          .section-duration {
            margin-top: 4mm;
          }
          .duration-table {
            width: 100%;
            border-collapse: collapse;
            border-top: 1px solid #000000;
            border-bottom: 1px solid #000000;
          }
          .duration-table td {
            width: 33.33%;
            padding: 2.4mm 3mm;
            text-align: center;
            border-right: 1px solid #d4d4d8;
          }
          .duration-table td:last-child {
            border-right: none;
          }
          .duration-label {
            font-size: 9.5pt;
            font-weight: 700;
            color: #000000;
            text-transform: uppercase;
            letter-spacing: 0.04em;
            margin-bottom: 1mm;
          }
          .duration-value {
            font-size: 10pt;
            font-weight: 400;
            color: #000000;
          }
          .section-staff {
            margin-top: 7.5mm;
          }
          .staff-table {
            width: 100%;
            border-collapse: collapse;
          }
          .staff-table th {
            padding: 2mm 2.5mm;
            border-top: 1.5px solid #000000;
            border-bottom: 1px solid #000000;
            font-size: 9.5pt;
            font-weight: 700;
            color: #000000;
            text-transform: uppercase;
            letter-spacing: 0.04em;
          }
          .staff-table td {
            padding: 2mm 2.5mm;
            border-bottom: 1px solid #d4d4d8;
            font-size: 10pt;
            font-weight: 400;
            color: #000000;
            vertical-align: top;
          }
          .col-no {
            text-align: center;
            width: 11mm;
          }
          .col-name {
            text-align: left;
          }
          .col-dept {
            text-align: left;
          }
          .col-branch {
            text-align: center;
            width: 22mm;
          }
          .col-status {
            text-align: right;
            width: 24mm;
          }
          .signoff-grid {
            display: grid;
            grid-template-columns: 1fr 1fr;
            gap: 16mm;
            margin-top: 6.5mm;
            font-size: 10pt;
            font-weight: 400;
            color: #000000;
            page-break-inside: avoid;
            break-inside: avoid;
          }
          .signoff-label {
            margin-bottom: 8mm;
          }
          .signoff-line {
            border-bottom: 1px solid #000000;
            margin-bottom: 1.5mm;
          }
          .signoff-date {
            margin-top: 1mm;
          }
          .doc-footer {
            margin-top: 5.5mm;
            padding-top: 2.2mm;
            border-top: 1px solid #a1a1aa;
            text-align: center;
            font-size: 8.5pt;
            font-weight: 400;
            font-style: italic;
            color: #000000;
          }
          @media print {
            @page {
              size: A4 portrait;
              margin: 0;
            }
            .outstation-slip {
              width: 210mm;
              margin: 0;
            }
          }
        </style>
      </head>
      <body>
        <div class="outstation-slip">
          <div class="doc-header">
            <div class="doc-company">${escapeHtml(companyTitle)}</div>
            <div class="doc-subtitle">OUTSTATION ASSIGNMENT DETAIL</div>
          </div>

          <div class="section-trip">
            <div class="section-heading">TRIP INFORMATION</div>
            <div class="kv-grid">
              <div class="kv-row">
                <span>Event Name</span>
                <span>:</span>
                <span>${escapeHtml(eventName)}</span>
              </div>
              <div class="kv-row-right">
                <span>Status</span>
                <span>:</span>
                <span>${escapeHtml(status)}</span>
              </div>
              <div class="kv-row">
                <span>Destination</span>
                <span>:</span>
                <span>${escapeHtml(destination)}</span>
              </div>
              <div class="kv-row-right">
                <span>Printed Date</span>
                <span>:</span>
                <span>${escapeHtml(printedAt)}</span>
              </div>
              <div class="kv-row kv-span-2">
                <span>Purpose</span>
                <span>:</span>
                <span>${escapeHtml(purpose)}</span>
              </div>
              ${clientRowHtml}
            </div>
          </div>

          <div class="section-duration">
            <table class="duration-table">
              <tr>
                <td>
                  <div class="duration-label">Start Date</div>
                  <div class="duration-value">${escapeHtml(startDateFormatted)}</div>
                </td>
                <td>
                  <div class="duration-label">End Date</div>
                  <div class="duration-value">${escapeHtml(endDateFormatted)}</div>
                </td>
                <td>
                  <div class="duration-label">Total Days</div>
                  <div class="duration-value">${escapeHtml(totalDaysLabel)}</div>
                </td>
              </tr>
            </table>
          </div>

          <div class="section-staff">
            <div class="section-heading">EMPLOYEES ASSIGNED (${activeCount} STAFF)</div>
            <table class="staff-table">
              <thead>
                <tr>
                  <th class="col-no">No.</th>
                  <th class="col-name">Full Name</th>
                  <th class="col-dept">Department</th>
                  <th class="col-branch">Branch</th>
                  <th class="col-status">Status</th>
                </tr>
              </thead>
              <tbody>
                ${staffRowsHtml}
              </tbody>
            </table>
          </div>

          ${signOffHtml}

          <div class="doc-footer">
            Generated from Rayhar Employee Portal &middot; Official Outstation Assignment Record
          </div>
        </div>
      </body>
    </html>
  `;
}

export function printOutstationAssignmentDetail(data: OutstationPrintData): void {
  const printWindow = window.open("", "_blank");
  if (!printWindow) return;
  const html = buildOutstationAssignmentPrintHtml(data);
  writePrintDocument(printWindow, html, {
    autoPrint: true,
    closeAfterPrint: true,
    delay: 250,
  });
}
