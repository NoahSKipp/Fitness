import React, { createContext, useCallback, useContext, useState } from "react";
import * as DialogPrimitive from "@radix-ui/react-dialog";
import { X, ArrowLeft, CheckCircle2, AlertCircle, Info } from "lucide-react";
import { clsx, type ClassValue } from "clsx";
import { twMerge } from "tailwind-merge";
import { useBackHandler } from "../../lib/back-navigation";

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

export interface ButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: "primary" | "secondary" | "ghost" | "danger" | "success" | "outline";
  size?: "sm" | "md" | "lg" | "icon";
}

export const Button = React.forwardRef<HTMLButtonElement, ButtonProps>(
  ({ className, variant = "primary", size = "md", ...props }, ref) => {
    return (
      <button
        ref={ref}
        className={cn(
          "inline-flex items-center justify-center gap-1.5 rounded-xl font-semibold transition-[background-color,transform,box-shadow,opacity] duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/60 disabled:opacity-50 disabled:pointer-events-none active:scale-[0.97] cursor-pointer select-none whitespace-nowrap",
          variant === "primary" && "bg-accent text-on-accent hover:bg-accent-hover shadow-sm shadow-accent/20",
          variant === "secondary" && "bg-[#1d1a18] text-[#f6f3ef] hover:bg-[#282421] border border-white/[0.06]",
          variant === "outline" && "bg-transparent text-[#ece7e1] border border-white/[0.12] hover:bg-white/[0.06]",
          variant === "ghost" && "bg-transparent text-[#a39a91] hover:text-white hover:bg-white/[0.06]",
          variant === "danger" && "bg-[#1d1a18] text-[#EF4444] hover:bg-[#2A1B1D] border border-white/[0.06]",
          variant === "success" && "bg-[#10B981] text-[#13100d] hover:bg-[#34D399] font-semibold",
          size === "sm" && "h-9 px-3.5 text-sm",
          size === "md" && "h-11 px-4 text-sm",
          size === "lg" && "h-12 px-5 text-base font-bold",
          size === "icon" && "h-10 w-10 p-0",
          className
        )}
        {...props}
      />
    );
  }
);
Button.displayName = "Button";

export function Card({ className, ...props }: React.HTMLAttributes<HTMLDivElement>) {
  return (
    <div
      className={cn(
        "rounded-2xl bg-[#151311] border border-white/[0.07] shadow-sm",
        className
      )}
      {...props}
    />
  );
}

export const Input = React.forwardRef<HTMLInputElement, React.InputHTMLAttributes<HTMLInputElement>>(
  ({ className, ...props }, ref) => (
    <input
      ref={ref}
      className={cn(
        "w-full h-11 rounded-xl bg-[#1d1a18] border border-white/[0.08] px-3 text-sm text-[#f6f3ef] placeholder:text-[#7d746b] focus:outline-none focus:border-accent focus:ring-1 focus:ring-accent/35 transition-colors",
        className
      )}
      {...props}
    />
  )
);
Input.displayName = "Input";

export const Textarea = React.forwardRef<
  HTMLTextAreaElement,
  React.TextareaHTMLAttributes<HTMLTextAreaElement>
>(({ className, ...props }, ref) => (
  <textarea
    ref={ref}
    className={cn(
      "w-full rounded-xl bg-[#1d1a18] border border-white/[0.08] px-3 py-2 text-sm text-[#f6f3ef] placeholder:text-[#7d746b] focus:outline-none focus:border-accent focus:ring-1 focus:ring-accent/35 transition-colors resize-none",
      className
    )}
    {...props}
  />
));
Textarea.displayName = "Textarea";

export const SelectNative = React.forwardRef<
  HTMLSelectElement,
  React.SelectHTMLAttributes<HTMLSelectElement>
>(({ className, ...props }, ref) => (
  <select
    ref={ref}
    className={cn(
      "w-full h-11 rounded-xl bg-[#1d1a18] border border-white/[0.08] px-3 text-sm text-[#f6f3ef] focus:outline-none focus:border-accent focus:ring-1 focus:ring-accent/35 transition-colors",
      className
    )}
    {...props}
  />
));
SelectNative.displayName = "SelectNative";

