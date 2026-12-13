"use client";

import { useEffect } from "react";
import { THEME_INIT_SCRIPT } from "@/lib/theme/config";

/*
 * Replaces the root layout after a fatal error, so the app stylesheet may be
 * unavailable: it carries its own minimal light/dark styles and re-applies the
 * saved theme with the same head script as the root layout.
 */
const STYLES = `
  :root { color-scheme: light; --bg: #f4f6f9; --card: #ffffff; --fg: #0f172a; --muted: #475569; --line: #e2e8f0; }
  html.dark { color-scheme: dark; --bg: #0f1624; --card: #161f30; --fg: #f1f5f9; --muted: #b4c0d0; --line: #2e3a51; }
  body { margin: 0; background: var(--bg); color: var(--fg); font-family: ui-sans-serif, system-ui, -apple-system, "Segoe UI", Roboto, sans-serif; }
  .ge-wrap { min-height: 100vh; display: flex; align-items: center; justify-content: center; padding: 1rem; }
  .ge-card { max-width: 28rem; text-align: center; padding: 2rem; background: var(--card); border: 1px solid var(--line); border-radius: 1rem; }
  .ge-card p { color: var(--muted); }
  .ge-btn { margin-top: 1rem; padding: 0.5rem 1rem; background: #1c5ed8; color: #ffffff; border: none; border-radius: 0.5rem; cursor: pointer; font-weight: 500; }
  .ge-btn:hover { background: #1e4daf; }
`;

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
    <html lang="en" suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: THEME_INIT_SCRIPT }} />
        <style dangerouslySetInnerHTML={{ __html: STYLES }} />
      </head>
      <body>
        <div className="ge-wrap">
          <div className="ge-card">
            <h2>System Error</h2>
            <p>A critical error occurred. Please reload the page.</p>
            <button type="button" onClick={() => reset()} className="ge-btn">
              Reload Application
            </button>
          </div>
        </div>
      </body>
    </html>
  );
}
