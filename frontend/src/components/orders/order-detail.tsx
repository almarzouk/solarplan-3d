'use client';

import { useQuery, useQueryClient } from '@tanstack/react-query';
import clsx from 'clsx';
import { BatteryCharging, CalendarPlus, ExternalLink, FileText, Grid2x2, Pencil, Zap } from 'lucide-react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState, type ReactNode } from 'react';
import { Badge, Button, buttonClass, Card, Check, Choice, Dialog, ErrorNotice, Loading, Notice, NumberField, PageHead, RoofPlan, SelectField, stepBar, TextAreaField, TextField } from '@/components/ui';
import { api } from '@/lib/api';
import { date, eur, num, pct } from '@/lib/format';
import { useI18n } from '@/lib/i18n';
import { daysUntil, methodText, STAGE, statusText, statusTone, type Order, type Quote } from '@/lib/orders';
import { useDesigner } from '@/lib/store';
import type { Design, User } from '@/lib/types';

type Act = (path: string, body: unknown) => Promise<boolean>;
interface Props {
  o: Order;
  act: Act;
  busy: boolean;
  demo: boolean;
}
const FileLink = ({ href, children }: { href: string; children: ReactNode }) => (
  <a href={`/api/v1${href}`} target="_blank" rel="noreferrer" className={buttonClass('secondary')}>
    <FileText className="size-4" aria-hidden /> {children}
  </a>
);

export function OrderDetail({ id, user, back }: { id: string; user: User; back: [string, string] }) {
  const { t, locale } = useI18n();
  const qc = useQueryClient();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const q = useQuery({ queryKey: ['order', id], queryFn: () => api<Order>(`/projects/${id}`) });
  if (q.error) return <ErrorNotice error={q.error} retry={() => void q.refetch()} />;
  if (!q.data) return <Loading />;
  const o = q.data;
  const act: Act = async (path, body) => {
    setBusy(true);
    setError(null);
    try {
      qc.setQueryData(['order', id], await api<Order>(`/projects/${id}/${path}`, { body }));
      await qc.invalidateQueries({ queryKey: ['orders'] });
      await qc.invalidateQueries({ queryKey: ['overview'] });
      return true;
    } catch (e) {
      setError(e);
      void q.refetch();
      return false;
    } finally {
      setBusy(false);
    }
  };
  const staff = user.role !== 'customer';
  const props = { o, act, busy, demo: user.is_demo };
  const quotes = [...o.quotes].reverse();
  return (
    <>
      <PageHead back={back} title={<>{t('Vorgang', 'Order')} <span className="whitespace-nowrap">{o.code}</span></>} badge={<Badge tone={statusTone(o.status)}>{statusText(o.status, t)}</Badge>} text={staff ? `${o.customer}, ${o.address}` : `${o.design}, ${o.address}`} />
      <Progress o={o} />
      {user.is_demo && <div className="mt-6"><Notice>{t('Demo-Konto: Sie sehen alle Schritte, speichern ist gesperrt.', 'Demo account: you can see every step, saving is locked.')}</Notice></div>}
      {!!error && <div className="mt-6"><ErrorNotice error={error} /></div>}
      <div className="mt-8 grid items-start gap-x-10 gap-y-8 xl:grid-cols-[minmax(0,1fr)_20rem]">
        <div className="grid gap-4">
          {staff ? <StaffSteps {...props} /> : <CustomerStep {...props} />}
          {quotes.map((x) => (
            <QuoteCard key={x.number} q={x} open={!staff && o.status === 'quoted' && x.status === 'sent'} {...props} />
          ))}
        </div>
        <Facts staff={staff} locale={locale} {...props} />
      </div>
    </>
  );
}

