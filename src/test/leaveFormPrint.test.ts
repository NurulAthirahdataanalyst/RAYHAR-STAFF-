import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import {
  collectInMemoryStyles,
  printLeaveIframeWithInlinedStyles,
} from "@/hooks/useLeaveFormPrint";
import { formatBranchName } from "@/utils/branchUtils";

describe("useLeaveFormPrint inlined CSS and DOM exclusion", () => {
  let addedStyleEl: HTMLStyleElement | null = null;
  let iframeEl: HTMLIFrameElement | null = null;
  const originalTitle = document.title;

  beforeEach(() => {
    document.title = "Rayhar Group Employee Portal";
    addedStyleEl = document.createElement("style");
    addedStyleEl.textContent = `
      .leave-print-sheet { border: 1px solid #e5e7eb; padding: 32px 40px; }
      @media print { @page { size: A4; margin: 10mm !important; } .print\\:hidden { display: none !important; } }
    `;
    document.head.appendChild(addedStyleEl);
  });

  afterEach(() => {
    document.title = originalTitle;
    if (addedStyleEl && addedStyleEl.parentNode) {
      addedStyleEl.parentNode.removeChild(addedStyleEl);
    }
    if (iframeEl && iframeEl.parentNode) {
      iframeEl.parentNode.removeChild(iframeEl);
    }
    addedStyleEl = null;
    iframeEl = null;
    vi.restoreAllMocks();
  });

  it("collects in-memory CSS rules from document.styleSheets without throwing", () => {
    const css = collectInMemoryStyles(document);
    expect(css).toContain(".leave-print-sheet");
    expect(css).toContain("@media print");
  });

  it("inlines styles, removes print:hidden/excluded discussion nodes, and sets PDF title during print", async () => {
    iframeEl = document.createElement("iframe");
    document.body.appendChild(iframeEl);

    const iframeDoc = iframeEl.contentDocument!;
    const iframeWin = iframeEl.contentWindow!;
    iframeDoc.open();
    iframeDoc.write(`<!DOCTYPE html><html><head><title>Blank</title></head><body>
      <div id="leave-form-print">
        <div class="leave-print-sheet">
          <h2>RAYHAR GROUP</h2>
          <div id="leave-discussion-section" class="print:hidden"><svg class="bot"></svg>Leave Discussion</div>
          <div data-print-exclude="true"><button>Print Form</button></div>
        </div>
      </div>
    </body></html>`);
    iframeDoc.close();

    let titleDuringPrint = "";
    let iframeTitleDuringPrint = "";
    const focusSpy = vi.spyOn(iframeWin, "focus").mockImplementation(() => {});
    const printSpy = vi.spyOn(iframeWin, "print").mockImplementation(() => {
      titleDuringPrint = document.title;
      iframeTitleDuringPrint = iframeDoc.title;
    });

    const targetTitle = "LEAVE REQUEST ( SITI NUR FAQIEHA BINTI DUIS - HQ (Rayhar HQ) )";
    await printLeaveIframeWithInlinedStyles(iframeEl, targetTitle);

    expect(focusSpy).toHaveBeenCalledTimes(1);
    expect(printSpy).toHaveBeenCalledTimes(1);
    expect(titleDuringPrint).toBe(targetTitle);
    expect(iframeTitleDuringPrint).toBe(targetTitle);
    // Original titles are restored right after print()
    expect(document.title).toBe("Rayhar Group Employee Portal");
    expect(iframeDoc.title).toBe("Blank");

    // Inlined styles and safety styles are attached to iframe head
    const inlinedStyleEl = iframeDoc.getElementById("leave-form-inlined-styles");
    expect(inlinedStyleEl?.textContent).toContain(".leave-print-sheet");
    expect(inlinedStyleEl?.textContent).not.toContain("10mm");
    const safetyStyleEl = iframeDoc.getElementById("leave-form-safety-styles");
    expect(safetyStyleEl?.textContent).toContain("border: none !important;");
    expect(safetyStyleEl?.textContent).toContain("border-bottom: none !important;");
    expect(safetyStyleEl?.textContent).toContain("margin: 0;");

    // Non-printable sections (discussion card, buttons) are physically stripped from print DOM
    expect(iframeDoc.getElementById("leave-discussion-section")).toBeNull();
    expect(iframeDoc.querySelector('[data-print-exclude="true"]')).toBeNull();
    expect(iframeDoc.body.textContent).toContain("RAYHAR GROUP");
  });
});

describe("formatBranchName across Main and Subsidiary companies", () => {
  it("shows HQ - Casa Limbong for subsidiary World Currency Sdn Bhd HQ", () => {
    expect(formatBranchName("HQ", "Casa Limbong", true)).toBe("HQ - Casa Limbong");
  });

  it("shows CODE - Branch Name for any subsidiary company branch (existing or future)", () => {
    expect(formatBranchName("HQ", "Ray Rent HQ", true)).toBe("HQ - Ray Rent HQ");
    expect(formatBranchName("RAYRENT", "Rayhar Rent", true)).toBe("RAYRENT - Rayhar Rent");
    expect(formatBranchName("KLG", "Klang Branch", true)).toBe("KLG - Klang Branch");
  });

  it("formats Main Company Rayhar Travels HQ and non-HQ branches with CODE - Branch Name", () => {
    expect(formatBranchName("HQ", "Rayhar HQ", false)).toBe("HQ - Rayhar HQ");
    expect(formatBranchName("HQ")).toBe("HQ - Rayhar HQ");
    expect(formatBranchName("HQ", "HQ", false)).toBe("HQ");
    expect(formatBranchName("KMM", "Kemaman", false)).toBe("KMM - Kemaman");
    expect(formatBranchName("NEW", "Shah Alam", false)).toBe("NEW - Shah Alam");
  });
});
