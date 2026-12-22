'use client';

import clsx from 'clsx';
import { AlertTriangle, ArrowLeft, CheckCircle2, ChevronDown, Info, LoaderCircle } from 'lucide-react';
import Link from 'next/link';
import { useEffect, useId, useRef, useState, type ButtonHTMLAttributes, type CSSProperties, type InputHTMLAttributes, type ReactNode, type SelectHTMLAttributes, type TextareaHTMLAttributes } from 'react';
import { errorText } from '@/lib/errors';
import { useI18n } from '@/lib/i18n';

type Variant = 'primary' | 'secondary' | 'ghost' | 'danger' | 'dark';
const styles: Record<Variant, string> = {
  primary: 'bg-sun text-ink hover:bg-sun-deep',
  secondary: 'bg-white text-ink ring-1 ring-ink/25 ring-inset hover:ring-ink',
  ghost: 'text-ink hover:bg-ink/7',
  danger: 'bg-white text-danger ring-1 ring-danger/40 ring-inset hover:bg-danger/6',
  dark: 'bg-ink text-white hover:bg-ink-2',
};
export const buttonClass = (variant: Variant = 'primary', small = false, icon = false) =>
  clsx(
    'inline-flex shrink-0 cursor-pointer items-center justify-center gap-2 rounded-full text-center leading-tight font-semibold transition-colors disabled:cursor-not-allowed disabled:opacity-55',
    small ? 'min-h-9 text-sm' : 'min-h-12',
    icon ? (small ? 'w-9' : 'w-12') : small ? 'px-4' : 'px-5 sm:px-6',
    styles[variant],
  );

/** `icon`: a round button that holds nothing but an icon and has an aria-label. */
export function Button({ variant, small, icon, busy, children, className, ...p }: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: Variant; small?: boolean; icon?: boolean; busy?: boolean }) {
  return (
    <button type="button" {...p} disabled={p.disabled || busy} aria-busy={busy || undefined} className={clsx(buttonClass(variant, small, icon), className)}>
      {busy && <LoaderCircle className="size-4 animate-spin" aria-hidden />}
      {children}
    </button>
  );
}

export function LinkButton({ href, variant, small, children, className }: { href: string; variant?: Variant; small?: boolean; children: ReactNode; className?: string }) {
  return (
    <Link href={href} className={clsx(buttonClass(variant, small), className)}>
      {children}
    </Link>
  );
}

const control = 'min-h-12 w-full rounded-xl border border-edge bg-white px-3.5 text-ink transition-colors hover:border-ink aria-invalid:border-danger';

export function Field({ label, hint, error, children }: { label: ReactNode; hint?: ReactNode; error?: string; children: (p: { id: string; 'aria-describedby'?: string; 'aria-invalid'?: boolean }) => ReactNode }) {
  const id = useId();
  return (
    <div className="grid content-start gap-1.5">
      <label htmlFor={id} className="text-sm font-semibold">
        {label}
      </label>
      {children({ id, 'aria-describedby': hint || error ? `${id}-h` : undefined, 'aria-invalid': error ? true : undefined })}
      {(hint || error) && (
        <p id={`${id}-h`} className={clsx('text-sm', error ? 'font-medium text-danger' : 'text-muted')}>
          {error ?? hint}
        </p>
      )}
    </div>
  );
}

export function TextField({ label, hint, error, icon: Icon, ...p }: InputHTMLAttributes<HTMLInputElement> & { label: ReactNode; hint?: ReactNode; error?: string; icon?: typeof Info }) {
  return (
    <Field label={label} hint={hint} error={error}>
      {(a) => (
        <span className="relative grid">
          {Icon && <Icon className="pointer-events-none absolute top-3.5 left-4 size-5 text-muted" aria-hidden />}
          <input {...a} {...p} className={clsx(control, Icon && 'pl-12', p.className)} />
        </span>
      )}
    </Field>
  );
}

export function TextAreaField({ label, hint, ...p }: TextareaHTMLAttributes<HTMLTextAreaElement> & { label: ReactNode; hint?: ReactNode }) {
  return (
    <Field label={label} hint={hint}>
      {(a) => <textarea rows={3} {...a} {...p} className={clsx(control, 'py-2')} />}
    </Field>
  );
}

