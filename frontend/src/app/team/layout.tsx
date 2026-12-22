'use client';

import { BookOpenText, CalendarDays, ClipboardList, Coins, House, LayoutGrid, Package, Ruler, Users } from 'lucide-react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useEffect, useRef, type ReactNode } from 'react';
import { Guard } from '@/components/guard';
import { Header } from '@/components/shell';
import { useI18n } from '@/lib/i18n';
import type { Role } from '@/lib/types';

export default function TeamLayout({ children }: { children: ReactNode }) {
  const { t } = useI18n();
  const path = usePathname();
  const nav = useRef<HTMLElement>(null);
  // On a phone the menu scrolls sideways: keep the current page in sight.
  useEffect(() => {
    const on = nav.current?.querySelector<HTMLElement>('[aria-current=page]');
    if (on) nav.current?.scrollTo({ left: on.offsetLeft - (nav.current.clientWidth - on.offsetWidth) / 2 });
  }, [path]);
  const office: Role[] = ['planner', 'admin'];
  const items: [string, typeof House, string, Role[]][] = [
    ['/team', LayoutGrid, t('Übersicht', 'Overview'), office],
    ['/team', CalendarDays, t('Meine Termine', 'My appointments'), ['installer']],
    ['/team/vorgaenge', ClipboardList, t('Vorgänge', 'Orders'), office],
    ['/team/entwuerfe', House, t('Entwürfe', 'Designs'), office],
    ['/team/katalog', Package, t('Katalog und Preise', 'Catalogue and prices'), office],
    ['/team/tarife', Coins, t('Einspeiseregeln', 'Feed-in rules'), office],
    ['/team/abstaende', Ruler, t('Abstandsregeln', 'Spacing rules'), office],
    ['/team/nutzer', Users, t('Nutzer', 'Users'), ['admin']],
    ['/team/protokoll', BookOpenText, t('Protokoll', 'Audit log'), ['admin']],
  ];
  const roles: Partial<Record<Role, string>> = { planner: t('Planung', 'Planning'), installer: t('Montage', 'Installation'), admin: t('Verwaltung', 'Administration') };
  return (
    <div className="flex min-h-dvh flex-col">
      <Header wide />
      <Guard main roles={['planner', 'installer', 'admin']}>
        {(u) => (
          <div className="grow lg:grid lg:grid-cols-[16.5rem_minmax(0,1fr)]">
            <nav ref={nav} aria-label={t('Teambereich', 'Team area')} className="no-print relative bg-surface max-lg:overflow-x-auto max-lg:[scrollbar-width:none]">
              <div className="flex gap-1 p-2.5 lg:sticky lg:top-16 lg:grid lg:p-4">
                <p className="px-3 pt-2 pb-4 leading-snug max-lg:hidden">
                  <span className="font-bold">{u.name}</span>
                  <br />
                  <span className="text-sm text-muted">{roles[u.role]}</span>
                </p>
                <ul className="flex gap-1 lg:grid">
                  {items
                    .filter((i) => i[3].includes(u.role))
                    .map(([href, Icon, label]) => (
                      <li key={href}>
                        <Link
                          href={href}
                          aria-current={(href === '/team' ? path === href || path.startsWith('/team/termine') : path.startsWith(href)) ? 'page' : undefined}
                          className="flex min-h-11 items-center gap-3 rounded-xl px-3.5 font-medium whitespace-nowrap transition-colors hover:bg-surface-2 aria-[current=page]:bg-ink aria-[current=page]:text-white"
                        >
                          <Icon className="size-5 shrink-0" aria-hidden /> {label}
                        </Link>
                      </li>
                    ))}
                </ul>
              </div>
            </nav>
            <main id="inhalt" className="mx-auto w-full max-w-[80rem] px-4 pt-8 pb-16 sm:px-8 lg:px-12 lg:pt-12">
              {children}
            </main>
          </div>
        )}
      </Guard>
    </div>
  );
}
