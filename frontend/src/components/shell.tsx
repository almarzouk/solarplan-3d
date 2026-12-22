'use client';

import clsx from 'clsx';
import { ArrowRight, LogOut, Menu, X } from 'lucide-react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { useState, type ReactNode } from 'react';
import { api } from '@/lib/api';
import { useI18n } from '@/lib/i18n';
import { DEMO, homeOf, useSignedIn, useUser } from '@/lib/session';
import { buttonClass, LinkButton } from './ui';

/** A solar module in perspective: six cells, the way they lie on a roof. */
export function Mark({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 36 24" className={className} aria-hidden>
      <path fill="var(--color-sun)" d="M10.6 1h7.1l-3.1 10H7.2zM19.7 1h7.1l-2.7 10h-7.5zM28.8 1H35l-2.4 10h-6.5zM6.6 13H14l-3.1 10H2.9zM16 13h7.5l-2.7 10h-7.9zM25.5 13h6.6l-2.4 10h-6.9z" />
    </svg>
  );
}

export function Logo() {
  return (
    <Link href="/" className="flex items-center gap-2.5 text-lg font-extrabold tracking-tight whitespace-nowrap [font-stretch:115%]">
      <span className="grid h-9 w-11 place-items-center rounded-[10px] bg-ink">
        <Mark className="w-7" />
      </span>
      SolarPlan 3D
    </Link>
  );
}

interface HeaderProps {
  wide?: boolean;
  /** Stays fixed over a picture: see-through at first (`dark` when the picture is dark right now), later solid. */
  over?: 'bright' | 'dark' | 'solid';
}

export function Header({ wide, over }: HeaderProps) {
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
  const clear = (over === 'bright' || over === 'dark') && !open;
  const item = clsx('rounded-full px-3.5 py-2 text-[0.95rem] font-medium transition-[background-color]', over === 'dark' && clear ? 'hover:bg-white/15' : 'hover:bg-ink/8');
  return (
    <header className={clsx('no-print top-0 z-40 transition-colors duration-300', over ? 'fixed inset-x-0' : 'sticky', clear ? 'bg-transparent' : 'bg-white shadow-[0_1px_0_var(--color-line)]', over === 'dark' && clear ? 'on-dark text-white' : 'text-ink')}>
      <a href="#inhalt" className="sr-only focus:not-sr-only focus:absolute focus:top-2 focus:left-2 focus:z-50 focus:rounded-full focus:bg-white focus:px-4 focus:py-2 focus:text-ink">
        {t('Zum Inhalt springen', 'Skip to content')}
      </a>
      <div className={clsx('mx-auto flex h-16 items-center gap-8 px-4', wide ? 'max-w-none' : 'max-w-[88rem] sm:px-8')}>
        <Logo />
        <nav aria-label={t('Hauptmenü', 'Main menu')} className="hidden gap-0.5 lg:flex">
          {links.map(([href, label]) => (
            <Link key={href} href={href} aria-current={path === href ? 'page' : undefined} className={clsx(item, 'aria-[current=page]:font-bold')}>
              {label}
            </Link>
          ))}
        </nav>
        <div className="ml-auto flex items-center gap-1 sm:gap-2">
          <button type="button" onClick={() => setLocale(locale === 'de' ? 'en' : 'de')} className={clsx(item, 'min-h-10 cursor-pointer')} lang={locale === 'de' ? 'en' : 'de'}>
            {locale === 'de' ? 'English' : 'Deutsch'}
          </button>
          {user ? (
            <>
              <Link href={homeOf(user.role)} className={clsx(buttonClass('secondary', true), 'max-sm:hidden')}>
                {user.role === 'customer' ? t('Mein Konto', 'My account') : t('Teambereich', 'Team area')}
              </Link>
              <button type="button" onClick={logout} className={clsx(item, 'grid size-10 cursor-pointer place-items-center px-0 max-sm:hidden')} aria-label={t('Abmelden', 'Sign out')} title={t('Abmelden', 'Sign out')}>
                <LogOut className="size-5" aria-hidden />
              </button>
            </>
          ) : (
            <Link href="/login" className={clsx(buttonClass(clear ? 'dark' : 'secondary', true), 'max-sm:hidden')}>
              {t('Anmelden', 'Sign in')}
            </Link>
          )}
          <button type="button" className={clsx(item, 'grid size-11 cursor-pointer place-items-center px-0 lg:hidden')} aria-expanded={open} aria-controls="mobilmenue" aria-label={t('Menü', 'Menu')} onClick={() => setOpen(!open)}>
            {open ? <X aria-hidden /> : <Menu aria-hidden />}
          </button>
        </div>
      </div>
      {open && (
        <nav id="mobilmenue" aria-label={t('Menü', 'Menu')} className="grid border-t border-line px-4 pb-5 text-xl font-semibold lg:hidden" onClick={() => setOpen(false)}>
          {links.map(([href, label]) => (
            <Link key={href} href={href} className="border-b border-line py-4">
              {label}
            </Link>
          ))}
          {user ? (
            <>
              <Link href={homeOf(user.role)} className="border-b border-line py-4">
                {user.role === 'customer' ? t('Mein Konto', 'My account') : t('Teambereich', 'Team area')}
              </Link>
              <button type="button" onClick={logout} className="cursor-pointer py-4 text-left">
                {t('Abmelden', 'Sign out')}
              </button>
            </>
          ) : (
            <Link href="/login" className="py-4">
              {t('Anmelden', 'Sign in')}
            </Link>
          )}
        </nav>
      )}
    </header>
  );
}

