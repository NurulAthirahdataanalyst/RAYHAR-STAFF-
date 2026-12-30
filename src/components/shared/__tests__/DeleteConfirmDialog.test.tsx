import React, { act } from "react";
import { createRoot, Root } from "react-dom/client";
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { DeleteConfirmDialog } from "../DeleteConfirmDialog";

(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;

describe("DeleteConfirmDialog", () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(() => {
    act(() => {
      root.unmount();
    });
    container.remove();
  });

  const renderDialog = (props: React.ComponentProps<typeof DeleteConfirmDialog>) => {
    act(() => {
      root.render(<DeleteConfirmDialog {...props} />);
    });
  };

  const getButtonByText = (text: string): HTMLButtonElement | undefined => {
    const buttons = Array.from(document.body.querySelectorAll("button"));
    return buttons.find((b) => b.textContent?.trim() === text) as HTMLButtonElement | undefined;
  };

  it("renders title, description, target highlight box, and warning strip", () => {
    renderDialog({
      open: true,
      onOpenChange: vi.fn(),
      title: "Delete Employee?",
      description: "Are you sure you want to permanently delete this employee?",
      itemLabel: "NUR AINA BINTI MOHD RAZALI",
      itemSubLabel: "Branch: HQ",
      warningMessage: "This action is permanent and cannot be undone.",
      confirmButtonLabel: "Delete Employee",
      onConfirm: vi.fn(),
    });

    expect(document.body.textContent).toContain("Delete Employee?");
    expect(document.body.textContent).toContain("NUR AINA BINTI MOHD RAZALI");
    expect(document.body.textContent).toContain("Branch: HQ");
    expect(document.body.textContent).toContain("This action is permanent and cannot be undone.");
    const deleteBtn = getButtonByText("Delete Employee");
    expect(deleteBtn).toBeDefined();
    expect(deleteBtn?.disabled).toBe(false);
  });

  it("enforces type-to-confirm gating (case-insensitive) and resets on close", () => {
    const onConfirm = vi.fn();
    renderDialog({
      open: true,
      onOpenChange: vi.fn(),
      title: "Delete Branch?",
      itemLabel: "KKS — Kota Kinabalu",
      confirmText: "KKS",
      confirmButtonLabel: "Delete Branch",
      onConfirm,
    });

    let deleteBtn = getButtonByText("Delete Branch");
    const input = document.body.querySelector("input#delete-confirm-input") as HTMLInputElement;
    expect(input).toBeTruthy();
    expect(deleteBtn?.disabled).toBe(true);

    const setNativeValue = (el: HTMLInputElement, value: string) => {
      const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set;
      setter?.call(el, value);
      el.dispatchEvent(new Event("input", { bubbles: true }));
    };

    act(() => {
      setNativeValue(input, "KK");
    });
    expect(getButtonByText("Delete Branch")?.disabled).toBe(true);

    act(() => {
      setNativeValue(input, " kks ");
    });
    deleteBtn = getButtonByText("Delete Branch");
    expect(deleteBtn?.disabled).toBe(false);

    act(() => {
      deleteBtn?.click();
    });
    expect(onConfirm).toHaveBeenCalledTimes(1);

    // Close and reopen should reset input and disable button again
    renderDialog({
      open: false,
      onOpenChange: vi.fn(),
      title: "Delete Branch?",
      itemLabel: "KKS — Kota Kinabalu",
      confirmText: "KKS",
      confirmButtonLabel: "Delete Branch",
      onConfirm,
    });
    renderDialog({
      open: true,
      onOpenChange: vi.fn(),
      title: "Delete Branch?",
      itemLabel: "KKS — Kota Kinabalu",
      confirmText: "KKS",
      confirmButtonLabel: "Delete Branch",
      onConfirm,
    });
    expect(getButtonByText("Delete Branch")?.disabled).toBe(true);
  });

  it("displays inline error alert when error prop is provided", () => {
    renderDialog({
      open: true,
      onOpenChange: vi.fn(),
      title: "Delete Department?",
      error: "Cannot delete: 5 active employees are still assigned.",
      onConfirm: vi.fn(),
    });

    const alert = document.body.querySelector('[role="alert"]');
    expect(alert).toBeTruthy();
    expect(alert?.textContent).toContain("Cannot delete: 5 active employees are still assigned.");
  });

  it("locks buttons and shows Deleting... state while isDeleting is true", () => {
    renderDialog({
      open: true,
      onOpenChange: vi.fn(),
      title: "Delete Employee?",
      isDeleting: true,
      confirmButtonLabel: "Delete Employee",
      onConfirm: vi.fn(),
    });

    expect(getButtonByText("Cancel")?.disabled).toBe(true);
    expect(getButtonByText("Deleting...")?.disabled).toBe(true);
  });
});
