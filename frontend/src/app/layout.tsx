import type { Metadata, Viewport } from "next";
import localFont from "next/font/local";
import { cookies } from "next/headers";
import { getI18n } from "@/lib/i18n/server";
import { I18nProvider } from "@/components/i18n/i18n-provider";
import { TokenRefreshProvider } from "@/components/auth/token-refresh-provider";
import { GlobalErrorMonitor } from "@/components/error-tracking/global-error-monitor";
import { ThemeProvider } from "@/components/theme/theme-provider";
import { ThemedToaster } from "@/components/theme/themed-toaster";
import { THEME_COOKIE, THEME_INIT_SCRIPT, isThemePreference } from "@/lib/theme/config";
import "./globals.css";

// Inter (SIL Open Font License 1.1), served from the app so builds and offline
// deployments never fetch fonts. Variable weights 100–900, Latin + Latin Extended.
const inter = localFont({
  src: [
    { path: "./fonts/inter-latin.woff2", weight: "100 900", style: "normal" },
    { path: "./fonts/inter-latin-ext.woff2", weight: "100 900", style: "normal" },
  ],
  variable: "--font-inter",
  display: "swap",
  fallback: ["ui-sans-serif", "system-ui", "Segoe UI", "Roboto", "Arial", "sans-serif"],
});

export const metadata: Metadata = {
  title: "BSC Textiles — Employee Management",
  description: "Employee management and digital employee records system for BSC Textiles.",
  robots: { index: false, follow: false },
};

export const viewport: Viewport = {
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#f4f6f9" },
    { media: "(prefers-color-scheme: dark)", color: "#0f1624" },
  ],
};

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  const { locale, messages } = await getI18n();
  const stored = (await cookies()).get(THEME_COOKIE)?.value;
  const preference = isThemePreference(stored) ? stored : "system";

  // The theme class, data-theme and color-scheme on <html> are owned by the
  // head script (first paint) and ThemeProvider (switching). React must not
  // render them as props: a later router.refresh() would otherwise reconcile
  // them back to the server's view and undo a "system" resolution.
  return (
    <html lang={locale} suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: THEME_INIT_SCRIPT }} />
      </head>
      <body className={inter.variable}>
        <ThemeProvider initialPreference={preference}>
          <I18nProvider locale={locale} messages={messages}>
            {children}
          </I18nProvider>
          <TokenRefreshProvider />
          <GlobalErrorMonitor />
          <ThemedToaster />
        </ThemeProvider>
      </body>
    </html>
  );
}
