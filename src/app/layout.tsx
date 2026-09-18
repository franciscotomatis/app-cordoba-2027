import type { Metadata, Viewport } from "next";
import { Inter, JetBrains_Mono } from "next/font/google";
import "./globals.css";

const inter = Inter({
  variable: "--font-inter",
  subsets: ["latin"],
});

const jetbrains = JetBrains_Mono({
  variable: "--font-jetbrains",
  subsets: ["latin"],
});

export const metadata: Metadata = {
  title: "Multirriesgo Córdoba",
  description: "Gestión de lotes agrícolas asegurados",
  manifest: "/manifest.json",
  appleWebApp: { capable: true, title: "Multirriesgo", statusBarStyle: "black-translucent" },
  icons: { apple: "/apple-touch-icon.png" },
};

export const viewport: Viewport = {
  themeColor: "#e5007d",
  width: "device-width",
  initialScale: 1,
  // El perito usa la app con guantes y a pleno sol: que pueda agrandar.
  maximumScale: 5,
  // Deja que el contenido llegue hasta el borde real (notch/cámara incluidos)
  // en vez de dejar una franja negra; combinado con statusBarStyle
  // "black-translucent" es lo que da pantalla completa de verdad en iOS.
  viewportFit: "cover",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html
      lang="es"
      className={`${inter.variable} ${jetbrains.variable} h-full antialiased`}
    >
      <head>
        {/* Aplica el tema guardado antes del primer pintado para que no haya parpadeo. */}
        <script
          dangerouslySetInnerHTML={{
            __html: `try{var t=localStorage.getItem("tema");if(t==="light"||t==="dark")document.documentElement.setAttribute("data-theme",t);}catch(e){}`,
          }}
        />
      </head>
      <body className="h-full flex flex-col">{children}</body>
    </html>
  );
}