export function Label({ className, ...props }: React.LabelHTMLAttributes<HTMLLabelElement>) {
  return (
    <label
      className={cn("block text-sm font-medium text-[#a39a91] mb-1.5", className)}
      {...props}
    />
  );
}

export function Badge({
  className,
  tone = "neutral",
  ...props
}: React.HTMLAttributes<HTMLSpanElement> & {
  tone?: "neutral" | "blue" | "emerald" | "amber" | "rose" | "cyan";
}) {
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-xs font-semibold",
        tone === "neutral" && "bg-[#2e2a26] text-[#d8d0c8]",
        tone === "blue" && "bg-accent/15 text-accent-soft",
        tone === "emerald" && "bg-[#10B981]/15 text-[#34D399]",
        tone === "amber" && "bg-[#F59E0B]/15 text-[#FBBF24]",
        tone === "rose" && "bg-[#EF4444]/15 text-[#F87171]",
        tone === "cyan" && "bg-[#06B6D4]/15 text-[#22D3EE]",
        className
      )}
      {...props}
    />
  );
}

export function Modal({
  open,
  onOpenChange,
  title,
  description,
  children,
  maxWidth = "max-w-lg",
  fullScreenMobile = false,
  hideHeader = false,
  contentClassName,
  bodyClassName,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  description?: string;
  children: React.ReactNode;
  maxWidth?: string;
  fullScreenMobile?: boolean;
  hideHeader?: boolean;
  contentClassName?: string;
  bodyClassName?: string;
}) {
  useBackHandler(open, () => {
    onOpenChange(false);
    return true;
  });

  return (
    <DialogPrimitive.Root open={open} onOpenChange={onOpenChange}>
      <DialogPrimitive.Portal>
        <DialogPrimitive.Overlay className="anim-overlay fixed inset-0 z-50 bg-black/75 backdrop-blur-[3px]" />
        <DialogPrimitive.Content
          aria-describedby={undefined}
          className={cn(
            "fixed z-50 flex flex-col bg-[#151311] border border-white/[0.08] shadow-2xl shadow-black/80 focus:outline-none overflow-hidden",
            fullScreenMobile ? "anim-sheet" : "anim-modal",
            fullScreenMobile
              ? "inset-0 h-[100dvh] w-full rounded-none border-x-0 border-t-0 safe-pt safe-pb sm:inset-auto sm:h-auto sm:left-1/2 sm:top-1/2 sm:-translate-x-1/2 sm:-translate-y-1/2 sm:w-[94vw] sm:max-h-[90vh] sm:rounded-2xl sm:border sm:pt-0 sm:pb-0"
              : "left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 w-[94vw] max-h-[88dvh] rounded-2xl",
            maxWidth,
            contentClassName
          )}
        >
          {hideHeader ? (
            <DialogPrimitive.Title className="sr-only">{title}</DialogPrimitive.Title>
          ) : (
            <div className="flex items-center justify-between gap-3 border-b border-white/[0.08] px-4 sm:px-5 py-3.5 shrink-0 bg-[#100f0d]">
              <div className="flex items-center gap-2.5 min-w-0">
                {fullScreenMobile && (
                  <button
                    type="button"
                    onClick={() => onOpenChange(false)}
                    aria-label="Go back"
                    className="sm:hidden -ml-1 rounded-lg p-1.5 text-[#ece7e1] hover:text-white hover:bg-white/[0.08] transition-colors cursor-pointer shrink-0"
                  >
                    <ArrowLeft className="w-5 h-5" />
                  </button>
                )}
                <div className="min-w-0">
                  <DialogPrimitive.Title className="text-lg font-bold text-white truncate">
                    {title}
                  </DialogPrimitive.Title>
                  {description && (
                    <DialogPrimitive.Description className="text-xs text-[#a39a91] mt-0.5 line-clamp-2">
                      {description}
                    </DialogPrimitive.Description>
                  )}
                </div>
              </div>
              <DialogPrimitive.Close asChild>
                <button
                  aria-label="Close modal"
                  className="rounded-lg p-1.5 text-[#a39a91] hover:text-white hover:bg-white/[0.08] transition-colors cursor-pointer shrink-0"
                >
                  <X className="w-4 h-4" />
                </button>
              </DialogPrimitive.Close>
            </div>
          )}
          <div
            className={cn(
              "min-h-0 min-w-0 flex-1 overflow-y-auto overflow-x-hidden px-4 sm:px-5 py-4 overscroll-contain",
              bodyClassName
            )}
          >
            {children}
          </div>
        </DialogPrimitive.Content>
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
  );
}

