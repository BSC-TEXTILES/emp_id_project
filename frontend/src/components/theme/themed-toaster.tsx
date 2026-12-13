"use client";

import { Toaster } from "sonner";
import { useTheme } from "./theme-provider";

/** Sonner toasts rendered in the active theme (rich colours stay readable in both). */
export function ThemedToaster() {
  const { resolved } = useTheme();
  return <Toaster position="top-right" richColors closeButton theme={resolved} />;
}
