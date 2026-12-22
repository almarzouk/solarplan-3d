'use client';

import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { useState, type FormEvent } from 'react';
import { api } from '@/lib/api';
import { useI18n } from '@/lib/i18n';
import { DEMO, homeOf, useSignedIn } from '@/lib/session';
import type { User } from '@/lib/types';
import { DemoLogins } from './demo-logins';
import { PageShell } from './shell';
import { Button, Card, ErrorNotice, TextField } from './ui';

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
    <PageShell narrow>
      <h1 className="mb-6 text-3xl font-bold sm:text-4xl">{register ? t('Konto anlegen', 'Create an account') : t('Anmelden', 'Sign in')}</h1>
      {!register && DEMO && (
        <section className="mb-8" aria-labelledby="demo">
          <h2 id="demo" className="mb-3 text-lg font-bold">{t('Demo mit einem Klick', 'One-click demo')}</h2>
          <DemoLogins next={next} />
        </section>
      )}
      <Card className="p-6">
        <form onSubmit={submit} className="grid gap-4">
          {register && <TextField label={t('Name', 'Name')} name="name" autoComplete="name" required minLength={2} maxLength={120} />}
          <TextField label={t('E-Mail', 'E-mail')} name="email" type="email" autoComplete="email" required />
          <TextField label={t('Passwort', 'Password')} name="password" type="password" autoComplete={register ? 'new-password' : 'current-password'} required minLength={register ? 10 : 1} hint={register ? t('Mindestens 10 Zeichen', 'At least 10 characters') : undefined} />
          {!!error && <ErrorNotice error={error} />}
          <Button type="submit" busy={busy} className="justify-self-start">{register ? t('Konto anlegen', 'Create account') : t('Anmelden', 'Sign in')}</Button>
        </form>
        <p className="mt-5 text-sm text-muted">
          {register ? (
            <>
              {t('Schon registriert?', 'Already registered?')}{' '}
              <Link className="font-semibold text-petrol-700 underline" href={`/login${suffix}`}>{t('Anmelden', 'Sign in')}</Link>.{' '}
              {t('Demo-Seite: Alle Konten werden jede Nacht zurückgesetzt. Bitte keine echten Daten eingeben.', 'Demo site: all accounts are reset every night. Please do not enter real data.')}{' '}
              <Link className="underline" href="/datenschutz">{t('Datenschutz', 'Privacy')}</Link>
            </>
          ) : (
            <>
              {t('Noch kein Konto?', 'No account yet?')}{' '}
              <Link className="font-semibold text-petrol-700 underline" href={`/registrieren${suffix}`}>{t('Konto anlegen', 'Create an account')}</Link>
            </>
          )}
        </p>
      </Card>
    </PageShell>
  );
}
