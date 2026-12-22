'use client';

import { useQuery } from '@tanstack/react-query';
import { ArrowRight, Pencil, Printer, Save } from 'lucide-react';
import Link from 'next/link';
import { useParams, useRouter } from 'next/navigation';
import { useState } from 'react';
import { ResultView } from '@/components/result-view';
import { PageShell } from '@/components/shell';
import { Button, Dialog, ErrorNotice, LinkButton, Loading, Notice, TextField } from '@/components/ui';
import { api } from '@/lib/api';
import { useI18n } from '@/lib/i18n';
import { useUser } from '@/lib/session';
import { useDesigner } from '@/lib/store';
import type { DesignSummary, Simulation } from '@/lib/types';

export default function Page() {
  const { id } = useParams<{ id: string }>();
  const { t } = useI18n();
  const router = useRouter();
  const { user } = useUser();
  const savedAs = useDesigner((s) => s.savedAs);
  const own = savedAs && !savedAs.order ? savedAs : null;
  const order = savedAs?.order && user && ['planner', 'admin'].includes(user.role) ? savedAs : null;
  const canSave = !user || user.role === 'customer' || !!order;
  const [open, setOpen] = useState(false);
  const q = useQuery({
    queryKey: ['simulation', id],
    queryFn: () => api<Simulation>(`/simulations/${id}`),
    refetchInterval: (x) => (x.state.data && ['queued', 'running'].includes(x.state.data.status) ? 1200 : false),
  });
  const sim = q.data;
  const edit = () => {
    useDesigner.getState().load(sim!.input, savedAs);
    router.push('/planer');
  };
  return (
    <PageShell>
      <div className="mb-9 flex flex-wrap items-end justify-between gap-5">
        <div>
          <h1 className="text-4xl font-extrabold sm:text-5xl">{t('Ihr Ergebnis', 'Your result')}</h1>
          {sim?.input.location.label && <p className="mt-2 text-lg text-muted">{sim.input.location.label}</p>}
        </div>
        {sim?.status === 'done' && (
          <div className="no-print flex flex-wrap gap-2">
            {canSave && (
              <Button onClick={() => setOpen(true)} className="sm:order-1">
                <Save className="size-4" aria-hidden /> {t('Speichern', 'Save')}
              </Button>
            )}
            <Button variant="secondary" onClick={edit}>
              <Pencil className="size-4" aria-hidden /> {t('Ändern', 'Edit')}
            </Button>
            <Button variant="secondary" icon onClick={() => window.print()} aria-label={t('Drucken', 'Print')} title={t('Drucken', 'Print')}>
              <Printer className="size-4.5" aria-hidden />
            </Button>
          </div>
        )}
      </div>
      {q.error ? (
        <ErrorNotice error={q.error} retry={() => void q.refetch()} />
      ) : !sim ? (
        <Loading />
      ) : sim.status === 'failed' ? (
        <Notice tone="error" title={t('Die Berechnung ist fehlgeschlagen.', 'The calculation failed.')} action={<Button small variant="secondary" onClick={edit}>{t('Zurück zum Planer', 'Back to the planner')}</Button>}>
          {sim.error === 'weather_unavailable'
            ? t('Die Wetterdaten sind gerade nicht erreichbar. Bitte versuchen Sie es in einigen Minuten noch einmal.', 'Weather data cannot be reached right now. Please try again in a few minutes.')
            : t('Ihr Entwurf ist noch da. Bitte versuchen Sie es noch einmal.', 'Your design is still there. Please try again.')}
        </Notice>
      ) : sim.status !== 'done' ? (
        <div role="status" className="grid justify-items-center gap-3 rounded-[2rem] bg-surface px-6 py-16 text-center sm:py-24">
          <svg viewBox="0 0 320 120" className="mb-5 w-full max-w-md overflow-visible" aria-hidden>
            <path d="M10 104C80 104 100 16 160 16S240 104 310 104Z" className="fill-ink/8" />
            <path d="M10 104C80 104 100 16 160 16S240 104 310 104" className="fill-none stroke-ink" strokeWidth="2.5" />
            <path d="M0 104H320" className="stroke-ink" strokeWidth="1.5" opacity="0.7" />
            <circle r="13" className="sun-run fill-sun stroke-ink" strokeWidth="2.5" />
          </svg>
          <p className="text-2xl font-bold text-balance [font-stretch:110%] sm:text-3xl">
            {sim.ahead > 0 ? t(`Noch ${sim.ahead} Berechnungen vor Ihnen …`, `${sim.ahead} calculations ahead of you …`) : t('Wir rechnen mehrere Wetterjahre in 15-Minuten-Schritten durch …', 'Calculating several weather years in 15-minute steps …')}
          </p>
          <p className="text-muted">{t('Das dauert meist unter einer Minute. Die Seite aktualisiert sich von selbst.', 'This usually takes less than a minute. The page updates by itself.')}</p>
        </div>
      ) : (
        <>
          <ResultView design={sim.input} result={sim.result!} />
          {canSave && !order && (
            <div className="no-print mt-20 flex flex-wrap items-center justify-between gap-x-10 gap-y-6 rounded-[2rem] bg-sun px-6 py-10 sm:px-10 sm:py-12">
              <div className="max-w-2xl">
                <h2 className="text-3xl font-extrabold sm:text-[2.6rem]">{t('Passt das Ergebnis zu Ihnen?', 'Does this work for you?')}</h2>
                <p className="mt-3 text-lg text-pretty">{t('Sichern Sie den Entwurf und fordern Sie ein Angebot dazu an. Eine Fachplanung prüft dann Ihr Dach.', 'Keep the design and request a quote for it. A specialist then checks your roof.')}</p>
              </div>
              <Button variant="dark" className="min-h-14 px-7 text-lg" onClick={() => setOpen(true)}>
                {t('Entwurf sichern', 'Keep this design')} <ArrowRight className="size-5" aria-hidden />
              </Button>
            </div>
          )}
        </>
      )}
      <Dialog title={order ? t(`Version für ${order.name}`, `Version for ${order.name}`) : t('Entwurf speichern', 'Save design')} open={open} onClose={() => setOpen(false)}>
        {!user ? (
          <div className="grid gap-4">
            <p>{t('Zum Speichern brauchen Sie ein Konto. Ihr Ergebnis bleibt solange erhalten.', 'You need an account to save. Your result is kept in the meantime.')}</p>
            <div className="flex flex-wrap gap-2">
              <LinkButton href={`/login?weiter=/ergebnis/${id}`}>{t('Anmelden', 'Sign in')}</LinkButton>
              <LinkButton variant="secondary" href={`/registrieren?weiter=/ergebnis/${id}`}>{t('Konto anlegen', 'Create account')}</LinkButton>
            </div>
          </div>
        ) : order && !user.is_demo ? (
          <OrderVersionForm simulation={id} order={order} />
        ) : user.is_demo ? (
          <Notice>{t('Das Demo-Konto kann nichts speichern. Planen und berechnen geht ohne Einschränkung.', 'The demo account cannot save. Planning and calculating work without limits.')}</Notice>
        ) : (
          <SaveForm simulation={id} savedAs={own} />
        )}
      </Dialog>
    </PageShell>
  );
}

