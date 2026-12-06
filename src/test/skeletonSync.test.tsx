import React, { act } from "react";
import { createRoot } from "react-dom/client";
import { describe, it, expect, vi, afterEach } from "vitest";
import { Skeleton } from "@/components/ui/skeleton";

(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;

let container: HTMLDivElement | null = null;
let root: ReturnType<typeof createRoot> | null = null;

afterEach(() => {
  if (root) {
    act(() => {
      root!.unmount();
    });
    root = null;
  }
  if (container) {
    container.remove();
    container = null;
  }
  vi.restoreAllMocks();
});

describe("Skeleton synchronized shimmer", () => {
  it("computes phase-locked --skeleton-delay values across staggered mounts", () => {
    let currentTime = 200;
    vi.spyOn(performance, "now").mockImplementation(() => currentTime);

    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);

    act(() => {
      root!.render(
        <div>
          <Skeleton data-testid="skel-a" className="h-4 w-32" />
        </div>
      );
    });

    currentTime = 550;

    act(() => {
      root!.render(
        <div>
          <Skeleton data-testid="skel-a" className="h-4 w-32" />
          <Skeleton data-testid="skel-b" className="h-4 w-16" />
        </div>
      );
    });

    const a = container.querySelector('[data-testid="skel-a"]') as HTMLElement;
    const b = container.querySelector('[data-testid="skel-b"]') as HTMLElement;

    expect(a.className).toContain("skeleton-shimmer");
    expect(b.className).toContain("skeleton-shimmer");
    expect(a.style.getPropertyValue("--skeleton-delay")).toBe("-200ms");
    expect(b.style.getPropertyValue("--skeleton-delay")).toBe("-550ms");
  });

  it("preserves custom style props alongside --skeleton-delay", () => {
    vi.spyOn(performance, "now").mockReturnValue(1400 + 325);

    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);

    act(() => {
      root!.render(<Skeleton data-testid="skel-styled" style={{ height: "60%" }} />);
    });

    const el = container.querySelector('[data-testid="skel-styled"]') as HTMLElement;
    expect(el.style.getPropertyValue("--skeleton-delay")).toBe("-325ms");
    expect(el.style.height).toBe("60%");
  });
});
