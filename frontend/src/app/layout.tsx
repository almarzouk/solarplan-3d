import type { Metadata, Viewport } from 'next';
import { cookies } from 'next/headers';
import type { ReactNode } from 'react';
import { Providers } from '@/components/providers';
import './globals.css';

export const metadata: Metadata = {
  title: { default: 'SolarPlan 3D – Solaranlage in 3D planen und genau berechnen', template: '%s | SolarPlan 3D' },
  description: 'Haus oder Firmendach in 3D nachbauen, Module platzieren und Ertrag, Autarkie, Kosten und Ersparnis berechnen. Mit Verschattung, Speicher und echten Wetterdaten.',
};
export const viewport: Viewport = { themeColor: '#0a5156' };

export default async function RootLayout({ children }: { children: ReactNode }) {
  const locale = (await cookies()).get('sp_locale')?.value === 'en' ? 'en' : 'de';
  return (
    <html lang={locale}>
      <body>
        <Providers locale={locale}>{children}</Providers>
      </body>
    </html>
  );
}