export function Footer({ invite }: { invite?: boolean }) {
  const { t } = useI18n();
  const link = 'w-fit hover:text-white hover:underline underline-offset-4';
  return (
    <footer className="no-print on-dark mt-auto bg-ink text-[#c9d3cc]">
      <div className="mx-auto max-w-[88rem] px-4 sm:px-8">
        {invite && (
          <div className="flex flex-wrap items-center justify-between gap-6 border-b border-white/15 py-14 sm:py-20">
            <p className="max-w-3xl text-4xl leading-[1.05] font-bold tracking-tight text-balance text-white [font-stretch:114%] sm:text-6xl">{t('Was bringt Ihr eigenes Dach?', 'What would your own roof deliver?')}</p>
            <LinkButton href="/planer" className="min-h-14 px-7 text-lg">
              {t('Jetzt ausprobieren', 'Try it now')} <ArrowRight className="size-5" aria-hidden />
            </LinkButton>
          </div>
        )}
        <div className="grid gap-10 py-12 md:grid-cols-[1.6fr_1fr_1fr]">
          <div className="max-w-md leading-relaxed">
            <p className="mb-2 flex items-center gap-3 text-lg font-bold text-white">
              <Mark className="w-9" /> Mertenhof Solar GmbH
            </p>
            <p>
              {t(
                'Fiktiver Fachbetrieb. SolarPlan 3D ist ein Portfolio-Projekt: Firma, Produkte und Preise sind erfunden, die Berechnungen sind echt.',
                'A fictional installer. SolarPlan 3D is a portfolio project: company, products and prices are invented, the calculations are real.',
              )}
            </p>
          </div>
          <nav aria-label={t('Service', 'Service')} className="grid content-start gap-2.5">
            <Link className={link} href="/planer">{t('Dach planen', 'Plan your roof')}</Link>
            <Link className={link} href="/quellen">{t('Rechenweg & Quellen', 'Method & sources')}</Link>
            <Link className={link} href="/login">{DEMO ? t('Demo-Zugänge', 'Demo accounts') : t('Anmelden', 'Sign in')}</Link>
          </nav>
          <nav aria-label={t('Rechtliches', 'Legal')} className="grid content-start gap-2.5">
            <Link className={link} href="/impressum">{t('Impressum', 'Legal notice')}</Link>
            <Link className={link} href="/datenschutz">{t('Datenschutz', 'Privacy')}</Link>
            <Link className={link} href="/barrierefreiheit">{t('Barrierefreiheit', 'Accessibility')}</Link>
          </nav>
        </div>
      </div>
    </footer>
  );
}

export function PageShell({ children, narrow }: { children: ReactNode; narrow?: boolean }) {
  return (
    <div className="flex min-h-dvh flex-col">
      <Header />
      <main id="inhalt" className={clsx('mx-auto w-full px-4 py-10 sm:px-8 sm:py-14', narrow ? 'max-w-3xl' : 'max-w-[88rem]')}>
        {children}
      </main>
      <Footer />
    </div>
  );
}