/** Asks before something that cannot be undone. */
export function ConfirmModal({
  open,
  onOpenChange,
  title,
  description,
  confirmLabel = "Delete",
  onConfirm,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  description: string;
  confirmLabel?: string;
  onConfirm: () => Promise<void> | void;
}) {
  const [busy, setBusy] = useState(false);
  return (
    <Modal open={open} onOpenChange={onOpenChange} title={title} maxWidth="max-w-sm">
      <p className="text-sm text-[#d8d0c8]">{description}</p>
      <div className="mt-5 flex justify-end gap-2">
        <Button variant="secondary" onClick={() => onOpenChange(false)}>
          Cancel
        </Button>
        <Button
          variant="danger"
          disabled={busy}
          onClick={async () => {
            setBusy(true);
            try {
              await onConfirm();
              onOpenChange(false);
            } finally {
              setBusy(false);
            }
          }}
        >
          {confirmLabel}
        </Button>
      </div>
    </Modal>
  );
}

interface ToastAction {
  label: string;
  onClick: () => void;
}

interface ToastItem {
  id: number;
  message: string;
  tone: "success" | "error" | "info";
  action?: ToastAction;
}

const ToastContext = createContext<{
  toast: (message: string, tone?: "success" | "error" | "info", action?: ToastAction) => void;
}>({ toast: () => {} });

export function ToastProvider({ children }: { children: React.ReactNode }) {
  const [items, setItems] = useState<ToastItem[]>([]);

  const toast = useCallback((message: string, tone: "success" | "error" | "info" = "info", action?: ToastAction) => {
    const id = Date.now() + Math.floor(Math.random() * 1000);
    setItems((prev) => [...prev.slice(-3), { id, message, tone, action }]);
    setTimeout(() => {
      setItems((prev) => prev.filter((item) => item.id !== id));
    }, action ? 6000 : 3400);
  }, []);
  const dismiss = (id: number) => setItems((prev) => prev.filter((item) => item.id !== id));

  return (
    <ToastContext.Provider value={{ toast }}>
      {children}
      <div className="fixed top-3 inset-x-3 sm:inset-x-auto sm:right-4 z-[80] flex flex-col gap-2 pointer-events-none sm:max-w-sm safe-pt">
        {items.map((item) => (
          <div
            key={item.id}
            className={cn(
              "pointer-events-auto animate-slide-down flex items-center gap-2.5 rounded-2xl px-4 py-3 text-sm font-semibold shadow-xl border backdrop-blur-md",
              item.tone === "success" && "bg-[#1d1a17]/95 border-[#10B981]/30 text-[#6EE7B7]",
              item.tone === "error" && "bg-[#2A1219]/95 border-[#F43F5E]/35 text-[#FDA4AF]",
              item.tone === "info" && "bg-[#151311]/95 border-white/15 text-[#f6f3ef]"
            )}
          >
            {item.tone === "success" && <CheckCircle2 className="w-4 h-4 shrink-0" />}
            {item.tone === "error" && <AlertCircle className="w-4 h-4 shrink-0" />}
            {item.tone === "info" && <Info className="w-4 h-4 shrink-0 text-accent" />}
            <span className="flex-1">{item.message}</span>
            {item.action && (
              <button
                type="button"
                onClick={() => {
                  item.action!.onClick();
                  dismiss(item.id);
                }}
                className="ml-2 rounded-lg px-2 py-1 text-xs font-bold uppercase tracking-wide text-accent hover:bg-white/[0.08] cursor-pointer"
              >
                {item.action.label}
              </button>
            )}
          </div>
        ))}
      </div>
    </ToastContext.Provider>
  );
}

