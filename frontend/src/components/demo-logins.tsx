'use client';

import clsx from 'clsx';
import { ArrowRight, HardHat, Home, Ruler, Settings } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { api } from '@/lib/api';
import { useI18n } from '@/lib/i18n';
import { homeOf, useSignedIn } from '@/lib/session';
import type { Role, User } from '@/lib/types';
import { ErrorNotice } from './ui';

/** `tinted`: for a white page. */
export function DemoLogins({ next, tinted }: { next?: string; tinted?: boolean }) {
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
    <div className="grid content-start gap-3">
      <div className={clsx('grid divide-y overflow-hidden rounded-3xl', tinted ? 'divide-white bg-surface' : 'divide-line bg-white')}>
        {roles.map(([role, name, text, Icon]) => (
          <button key={role} type="button" disabled={!!busy} aria-busy={busy === role || undefined} onClick={() => go(role)} className="group flex cursor-pointer items-center gap-4 p-4 text-left transition-colors hover:bg-sun-soft focus-visible:-outline-offset-4 disabled:opacity-60 sm:gap-5 sm:p-5">
            <span className="grid size-12 shrink-0 place-items-center rounded-2xl bg-sun">
              <Icon className="size-5.5" aria-hidden />
            </span>
            <span className="grow">
              <span className="block text-lg leading-snug font-bold">{t(`Als ${name} ansehen`, `View as ${name.toLowerCase()}`)}</span>
              <span className="text-muted">{text}</span>
            </span>
            <ArrowRight className="size-5 shrink-0 transition-transform group-hover:translate-x-1" aria-hidden />
          </button>
        ))}
      </div>
      {!!error && <ErrorNotice error={error} />}
    </div>
  );
}