function Progress({ o }: { o: Order }) {
  const { t } = useI18n();
  const steps = [t('Anfrage', 'Request'), t('Prüfung', 'Review'), t('Angebot', 'Quote'), t('Auftrag', 'Order'), t('Montage', 'Installation'), t('In Betrieb', 'Running')];
  const at = STAGE[o.status];
  if (at < 0) return null;
  return (
    <ol className="grid grid-cols-6 gap-1.5 sm:gap-2" aria-label={t('Fortschritt', 'Progress')}>
      {steps.map((s, i) => (
        <li key={s} aria-current={i === at ? 'step' : undefined} className={clsx('text-sm', i === at ? 'font-bold' : 'text-muted')}>
          <span aria-hidden className={clsx('mb-2 block', stepBar(i, o.registered_at ? 6 : at))} />
          {/* On a phone only the current step has room for its name. */}
          <span className={clsx(i !== at && 'max-sm:sr-only', i > 3 && i === at && 'max-sm:float-right', 'whitespace-nowrap')}>{s}</span>
          {i < at && <span className="sr-only">, {t('erledigt', 'done')}</span>}
        </li>
      ))}
    </ol>
  );
}

/** `next`: it is the reader's turn. */
const Panel = ({ title, next, children }: { title: string; next?: boolean; children: ReactNode }) => (
  <section className={clsx('rounded-3xl p-5 sm:p-7', next ? 'bg-sun' : 'bg-surface')}>
    <h2 className="mb-3 text-2xl font-bold">{title}</h2>
    {children}
  </section>
);

