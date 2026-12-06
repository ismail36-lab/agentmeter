import type { Metadata } from "next";
import "./globals.css";
import { ToastProvider } from "@/components/ui/Toast";

export const metadata: Metadata = {
  metadataBase: new URL("https://meterix.dev"),
  title: {
    default: "Meterix - LLM Telemetry & Cost Analytics",
    template: "%s | Meterix",
  },
  description:
    "Real-time LLM usage metering, token monitoring, prompt caching analytics, and budget guardrails for OpenAI, Anthropic, and Gemini.",
  alternates: {
    canonical: "/",
  },
  icons: {
    icon: "/icon.svg",
    shortcut: "/icon.svg",
    apple: "/icon.svg",
  },
  openGraph: {
    type: "website",
    locale: "en_US",
    url: "https://meterix.dev",
    siteName: "Meterix",
    title: "Meterix - LLM Telemetry & Cost Analytics",
    description:
      "Real-time LLM usage metering, token monitoring, prompt caching analytics, and budget guardrails for AI agents.",
  },
  twitter: {
    card: "summary_large_image",
    title: "Meterix - LLM Telemetry & Cost Analytics",
    description:
      "Real-time LLM usage metering, token monitoring, and budget guardrails for AI agents.",
  },
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en" className="dark w-full max-w-full overflow-x-hidden">
      <body className="bg-[#090d16] text-slate-100 antialiased min-h-screen w-full max-w-full overflow-x-hidden">
        <ToastProvider>{children}</ToastProvider>
      </body>
    </html>
  );
}
