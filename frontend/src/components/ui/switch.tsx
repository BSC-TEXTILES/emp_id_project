"use client";

import { forwardRef } from "react";
import { cn } from "@/lib/utils";

interface SwitchProps extends Omit<React.InputHTMLAttributes<HTMLInputElement>, "onChange"> {
  label?: string;
  onChange?: (checked: boolean) => void;
}

export const Switch = forwardRef<HTMLInputElement, SwitchProps>(
  ({ className, label, id, onChange, ...props }, ref) => {
    const switchId = id || `switch-${Math.random().toString(36).substr(2, 9)}`;

    return (
      <label className={cn("flex items-center gap-3 cursor-pointer", className)}>
        <span className="relative inline-flex h-6 w-11 flex-shrink-0 items-center rounded-full border-2 border-slate-300 bg-slate-200 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500 focus-visible:ring-offset-2">
          <input
            type="checkbox"
            ref={ref}
            id={switchId}
            className="sr-only peer"
            onChange={(e) => onChange?.(e.target.checked)}
            {...props}
          />
          <span className="pointer-events-none inline-block h-4 w-4 transform rounded-full bg-white shadow ring-0 transition-transform peer-checked:translate-x-5 peer-checked:border-transparent" />
        </span>
        {label && <span className="text-sm font-medium text-slate-900">{label}</span>}
      </label>
    );
  }
);

Switch.displayName = "Switch";