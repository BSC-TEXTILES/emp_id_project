"use client";

import { useEffect } from "react";
import { initAuthRefreshInterceptor } from "@/lib/auth-client";

export function TokenRefreshProvider() {
  useEffect(() => {
    const cleanup = initAuthRefreshInterceptor();
    return () => {
      if (cleanup) cleanup();
    };
  }, []);

  return null;
}