function CustomerStep({ o, act, busy, demo }: Props) {
  const { t, locale } = useI18n();
  const [number, setNumber] = useState('');
  if (o.status === 'requested' || o.status === 'review')
    return (
      <Panel title={o.quotes.length ? t('Wir überarbeiten Ihr Angebot', 'We are revising your quote') : t('Wir prüfen Ihren Entwurf', 'We are checking your design')}>
        <p>
          {o.measured && !o.measured.matches
            ? t('Beim Aufmaß war Ihr Dach anders als im Entwurf. Wir passen die Planung an und senden Ihnen ein neues Angebot. Ein bereits angenommenes Angebot bleibt gültig, bis Sie dem neuen zustimmen.', 'Your roof turned out to differ from the design. We are adjusting the plan and will send a new quote. A quote you already accepted stays valid until you agree to the new one.')
            : t('Wir sehen uns Dach, Abstände und Zählerschrank an. Das Angebot erscheint hier.', 'We look at the roof, the clearances and the meter cabinet. The quote will appear here.')}
        </p>
      </Panel>
    );
  if (o.status === 'quoted')
    return o.quotes.at(-1)?.status === 'expired' ? (
      <Panel title={t('Das Angebot ist abgelaufen', 'The quote has expired')}>
        <p>{t('Wir erstellen Ihnen gern ein neues. Ihre Planerin oder Ihr Planer meldet sich bei Ihnen.', 'We are happy to prepare a new one. Your planner will get in touch.')}</p>
      </Panel>
    ) : (
      <Panel next title={t('Ihr Angebot ist da', 'Your quote is here')}>
        <p>{t('Lesen Sie das Angebot in Ruhe. Bis zum Ende der Frist können Sie es hier annehmen oder ablehnen.', 'Take your time to read the quote. You can accept or decline it here until it expires.')}</p>
      </Panel>
    );
  if (o.status === 'accepted')
    return (
      <Panel title={t('Danke für Ihren Auftrag', 'Thank you for your order')}>
        <p>{o.roof_confirmed ? t('Ihr Dach ist vermessen. Als Nächstes legen wir den Montagetermin fest.', 'Your roof has been measured. Next we set the installation date.') : t('Als Nächstes messen wir das Dach nach. Erst danach legen wir den Montagetermin fest.', 'Next we measure the roof. Only then do we set the installation date.')}</p>
      </Panel>
    );
  if (o.status === 'scheduled')
    return (
      <Panel title={o.starts_on === o.ends_on ? t(`Montage am ${date(o.starts_on!, locale)}`, `Installation on ${date(o.starts_on!, locale)}`) : t(`Montage vom ${date(o.starts_on!, locale)} bis ${date(o.ends_on!, locale)}`, `Installation from ${date(o.starts_on!, locale)} to ${date(o.ends_on!, locale)}`)}>
        <p>{t(`${o.installer} leitet die Montage. Bitte halten Sie die Zufahrt und den Zählerschrank frei.`, `${o.installer} leads the installation. Please keep the driveway and the meter cabinet clear.`)}</p>
      </Panel>
    );
  if (o.status !== 'commissioned')
    return (
      <Panel title={o.status === 'declined' ? t('Sie haben das Angebot abgelehnt', 'You declined the quote') : t('Dieser Vorgang ist beendet', 'This order is closed')}>
        {o.closed_reason && <p className="mb-2">{t('Grund', 'Reason')}: {o.closed_reason}</p>}
        <p className="text-muted">{t('Ihren Entwurf können Sie ändern und jederzeit neu anfragen.', 'You can change your design and ask again at any time.')}</p>
      </Panel>
    );
  const protocol = <FileLink href={`/projects/${o.id}/protocol.pdf`}>{t('Inbetriebnahmeprotokoll (PDF)', 'Commissioning protocol (PDF, German)')}</FileLink>;
  if (o.registered_at)
    return (
      <Panel title={t('Ihre Anlage läuft und ist eingetragen', 'Your system is running and registered')}>
        <p className="mb-5">
          {t(`Eingetragen am ${date(o.registered_at, locale)}`, `Registered on ${date(o.registered_at, locale)}`)}
          {o.registration_number && `, ${o.registration_number}`}.
        </p>
        {protocol}
      </Panel>
    );
  const left = daysUntil(o.registration_due!);
  return (
    <Panel next title={t('Jetzt im Marktstammdatenregister eintragen', 'Register your system now')}>
      <p className="text-lg font-bold">
        {left < 0
          ? t(`Die Frist ist am ${date(o.registration_due!, locale)} abgelaufen.`, `The deadline passed on ${date(o.registration_due!, locale)}.`)
          : t(`Frist: ${date(o.registration_due!, locale)}, ${left === 0 ? 'heute' : left === 1 ? 'noch 1 Tag' : `noch ${left} Tage`}`, `Deadline: ${date(o.registration_due!, locale)}, ${left === 0 ? 'today' : left === 1 ? '1 day left' : `${left} days left`}`)}
      </p>
      <p className="mt-2 max-w-prose text-pretty">
        {t('Betreiber müssen Anlage und Speicher innerhalb eines Monats nach der Inbetriebnahme selbst eintragen (§ 5 MaStRV). Ohne Eintrag kann die Einspeisevergütung gekürzt werden.', 'Operators must register the system and the battery themselves within one month of commissioning (section 5 MaStRV). Without it the feed-in payment can be reduced.')}
      </p>
      <div className="mt-5 flex flex-wrap gap-2">
        <a href="https://www.marktstammdatenregister.de" target="_blank" rel="noreferrer" className={buttonClass('dark')}>
          {t('Zum Register', 'Open the register')} <ExternalLink className="size-4" aria-hidden />
        </a>
        <a href={`/api/v1/projects/${o.id}/registration.ics`} className={buttonClass('secondary')}>
          <CalendarPlus className="size-4" aria-hidden /> {t('Frist in den Kalender', 'Add deadline to calendar')}
        </a>
        {protocol}
      </div>
      <form
        className="mt-6 grid gap-3 rounded-2xl bg-white p-5 sm:grid-cols-[1fr_auto] sm:items-end"
        onSubmit={(e) => {
          e.preventDefault();
          void act('registration', { number: number.trim().toUpperCase() });
        }}
      >
        <TextField label={t('MaStR-Nummer der Anlage (freiwillig)', 'MaStR number of the system (optional)')} placeholder="SEE900000000000" pattern="[sS][eE][eE][0-9]{12}" title={t('SEE und zwölf Ziffern', 'SEE and twelve digits')} value={number} onChange={(e) => setNumber(e.target.value)} />
        <Button type="submit" busy={busy} disabled={demo}>
          {t('Ich habe die Anlage eingetragen', 'I have registered the system')}
        </Button>
      </form>
    </Panel>
  );
}

