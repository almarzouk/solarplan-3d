'use client';

import clsx from 'clsx';
import { LogOut, Menu, X } from 'lucide-react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { useState, type ReactNode } from 'react';
import { api } from '@/lib/api';
import { useI18n } from '@/lib/i18n';
import { DEMO, homeOf, useSignedIn, useUser } from '@/lib/session';
import { buttonClass } from './ui';

export function Logo() {
  return (
    <Link href="/" className="flex items-center gap-2.5 font-display text-lg font-bold tracking-tight whitespace-nowrap">
      <svg viewBox="0 0 32 32" className="size-8" aria-hidden>
        <rect width="32" height="32" rx="7" fill="#0a5156" />
        <circle cx="23" cy="9" r="4" fill="#ffbf1f" />
        <path d="M5 25 12 12h13l-5 13z" fill="#fff" />
        <path d="m9.5 25 5.500-13M14.700 25 20 12M8.200 18.500h14.500" stroke="#0a5156" strokeWidth="1.300" fill="none" />
      </svg>
      SolarPlan 3D
    </Link>
  );
}

export function Header({ wide }: { wide?: boolean }) {
  const { t, locale, setLocale } = useI18n();
  const { user } = useUser();
  const signedIn = useSignedIn();
  const router = useRouter();
  const path = usePathname();
  const [open, setOpen] = useState(false);
  const links: [string, string][] = [
    ['/planer', t('Dach planen', 'Plan your roof')],
    ['/#ablauf', t('So funktioniert es', 'How it works')],
    ['/quellen', t('Rechenweg & Quellen', 'Method & sources')],
  ];
  const logout = async () => {
    await api('/auth/logout', { method: 'POST' }).catch(() => {});
    signedIn(null);
    router.push('/');
  };
  return (
    <header className="no-print sticky top-0 z-40 border-b border-line bg-white/95 backdrop-blur">
      <a href="#inhalt" className="sr-only focus:not-sr-only focus:absolute focus:top-2 focus:left-2 focus:z-50 focus:rounded focus:bg-white focus:px-3 focus:py-2">
        {t('Zum Inhalt springen', 'Skip to content')}
      </a>
      <div className={clsx('mx-auto flex h-16 items-center gap-6 px-4', wide ? 'max-w-none' : 'max-w-7xl sm:px-6')}>
        <Logo />
        <nav aria-label={t('Hauptmenü', 'Main menu')} className="hidden gap-1 lg:flex">
          {links.map(([href, label]) => (
            <Link key={href} href={href} aria-current={path === href ? 'page' : undefined} className="rounded-md px-3 py-2 text-[0.95rem] font-medium hover:bg-petrol-50 aria-[current=page]:text-petrol-700">
              {label}
            </Link>
          ))}
        </nav>
        <div className="ml-auto flex items-center gap-1 sm:gap-2">
          <button type="button" onClick={() => setLocale(locale === 'de' ? 'en' : 'de')} className="min-h-10 cursor-pointer rounded-md px-2.5 text-sm font-semibold hover:bg-petrol-50" lang={locale === 'de' ? 'en' : 'de'}>
            {locale === 'de' ? 'English' : 'Deutsch'}
          </button>
          {user ? (
            <>
              <Link href={homeOf(user.role)} className={clsx(buttonClass('secondary', true), 'max-sm:hidden')}>
                {user.role === 'customer' ? t('Mein Konto', 'My account') : t('Teambereich', 'Team area')}
              </Link>
              <button type="button" onClick={logout} className="grid size-10 cursor-pointer place-items-center rounded-md hover:bg-petrol-50 max-sm:hidden" aria-label={t('Abmelden', 'Sign out')} title={t('Abmelden', 'Sign out')}>
                <LogOut className="size-5" aria-hidden />
              </button>
            </>
          ) : (
            <Link href="/login" className={clsx(buttonClass('secondary', true), 'max-sm:hidden')}>
              {t('Anmelden', 'Sign in')}
            </Link>
          )}
          <button type="button" className="grid size-11 cursor-pointer place-items-center rounded-md lg:hidden" aria-expanded={open} aria-controls="mobilmenue" aria-label={t('Menü', 'Menu')} onClick={() => setOpen(!open)}>
            {open ? <X aria-hidden /> : <Menu aria-hidden />}
          </button>
        </div>
      </div>
      {open && (
        <nav id="mobilmenue" aria-label={t('Menü', 'Menu')} className="grid gap-1 border-t border-line p-3 lg:hidden" onClick={() => setOpen(false)}>
          {links.map(([href, label]) => (
            <Link key={href} href={href} className="rounded-md px-3 py-3 font-medium hover:bg-petrol-50">
              {label}
            </Link>
          ))}
          {user ? (
            <>
              <Link href={homeOf(user.role)} className="rounded-md px-3 py-3 font-medium hover:bg-petrol-50">
                {user.role === 'customer' ? t('Mein Konto', 'My account') : t('Teambereich', 'Team area')}
              </Link>
              <button type="button" onClick={logout} className="cursor-pointer rounded-md px-3 py-3 text-left font-medium hover:bg-petrol-50">
                {t('Abmelden', 'Sign out')}
              </button>
            </>
          ) : (
            <Link href="/login" className="rounded-md px-3 py-3 font-medium hover:bg-petrol-50">
              {t('Anmelden', 'Sign in')}
            </Link>
          )}
        </nav>
      )}
    </header>
  );
}