function OrderVersionForm({ simulation, order }: { simulation: string; order: { id: string; name: string } }) {
  const { t } = useI18n();
  const router = useRouter();
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const save = async () => {
    setBusy(true);
    setError(null);
    try {
      await api(`/projects/${order.id}/versions`, { body: { simulation_id: simulation, name: order.name, note } });
      useDesigner.getState().set({ savedAs: null });
      router.push(`/team/vorgaenge/${order.id}`);
    } catch (e) {
      setError(e);
      setBusy(false);
    }
  };
  return (
    <form
      className="grid gap-4"
      onSubmit={(e) => {
        e.preventDefault();
        void save();
      }}
    >
      <TextField label={t('Was haben Sie geändert?', 'What did you change?')} hint={t('Die Kundin oder der Kunde liest diese Notiz.', 'The customer can read this note.')} required maxLength={500} value={note} onChange={(e) => setNote(e.target.value)} />
      {!!error && <ErrorNotice error={error} />}
      <Button type="submit" busy={busy} className="justify-self-start">{t('Neue Version speichern', 'Save new version')}</Button>
    </form>
  );
}

function SaveForm({ simulation, savedAs }: { simulation: string; savedAs: { id: string; name: string } | null }) {
  const { t } = useI18n();
  const router = useRouter();
  const [name, setName] = useState(savedAs?.name ?? '');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const save = async (asNew: boolean) => {
    if (!name.trim()) return;
    setBusy(true);
    setError(null);
    try {
      const path = savedAs && !asNew ? `/designs/${savedAs.id}/versions` : '/designs';
      const d = await api<DesignSummary>(path, { body: { simulation_id: simulation, name } });
      useDesigner.getState().set({ savedAs: { id: d.id, name: d.name } });
      router.push(`/konto/${d.id}`);
    } catch (e) {
      setError(e);
      setBusy(false);
    }
  };
  return (
    <form
      className="grid gap-4"
      onSubmit={(e) => {
        e.preventDefault();
        void save(false);
      }}
    >
      <TextField label={t('Name des Entwurfs', 'Name of the design')} required maxLength={120} value={name} onChange={(e) => setName(e.target.value)} placeholder={t('z. B. Unser Haus, Variante mit Speicher', 'e.g. Our house, version with battery')} />
      {!!error && <ErrorNotice error={error} />}
      <div className="flex flex-wrap gap-2">
        <Button type="submit" busy={busy}>{savedAs ? t('Als neue Version speichern', 'Save as new version') : t('Speichern', 'Save')}</Button>
        {savedAs && <Button variant="secondary" disabled={busy} onClick={() => void save(true)}>{t('Als eigenen Entwurf', 'As a separate design')}</Button>}
      </div>
      <p className="text-sm text-muted">
        <Link href="/datenschutz" className="link">{t('Wie wir gespeicherte Entwürfe behandeln', 'How we treat saved designs')}</Link>
      </p>
    </form>
  );
}