function QuoteCard({ q, open, o, act, busy, demo }: Props & { q: Quote; open: boolean }) {
  const { t, locale } = useI18n();
  const [dialog, setDialog] = useState<'accept' | 'decline' | null>(null);
  const [sure, setSure] = useState(false);
  const [reason, setReason] = useState('');
  const { cost, figures } = q.data;
  const old = q.status !== 'sent' && q.status !== 'accepted';
  const label = { sent: t('offen', 'open'), expired: t('abgelaufen', 'expired'), accepted: t('angenommen', 'accepted'), declined: t('abgelehnt', 'declined'), replaced: t('ersetzt', 'replaced') }[q.status];
  const lines: Record<string, string> = {
    base: t('Planung, Gerüst, Elektroarbeiten, Netzanmeldung', 'Planning, scaffold, electrical work, grid registration'),
    pv: t('Module, Wechselrichter und Montage', 'Modules, inverter and installation'),
    flat_mount: t('Aufständerung Flachdach', 'Flat-roof mounting'),
    battery: t('Batteriespeicher', 'Battery'),
  };
  const parts: [typeof Zap, string][] = [
    [Grid2x2, `${q.data.module_count} × ${q.data.module.name}`],
    [Zap, q.data.inverter.name],
    ...(q.data.battery_kwh > 0 ? ([[BatteryCharging, `${t('Speicher', 'Battery')} ${num(q.data.battery_kwh, locale, 1)} kWh`]] as [typeof Zap, string][]) : []),
  ];
  return (
    <section className={clsx('rounded-3xl p-5 sm:p-7', old ? 'bg-surface' : 'ring-1 ring-line ring-inset')}>
      <div className="flex flex-wrap items-center gap-3">
        <h2 className="text-2xl font-bold">
          {t('Angebot', 'Quote')} {q.data.number}
        </h2>
        <Badge tone={q.status === 'accepted' ? 'ok' : q.status === 'sent' ? 'warn' : 'neutral'}>{label}</Badge>
      </div>
      <p className="mt-1.5 text-muted">
        {q.decided_at && q.status === 'accepted'
          ? t(`Angenommen am ${date(q.decided_at, locale)}. Preise und Entwurf Version ${q.data.design_version} sind damit festgeschrieben.`, `Accepted on ${date(q.decided_at, locale)}. Prices and design version ${q.data.design_version} are now fixed.`)
          : t(`Vom ${date(q.created_at, locale)}, gültig bis ${date(q.valid_until, locale)}, Entwurf Version ${q.data.design_version}`, `From ${date(q.created_at, locale)}, valid until ${date(q.valid_until, locale)}, design version ${q.data.design_version}`)}
      </p>
      {!old && (
        <div className="mt-6 grid gap-x-10 gap-y-7 md:grid-cols-[minmax(0,1.25fr)_minmax(0,1fr)]">
          <dl className="grid content-start">
            {cost.lines.map((l) => (
              <div key={l.key} className="flex justify-between gap-4 border-t border-line py-3">
                <dt>{lines[l.key]}</dt>
                <dd className="whitespace-nowrap">{eur(l.net, locale, 2)}</dd>
              </div>
            ))}
            <div className="flex justify-between gap-4 border-y border-line py-3 text-muted">
              <dt>{t(`Umsatzsteuer ${num(cost.vat_rate * 100, locale)} %`, `VAT ${num(cost.vat_rate * 100, locale)}%`)}</dt>
              <dd>{eur(cost.vat, locale, 2)}</dd>
            </div>
            <div className="flex flex-wrap items-baseline justify-between gap-x-4 pt-5">
              <dt className="text-lg font-bold">{t('Gesamtpreis', 'Total')}</dt>
              <dd className="figure-type text-4xl" data-testid="quote-total">
                {eur(cost.total, locale, 2)}
              </dd>
            </div>
          </dl>
          <div className="grid content-start gap-5">
            <ul className="grid gap-3">
              {parts.map(([Icon, text]) => (
                <li key={text} className="flex items-center gap-3 font-semibold">
                  <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-surface-2">
                    <Icon className="size-5" aria-hidden />
                  </span>
                  {text}
                </li>
              ))}
            </ul>
            <p className="text-pretty text-muted">
              {t(`Voraussichtlich ${num(figures.pv_kwh.mean, locale)} kWh im Jahr (${num(figures.pv_kwh.low, locale)} bis ${num(figures.pv_kwh.high, locale)}), Autarkie ${pct(figures.autarky.mean, locale)}. Schätzung, keine Garantie.`, `Expected ${num(figures.pv_kwh.mean, locale)} kWh a year (${num(figures.pv_kwh.low, locale)} to ${num(figures.pv_kwh.high, locale)}), self-sufficiency ${pct(figures.autarky.mean, locale)}. An estimate, not a guarantee.`)}
            </p>
          </div>
        </div>
      )}
      <div className="mt-6 flex flex-wrap gap-2">
        {open && (
          <>
            <Button disabled={demo} onClick={() => setDialog('accept')}>{t('Angebot annehmen', 'Accept the quote')}</Button>
            <Button variant="secondary" disabled={demo} onClick={() => setDialog('decline')}>{t('Ablehnen', 'Decline')}</Button>
          </>
        )}
        <FileLink href={`/projects/${o.id}/quotes/${q.number}/pdf`}>{t('Angebot als PDF', 'Quote as PDF (German)')}</FileLink>
      </div>
      <Dialog title={t('Angebot annehmen', 'Accept the quote')} open={dialog === 'accept'} onClose={() => setDialog(null)}>
        <div className="grid gap-4">
          <p>
            {t('Sie beauftragen die Anlage zum Gesamtpreis von', 'You order the system for a total of')} <strong>{eur(cost.total, locale, 2)}</strong>. {t('Bis das Dach vermessen ist, vereinbaren wir keinen Termin. Weicht es ab, brauchen wir Ihre Zustimmung zu einem neuen Angebot.', 'We set no date until the roof is measured. If it differs, we need your agreement to a new quote.')}
          </p>
          {q.data.segment === 'home' && <p className="text-sm text-muted">{t('Als Verbraucherin oder Verbraucher können Sie binnen 14 Tagen widerrufen.', 'As a consumer you can withdraw within 14 days.')}</p>}
          <Check checked={sure} onChange={setSure} label={t('Ich habe das Angebot als PDF gelesen.', 'I have read the quote as a PDF.')} />
          <div className="flex flex-wrap gap-2">
            <Button busy={busy} disabled={!sure} onClick={async () => { await act(`quotes/${q.number}/accept`, { pdf_sha256: q.pdf_sha256, confirm: true }); setDialog(null); }}>{t('Zahlungspflichtig beauftragen', 'Order with obligation to pay')}</Button>
            <Button variant="secondary" onClick={() => setDialog(null)}>{t('Zurück', 'Back')}</Button>
          </div>
        </div>
      </Dialog>
      <Dialog title={t('Angebot ablehnen', 'Decline the quote')} open={dialog === 'decline'} onClose={() => setDialog(null)}>
        <div className="grid gap-4">
          <TextAreaField label={t('Grund (freiwillig)', 'Reason (optional)')} maxLength={500} value={reason} onChange={(e) => setReason(e.target.value)} />
          <div className="flex flex-wrap gap-2">
            <Button variant="danger" busy={busy} onClick={async () => { await act(`quotes/${q.number}/decline`, { reason }); setDialog(null); }}>{t('Angebot ablehnen', 'Decline the quote')}</Button>
            <Button variant="secondary" onClick={() => setDialog(null)}>{t('Zurück', 'Back')}</Button>
          </div>
        </div>
      </Dialog>
    </section>
  );
}

