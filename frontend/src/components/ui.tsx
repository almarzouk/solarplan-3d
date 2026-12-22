'use client';

import clsx from 'clsx';
import { AlertTriangle, CheckCircle2, Info, LoaderCircle } from 'lucide-react';
import Link from 'next/link';
import { useEffect, useId, useRef, useState, type ButtonHTMLAttributes, type InputHTMLAttributes, type ReactNode, type SelectHTMLAttributes, type TextareaHTMLAttributes } from 'react';
import { errorText } from '@/lib/errors';
import { useI18n } from '@/lib/i18n';

type Variant = 'primary' | 'secondary' | 'ghost' | 'danger' | 'sun';
const styles: Record<Variant, string> = {
  primary: 'bg-petrol-600 text-white hover:bg-petrol-700',
  secondary: 'bg-white text-ink border border-line hover:border-petrol-600 hover:text-petrol-700',
  ghost: 'text-petrol-700 hover:bg-petrol-50',
  danger: 'bg-white text-danger border border-danger/40 hover:bg-danger/5',
  sun: 'bg-sun text-ink hover:bg-[#ffcf55]',
};
export const buttonClass = (variant: Variant = 'primary', small = false) =>
  clsx(
    'inline-flex cursor-pointer items-center justify-center gap-2 rounded-lg font-semibold transition-colors disabled:cursor-not-allowed disabled:opacity-55',
    small ? 'min-h-9 px-3 text-sm' : 'min-h-11 px-5',
    styles[variant],
  );

