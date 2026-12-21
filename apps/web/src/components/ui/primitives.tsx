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
          "inline-flex items-center justify-center gap-1.5 rounded-xl font-medium transition-all duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0085FF]/60 disabled:opacity-50 disabled:pointer-events-none active:scale-[0.98] cursor-pointer select-none whitespace-nowrap",
          variant === "primary" && "bg-[#0085FF] text-white hover:bg-[#1A94FF] shadow-sm shadow-[#0085FF]/20",
          variant === "secondary" && "bg-[#1C1C1E] text-[#F5F5F7] hover:bg-[#262629] border border-white/[0.06]",
          variant === "outline" && "bg-transparent text-[#E5E5EA] border border-white/[0.12] hover:bg-white/[0.06]",
          variant === "ghost" && "bg-transparent text-[#8E8E93] hover:text-white hover:bg-white/[0.06]",
          variant === "danger" && "bg-[#1C1C1E] text-[#EF4444] hover:bg-[#2A1B1D] border border-white/[0.06]",
          variant === "success" && "bg-[#10B981] text-[#041A12] hover:bg-[#34D399] font-semibold",
          size === "sm" && "h-8 px-3 text-xs",
          size === "md" && "h-10 px-4 text-sm",
          size === "lg" && "h-11 px-5 text-sm font-semibold",
          size === "icon" && "h-9 w-9 p-0",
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
        "rounded-2xl bg-[#161618] border border-white/[0.07] shadow-sm",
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
        "w-full h-10 rounded-xl bg-[#1C1C1E] border border-white/[0.08] px-3 text-sm text-[#F5F5F7] placeholder:text-[#71717A] focus:outline-none focus:border-[#0085FF] focus:ring-1 focus:ring-[#0085FF]/35 transition-colors",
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
      "w-full rounded-xl bg-[#1C1C1E] border border-white/[0.08] px-3 py-2 text-sm text-[#F5F5F7] placeholder:text-[#71717A] focus:outline-none focus:border-[#0085FF] focus:ring-1 focus:ring-[#0085FF]/35 transition-colors resize-none",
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
      "w-full h-10 rounded-xl bg-[#1C1C1E] border border-white/[0.08] px-3 text-sm text-[#F5F5F7] focus:outline-none focus:border-[#0085FF] focus:ring-1 focus:ring-[#0085FF]/35 transition-colors",
      className
    )}
    {...props}
  />
));
SelectNative.displayName = "SelectNative";

