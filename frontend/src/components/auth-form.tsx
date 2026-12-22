'use client';

import clsx from 'clsx';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { useState, type FormEvent } from 'react';
import { api } from '@/lib/api';
import { useI18n } from '@/lib/i18n';
import { DEMO, homeOf, useSignedIn } from '@/lib/session';
import type { User } from '@/lib/types';
import { DemoLogins } from './demo-logins';
import { Footer, Header } from './shell';
import { Button, ErrorNotice, TextField } from './ui';

/** Only paths of this site; anything else would be an open redirect. */
const safe = (p: string | null) => (p && /^\/(?![/\\])[\w\-/]*$/.test(p) ? p : undefined);

export function AuthForm({ mode }: { mode: 'login' | 'register' }) {
  const { t } = useI18n();
  const router = useRouter();
  const signedIn = useSignedIn();
  const next = safe(useSearchParams().get('weiter'));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const register = mode === 'register';
  const submit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const data = Object.fromEntries(new FormData(e.currentTarget)) as Record<string, string>;
    setBusy(true);
    setError(null);
    try {
      const u = await api<User>(register ? '/auth/register' : '/auth/login', { body: data });
      signedIn(u);
      router.push(u.role === 'customer' && next ? next : homeOf(u.role));
    } catch (err) {
      setError(err);
      setBusy(false);
    }
  };
  const suffix = next ? `?weiter=${next}` : '';
  return (
    <div className="flex min-h-dvh flex-col">
      <Header />
      <div className="grow lg:grid lg:grid-cols-[minmax(0,1fr)_minmax(0,1.1fr)]">
        <picture className="relative block max-lg:h-52 sm:max-lg:h-72">
          <source media="(min-width: 64rem)" srcSet="/bilder/abend-hoch.webp" width={1520} height={1900} />
          <img src="/bilder/abend-breit.webp" width={1216} height={640} alt="" className="absolute inset-0 size-full object-cover" />
        </picture>
        <main id="inhalt" className="mx-auto w-full max-w-xl px-4 py-10 sm:px-8 lg:py-16">
          <h1 className="text-4xl font-extrabold sm:text-5xl">{register ? t('Konto anlegen', 'Create an account') : t('Anmelden', 'Sign in')}</h1>
          {!register && DEMO && (
            <section className="mt-8" aria-labelledby="demo">
              <h2 id="demo" className="mb-3 text-lg font-bold">
                {t('Demo mit einem Klick', 'One-click demo')}
              </h2>
              <DemoLogins next={next} tinted />
            </section>
          )}
          {!register && DEMO && <h2 className="mt-10 mb-4 text-lg font-bold">{t('Mit eigenem Konto', 'With your own account')}</h2>}
          <form onSubmit={submit} className={clsx('grid gap-4', (register || !DEMO) && 'mt-8')}>
            {register && <TextField label={t('Name', 'Name')} name="name" autoComplete="name" required minLength={2} maxLength={120} />}
            <TextField label={t('E-Mail', 'E-mail')} name="email" type="email" autoComplete="email" required />
            <TextField label={t('Passwort', 'Password')} name="password" type="password" autoComplete={register ? 'new-password' : 'current-password'} required minLength={register ? 10 : 1} hint={register ? t('Mindestens 10 Zeichen', 'At least 10 characters') : undefined} />
            {!!error && <ErrorNotice error={error} />}
            <Button type="submit" variant={register ? 'primary' : 'dark'} busy={busy} className="mt-1 w-full">
              {register ? t('Konto anlegen', 'Create account') : t('Anmelden', 'Sign in')}
            </Button>
          </form>
          <p className="mt-6">
            {register ? t('Schon registriert?', 'Already registered?') : t('Noch kein Konto?', 'No account yet?')}{' '}
            <Link className="link font-semibold" href={`${register ? '/login' : '/registrieren'}${suffix}`}>
              {register ? t('Anmelden', 'Sign in') : t('Konto anlegen', 'Create an account')}
            </Link>
          </p>
          {register && (
            <p className="mt-6 max-w-prose border-t border-line pt-6 text-sm text-muted">
              {t('Demo-Seite: Alle Konten werden jede Nacht zurückgesetzt. Bitte keine echten Daten eingeben.', 'Demo site: all accounts are reset every night. Please do not enter real data.')}{' '}
              <Link className="link" href="/datenschutz">
                {t('Datenschutz', 'Privacy')}
              </Link>
            </p>
          )}
        </main>
      </div>
      <Footer />
    </div>
  );
}