function StaffSteps(p: Props) {
  const { o } = p;
  const { t, locale } = useI18n();
  const before = ['requested', 'review', 'quoted'].includes(o.status);
  return (
    <>
      {o.message && before && <Panel title={t('Nachricht', 'Message')}><p className="whitespace-pre-line">{o.message}</p></Panel>}
      {before && <Review {...p} />}
      {(before || o.status === 'accepted') && <Measure {...p} />}
      {before && <SendQuote {...p} />}
      {(o.status === 'accepted' || o.status === 'scheduled') && <Schedule key={o.starts_on ?? ''} {...p} />}
      {o.status === 'commissioned' && (
        <Panel title={t(`In Betrieb seit ${date(o.commissioned_on!, locale)}`, `Running since ${date(o.commissioned_on!, locale)}`)}>
          <p className="mb-4">
            {o.registered_at
              ? t(`Im Marktstammdatenregister eingetragen am ${date(o.registered_at, locale)}.`, `Registered on ${date(o.registered_at, locale)}.`)
              : t(`Die Kundin oder der Kunde muss die Anlage bis ${date(o.registration_due!, locale)} im Marktstammdatenregister eintragen.`, `The customer must register the system by ${date(o.registration_due!, locale)}.`)}
          </p>
          <FileLink href={`/projects/${o.id}/protocol.pdf`}>{t('Inbetriebnahmeprotokoll (PDF)', 'Commissioning protocol (PDF, German)')}</FileLink>
        </Panel>
      )}
      {(o.status === 'declined' || o.status === 'cancelled') && <Panel title={statusText(o.status, t)}><p>{o.closed_reason || t('Kein Grund angegeben.', 'No reason given.')}</p></Panel>}
    </>
  );
}