export function Footer() {
  const { t } = useI18n();
  return (
    <footer className="no-print mt-auto bg-petrol-900 text-[#d6e6e7]">
      <div className="mx-auto grid max-w-7xl gap-8 px-4 py-10 sm:px-6 md:grid-cols-[1.4fr_1fr_1fr]">
        <div className="max-w-md text-sm leading-relaxed">
          <p className="mb-2 font-display text-base font-bold text-white">Mertenhof Solar GmbH</p>
          <p>
            {t(
              'Fiktiver Fachbetrieb. SolarPlan 3D ist ein Portfolio-Projekt: Firma, Produkte und Preise sind erfunden, die Berechnungen sind echt.',
              'A fictional installer. SolarPlan 3D is a portfolio project: company, products and prices are invented, the calculations are real.',
            )}
          </p>
        </div>
        <nav aria-label={t('Service', 'Service')} className="grid content-start gap-2 text-sm">
          <Link className="hover:text-white hover:underline" href="/planer">{t('Dach planen', 'Plan your roof')}</Link>
          <Link className="hover:text-white hover:underline" href="/quellen">{t('Rechenweg & Quellen', 'Method & sources')}</Link>
          <Link className="hover:text-white hover:underline" href="/login">{DEMO ? t('Demo-Zugänge', 'Demo accounts') : t('Anmelden', 'Sign in')}</Link>
        </nav>
        <nav aria-label={t('Rechtliches', 'Legal')} className="grid content-start gap-2 text-sm">
          <Link className="hover:text-white hover:underline" href="/impressum">{t('Impressum', 'Legal notice')}</Link>
          <Link className="hover:text-white hover:underline" href="/datenschutz">{t('Datenschutz', 'Privacy')}</Link>
          <Link className="hover:text-white hover:underline" href="/barrierefreiheit">{t('Barrierefreiheit', 'Accessibility')}</Link>
        </nav>
      </div>
    </footer>
  );
}

export function PageShell({ children, narrow }: { children: ReactNode; narrow?: boolean }) {
  return (
    <div className="flex min-h-dvh flex-col">
      <Header />
      <main id="inhalt" className={clsx('mx-auto w-full px-4 py-10 sm:px-6', narrow ? 'max-w-3xl' : 'max-w-7xl')}>
        {children}
      </main>
      <Footer />
    </div>
  );
}
