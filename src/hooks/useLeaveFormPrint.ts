import { type RefObject } from "react";
import { useReactToPrint } from "react-to-print";

/**
 * Collects all readable CSS rules from stylesheets already loaded in memory
 * (skipping @import rules and cross-origin sheets that restrict cssRules access).
 *
 * Inlining already-loaded CSS directly into the print iframe makes printing
 * 100% immune to stale Vercel asset hashes, SPA HTML rewrites, or service-worker
 * cache mismatches when the iframe opens.
 */
export function collectInMemoryStyles(doc: Document = document): string {
  const chunks: string[] = [];
  const sheets = Array.from(doc.styleSheets || []);

  for (const sheet of sheets) {
    try {
      const rules = sheet.cssRules;
      if (!rules) continue;
      for (const rule of Array.from(rules)) {
        // Avoid copying external @import rules or parent @page margins into the leave form iframe
        if (
          typeof CSSRule !== "undefined" &&
          (rule.type === CSSRule.IMPORT_RULE || rule.type === CSSRule.PAGE_RULE)
        ) {
          continue;
        }
        if (typeof rule.cssText === "string" && rule.cssText.trim()) {
          // Strip any nested @page rules (e.g. inside @media print) so leave-form @page margin: 0 always wins
          const cleaned = rule.cssText.replace(/@page\s*\{[^}]*\}/gi, "");
          if (cleaned.trim()) {
            chunks.push(cleaned);
          }
        }
      }
    } catch {
      // Cross-origin stylesheets (e.g. Google Fonts) throw SecurityError on cssRules; skip safely
    }
  }

  return chunks.join("\n");
}

/**
 * Minimal safety stylesheet appended to the print iframe so fonts, print-hidden
 * exclusions, and basic sheet framing never break even in degraded environments.
 */
const SAFETY_PRINT_CSS = `
  @page {
    size: A4 portrait;
    margin: 0;
  }
  body {
    font-family: Arial, Helvetica, "Liberation Sans", sans-serif;
    background: #ffffff !important;
    color: #111111 !important;
    margin: 0 !important;
    padding: 0 !important;
    -webkit-print-color-adjust: exact !important;
    print-color-adjust: exact !important;
  }
  [data-print-exclude="true"],
  .print\\:hidden {
    display: none !important;
  }
  @media print {
    @page {
      size: A4 portrait;
      margin: 0;
    }
    html {
      font-size: 100% !important;
    }
    *,
    *::before,
    *::after {
      box-shadow: none !important;
      -webkit-box-shadow: none !important;
      filter: none !important;
      backdrop-filter: none !important;
      -webkit-backdrop-filter: none !important;
    }
    #leave-form-print,
    .leave-print-root {
      border: none !important;
      border-top: none !important;
      border-right: none !important;
      border-bottom: none !important;
      border-left: none !important;
      box-shadow: none !important;
      outline: none !important;
      font-family: Arial, Helvetica, "Liberation Sans", sans-serif !important;
    }
    #leave-form-print .leave-print-sheet,
    .leave-print-root .leave-print-sheet {
      border: none !important;
      border-top: none !important;
      border-right: none !important;
      border-bottom: none !important;
      border-left: none !important;
      box-shadow: none !important;
      outline: none !important;
      width: 210mm !important;
      max-width: 210mm !important;
      padding: 16mm 18mm 14mm 18mm !important;
      min-height: 295mm !important;
      max-height: 296mm !important;
      height: 295mm !important;
      overflow: hidden !important;
      box-sizing: border-box !important;
      display: flex !important;
      flex-direction: column !important;
      justify-content: flex-start !important;
      row-gap: 0 !important;
      background: #ffffff !important;
      page-break-inside: avoid !important;
      break-inside: avoid !important;
    }
    #leave-form-print .leave-kv-grid,
    .leave-print-root .leave-kv-grid {
      display: grid !important;
      grid-template-columns: 1.05fr 0.95fr !important;
      column-gap: 8mm !important;
      row-gap: 3.5mm !important;
    }
    #leave-form-print .leave-kv-row,
    .leave-print-root .leave-kv-row {
      display: grid !important;
      grid-template-columns: 30mm 4mm 1fr !important;
      align-items: start !important;
    }
    #leave-form-print .leave-kv-row-right,
    .leave-print-root .leave-kv-row-right {
      display: grid !important;
      grid-template-columns: 26mm 4mm 1fr !important;
      align-items: start !important;
    }
    #leave-form-print .leave-duration-strip,
    .leave-print-root .leave-duration-strip {
      background: #ffffff !important;
    }
    #leave-form-print .leave-section-header,
    .leave-print-root .leave-section-header {
      margin-top: 0 !important;
      margin-bottom: 8mm !important;
    }
    #leave-form-print .leave-section-staff,
    .leave-print-root .leave-section-staff {
      margin-top: 0 !important;
      margin-bottom: 8mm !important;
    }
    #leave-form-print .leave-section-duration,
    .leave-print-root .leave-section-duration {
      margin-top: 2mm !important;
      margin-bottom: 10mm !important;
    }
    #leave-form-print .leave-section-replacement,
    .leave-print-root .leave-section-replacement {
      margin-top: 0 !important;
      margin-bottom: 10mm !important;
    }
    #leave-form-print .leave-section-waris,
    .leave-print-root .leave-section-waris {
      margin-top: 0 !important;
      margin-bottom: 12mm !important;
    }
    #leave-form-print .leave-section-kelulusan,
    .leave-print-root .leave-section-kelulusan {
      margin-top: 2mm !important;
      margin-bottom: 0 !important;
    }
    #leave-form-print .leave-kelulusan-2col,
    .leave-print-root .leave-kelulusan-2col {
      display: grid !important;
      grid-template-columns: repeat(2, minmax(0, 1fr)) !important;
      column-gap: 18mm !important;
      text-align: left !important;
    }
    #leave-form-print .leave-print-footer-line,
    .leave-print-root .leave-print-footer-line {
      border-top: 1px solid #d1d5db !important;
    }
    #leave-form-print [data-mc-print-page="true"],
    .leave-print-root [data-mc-print-page="true"] {
      border: none !important;
      padding: 14mm 16mm !important;
      margin: 0 !important;
      box-sizing: border-box !important;
    }
  }
`;