export function useToast() {
  return useContext(ToastContext);
}

export function Skeleton({ className }: { className?: string }) {
  return <div className={cn("animate-pulse rounded-lg bg-white/[0.06]", className)} aria-hidden />;
}

export function EmptyState({
  icon,
  title,
  description,
  action,
}: {
  icon: React.ReactNode;
  title: string;
  description: string;
  action?: React.ReactNode;
}) {
  return (
    <div className="flex flex-col items-center justify-center rounded-2xl border border-dashed border-white/[0.08] bg-[#151311]/50 px-6 py-8 text-center">
      <div className="mb-3 rounded-xl bg-[#1d1a18] p-3 text-[#a39a91]">{icon}</div>
      <h3 className="text-base font-bold text-white">{title}</h3>
      <p className="mt-1 max-w-sm text-sm text-[#a39a91]">{description}</p>
      {action && <div className="mt-4">{action}</div>}
    </div>
  );
}

export function PageHeader({
  title,
  titleAddon,
  actions,
  className,
  hideOnMobile,
}: {
  hideOnMobile?: boolean;
  title: string;
  titleAddon?: React.ReactNode;
  actions?: React.ReactNode;
  className?: string;
}) {
  return (
    <div className={cn("flex items-center justify-between gap-3 min-h-9", ((!actions && !titleAddon) || hideOnMobile) && "max-lg:hidden", className)}>
      <div className="flex items-center gap-2 min-w-0">
        <h1 className="hidden lg:block text-3xl font-extrabold tracking-tight text-white truncate">
          {title}
        </h1>
        {titleAddon}
      </div>
      {actions && <div className="flex items-center gap-1.5 shrink-0">{actions}</div>}
    </div>
  );
}

export function SegmentedTabs<T extends string>({
  items,
  value,
  onChange,
  fullWidthMobile = true,
  className,
}: {
  items: ReadonlyArray<{ id: T; label: string }>;
  value: T;
  onChange: (id: T) => void;
  fullWidthMobile?: boolean;
  className?: string;
}) {
  return (
    <div
      className={cn(
        "h-11 items-center gap-1 rounded-xl bg-[#151311] border border-white/[0.07] p-1",
        fullWidthMobile ? "grid sm:inline-flex w-full sm:w-fit" : "inline-flex w-fit",
        className
      )}
      style={
        fullWidthMobile
          ? { gridTemplateColumns: `repeat(${items.length}, minmax(0, 1fr))` }
          : undefined
      }
    >
      {items.map((item) => {
        const active = item.id === value;
        return (
          <button
            key={item.id}
            type="button"
            onClick={() => onChange(item.id)}
            className={cn(
              "h-full px-3 rounded-lg text-sm font-semibold transition-[background-color,color,transform] duration-200 cursor-pointer flex items-center justify-center whitespace-nowrap press",
              active
                ? "bg-accent text-on-accent shadow-sm"
                : "text-[#a39a91] hover:text-white"
            )}
          >
            {item.label}
          </button>
        );
      })}
    </div>
  );
}

export function Toggle({
  checked,
  onChange,
  disabled = false,
  ariaLabel,
  className,
}: {
  checked: boolean;
  onChange: (next: boolean) => void;
  disabled?: boolean;
  ariaLabel?: string;
  className?: string;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={ariaLabel}
      disabled={disabled}
      onClick={() => {
        if (!disabled) onChange(!checked);
      }}
      className={cn(
        "relative inline-flex h-7 w-12 shrink-0 items-center rounded-full transition-colors duration-200 focus:outline-none focus-visible:ring-2 focus-visible:ring-accent/60",
        checked ? "bg-accent" : "bg-[#3d3834]",
        disabled ? "opacity-50 cursor-not-allowed" : "cursor-pointer",
        className
      )}
    >
      <span
        className={cn(
          "inline-block h-5.5 w-5.5 transform rounded-full bg-white shadow-sm transition-transform duration-200",
          checked ? "translate-x-[23px]" : "translate-x-[3px]"
        )}
      />
    </button>
  );
}