export function Label({ className, ...props }: React.LabelHTMLAttributes<HTMLLabelElement>) {
  return (
    <label
      className={cn("block text-xs font-medium text-[#8E8E93] mb-1.5", className)}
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
        "inline-flex items-center gap-1 rounded-md px-2 py-0.5 text-[11px] font-medium tracking-wide",
        tone === "neutral" && "bg-[#2C2C2E] text-[#D4D4D8]",
        tone === "blue" && "bg-[#0085FF]/15 text-[#60A5FA]",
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
        <DialogPrimitive.Overlay className="fixed inset-0 z-50 bg-black/80 backdrop-blur-[2px] data-[state=open]:animate-in data-[state=closed]:animate-out" />
        <DialogPrimitive.Content
          aria-describedby={description ? undefined : undefined}
          className={cn(
            "fixed z-50 flex flex-col bg-[#161618] border border-white/[0.08] shadow-2xl shadow-black/80 focus:outline-none overflow-hidden",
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
            <div className="flex items-center justify-between gap-3 border-b border-white/[0.08] px-4 sm:px-5 py-3.5 shrink-0 bg-[#121214]">
              <div className="flex items-center gap-2.5 min-w-0">
                {fullScreenMobile && (
                  <button
                    type="button"
                    onClick={() => onOpenChange(false)}
                    aria-label="Go back"
                    className="sm:hidden -ml-1 rounded-lg p-1.5 text-[#E5E5EA] hover:text-white hover:bg-white/[0.08] transition-colors cursor-pointer shrink-0"
                  >
                    <ArrowLeft className="w-5 h-5" />
                  </button>
                )}
                <div className="min-w-0">
                  <DialogPrimitive.Title className="text-base font-semibold text-white truncate">
                    {title}
                  </DialogPrimitive.Title>
                  {description && (
                    <DialogPrimitive.Description className="text-xs text-[#8E8E93] mt-0.5 line-clamp-2">
                      {description}
                    </DialogPrimitive.Description>
                  )}
                </div>
              </div>
              <DialogPrimitive.Close asChild>
                <button
                  aria-label="Close modal"
                  className="rounded-lg p-1.5 text-[#8E8E93] hover:text-white hover:bg-white/[0.08] transition-colors cursor-pointer shrink-0"
                >
                  <X className="w-4 h-4" />
                </button>
              </DialogPrimitive.Close>
            </div>
          )}
          <div
            className={cn(
              "min-h-0 flex-1 overflow-y-auto px-4 sm:px-5 py-4 overscroll-contain",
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

interface ToastItem {
  id: number;
  message: string;
  tone: "success" | "error" | "info";
}

const ToastContext = createContext<{
  toast: (message: string, tone?: "success" | "error" | "info") => void;
}>({ toast: () => {} });

export function ToastProvider({ children }: { children: React.ReactNode }) {
  const [items, setItems] = useState<ToastItem[]>([]);

  const toast = useCallback((message: string, tone: "success" | "error" | "info" = "info") => {
    const id = Date.now() + Math.floor(Math.random() * 1000);
    setItems((prev) => [...prev.slice(-3), { id, message, tone }]);
    setTimeout(() => {
      setItems((prev) => prev.filter((item) => item.id !== id));
    }, 3400);
  }, []);

  return (
    <ToastContext.Provider value={{ toast }}>
      {children}
      <div className="fixed bottom-20 lg:bottom-5 right-4 z-[80] flex flex-col gap-2 pointer-events-none max-w-sm">
        {items.map((item) => (
          <div
            key={item.id}
            className={cn(
              "pointer-events-auto flex items-center gap-2.5 rounded-xl px-4 py-3 text-sm font-medium shadow-xl border backdrop-blur-md",
              item.tone === "success" && "bg-[#0F241D]/95 border-[#10B981]/30 text-[#6EE7B7]",
              item.tone === "error" && "bg-[#2A1219]/95 border-[#F43F5E]/35 text-[#FDA4AF]",
              item.tone === "info" && "bg-[#161618]/95 border-white/15 text-[#F5F5F7]"
            )}
          >
            {item.tone === "success" && <CheckCircle2 className="w-4 h-4 shrink-0" />}
            {item.tone === "error" && <AlertCircle className="w-4 h-4 shrink-0" />}
            {item.tone === "info" && <Info className="w-4 h-4 shrink-0 text-[#0085FF]" />}
            <span>{item.message}</span>
          </div>
        ))}
      </div>
    </ToastContext.Provider>
  );
}

export function useToast() {
  return useContext(ToastContext);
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
    <div className="flex flex-col items-center justify-center rounded-2xl border border-dashed border-white/[0.08] bg-[#161618]/50 px-6 py-8 text-center">
      <div className="mb-3 rounded-xl bg-[#1C1C1E] p-3 text-[#8E8E93]">{icon}</div>
      <h3 className="text-sm font-semibold text-white">{title}</h3>
      <p className="mt-1 max-w-sm text-xs text-[#8E8E93]">{description}</p>
      {action && <div className="mt-4">{action}</div>}
    </div>
  );
}

export function PageHeader({
  title,
  titleAddon,
  actions,
  className,
}: {
  title: string;
  titleAddon?: React.ReactNode;
  actions?: React.ReactNode;
  className?: string;
}) {
  return (
    <div className={cn("flex items-center justify-between gap-3 min-h-9", className)}>
      <div className="flex items-center gap-2 min-w-0">
        <h1 className="text-xl sm:text-2xl font-bold tracking-tight text-white truncate">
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
        "h-9 items-center gap-1 rounded-xl bg-[#161618] border border-white/[0.07] p-1",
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
              "h-full px-3 rounded-lg text-xs font-semibold transition-all cursor-pointer flex items-center justify-center whitespace-nowrap",
              active
                ? "bg-[#0085FF] text-white shadow-sm"
                : "text-[#8E8E93] hover:text-white"
            )}
          >
            {item.label}
          </button>
        );
      })}
    </div>
  );
}

export function HevySwitch({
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
        "relative inline-flex h-7 w-12 shrink-0 items-center rounded-full transition-colors duration-200 focus:outline-none focus-visible:ring-2 focus-visible:ring-[#0085FF]/60",
        checked ? "bg-[#0085FF]" : "bg-[#3A3A3C]",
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

