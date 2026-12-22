'use client';

import { ArrowRight } from 'lucide-react';
import { useState } from 'react';
import { useI18n } from '@/lib/i18n';
import { DEMO } from '@/lib/session';
import { DemoLogins } from '../demo-logins';
import { Footer, Header } from '../shell';
import { LinkButton } from '../ui';
import { Accuracy } from './accuracy';
import { Figures } from './figures';
import { Stage, type Over } from './stage';

export function Landing() {
  const { t } = useI18n();
  const [over, setOver] = useState<Over>('bright');
  return (
    <div className="flex min-h-dvh flex-col">
      <Header over={over} />
      <main id="inhalt">
        <Stage onOver={setOver} />
        <Figures />
        <Business />
        <Accuracy />
        {DEMO && (
          <section className="bg-surface">
            <div className="mx-auto grid max-w-[88rem] gap-x-20 gap-y-10 px-4 py-20 sm:px-8 lg:grid-cols-[1fr_1.25fr] lg:py-28">
              <div>
                <h2 className="text-4xl font-extrabold lg:text-6xl">{t('Vom Entwurf bis aufs Dach', 'From design to rooftop')}</h2>
                <p className="mt-6 max-w-lg text-lg leading-relaxed">
                  {t('Angebot, technische Prüfung, Termin und Inbetriebnahme laufen im selben System. Sehen Sie es mit einem Klick aus vier Blickwinkeln. Demo-Konten können nichts verändern.', 'Quote, technical review, appointment and commissioning run in the same system. See it from four points of view with one click. Demo accounts cannot change anything.')}
                </p>
              </div>
              <DemoLogins />
            </div>
          </section>
        )}
      </main>
      <Footer invite />
    </div>
  );
}

function Business() {
  const { t } = useI18n();
  return (
    <section className="relative">
      <picture>
        <source media="(min-width: 64rem)" srcSet="/bilder/halle-1600.webp 1600w, /bilder/halle-2560.webp 2560w" sizes="100vw" width={2560} height={1244} />
        <img src="/bilder/halle-900.webp" width={900} height={900} loading="lazy" className="h-auto w-full lg:h-[max(38rem,48.6vw)] lg:object-cover lg:object-left" alt={t('3D-Modell einer Halle: Das Flachdach ist in Ost-West-Reihen mit Solarmodulen belegt, davor Tore und geparkte Fahrzeuge', '3D model of an industrial hall: solar modules in east-west rows on the flat roof, gates and parked vehicles in front')} />
      </picture>
      <div className="mx-auto max-w-[88rem] px-3 sm:px-8 lg:absolute lg:inset-0 lg:flex lg:items-center lg:justify-end">
        <div className="relative -mt-16 grid gap-4 rounded-3xl bg-white p-6 text-[1.05rem] leading-relaxed lg:mt-0 lg:max-w-[29rem] lg:p-9 lg:text-lg">
          <h2 className="text-3xl font-extrabold lg:text-5xl">{t('Auch für Hallen und Betriebe', 'For halls and businesses too')}</h2>
          <p>{t('Flachdächer belegen Sie in Reihen nach Süden oder nach Ost und West. Gerechnet wird mit Ihren Betriebszeiten oder mit dem Lastgang, den der Netzbetreiber als CSV-Datei liefert.', 'Cover flat roofs in rows facing south or east and west. The calculation uses your opening hours or the quarter-hour meter file from your grid operator.')}</p>
          <p className="font-semibold">{t('Im Bild: Flachdach 32 × 20 m, 222 Module, 99,9 kWp', 'Pictured: flat roof of 32 × 20 m, 222 modules, 99.9 kWp')}</p>
          <LinkButton href="/planer?gebaeude=halle" variant="dark" className="mt-1 w-fit">
            {t('Halle planen', 'Plan a hall')} <ArrowRight className="size-5" aria-hidden />
          </LinkButton>
        </div>
      </div>
    </section>
  );
}
