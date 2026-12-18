"use client";

import * as TabsPrimitive from "@radix-ui/react-tabs";
import { cn } from "@bsc/backend/lib/utils";

export const Tabs = TabsPrimitive.Root;

export function TabsList({ children, className }: { children: React.ReactNode; className?: string }) {
  return (
    <TabsPrimitive.List
      className={cn("flex gap-1 overflow-x-auto border-b border-slate-200 px-2", className)}
    >
      {children}
    </TabsPrimitive.List>
  );
}

export function TabsTrigger({ value, children }: { value: string; children: React.ReactNode }) {
  return (
    <TabsPrimitive.Trigger
      value={value}
      className="-mb-px whitespace-nowrap border-b-2 border-transparent px-3 py-2.5 text-sm font-medium text-slate-500 transition-colors duration-fast hover:text-slate-900 data-[state=active]:border-brand-600 data-[state=active]:text-slate-900"
    >
      {children}
    </TabsPrimitive.Trigger>
  );
}

export function TabsContent({ value, children, className }: { value: string; children: React.ReactNode; className?: string }) {
  return (
    <TabsPrimitive.Content value={value} className={cn("focus:outline-none data-[state=active]:animate-fade-in", className)}>
      {children}
    </TabsPrimitive.Content>
  );
}
