'use client';

import { useRouter } from 'next/navigation';
import { useState, type FormEvent } from 'react';
import { DesignList } from '@/components/design-list';
import { CustomerOrders } from '@/components/orders/order-list';
import { Guard } from '@/components/guard';
import { PageShell } from '@/components/shell';
import { Button, Card, ErrorNotice, LinkButton, Notice, TextField } from '@/components/ui';
import { api } from '@/lib/api';
import { useI18n } from '@/lib/i18n';
import { useSignedIn } from '@/lib/session';

export default function Page() {
  const { t } = useI18n();
  return (
    <PageShell>
      <Guard roles={['customer']}>
        {(u) => (
          <div className="grid gap-10">
            <section>
              <div className="mb-6 flex flex-wrap items-end justify-between gap-3">
                <h1 className="text-3xl font-bold sm:text-4xl">{t('Meine Entwürfe', 'My designs')}</h1>
                <LinkButton href="/planer">{t('Neuer Entwurf', 'New design')}</LinkButton>
              </div>
              <DesignList base="/konto" />
            </section>
            <section>
              <h2 className="mb-3 text-2xl font-bold">{t('Meine Vorgänge', 'My orders')}</h2>
              <CustomerOrders />
            </section>
            <section className="max-w-xl">
              <h2 className="mb-3 text-xl font-bold">{t('Konto', 'Account')}</h2>
              <Card>
                <p className="font-semibold">{u.name}</p>
                <p className="text-muted">{u.email}</p>
                {u.is_demo ? <div className="mt-4"><Notice>{t('Demo-Konto: nur ansehen, planen und rechnen.', 'Demo account: view, plan and calculate only.')}</Notice></div> : <DeleteAccount />}
              </Card>
            </section>
          </div>
        )}
      </Guard>
    </PageShell>
  );
}

function DeleteAccount() {
  const { t } = useI18n();
  const router = useRouter();
  const signedIn = useSignedIn();
  const [error, setError] = useState<unknown>(null);
  const [busy, setBusy] = useState(false);
  const submit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await api('/auth/delete-account', { body: Object.fromEntries(new FormData(e.currentTarget)) });
      signedIn(null);
      router.push('/');
    } catch (err) {
      setError(err);
      setBusy(false);
    }
  };
  return (
    <details className="mt-4 border-t border-line pt-3">
      <summary className="cursor-pointer text-sm font-semibold text-danger">{t('Konto und alle Entwürfe löschen', 'Delete account and all designs')}</summary>
      <form onSubmit={submit} className="mt-3 grid gap-3">
        <p className="text-sm text-muted">{t('Das lässt sich nicht rückgängig machen.', 'This cannot be undone.')}</p>
        <TextField label={t('Zur Bestätigung Ihr Passwort', 'Your password to confirm')} name="password" type="password" autoComplete="current-password" required />
        {!!error && <ErrorNotice error={error} />}
        <Button type="submit" variant="danger" busy={busy} className="justify-self-start">{t('Endgültig löschen', 'Delete permanently')}</Button>
      </form>
    </details>
  );
}