function waitForPaint(win: Window): Promise<void> {
  return new Promise((resolve) => {
    const raf = typeof win.requestAnimationFrame === "function"
      ? win.requestAnimationFrame.bind(win)
      : (cb: FrameRequestCallback) => window.setTimeout(cb, 16);

    raf(() => {
      window.setTimeout(resolve, 100);
    });
  });
}

/**
 * Prepares a react-to-print iframe with inlined in-memory CSS, removes non-printable
 * interactive sections from the cloned DOM, applies the PDF document title, and prints.
 */
export async function printLeaveIframeWithInlinedStyles(
  iframe: HTMLIFrameElement,
  documentTitle: string
): Promise<void> {
  const iframeDoc = iframe.contentDocument ?? iframe.contentWindow?.document;
  const iframeWin = iframe.contentWindow;
  if (!iframeDoc || !iframeWin) return;

  // 1. Strip interactive / screen-only nodes from the cloned print DOM so they can never print
  const excludedNodes = iframeDoc.body.querySelectorAll(
    '[data-print-exclude="true"], .print\\:hidden'
  );
  excludedNodes.forEach((node) => node.remove());

  // 2. Inline all already-loaded application stylesheets synchronously from memory
  const inlinedCss = collectInMemoryStyles(document);
  if (inlinedCss.trim().length > 0) {
    const styleEl = iframeDoc.createElement("style");
    styleEl.setAttribute("id", "leave-form-inlined-styles");
    styleEl.appendChild(iframeDoc.createTextNode(inlinedCss));
    iframeDoc.head.appendChild(styleEl);
  } else {
    // Fallback if CSSOM rules were unavailable: clone stylesheet links and wait briefly
    const linkPromises: Promise<void>[] = [];
    const links = document.querySelectorAll("link[rel~='stylesheet']");
    links.forEach((origLink) => {
      const href = origLink.getAttribute("href");
      if (!href) return;
      const clonedLink = iframeDoc.createElement("link");
      clonedLink.rel = "stylesheet";
      clonedLink.href = href;
      linkPromises.push(
        new Promise<void>((resolve) => {
          const timer = window.setTimeout(resolve, 1500);
          clonedLink.onload = () => {
            window.clearTimeout(timer);
            resolve();
          };
          clonedLink.onerror = () => {
            window.clearTimeout(timer);
            resolve();
          };
        })
      );
      iframeDoc.head.appendChild(clonedLink);
    });
    if (linkPromises.length > 0) {
      await Promise.all(linkPromises);
    }
  }

  // 3. Append non-blocking Google Fonts link if present on parent document (for Inter font)
  const fontLinks = document.querySelectorAll('link[rel~="stylesheet"][href*="fonts.googleapis.com"]');
  fontLinks.forEach((origFont) => {
    const href = origFont.getAttribute("href");
    if (!href) return;
    const linkEl = iframeDoc.createElement("link");
    linkEl.rel = "stylesheet";
    linkEl.href = href;
    iframeDoc.head.appendChild(linkEl);
  });

  // 4. Append minimal safety print rules
  const safetyEl = iframeDoc.createElement("style");
  safetyEl.setAttribute("id", "leave-form-safety-styles");
  safetyEl.appendChild(iframeDoc.createTextNode(SAFETY_PRINT_CSS));
  iframeDoc.head.appendChild(safetyEl);

  await waitForPaint(iframeWin);

  // 5. Apply standardized PDF filename title synchronously around print()
  const prevOwnerTitle = iframe.ownerDocument.title;
  const prevIframeTitle = iframeDoc.title;
  const cleanTitle = String(documentTitle || "").trim();

  if (cleanTitle) {
    iframe.ownerDocument.title = cleanTitle;
    iframeDoc.title = cleanTitle;
  }

  try {
    iframeWin.focus();
    iframeWin.print();
  } finally {
    if (cleanTitle) {
      iframe.ownerDocument.title = prevOwnerTitle;
      iframeDoc.title = prevIframeTitle;
    }
  }
}

interface UseLeaveFormPrintOptions {
  contentRef?: RefObject<HTMLDivElement | null>;
  getDocumentTitle: () => string;
}

/**
 * Drop-in replacement for useReactToPrint for all leave form modals/views.
 * Ensures in-memory CSS is always applied in the print iframe and sets the PDF filename.
 */
export function useLeaveFormPrint({
  contentRef,
  getDocumentTitle,
}: UseLeaveFormPrintOptions) {
  return useReactToPrint({
    contentRef,
    ignoreGlobalStyles: true,
    print: async (iframe) => {
      await printLeaveIframeWithInlinedStyles(iframe, getDocumentTitle());
    },
  });
}
