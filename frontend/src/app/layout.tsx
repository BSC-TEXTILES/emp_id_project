import type { Metadata } from "next";
import { Toaster } from "sonner";
import { getI18n } from "@/lib/i18n/server";
import { I18nProvider } from "@/components/i18n/i18n-provider";
import { TokenRefreshProvider } from "@/components/auth/token-refresh-provider";
import { GlobalErrorMonitor } from "@/components/error-tracking/global-error-monitor";
import "./globals.css";

export const metadata: Metadata = {
  title: "BSC Textiles — Employee Management",
  description: "Employee management and digital employee records system for BSC Textiles.",
  robots: { index: false, follow: false },
};

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  const { locale, messages } = await getI18n();

  return (
    <html lang={locale} suppressHydrationWarning>
      <body>
        <I18nProvider locale={locale} messages={messages}>
          {children}
        </I18nProvider>
        <TokenRefreshProvider />
        <GlobalErrorMonitor />
        <Toaster position="top-right" richColors closeButton />
      </body>
    </html>
  );
}