export function SelectField({ label, hint, children, ...p }: SelectHTMLAttributes<HTMLSelectElement> & { label: ReactNode; hint?: ReactNode }) {
  return (
    <Field label={label} hint={hint}>
      {(a) => (
        <span className="relative grid">
          <select {...a} {...p} className={clsx(control, 'cursor-pointer appearance-none truncate pr-11')}>
            {children}
          </select>
          <ChevronDown className="pointer-events-none absolute top-3.5 right-3.5 size-5" aria-hidden />
        </span>
      )}
    </Field>
  );
}

/** Number input that lets people type freely and only passes on values inside the limits. */
export function NumberField({ label, value, onChange, min, max, step = 1, unit, hint }: { label: ReactNode; value: number; onChange: (v: number) => void; min: number; max: number; step?: number; unit?: string; hint?: ReactNode }) {
  const { t, locale } = useI18n();
  const show = (v: number) => String(Math.round(v * 1000) / 1000).replace('.', locale === 'de' ? ',' : '.');
  const [text, setText] = useState<string | null>(null);
  const parsed = text === null ? value : Number(text.replace(',', '.'));
  const bad = text !== null && (text.trim() === '' || !Number.isFinite(parsed) || parsed < min || parsed > max);
  const commit = (raw: string) => {
    const v = Number(raw.replace(',', '.'));
    if (raw.trim() !== '' && Number.isFinite(v) && v >= min && v <= max) onChange(v);
  };
  return (
    <Field label={label} hint={hint} error={bad ? t(`Bitte ${show(min)} bis ${show(max)} eingeben.`, `Please enter ${show(min)} to ${show(max)}.`) : undefined}>
      {(a) => (
        <span className="relative">
          <input
            {...a}
            inputMode="decimal"
            className={clsx(control, unit && 'pr-16')}
            value={text ?? show(value)}
            onChange={(e) => {
              setText(e.target.value);
              commit(e.target.value);
            }}
            onBlur={() => setText(null)}
            onKeyDown={(e) => {
              if (e.key !== 'ArrowUp' && e.key !== 'ArrowDown') return;
              e.preventDefault();
              setText(null);
              onChange(Math.min(max, Math.max(min, Math.round((value + (e.key === 'ArrowUp' ? step : -step)) * 1000) / 1000)));
            }}
          />
          {unit && <span className="pointer-events-none absolute inset-y-0 right-3 grid place-items-center text-sm text-muted">{unit}</span>}
        </span>
      )}
    </Field>
  );
}

export function Slider({ label, value, onChange, min, max, step = 1, show }: { label: ReactNode; value: number; onChange: (v: number) => void; min: number; max: number; step?: number; show: string }) {
  const id = useId();
  return (
    <div className="grid gap-1">
      <div className="flex items-baseline justify-between gap-3">
        <label htmlFor={id} className="text-sm font-semibold">
          {label}
        </label>
        <output htmlFor={id} className="text-sm font-semibold">
          {show}
        </output>
      </div>
      <input id={id} type="range" className="range w-full cursor-pointer" style={{ '--p': `${((value - min) / (max - min)) * 100}%` } as CSSProperties} min={min} max={max} step={step} value={value} aria-valuetext={show} onChange={(e) => onChange(Number(e.target.value))} />
    </div>
  );
}

export function Choice<V extends string>({ legend, value, options, onChange, columns, hideLegend }: { legend: string; value: V; options: { value: V; label: ReactNode; icon?: ReactNode; hint?: string }[]; onChange: (v: V) => void; columns?: number; hideLegend?: boolean }) {
  const name = useId();
  return (
    <fieldset>
      <legend className={hideLegend ? 'sr-only' : 'mb-2 text-sm font-semibold'}>{legend}</legend>
      <div className="grid gap-1 rounded-2xl bg-surface-2 p-1" style={{ gridTemplateColumns: `repeat(${columns ?? options.length}, minmax(0, 1fr))` }}>
        {options.map((o) => (
          <label
            key={o.value}
            className="relative flex min-h-11 cursor-pointer flex-col items-center justify-center gap-1 rounded-xl px-2 py-2 text-center text-sm font-semibold transition-colors hover:bg-white has-checked:bg-ink has-checked:text-white has-focus-visible:outline-3 has-focus-visible:outline-offset-1 has-focus-visible:outline-ink"
          >
            <input type="radio" name={name} className="absolute inset-0 cursor-pointer opacity-0" checked={o.value === value} onChange={() => onChange(o.value)} />
            {o.icon}
            <span>{o.label}</span>
            {o.hint && <span className="text-xs font-normal opacity-90">{o.hint}</span>}
          </label>
        ))}
      </div>
    </fieldset>
  );
}