function Review({ o }: Props) {
  const { t } = useI18n();
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const open = async () => {
    setBusy(true);
    try {
      const v = await api<{ payload: Design }>(`/projects/${o.id}/design`);
      useDesigner.getState().load(v.payload, { id: o.id, name: o.code, order: true });
      router.push('/planer');
    } catch (e) {
      setError(e);
      setBusy(false);
    }
  };
  return (
    <Panel title={t('1. Entwurf prüfen', '1. Review the design')}>
      <p className="mb-4">{t(`Aktuell ist Version ${o.current_version}. Öffnen Sie sie im Planer, ändern und berechnen Sie sie dort. Speichern legt eine neue Version an.`, `Version ${o.current_version} is current. Open it in the planner, change and calculate it there. Saving creates a new version.`)}</p>
      {!!error && <div className="mb-3"><ErrorNotice error={error} /></div>}
      <div className="flex flex-wrap gap-2">
        <Button variant="secondary" busy={busy} onClick={open}><Pencil className="size-4" aria-hidden /> {t('Im Planer öffnen', 'Open in the planner')}</Button>
        <Link href={`/team/entwuerfe/${o.design_id}`} className={buttonClass('ghost')}>{t('Ergebnis ansehen', 'View the result')}</Link>
      </div>
    </Panel>
  );
}

function Measure({ o, act, busy, demo }: Props) {
  const { t, locale } = useI18n();
  const [matches, setMatches] = useState<'yes' | 'no'>('yes');
  const [method, setMethod] = useState('on_site');
  const [note, setNote] = useState('');
  const [again, setAgain] = useState(false);
  const m = o.measured;
  const title = o.status === 'accepted' ? t('Aufmaß des Dachs', 'Roof measurement') : t('2. Aufmaß des Dachs', '2. Roof measurement');
  if (m && !again)
    return (
      <Panel title={title}>
        <Notice tone={m.matches ? 'ok' : 'warn'} title={m.matches ? t(`Maße für Version ${m.version} bestätigt`, `Dimensions confirmed for version ${m.version}`) : t(`Abweichung bei Version ${m.version} gemeldet`, `Deviation reported for version ${m.version}`)}>
          {methodText(m.method, t)}, {m.by}, {date(m.at, locale)}{m.note && `. ${m.note}`}
        </Notice>
        {o.status === 'accepted' && !o.roof_confirmed && <p className="mt-3">{t('Der bestätigte Dachstand gehört nicht zum angenommenen Angebot. Bitte messen Sie erneut.', 'The confirmed roof does not belong to the accepted quote. Please measure again.')}</p>}
        <Button variant="ghost" small className="mt-3" onClick={() => setAgain(true)}>{t('Neues Aufmaß eintragen', 'Enter a new measurement')}</Button>
      </Panel>
    );
  return (
    <Panel title={title}>
      <form className="grid gap-4" onSubmit={async (e) => { e.preventDefault(); if (await act('measurement', { matches: matches === 'yes', method, note })) setAgain(false); }}>
        <p>{t('Ohne bestätigtes Aufmaß lässt sich kein Montagetermin vergeben.', 'No installation date can be set without a confirmed measurement.')}</p>
        <Choice legend={t('Stimmt das Dach mit dem Entwurf überein?', 'Does the roof match the design?')} value={matches} onChange={setMatches} options={[{ value: 'yes', label: t('Ja, die Maße stimmen', 'Yes, it matches') }, { value: 'no', label: t('Nein, es weicht ab', 'No, it differs') }]} />
        <SelectField label={t('Wie gemessen?', 'How was it measured?')} value={method} onChange={(e) => setMethod(e.target.value)}>
          {['on_site', 'drone', 'plans'].map((x) => <option key={x} value={x}>{methodText(x, t)}</option>)}
        </SelectField>
        <TextAreaField label={t('Interne Notiz', 'Internal note')} hint={t('Sehen nur Planung und Montage.', 'Only planners and installers see this.')} maxLength={500} value={note} onChange={(e) => setNote(e.target.value)} />
        <Button type="submit" className="justify-self-start" busy={busy} disabled={demo}>{t('Aufmaß speichern', 'Save measurement')}</Button>
      </form>
    </Panel>
  );
}

