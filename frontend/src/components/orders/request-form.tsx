'use client';

import { useQueryClient } from '@tanstack/react-query';
import { useRouter } from 'next/navigation';
import { useState, type FormEvent } from 'react';
import { Button, Check, ErrorNotice, Notice, TextAreaField, TextField } from '@/components/ui';
import { api } from '@/lib/api';
import { useI18n } from '@/lib/i18n';
import type { Order } from '@/lib/orders';
import type { User } from '@/lib/types';

/** Asks for a quote for a saved design. The planner works with the stored version, nothing about it is sent from here. */
export function RequestForm({ design, address, user }: { design: string; address: string; user: User }) {
  const { t } = useI18n();
  const router = useRouter();
  const qc = useQueryClient();
  const [consent, setConsent] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const [, street = '', postcode = '', town = ''] = /^(.*?\d.*?),\s*(\d{5})\s+(.+)$/.exec(address) ?? [];
  if (user.is_demo) return <Notice>{t('Das Demo-Konto kann keine Anfrage senden. Unter „Meine Vorgänge“ sehen Sie Beispiele in jedem Stand.', 'The demo account cannot send a request. “My orders” shows examples at every stage.')}</Notice>;
  const submit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const body = { ...Object.fromEntries(new FormData(e.currentTarget)), design_id: design, consent };
    setBusy(true);
    setError(null);
    try {
      const o = await api<Order>('/projects', { body });
      await qc.invalidateQueries({ queryKey: ['orders'] });
      router.push(`/konto/vorgang/${o.id}`);
    } catch (err) {
      setError(err);
      setBusy(false);
    }
  };
  return (
    <form onSubmit={submit} className="grid gap-4">
      <p className="text-muted">{t('Wir prüfen Ihren Entwurf und senden Ihnen ein Angebot in Ihr Konto. Die Anfrage kostet nichts und bindet Sie nicht.', 'We check your design and send a quote to your account. The request is free and not binding.')}</p>
      <TextField label={t('Straße und Hausnummer der Anlage', 'Street and number of the site')} name="street" required minLength={3} maxLength={120} defaultValue={street} autoComplete="street-address" />
      <div className="grid gap-4 sm:grid-cols-[8rem_1fr]">
        <TextField label={t('Postleitzahl', 'Postcode')} name="postcode" required pattern="[0-9]{5}" title={t('Fünf Ziffern', 'Five digits')} inputMode="numeric" defaultValue={postcode} autoComplete="postal-code" />
        <TextField label={t('Ort', 'Town')} name="town" required minLength={2} maxLength={80} defaultValue={town} autoComplete="address-level2" />
      </div>
      <TextField label={t('Telefon für Rückfragen', 'Phone for questions')} name="phone" type="tel" required minLength={5} maxLength={40} pattern="[0-9 +\(\)\/\-]+" title={t('Ziffern, Leerzeichen und + ( ) / -', 'Digits, spaces and + ( ) / -')} defaultValue={user.phone} autoComplete="tel" />
      <TextAreaField label={t('Nachricht (freiwillig)', 'Message (optional)')} name="message" maxLength={1000} rows={3} />
      <Check checked={consent} onChange={setConsent} label={t('Meine Angaben dürfen für das Angebot verwendet werden.', 'My details may be used for the quote.')} hint={t('Planung und Verwaltung sehen Entwurf und Adresse. Mehr dazu in der Datenschutzerklärung.', 'Planners and administrators see the design and the address. See the privacy policy.')} />
      {!!error && <ErrorNotice error={error} />}
      <Button type="submit" busy={busy} disabled={!consent} className="justify-self-start">{t('Angebot anfordern', 'Request a quote')}</Button>
    </form>
  );
}
