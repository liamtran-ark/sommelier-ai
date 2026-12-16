import type { Metadata } from "next";
import { Inter, Playfair_Display } from "next/font/google";
import Script from "next/script";
import "./globals.css";

/* only /chat and /admin use these two; without preload the landing page does not download them */
const inter = Inter({
  subsets: ["latin", "vietnamese"],
  variable: "--font-inter",
  preload: false,
});

const playfair = Playfair_Display({
  subsets: ["latin", "vietnamese"],
  variable: "--font-playfair",
  preload: false,
});

export const metadata: Metadata = {
  title: "Nha Chat Sommelier | AI Tư vấn Rượu vang",
  description: "Trò chuyện với Sommelier AI để tìm chai vang hoàn hảo cho bữa tiệc của bạn.",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="vi" className={`${inter.variable} ${playfair.variable}`}>
      <body className="font-sans bg-brand-cream text-brand-text text-sm">
        <Script id="ms-clarity" strategy="afterInteractive">
          {`(function(c,l,a,r,i,t,y){
            c[a]=c[a]||function(){(c[a].q=c[a].q||[]).push(arguments)};
            t=l.createElement(r);t.async=1;t.src="https://www.clarity.ms/tag/"+i;
            y=l.getElementsByTagName(r)[0];y.parentNode.insertBefore(t,y);
          })(window, document, "clarity", "script", "x02vw7q5iy");`}
        </Script>
        {children}
      </body>
    </html>
  );
}