export function Check({ label, hint, checked, onChange }: { label: ReactNode; hint?: ReactNode; checked: boolean; onChange: (v: boolean) => void }) {
  return (
    <label className="flex min-h-11 cursor-pointer items-center justify-between gap-4 py-1.5">
      <span>
        <span className="block text-sm font-semibold">{label}</span>
        {hint && <span className="block text-sm text-muted">{hint}</span>}
      </span>
      <input type="checkbox" className="switch" checked={checked} onChange={(e) => onChange(e.target.checked)} />
    </label>
  );
}

/** Something most people do not need, one tap away. */
export function Fold({ title, children }: { title: ReactNode; children: ReactNode }) {
  return (
    <details className="group rounded-2xl bg-surface">
      <summary className="flex min-h-13 list-none items-center justify-between gap-3 rounded-2xl px-4 text-sm font-semibold hover:bg-surface-2 [&::-webkit-details-marker]:hidden">
        {title}
        <ChevronDown className="size-4.5 shrink-0 transition-transform group-open:rotate-180" aria-hidden />
      </summary>
      <div className="px-4 pt-1 pb-4">{children}</div>
    </details>
  );
}

/** Tool with its icon above the name; dark while it is switched on. */
export const tile = 'flex min-h-21 cursor-pointer flex-col items-center justify-center gap-2 rounded-2xl bg-surface-2 px-1 text-center text-sm leading-tight font-semibold transition-colors hover:bg-line disabled:cursor-default disabled:opacity-50 aria-pressed:bg-ink aria-pressed:text-white';

/** Head of a page: where it belongs, its name and what can be done here. */
export function PageHead({ back, title, badge, text, children }: { back?: [href: string, label: string]; title: ReactNode; badge?: ReactNode; text?: ReactNode; children?: ReactNode }) {
  return (
    <div className="mb-8 flex flex-wrap items-end justify-between gap-x-8 gap-y-5 sm:mb-9">
      <div className="min-w-0">
        {back && (
          <Link href={back[0]} className="no-print mb-4 flex w-fit items-center gap-1.5 text-sm font-semibold text-muted hover:text-ink">
            <ArrowLeft className="size-4" aria-hidden /> {back[1]}
          </Link>
        )}
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
          <h1 className="text-4xl font-extrabold sm:text-5xl">{title}</h1>
          {badge}
        </div>
        {text && <p className="mt-2.5 max-w-prose text-pretty text-muted sm:text-lg">{text}</p>}
      </div>
      {children && <div className="no-print flex flex-wrap items-end gap-2">{children}</div>}
    </div>
  );
}

/** Steps as bars: done, now, still to come. */
export const stepBar = (i: number, at: number) => clsx('h-1.5 rounded-full', i < at ? 'bg-ink' : i === at ? 'bg-sun' : 'bg-surface-2');

/** A saved roof from above, drawn by the API. */
export function RoofPlan({ design, job, alt = '', className }: { design?: string; job?: string; alt?: string; className?: string }) {
  // eslint-disable-next-line @next/next/no-img-element -- private SVG from the API
  return <img src={`/api/v1/${job ? `jobs/${job}` : `designs/${design}`}/plan.svg`} alt={alt} loading="lazy" className={clsx('bg-[#dde6d1] object-contain', className)} />;
}

export const Card = ({ children, className }: { children: ReactNode; className?: string }) => (
  <div className={clsx('rounded-3xl bg-surface', className ?? 'p-5 sm:p-6')}>{children}</div>
);

