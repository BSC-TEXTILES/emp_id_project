"use client";

import { forwardRef, useId } from "react";
import { cn } from "@/lib/utils";

interface SwitchProps extends Omit<React.InputHTMLAttributes<HTMLInputElement>, "onChange"> {
  label?: string;
  onChange?: (checked: boolean) => void;
}

export const Switch = forwardRef<HTMLInputElement, SwitchProps>(
  ({ className, label, id, onChange, disabled, ...props }, ref) => {
    const generatedId = useId();
    const switchId = id ?? `switch-${generatedId}`;

    return (
      <label className={cn("inline-flex items-center gap-3 cursor-pointer", disabled && "cursor-not-allowed opacity-60", className)}>
        <input
          type="checkbox"
          ref={ref}
          id={switchId}
          disabled={disabled}
          className="sr-only peer"
          onChange={(e) => onChange?.(e.target.checked)}
          {...props}
        />
        <span className="relative inline-flex h-6 w-11 flex-shrink-0 items-center rounded-full border-2 border-slate-300 bg-slate-200 transition-colors peer-checked:border-brand-600 peer-checked:bg-brand-600 peer-checked:[&>span]:translate-x-5 peer-focus-visible:outline-none peer-focus-visible:ring-2 peer-focus-visible:ring-brand-500 peer-focus-visible:ring-offset-2">
          <span className="pointer-events-none inline-block h-4 w-4 translate-x-0.5 transform rounded-full bg-raw-white shadow transition-transform" />
        </span>
        {label && <span className="text-sm font-medium text-slate-900">{label}</span>}
      </label>
    );
  }
);

Switch.displayName = "Switch";