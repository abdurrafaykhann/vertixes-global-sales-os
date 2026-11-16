import type { Metadata } from "next";
import { Instrument_Sans, Geist_Mono } from "next/font/google";
import "./globals.css";

const uiSans = Instrument_Sans({
  variable: "--font-ui",
  subsets: ["latin"],
});

// Applies a saved explicit theme before first paint, so a returning visitor who chose the
// other theme never sees a flash of the system theme. Wrapped in try/catch: storage can be
// unavailable (private windows, blocked site data) and the page must still render.
const THEME_INIT = `try{var t=localStorage.getItem("theme");if(t==="light"||t==="dark")document.documentElement.setAttribute("data-theme",t)}catch(e){}`;

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
});

export const metadata: Metadata = {
  title: "Vertixes Global — Sales & Agency OS",
  description: "Internal AI-powered sales and agency operating system.",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html
      lang="en"
      suppressHydrationWarning
      className={`${uiSans.variable} ${geistMono.variable} h-full antialiased`}
    >
      <head>
        <script dangerouslySetInnerHTML={{ __html: THEME_INIT }} />
      </head>
      <body className="min-h-full flex flex-col">{children}</body>
    </html>
  );
}
