import React, { useEffect, useRef, useState } from "react";
import { AlertCircle, AlertTriangle, Info, Loader2, Trash2 } from "lucide-react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";

export interface DeleteConfirmDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  description?: React.ReactNode;
  itemLabel?: string;
  itemSubLabel?: string;
  warningMessage?: string;
  infoMessage?: string;
  confirmText?: string;
  confirmTextLabel?: React.ReactNode;
  confirmButtonLabel?: string;
  cancelButtonLabel?: string;
  isDeleting?: boolean;
  error?: string | null;
  onConfirm: () => void | Promise<void>;
}

export const DeleteConfirmDialog: React.FC<DeleteConfirmDialogProps> = ({
  open,
  onOpenChange,
  title,
  description,
  itemLabel,
  itemSubLabel,
  warningMessage,
  infoMessage,
  confirmText,
  confirmTextLabel,
  confirmButtonLabel = "Delete",
  cancelButtonLabel = "Cancel",
  isDeleting = false,
  error = null,
  onConfirm,
}) => {
  const [typedValue, setTypedValue] = useState("");
  const cancelBtnRef = useRef<HTMLButtonElement | null>(null);

  useEffect(() => {
    if (!open) {
      setTypedValue("");
    }
  }, [open]);

  const normalizedExpected = confirmText?.trim().toLowerCase() ?? "";
  const isConfirmTextValid =
    !confirmText || typedValue.trim().toLowerCase() === normalizedExpected;
  const isConfirmDisabled = isDeleting || !isConfirmTextValid;

  const handleOpenChange = (nextOpen: boolean) => {
    if (isDeleting && !nextOpen) return;
    onOpenChange(nextOpen);
  };

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent
        onOpenAutoFocus={(e) => {
          e.preventDefault();
          cancelBtnRef.current?.focus();
        }}
        onEscapeKeyDown={(e) => {
          if (isDeleting) e.preventDefault();
        }}
        onInteractOutside={(e) => {
          if (isDeleting) e.preventDefault();
        }}
        className={cn(
          "max-w-[420px] w-[92vw] sm:w-full rounded-2xl p-6 bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 shadow-2xl",
          "[&>button]:text-slate-400 [&>button]:hover:text-slate-600 dark:[&>button]:text-slate-500 dark:[&>button]:hover:text-slate-300 [&>button]:hover:bg-slate-100 dark:[&>button]:hover:bg-slate-800",
          isDeleting && "[&>button]:pointer-events-none [&>button]:opacity-40"
        )}
      >
        <div className="flex flex-col items-center text-center">
          {/* Centered Soft-Rose Trash Badge */}
          <div className="w-14 h-14 rounded-2xl bg-rose-50 dark:bg-rose-950/60 text-red-600 dark:text-rose-400 ring-4 ring-rose-50/70 dark:ring-rose-950/40 flex items-center justify-center mb-4 shrink-0">
            <Trash2 className="w-6 h-6" aria-hidden="true" />
          </div>

          <DialogHeader className="space-y-1.5 text-center sm:text-center w-full">
            <DialogTitle className="text-lg font-bold tracking-tight text-slate-900 dark:text-white text-center">
              {title}
            </DialogTitle>
            {description && (
              <DialogDescription asChild>
                <div className="text-xs sm:text-sm text-slate-600 dark:text-slate-400 leading-relaxed text-center">
                  {description}
                </div>
              </DialogDescription>
            )}
          </DialogHeader>

          {/* Target Highlight Box */}
          {itemLabel && (
            <div className="w-full mt-4 rounded-xl px-4 py-2.5 bg-slate-50 dark:bg-slate-800/70 border border-slate-200/80 dark:border-slate-700/80 text-center">
              <div className="text-sm font-semibold text-slate-900 dark:text-white break-words">
                {itemLabel}
              </div>
              {itemSubLabel && (
                <div className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 break-words">
                  {itemSubLabel}
                </div>
              )}
            </div>
          )}

          {/* Soft Warning Strip */}
          {warningMessage && (
            <div className="w-full mt-3 rounded-xl px-3.5 py-2.5 bg-rose-50/80 dark:bg-rose-950/35 border border-rose-200/80 dark:border-rose-900/60 text-left flex items-start gap-2.5">
              <AlertTriangle
                className="w-4 h-4 shrink-0 mt-0.5 text-red-600 dark:text-rose-400"
                aria-hidden="true"
              />
              <p className="text-xs leading-relaxed font-medium text-rose-700 dark:text-rose-300">
                {warningMessage}
              </p>
            </div>
          )}

          {/* Info Strip (e.g., Undoable actions) */}
          {infoMessage && (
            <div className="w-full mt-3 rounded-xl px-3.5 py-2.5 bg-amber-50/80 dark:bg-amber-950/35 border border-amber-200/80 dark:border-amber-900/60 text-left flex items-start gap-2.5">
              <Info
                className="w-4 h-4 shrink-0 mt-0.5 text-amber-600 dark:text-amber-400"
                aria-hidden="true"
              />
              <p className="text-xs leading-relaxed font-medium text-amber-800 dark:text-amber-300">
                {infoMessage}
              </p>
            </div>
          )}

          {/* Inline Error Alert */}
          {error && (
            <div
              role="alert"
              className="w-full mt-3 rounded-xl px-3.5 py-2.5 bg-red-50 dark:bg-red-950/50 border border-red-300 dark:border-red-800/80 text-left flex items-start gap-2.5"
            >
              <AlertCircle
                className="w-4 h-4 shrink-0 mt-0.5 text-red-600 dark:text-red-400"
                aria-hidden="true"
              />
              <p className="text-xs leading-relaxed font-semibold text-red-700 dark:text-red-300 break-words">
                {error}
              </p>
            </div>
          )}

          {/* Optional Type-to-Confirm Input */}
          {confirmText && (
            <div className="w-full mt-3.5 text-left space-y-1.5">
              <label
                htmlFor="delete-confirm-input"
                className="block text-xs font-medium text-slate-700 dark:text-slate-300"
              >
                {confirmTextLabel || (
                  <>
                    Type{" "}
                    <span className="font-mono font-bold text-red-600 dark:text-rose-400">
                      {confirmText}
                    </span>{" "}
                    to confirm permanent deletion:
                  </>
                )}
              </label>
              <Input
                id="delete-confirm-input"
                type="text"
                autoComplete="off"
                disabled={isDeleting}
                value={typedValue}
                onChange={(e) => setTypedValue(e.target.value)}
                placeholder={confirmText}
                className="h-9 rounded-lg font-mono text-sm bg-white dark:bg-slate-800 border-slate-300 dark:border-slate-700 text-slate-900 dark:text-white placeholder:text-slate-400 focus-visible:ring-red-500/30"
              />
            </div>
          )}

          {/* 50/50 Full-width Footer Buttons */}
          <div className="grid grid-cols-2 gap-3 mt-5 w-full">
            <Button
              ref={cancelBtnRef}
              type="button"
              variant="outline"
              disabled={isDeleting}
              onClick={() => handleOpenChange(false)}
              className="h-10 w-full rounded-xl text-sm font-semibold bg-slate-50 hover:bg-slate-100 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 border border-slate-200 dark:border-slate-700 shadow-none"
            >
              {cancelButtonLabel}
            </Button>
            <Button
              type="button"
              variant="destructive"
              disabled={isConfirmDisabled}
              onClick={onConfirm}
              className="h-10 w-full rounded-xl text-sm font-semibold bg-red-600 hover:bg-red-700 text-white shadow-sm gap-2"
            >
              {isDeleting && (
                <Loader2 className="w-4 h-4 animate-spin shrink-0" aria-hidden="true" />
              )}
              <span className="truncate">
                {isDeleting ? "Deleting..." : confirmButtonLabel}
              </span>
            </Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
};

export default DeleteConfirmDialog;