export function Button({ variant, small, busy, children, className, ...p }: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: Variant; small?: boolean; busy?: boolean }) {
  return (
    <button type="button" {...p} disabled={p.disabled || busy} aria-busy={busy || undefined} className={clsx(buttonClass(variant, small), className)}>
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

const control = 'min-h-11 w-full rounded-lg border border-[#81949b] bg-white px-3 text-ink aria-invalid:border-danger';

export function Field({ label, hint, error, children }: { label: ReactNode; hint?: ReactNode; error?: string; children: (p: { id: string; 'aria-describedby'?: string; 'aria-invalid'?: boolean }) => ReactNode }) {
  const id = useId();
  return (
    <div className="grid content-start gap-1">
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

export function TextField({ label, hint, error, ...p }: InputHTMLAttributes<HTMLInputElement> & { label: ReactNode; hint?: ReactNode; error?: string }) {
  return (
    <Field label={label} hint={hint} error={error}>
      {(a) => <input {...a} {...p} className={clsx(control, p.className)} />}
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
        <select {...a} {...p} className={control}>
          {children}
        </select>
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
            className={clsx(control, 'tabular', unit && 'pr-16')}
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
        <output htmlFor={id} className="tabular text-sm font-semibold text-petrol-700">
          {show}
        </output>
      </div>
      <input id={id} type="range" className="h-7 w-full cursor-pointer" min={min} max={max} step={step} value={value} aria-valuetext={show} onChange={(e) => onChange(Number(e.target.value))} />
    </div>
  );
}

export function Choice<V extends string>({ legend, value, options, onChange, columns, hideLegend }: { legend: string; value: V; options: { value: V; label: ReactNode; icon?: ReactNode; hint?: string }[]; onChange: (v: V) => void; columns?: number; hideLegend?: boolean }) {
  const name = useId();
  return (
    <fieldset>
      <legend className={hideLegend ? 'sr-only' : 'mb-1.5 text-sm font-semibold'}>{legend}</legend>
      <div className="grid gap-2" style={{ gridTemplateColumns: `repeat(${columns ?? options.length}, minmax(0, 1fr))` }}>
        {options.map((o) => (
          <label
            key={o.value}
            className="relative flex min-h-11 cursor-pointer flex-col items-center justify-center gap-1 rounded-lg border border-[#81949b] bg-white px-2 py-2 text-center text-sm font-semibold transition-colors hover:border-petrol-600 has-checked:border-petrol-600 has-checked:bg-petrol-600 has-checked:text-white has-focus-visible:outline-3 has-focus-visible:outline-offset-2 has-focus-visible:outline-petrol-600"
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
    <label className="flex cursor-pointer items-start gap-3 py-1">
      <input type="checkbox" className="mt-0.5 size-5 shrink-0 cursor-pointer accent-petrol-600" checked={checked} onChange={(e) => onChange(e.target.checked)} />
      <span>
        <span className="text-sm font-semibold">{label}</span>
        {hint && <span className="block text-sm text-muted">{hint}</span>}
      </span>
    </label>
  );
}

export const Card = ({ children, className }: { children: ReactNode; className?: string }) => (
  <div className={clsx('rounded-2xl border border-line bg-white', className ?? 'p-5')}>{children}</div>
);

export function Notice({ tone = 'info', title, children, action }: { tone?: 'info' | 'warn' | 'error' | 'ok'; title?: string; children?: ReactNode; action?: ReactNode }) {
  const [Icon, cls] = {
    info: [Info, 'border-petrol-600/25 bg-petrol-50 text-petrol-900'],
    warn: [AlertTriangle, 'border-warn/30 bg-sun-soft text-[#5a3600]'],
    error: [AlertTriangle, 'border-danger/30 bg-danger/5 text-danger'],
    ok: [CheckCircle2, 'border-ok/30 bg-ok/5 text-ok'],
  }[tone] as [typeof Info, string];
  return (
    <div role={tone === 'error' ? 'alert' : 'status'} className={clsx('flex gap-3 rounded-xl border p-3.5 text-sm', cls)}>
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
      <LoaderCircle className="size-5 animate-spin" aria-hidden />
      {label ?? t('Wird geladen …', 'Loading …')}
    </div>
  );
}

export function Badge({ tone = 'neutral', children }: { tone?: 'neutral' | 'ok' | 'warn' | 'danger' | 'petrol'; children: ReactNode }) {
  const cls = { neutral: 'bg-[#e6ecee] text-ink', ok: 'bg-ok/10 text-ok', warn: 'bg-sun-soft text-[#5a3600]', danger: 'bg-danger/10 text-danger', petrol: 'bg-petrol-100 text-petrol-900' }[tone];
  return <span className={clsx('inline-flex items-center gap-1 rounded-md px-2 py-0.5 text-xs font-semibold whitespace-nowrap', cls)}>{children}</span>;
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
    <dialog ref={ref} aria-labelledby={id} onClose={onClose} className="m-auto w-[min(32rem,calc(100vw-2rem))] rounded-2xl border border-line bg-white p-6 text-ink backdrop:bg-ink/50">
      <h2 id={id} className="mb-3 text-xl font-bold">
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
    <nav aria-label={t('Seiten', 'Pages')} className="flex items-center justify-end gap-3 p-3 text-sm">
      <Button variant="secondary" small disabled={page <= 1} onClick={() => onPage(page - 1)}>
        {t('Zurück', 'Previous')}
      </Button>
      <span className="tabular">{t(`Seite ${page} von ${pages}`, `Page ${page} of ${pages}`)}</span>
      <Button variant="secondary" small disabled={page >= pages} onClick={() => onPage(page + 1)}>
        {t('Weiter', 'Next')}
      </Button>
    </nav>
  );
}

export const th = 'px-4 py-3 text-left text-sm font-semibold text-muted';
export const td = 'px-4 py-3 align-top';
export function Table({ label, head, children }: { label: string; head: ReactNode[]; children: ReactNode }) {
  return (
    <div className="overflow-x-auto" tabIndex={0} role="region" aria-label={label}>
      <table className="w-full min-w-[40rem] border-collapse text-[0.95rem]">
        <thead className="border-b border-line">
          <tr>
            {head.map((h, i) => (
              <th key={i} scope="col" className={th}>
                {h}
              </th>
            ))}
          </tr>
        </thead>
        <tbody className="divide-y divide-line">{children}</tbody>
      </table>
    </div>
  );
}
