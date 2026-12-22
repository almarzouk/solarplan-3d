'use client';

import clsx from 'clsx';
import type { ReactNode } from 'react';
import { usePathname } from 'next/navigation';
import { useI18n } from '@/lib/i18n';
import { useUser } from '@/lib/session';
import type { Role, User } from '@/lib/types';
import { ErrorNotice, LinkButton, Loading } from './ui';

/** Friendly page instead of an error. The API enforces every permission itself. `main`: the page has no main element yet. */
export function Guard({ roles, main, children }: { roles: Role[]; main?: boolean; children: (u: User) => ReactNode }) {
  const { user, loading, error } = useUser();
  const { t } = useI18n();
  const path = usePathname();
  if (user && roles.includes(user.role)) return children(user);
  const Box = main ? 'main' : 'div';
  return (
    <Box id={main ? 'inhalt' : undefined} className={clsx('mx-auto w-full max-w-2xl', main && 'px-4')}>
      {loading ? (
        <Loading />
      ) : error ? (
        <ErrorNotice error={error} />
      ) : (
        <div className="grid justify-items-center gap-6 py-20 text-center sm:py-28">
          <h1 className="text-3xl font-extrabold sm:text-4xl">{user ? t('Für diesen Bereich fehlt Ihrem Konto die Berechtigung.', 'Your account has no access to this area.') : t('Bitte melden Sie sich an.', 'Please sign in.')}</h1>
          {!user && <p className="text-lg text-muted">{t('Dieser Bereich gehört zu einem Konto.', 'This area belongs to an account.')}</p>}
          {!user && <LinkButton href={`/login?weiter=${path}`}>{t('Anmelden', 'Sign in')}</LinkButton>}
        </div>
      )}
    </Box>
  );
}