export function Notice({ tone = 'info', title, children, action }: { tone?: 'info' | 'warn' | 'error' | 'ok'; title?: string; children?: ReactNode; action?: ReactNode }) {
  const [Icon, cls] = {
    info: [Info, 'bg-surface-2 text-ink'],
    warn: [AlertTriangle, 'bg-sun-soft text-[#573500]'],
    error: [AlertTriangle, 'bg-[#fbe9e7] text-[#8c1d17]'],
    ok: [CheckCircle2, 'bg-[#e0f1e9] text-[#07563a]'],
  }[tone] as [typeof Info, string];
  return (
    <div role={tone === 'error' ? 'alert' : 'status'} className={clsx('flex gap-3 rounded-2xl p-4 text-sm', cls)}>
      <Icon className="mt-0.5 size-4.5 shrink-0" aria-hidden />
      <div className="min-w-0 grow">
        {title && <p className="font-semibold">{title}</p>}
        {children && <div>{children}</div>}
        {action && <div className="mt-2">{action}</div>}
      </div>
    </div>
  );
}

export function ErrorNotice({ error, retry }: { error: unknown; retry?: () => void }) {
  const { t } = useI18n();
  return (
    <Notice
      tone="error"
      action={
        retry && (
          <Button variant="secondary" small onClick={retry}>
            {t('Noch einmal versuchen', 'Try again')}
          </Button>
        )
      }
    >
      {errorText(error, t)}
    </Notice>
  );
}

export function Loading({ label, className }: { label?: string; className?: string }) {
  const { t } = useI18n();
  return (
    <div role="status" className={clsx('flex items-center justify-center gap-3 text-muted', className ?? 'py-16')}>
      <LoaderCircle className="size-5 shrink-0 animate-spin" aria-hidden />
      {label ?? t('Wird geladen …', 'Loading …')}
    </div>
  );
}

export function Badge({ tone = 'neutral', children }: { tone?: 'neutral' | 'ok' | 'warn' | 'danger' | 'active'; children: ReactNode }) {
  const cls = { neutral: 'bg-surface-2 text-ink', ok: 'bg-[#d8eee4] text-[#07563a]', warn: 'bg-[#ffe98f] text-[#4d2f00]', danger: 'bg-[#f8dcd9] text-[#8c1d17]', active: 'bg-ink text-white' }[tone];
  return <span className={clsx('inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-xs leading-none font-semibold whitespace-nowrap', cls)}>{children}</span>;
}

export function Dialog({ title, open, onClose, children }: { title: string; open: boolean; onClose: () => void; children: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null);
  const id = useId();
  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (open && !d.open) d.showModal();
    if (!open && d.open) d.close();
  }, [open]);
  return (
    <dialog ref={ref} aria-labelledby={id} onClose={onClose} className="m-auto w-[min(32rem,calc(100vw-2rem))] rounded-3xl bg-white p-6 text-ink shadow-2xl backdrop:bg-ink/60 sm:p-8">
      <h2 id={id} className="mb-4 text-2xl font-bold">
        {title}
      </h2>
      {open && children}
    </dialog>
  );
}

export function Pager({ page, pages, onPage }: { page: number; pages: number; onPage: (p: number) => void }) {
  const { t } = useI18n();
  if (pages < 2) return null;
  return (
    <nav aria-label={t('Seiten', 'Pages')} className="mt-5 flex items-center justify-end gap-3 text-sm">
      <Button variant="secondary" small disabled={page <= 1} onClick={() => onPage(page - 1)}>
        {t('Zurück', 'Previous')}
      </Button>
      <span>{t(`Seite ${page} von ${pages}`, `Page ${page} of ${pages}`)}</span>
      <Button variant="secondary" small disabled={page >= pages} onClick={() => onPage(page + 1)}>
        {t('Weiter', 'Next')}
      </Button>
    </nav>
  );
}

const cell = 'px-3 first:pl-0 last:pr-0 sm:px-4';
export const td = `${cell} py-3.5`;
/** Class for the head and the cells of a column that a phone leaves out. */
export const WIDE = 'max-sm:hidden';
export function Table({ label, head, children }: { label: string; head: (ReactNode | [ReactNode, string])[]; children: ReactNode }) {
  return (
    <div className="overflow-x-auto" tabIndex={0} role="region" aria-label={label}>
      <table className="w-full border-collapse text-[0.95rem]">
        <thead className="border-b border-ink">
          <tr>
            {head.map((h, i) => (
              <th key={i} scope="col" className={clsx(cell, 'py-3 text-left text-sm font-semibold', Array.isArray(h) && h[1])}>
                {Array.isArray(h) ? h[0] : h}
              </th>
            ))}
          </tr>
        </thead>
        <tbody className="divide-y divide-line">{children}</tbody>
      </table>
    </div>
  );
}
