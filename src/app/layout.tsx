import type { Metadata } from 'next';
import './globals.css';
import { LanguageProvider } from '@/context/LanguageContext';
import { ThemeProvider } from '@/context/ThemeContext';
import { AuthProvider } from '@/context/AuthContext';
import Navbar from '@/components/Navbar';
import Footer from '@/components/Footer';
import MedicalSafetyBanner from '@/components/MedicalSafetyBanner';
import BotpressWebchat from '@/components/BotpressWebchat';

export const metadata: Metadata = {
  title: 'Raha تك — From First Diagnosis to Full Recovery',
  description:
    'Raha تك (من التشخيص الأول حتى التعافي التام) — المنصة الرقمية المتخصصة الأولى للعلاج الطبيعي والتأهيل الحركي في مصر والشرق الأوسط.',
  icons: {
    icon: '/images/raha-logo.png',
    apple: '/images/raha-logo.png',
  },
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="ar" dir="rtl" suppressHydrationWarning>
      <head>
        <link rel="preconnect" href="https://fonts.googleapis.com" />
        <link rel="preconnect" href="https://fonts.gstatic.com" crossOrigin="anonymous" />
        <link
          rel="stylesheet"
          href="https://fonts.googleapis.com/css2?family=Cairo:wght@400;600;700;900&family=Inter:wght@400;500;600;700;800&display=swap"
        />
        <link
          rel="stylesheet"
          href="https://vdk-viber-runtime-prod.bot.botpress.host/edge/webchat.css"
        />
      </head>
      <body className="min-h-screen flex flex-col font-arabic bg-raha-warm-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 transition-colors">
        <LanguageProvider>
          <ThemeProvider>
            <AuthProvider>
              {/* Medical Safety Disclaimer Top Banner */}
              <MedicalSafetyBanner />
              {/* Official Responsive Navbar */}
              <Navbar />
              {/* Main Content Area */}
              <main className="flex-1">{children}</main>
              {/* Official Footer with 9 Specialties & Disclaimers */}
              <Footer />
            </AuthProvider>
          </ThemeProvider>
        </LanguageProvider>
        <BotpressWebchat />
      </body>
    </html>
  );
}
