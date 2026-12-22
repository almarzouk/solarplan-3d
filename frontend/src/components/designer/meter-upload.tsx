'use client';

import { useMutation } from '@tanstack/react-query';
import { FileUp } from 'lucide-react';
import { useRef, useState } from 'react';
import { api } from '@/lib/api';
import { num } from '@/lib/format';
import { useI18n } from '@/lib/i18n';
import { useDesigner } from '@/lib/store';
import { Button, Choice, ErrorNotice, Notice } from '../ui';

interface Meter {
  id: string;
  annual_kwh: number;
  peak_kw: number;
  filled: number;
  first: string;
  last: string;
  average_day: number[];
  expires_at: string;
}

export function MeterUpload() {
  const { t, locale } = useI18n();
  const { design, change } = useDesigner();
  const [unit, setUnit] = useState<'kw' | 'kwh'>('kw');
  const input = useRef<HTMLInputElement>(null);
  const up = useMutation({
    mutationFn: (file: File) => {
      const body = new FormData();
      body.set('file', file);
      body.set('unit', unit);
      return api<Meter>('/meter-uploads', { body });
    },
    onSuccess: (m) => change((d) => ({ ...d, demand: { ...d.demand, kind: 'meter', meter_id: m.id, annual_kwh: Math.max(500, m.annual_kwh) } })),
  });
  const active = design.demand.kind === 'meter';
  const m = up.data;
  const day = (s: string) => new Date(s).toLocaleDateString(locale === 'de' ? 'de-DE' : 'en-GB', { timeZone: 'Europe/Berlin' });
  const top = m ? Math.max(...m.average_day) : 1;

  return (
    <div className="grid gap-3 rounded-xl border border-line p-3">
      <p className="text-sm">
        {t('CSV-Datei Ihres Netzbetreibers mit 15-Minuten-Werten eines ganzen Jahres, höchstens 4 MB.', 'CSV file from your grid operator with 15-minute values for a whole year, at most 4 MB.')}{' '}
        <a href="/api/v1/meter-uploads/example.csv" className="font-semibold text-petrol-700 underline">
          {t('Beispieldatei laden', 'Download an example')}
        </a>
      </p>
      <Choice legend={t('Werte in der Datei', 'Values in the file')} value={unit} onChange={setUnit} options={[{ value: 'kw', label: t('Leistung in kW', 'Power in kW') }, { value: 'kwh', label: t('Energie in kWh', 'Energy in kWh') }]} />
      <input ref={input} type="file" accept=".csv,.txt,text/csv" className="sr-only" tabIndex={-1} aria-label={t('Lastgang als CSV-Datei', 'Load profile as CSV file')} onChange={(e) => { const f = e.target.files?.[0]; if (f) up.mutate(f); e.target.value = ''; }} />
      <Button variant="secondary" busy={up.isPending} onClick={() => input.current?.click()}>
        <FileUp className="size-5" aria-hidden /> {active ? t('Andere Datei wählen', 'Choose another file') : t('CSV-Datei wählen', 'Choose a CSV file')}
      </Button>
      {up.error && <ErrorNotice error={up.error} />}
      {active && (
        <Notice tone="ok" title={t(`${num(design.demand.annual_kwh, locale, 0)} kWh im Jahr`, `${num(design.demand.annual_kwh, locale, 0)} kWh per year`)}>
          {m && (
            <>
              <p>
                {day(m.first)} – {day(m.last)}, {t('höchste Leistung', 'peak power')} {num(m.peak_kw, locale, 1)} kW.
                {m.filled > 4 && ` ${t(`${m.filled} fehlende Werte sind aus der Nachbarwoche ergänzt.`, `${m.filled} missing values were filled from the neighbouring week.`)}`}
              </p>
              <svg viewBox="0 0 240 44" className="mt-2 w-full" role="img" aria-label={t('Durchschnittlicher Tagesverlauf', 'Average day')}>
                {m.average_day.map((v, i) => (
                  <rect key={i} x={i * 10 + 1} width={8} y={32 - (v / top) * 32} height={(v / top) * 32} rx={1} fill="#0f6b70" />
                ))}
                {[0, 6, 12, 18].map((h) => (
                  <text key={h} x={h * 10 + 1} y={43} fontSize={9} fill="#46585f">{`${h}:00`}</text>
                ))}
              </svg>
            </>
          )}
        </Notice>
      )}
      <p className="text-xs text-muted">{t('Wir speichern nur die Werte, nicht die Datei: ohne Konto 24 Stunden, mit Konto 30 Tage.', 'We keep only the values, not the file: 24 hours without an account, 30 days with one.')}</p>
    </div>
  );
}
