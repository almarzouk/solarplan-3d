'use client';

import { HardHat, Home, Ruler, Settings } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { api } from '@/lib/api';
import { useI18n } from '@/lib/i18n';
import { homeOf, useSignedIn } from '@/lib/session';
import type { Role, User } from '@/lib/types';
import { ErrorNotice } from './ui';

export function DemoLogins({ next }: { next?: string }) {
  const { t } = useI18n();
  const router = useRouter();
  const signedIn = useSignedIn();
  const [busy, setBusy] = useState<Role | null>(null);
  const [error, setError] = useState<unknown>(null);
  const roles: [Role, string, string, typeof Home][] = [
    ['customer', t('Kundin', 'Customer'), t('Eigene Entwürfe und Ergebnisse', 'Own designs and results'), Home],
    ['planner', t('Planer', 'Planner'), t('Alle Entwürfe, Abstandsregeln, Tarife', 'All designs, spacing rules, tariffs'), Ruler],
    ['installer', t('Monteur', 'Installer'), t('Eigene Termine, keine Preise', 'Own appointments, no prices'), HardHat],
    ['admin', t('Verwaltung', 'Administration'), t('Katalog, Preise, Nutzer, Protokoll', 'Catalogue, prices, users, audit log'), Settings],
  ];
  const go = async (role: Role) => {
    setBusy(role);
    setError(null);
    try {
      signedIn(await api<User>('/auth/demo-login', { body: { role } }));
      router.push(role === 'customer' && next ? next : homeOf(role));
    } catch (e) {
      setError(e);
      setBusy(null);
    }
  };
  return (
    <div className="grid gap-3">
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-[repeat(auto-fit,minmax(13rem,1fr))]">
        {roles.map(([role, name, text, Icon]) => (
          <button key={role} type="button" disabled={!!busy} aria-busy={busy === role || undefined} onClick={() => go(role)} className="flex cursor-pointer items-start gap-3 rounded-2xl border border-line bg-white p-4 text-left transition-colors hover:border-petrol-600 disabled:opacity-60">
            <span className="grid size-10 shrink-0 place-items-center rounded-lg bg-petrol-50 text-petrol-700">
              <Icon className="size-5" aria-hidden />
            </span>
            <span>
              <span className="block font-semibold">{t(`Als ${name} ansehen`, `View as ${name.toLowerCase()}`)}</span>
              <span className="text-sm text-muted">{text}</span>
            </span>
          </button>
        ))}
      </div>
      {!!error && <ErrorNotice error={error} />}
    </div>
  );
}