function SendQuote({ o, act, busy, demo }: Props) {
  const { t } = useI18n();
  const [note, setNote] = useState('');
  const sent = o.quotes.some((q) => q.status === 'sent');
  return (
    <Panel title={sent ? t('3. Neues Angebot senden', '3. Send a new quote') : t('3. Angebot senden', '3. Send the quote')}>
      <form className="grid gap-4" onSubmit={(e) => { e.preventDefault(); void act('quotes', { note }); }}>
        <p>{t(`Preis und Zahlen kommen aus Version ${o.current_version} und der gültigen Preisliste. Das Angebot gilt 30 Tage.`, `Price and figures come from version ${o.current_version} and the current price list. The quote is valid for 30 days.`)}{sent && t(' Das offene Angebot wird ersetzt.', ' It replaces the open quote.')}</p>
        <TextAreaField label={t('Text im Angebot (freiwillig)', 'Text in the quote (optional)')} maxLength={600} value={note} onChange={(e) => setNote(e.target.value)} />
        <Button type="submit" className="justify-self-start" busy={busy} disabled={demo}>{t('Angebot erstellen und senden', 'Create and send the quote')}</Button>
      </form>
    </Panel>
  );
}

function Schedule({ o, act, busy, demo }: Props) {
  const { t, locale } = useI18n();
  const [installer, setInstaller] = useState(o.installer_id ?? '');
  const [start, setStart] = useState(o.starts_on ?? '');
  const [days, setDays] = useState(o.starts_on ? 1 + Math.round((Date.parse(o.ends_on!) - Date.parse(o.starts_on)) / 86_400_000) : 2);
  const [note, setNote] = useState(o.site_note);
  const q = useQuery({ queryKey: ['orders', 'installers'], queryFn: () => api<{ id: string; name: string; busy: { from: string; to: string; code: string }[] }[]>('/projects/installers') });
  const busyDays = q.data?.find((i) => i.id === installer)?.busy.filter((b) => b.code !== o.code) ?? [];
  if (!o.roof_confirmed)
    return (
      <Panel title={t('Montagetermin', 'Installation date')}>
        <Notice tone="warn">{t('Erst das Aufmaß bestätigen, dann lässt sich der Termin vergeben.', 'Confirm the measurement first, then a date can be set.')}</Notice>
      </Panel>
    );
  if (q.error) return <ErrorNotice error={q.error} retry={() => void q.refetch()} />;
  return (
    <Panel title={o.starts_on ? t(`Montage ab ${date(o.starts_on, locale)}, ${o.installer}`, `Installation from ${date(o.starts_on, locale)}, ${o.installer}`) : t('Montagetermin', 'Installation date')}>
      <form className="grid gap-4 sm:grid-cols-2" onSubmit={(e) => { e.preventDefault(); void act('schedule', { installer_id: installer, starts_on: start, days, site_note: note }); }}>
        <SelectField label={t('Montageleitung', 'Lead installer')} required value={installer} onChange={(e) => setInstaller(e.target.value)} hint={busyDays.length ? t('Belegt: ', 'Busy: ') + busyDays.map((b) => (b.from === b.to ? date(b.from, locale) : `${date(b.from, locale)} – ${date(b.to, locale)}`)).join(', ') : undefined}>
          <option value="">{t('Bitte wählen', 'Please choose')}</option>
          {q.data?.map((i) => <option key={i.id} value={i.id}>{i.name}</option>)}
        </SelectField>
        <div className="grid grid-cols-2 gap-4">
          <TextField label={t('Erster Tag', 'First day')} type="date" required value={start} onChange={(e) => setStart(e.target.value)} />
          <NumberField label={t('Tage', 'Days')} value={days} min={1} max={14} onChange={(v) => setDays(Math.round(v))} />
        </div>
        <div className="sm:col-span-2">
          <TextAreaField label={t('Hinweis für die Montage', 'Note for the installer')} maxLength={600} value={note} onChange={(e) => setNote(e.target.value)} />
        </div>
        <Button type="submit" className="justify-self-start" busy={busy} disabled={demo}>{o.starts_on ? t('Termin ändern', 'Change the date') : t('Termin festlegen', 'Set the date')}</Button>
      </form>
    </Panel>
  );
}

