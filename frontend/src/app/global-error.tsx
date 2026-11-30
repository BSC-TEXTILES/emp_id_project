"use client";

import { useEffect } from "react";

export default function GlobalError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  useEffect(() => {
    console.error("Global error:", error);
  }, [error]);

  return (
    <html lang="en">
      <body>
        <div style={{ minHeight: "100vh", display: "flex", alignItems: "center", justifyContent: "center", fontFamily: "sans-serif" }}>
          <div style={{ textAlign: "center", padding: "2rem" }}>
            <h2>System Error</h2>
            <p>A critical error occurred. Please reload the page.</p>
            <button
              onClick={() => reset()}
              style={{ marginTop: "1rem", padding: "0.5rem 1rem", backgroundColor: "#2563eb", color: "#fff", border: "none", borderRadius: "0.5rem", cursor: "pointer" }}
            >
              Reload Application
            </button>
          </div>
        </div>
      </body>
    </html>
  );
}
