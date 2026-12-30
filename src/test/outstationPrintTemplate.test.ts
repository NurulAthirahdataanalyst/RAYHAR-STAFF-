import { describe, it, expect } from "vitest";
import {
  buildOutstationAssignmentPrintHtml,
  resolveOutstationCompanyTitle,
} from "@/utils/outstationPrintTemplate";

describe("outstationPrintTemplate", () => {
  it("resolves active company title in uppercase with RAYHAR TRAVELS fallback", () => {
    expect(resolveOutstationCompanyTitle("Rayhar Travels")).toBe("RAYHAR TRAVELS");
    expect(resolveOutstationCompanyTitle("World Currency Sdn Bhd")).toBe("WORLD CURRENCY SDN BHD");
    expect(resolveOutstationCompanyTitle("")).toBe("RAYHAR TRAVELS");
    expect(resolveOutstationCompanyTitle(null)).toBe("RAYHAR TRAVELS");
  });

  it("renders Half-A4 monochrome layout using Leave Form font family, Purpose, and staff gap", () => {
    const html = buildOutstationAssignmentPrintHtml({
      companyName: "World Currency Sdn Bhd",
      eventName: "Trip to MEKAH",
      destination: "MEKAH",
      status: "Active",
      startDate: "2026-12-03",
      endDate: "2027-01-05",
      totalDays: 34,
      purpose: "Umrah operations & group coordination",
      assignedByName: "HR Admin",
      printedAt: "30 DEC 2026",
      staff: [
        {
          full_name: "ACHMED AMZAR BIN MOHD SHAIRUDIN",
          department: "Rayhar Group",
          branch: "HQ",
          status: "Active",
        },
      ],
    });

    expect(html).toContain("WORLD CURRENCY SDN BHD");
    expect(html).toContain("OUTSTATION ASSIGNMENT DETAIL");
    expect(html).toContain('font-family: Arial, Helvetica, "Liberation Sans", sans-serif');
    expect(html).toContain("size: A4 portrait");
    expect(html).toContain("margin-top: 7.5mm");
    expect(html).toContain("Umrah operations &amp; group coordination");
    expect(html).toContain("34 Days");
    expect(html).toContain("EMPLOYEES ASSIGNED (1 STAFF)");
    expect(html).toContain("ACHMED AMZAR BIN MOHD SHAIRUDIN");
    expect(html).not.toContain("Half A4 Limit");
  });

  it("safely escapes HTML special characters in user-supplied fields", () => {
    const html = buildOutstationAssignmentPrintHtml({
      companyName: "Rayhar Travels",
      eventName: '<script>alert("xss")</script>',
      destination: "<b>KL</b>",
      status: "Upcoming",
      startDate: "2027-01-12",
      endDate: "2027-01-15",
      totalDays: 4,
      purpose: "<img src=x onerror=alert(1)>",
      staff: [
        {
          full_name: "Alice <Admin>",
          department: "Ops & Tech",
          branch: "HQ",
          status: "Upcoming",
        },
      ],
    });

    expect(html).not.toContain("<script>");
    expect(html).not.toContain("<img src=x");
    expect(html).toContain("&lt;script&gt;alert(&quot;xss&quot;)&lt;/script&gt;");
    expect(html).toContain("Alice &lt;Admin&gt;");
    expect(html).toContain("Ops &amp; Tech");
  });
});