function Facts({ o, staff, locale, act, busy, demo }: Props & { staff: boolean; locale: 'de' | 'en' }) {
  const { t } = useI18n();
  const [ask, setAsk] = useState(false);
  const [reason, setReason] = useState('');
  const accepted = o.quotes.some((q) => q.status === 'accepted');
  const can = staff ? ['requested', 'review', 'quoted', 'accepted', 'scheduled'].includes(o.status) : ['requested', 'review', 'quoted'].includes(o.status) && !accepted;
  const label = staff ? t('Vorgang beenden', 'Close the order') : t('Anfrage zurückziehen', 'Withdraw the request');
  const rows: [string, ReactNode][] = [
    [t('Angefragt', 'Requested'), date(o.created_at, locale)],
    [t('Planung', 'Planner'), o.planner ?? t('noch offen', 'not assigned yet')],
    ...(staff ? ([[t('Telefon', 'Phone'), <a key="p" href={`tel:${o.phone.replace(/[^+\d]/g, '')}`} className="link">{o.phone}</a>], ['E-Mail', <span key="m" className="break-all">{o.email}</span>]] as [string, ReactNode][]) : []),
    [t('Entwurf', 'Design'), <Link key="d" href={staff ? `/team/entwuerfe/${o.design_id}` : `/konto/${o.design_id}`} className="link">{o.design}</Link>],
  ];
  return (
    <aside className="grid gap-4">
      <RoofPlan design={o.design_id} className="aspect-[4/3] w-full rounded-3xl p-5" />
      <dl>
        {rows.map(([k, v]) => (
          <div key={k} className="flex justify-between gap-5 border-b border-line py-3 text-[0.95rem]">
            <dt className="text-muted">{k}</dt>
            <dd className="text-right font-semibold">{v}</dd>
          </div>
        ))}
      </dl>
      {o.versions.some((v) => v.note) && (
        <Card>
          <h2 className="mb-3 text-lg font-bold">{t('Änderungen am Entwurf', 'Changes to the design')}</h2>
          <ul className="grid gap-3 text-[0.95rem]">
            {o.versions.filter((v) => v.note).map((v) => (
              <li key={v.number}>
                <span className="text-sm text-muted">{t('Version', 'Version')} {v.number}, {date(v.created_at, locale)}</span>
                <br />
                {v.note}
              </li>
            ))}
          </ul>
        </Card>
      )}
      {can && <Button variant="danger" disabled={demo} onClick={() => setAsk(true)}>{label}</Button>}
      <Dialog title={label} open={ask} onClose={() => setAsk(false)}>
        <div className="grid gap-4">
          {accepted && <Notice tone="warn">{t('Es gibt einen Vertrag. Beenden Sie den Vorgang nur nach Widerruf oder im Einvernehmen; das angenommene Angebot bleibt gespeichert.', 'There is a contract. Close the order only after a withdrawal or by agreement; the accepted quote stays on file.')}</Notice>}
          <TextAreaField label={t('Grund', 'Reason')} required={staff} maxLength={500} value={reason} onChange={(e) => setReason(e.target.value)} />
          <div className="flex flex-wrap gap-2">
            <Button variant="danger" busy={busy} disabled={staff && !reason.trim()} onClick={async () => { await act('cancel', { reason }); setAsk(false); }}>{label}</Button>
            <Button variant="secondary" onClick={() => setAsk(false)}>{t('Zurück', 'Back')}</Button>
          </div>
        </div>
      </Dialog>
    </aside>
  );
}
