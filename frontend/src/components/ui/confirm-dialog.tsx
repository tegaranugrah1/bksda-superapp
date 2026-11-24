"use client";

import { useState, useCallback, useRef, createContext, useContext, ReactNode } from "react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { AlertTriangle, Trash2, Loader2 } from "lucide-react";
import {
  focusElementRespectingModality,
  resolveDialogOpener,
} from "@/components/ui/use-dialog-focus-return";

interface ConfirmOptions {
  title?: string;
  description: string | ReactNode;
  confirmText?: string;
  cancelText?: string;
  variant?: "danger" | "warning" | "default" | "info";
  icon?: ReactNode;
  contentModule?: string;
  contentClassName?: string;
}

interface ConfirmDialogContextType {
  confirm: (options: ConfirmOptions) => Promise<boolean>;
}

const ConfirmDialogContext = createContext<ConfirmDialogContextType | null>(null);

export function useConfirm() {
  const context = useContext(ConfirmDialogContext);
  if (!context) {
    throw new Error("useConfirm must be used within ConfirmDialogProvider");
  }
  return context.confirm;
}

export function ConfirmDialogProvider({ children }: { children: ReactNode }) {
  const [open, setOpen] = useState(false);
  const [options, setOptions] = useState<ConfirmOptions | null>(null);
  const resolveRef = useRef<((value: boolean) => void) | null>(null);
  const openerRef = useRef<HTMLElement | null>(null);
  const [loading, setLoading] = useState(false);

  const confirm = useCallback((opts: ConfirmOptions): Promise<boolean> => {
    return new Promise<boolean>((resolve) => {
      openerRef.current = resolveDialogOpener();
      setOptions(opts);
      resolveRef.current = resolve;
      setOpen(true);
      setLoading(false);
    });
  }, []);

  const handleConfirm = () => {
    setLoading(true);
    resolveRef.current?.(true);
    resolveRef.current = null;
    setOpen(false);
    setLoading(false);
  };

  const handleCancel = () => {
    resolveRef.current?.(false);
    resolveRef.current = null;
    setOpen(false);
  };

  const tokenized = ["bmn", "surat-tugas", "kepegawaian", "persuratan"].includes(options?.contentModule || "");
  const variant = options?.variant || "danger";

  const iconColorMap = tokenized
    ? {
        danger: "bg-[var(--ds-status-danger-bg)] text-[var(--ds-status-danger-fg)] ring-[var(--ds-status-danger-border)]",
        warning: "bg-[var(--ds-status-warning-bg)] text-[var(--ds-status-warning-fg)] ring-[var(--ds-status-warning-border)]",
        default: "bg-[var(--ds-accent-soft)] text-[var(--ds-accent-fg)] ring-[var(--ds-accent-soft-border)]",
        info: "bg-[var(--ds-accent-soft)] text-[var(--ds-accent-fg)] ring-[var(--ds-accent-soft-border)]",
      }
    : {
        danger: "bg-rose-100 text-rose-600 ring-rose-200 dark:bg-rose-950/60 dark:text-rose-400 dark:ring-rose-800",
        warning: "bg-amber-100 text-amber-600 ring-amber-200 dark:bg-amber-950/60 dark:text-amber-400 dark:ring-amber-800",
        default: "bg-blue-100 text-blue-600 ring-blue-200 dark:bg-blue-950/60 dark:text-blue-400 dark:ring-blue-800",
        info: "bg-emerald-100 text-emerald-600 ring-emerald-200 dark:bg-emerald-950/60 dark:text-emerald-400 dark:ring-emerald-800",
      };

  const buttonColorMap = tokenized
    ? {
        danger: "bg-[var(--ds-danger-solid)] hover:bg-[var(--ds-danger-hover)] text-[var(--ds-danger-on-solid)] shadow-xs",
        warning: "bg-[var(--ds-status-warning-fg)] hover:opacity-90 text-[var(--ds-accent-on-solid)] shadow-xs",
        default: "bg-[var(--ds-accent-solid)] hover:bg-[var(--ds-accent-hover)] text-[var(--ds-accent-on-solid)] shadow-xs",
        info: "bg-[var(--ds-accent-solid)] hover:bg-[var(--ds-accent-hover)] text-[var(--ds-accent-on-solid)] shadow-xs",
      }
    : {
        danger: "bg-rose-600 hover:bg-rose-700 text-white shadow-lg shadow-rose-200/50 dark:shadow-rose-950/50",
        warning: "bg-amber-600 hover:bg-amber-700 text-white shadow-lg shadow-amber-200/50 dark:shadow-amber-950/50",
        default: "bg-blue-600 hover:bg-blue-700 text-white shadow-lg shadow-blue-200/50 dark:shadow-blue-950/50",
        info: "bg-emerald-600 hover:bg-emerald-700 text-white shadow-lg shadow-emerald-200/50 dark:shadow-emerald-950/50",
      };

  return (
    <ConfirmDialogContext.Provider value={{ confirm }}>
      {children}
      <Dialog open={open} onOpenChange={(v) => { if (!v) handleCancel(); }}>
        <DialogContent
          onCloseAutoFocus={(event) => { event.preventDefault(); focusElementRespectingModality(openerRef.current, true); }}
          data-module={options?.contentModule}
          className={`${
            tokenized
              ? "sm:max-w-[420px] rounded-2xl border border-[var(--ds-border-subtle)] bg-[var(--ds-surface)] text-[var(--ds-fg)] shadow-lg p-0 gap-0 overflow-hidden"
              : "sm:max-w-[420px] rounded-2xl border border-white/40 bg-white/95 backdrop-blur-2xl shadow-2xl shadow-gray-300/40 p-0 gap-0 overflow-hidden dark:bg-slate-900/95 dark:border-slate-800 dark:shadow-black/50"
          } ${options?.contentClassName || ""}`}
        >
          <div className="px-6 pt-6 pb-4">
            <DialogHeader className="flex flex-col items-center text-center gap-3">
              <div data-status={tokenized ? variant === "danger" ? "danger" : variant === "warning" ? "warning" : "info" : undefined} className={`h-14 w-14 rounded-2xl flex items-center justify-center ring-1 ${iconColorMap[variant]}`}>
                {options?.icon ? (
                  options.icon
                ) : variant === "danger" ? (
                  <Trash2 className="h-7 w-7" />
                ) : (
                  <AlertTriangle className="h-7 w-7" />
                )}
              </div>
              <DialogTitle className="text-lg font-bold text-slate-800 dark:text-slate-100">
                {options?.title || "Konfirmasi"}
              </DialogTitle>
              <DialogDescription asChild>
                <div className="text-sm text-slate-500 dark:text-slate-400 leading-relaxed">
                  {options?.description}
                </div>
              </DialogDescription>
            </DialogHeader>
          </div>
          <DialogFooter className="px-6 pb-6 pt-2 flex flex-row gap-3 sm:justify-center">
            <Button
              variant="outline"
              onClick={handleCancel}
              className="flex-1 h-11 rounded-xl font-bold text-sm border-slate-200 hover:bg-slate-50 text-slate-600 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
              disabled={loading}
            >
              {options?.cancelText || "Batal"}
            </Button>
            <Button
              variant={tokenized && variant === "danger" ? "destructive" : "default"}
              onClick={handleConfirm}
              className={`flex-1 h-11 rounded-xl font-bold text-sm ${buttonColorMap[variant]}`}
              disabled={loading}
            >
              {loading ? (
                <Loader2 className="h-4 w-4 animate-spin mr-2" />
              ) : null}
              {options?.confirmText || (variant === "danger" ? "Ya, Hapus" : "Lanjutkan")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </ConfirmDialogContext.Provider>
  );
}
