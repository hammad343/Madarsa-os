import type { Metadata, Viewport } from "next";
import { Noto_Naskh_Arabic, Noto_Nastaliq_Urdu } from "next/font/google";
import "./globals.css";

// Urdu-first fonts. display=swap = text renders immediately in a fallback
// font, never a render-blocking white screen (the demo's white-screen bug).
const nastaliq = Noto_Nastaliq_Urdu({
  subsets: ["arabic"],
  weight: ["400", "700"],
  display: "swap",
  variable: "--font-nastaliq",
});

const naskh = Noto_Naskh_Arabic({
  subsets: ["arabic"],
  weight: ["400", "500", "600", "700"],
  display: "swap",
  variable: "--font-naskh",
});

export const metadata: Metadata = {
  title: "مدرسہ OS — Madrasa OS",
  description: "Fund-separated madrasa management — Urdu-first, zakat lock, receipts, fees, Hifz, payroll, masjid.",
};

export const viewport: Viewport = {
  themeColor: "#0f766e",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="ur" dir="rtl" className={`${nastaliq.variable} ${naskh.variable}`}>
      <body className="font-urdu bg-stone-50 text-stone-900 min-h-screen">
        {/* Boot splash: visible on first paint, removed by the inline script
            below once the page loads (and by React on mount as a backup). */}
        <div id="boot-splash" role="status" aria-label="کھل رہا ہے">
          <div className="spinner" aria-hidden="true" />
          <p>مدرسہ OS کھل رہا ہے…</p>
        </div>
        <script
          dangerouslySetInnerHTML={{
            __html: `(function(){function hide(){var s=document.getElementById('boot-splash');if(s)s.style.display='none';}if(document.readyState==='complete'){hide();}else{window.addEventListener('load',function(){setTimeout(hide,150);});}setTimeout(hide,8000);})();`,
          }}
        />
        {children}
      </body>
    </html>
  );
}
