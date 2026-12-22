'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import type { ReactNode } from 'react';
import { Guard } from '@/components/guard';
import { Header } from '@/components/shell';
import { useI18n } from '@/lib/i18n';
import { useUser } from '@/lib/session';
import type { Role } from '@/lib/types';

export default function TeamLayout({ children }: { children: ReactNode }) {
  const { t } = useI18n();
  const path = usePathname();
  const installer = useUser().user?.role === 'installer';
  const items: [string, string, Role[]][] = [
    ['/team', installer ? t('Meine Termine', 'My appointments') : t('Übersicht', 'Overview'), ['planner', 'installer', 'admin']],
    ['/team/vorgaenge', t('Vorgänge', 'Orders'), ['planner', 'admin']],
    ['/team/entwuerfe', t('Entwürfe', 'Designs'), ['planner', 'admin']],
    ['/team/katalog', t('Katalog und Preise', 'Catalogue and prices'), ['planner', 'admin']],
    ['/team/tarife', t('Einspeiseregeln', 'Feed-in rules'), ['planner', 'admin']],
    ['/team/abstaende', t('Abstandsregeln', 'Spacing rules'), ['planner', 'admin']],
    ['/team/nutzer', t('Nutzer', 'Users'), ['admin']],
    ['/team/protokoll', t('Protokoll', 'Audit log'), ['admin']],
  ];
  return (
    <div className="flex min-h-dvh flex-col">
      <Header />
      <main id="inhalt" className="mx-auto w-full max-w-7xl grow px-4 py-8 sm:px-6">
        <Guard roles={['planner', 'installer', 'admin']}>
          {(u) => (
            <div className="grid gap-6 lg:grid-cols-[13rem_minmax(0,1fr)] lg:gap-10">
              <nav aria-label={t('Teambereich', 'Team area')} className="no-print -mx-4 overflow-x-auto px-4 lg:mx-0 lg:px-0">
                <p className="mb-2 px-3 text-sm text-muted max-lg:hidden">{u.name}</p>
                <ul className="flex gap-1 lg:grid">
                  {items
                    .filter((i) => i[2].includes(u.role))
                    .map(([href, label]) => {
                      const on = href === '/team' ? path === href : path.startsWith(href);
                      return (
                        <li key={href}>
                          <Link href={href} aria-current={on ? 'page' : undefined} className="block rounded-lg px-3 py-2.5 text-[0.95rem] font-medium whitespace-nowrap hover:bg-petrol-50 aria-[current=page]:bg-petrol-600 aria-[current=page]:text-white">
                            {label}
                          </Link>
                        </li>
                      );
                    })}
                </ul>
              </nav>
              <div className="min-w-0">{children}</div>
            </div>
          )}
        </Guard>
      </main>
    </div>
  );
}
