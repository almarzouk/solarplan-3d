'use client';

import type { ReactNode } from 'react';
import { usePathname } from 'next/navigation';
import { useI18n } from '@/lib/i18n';
import { useUser } from '@/lib/session';
import type { Role, User } from '@/lib/types';
import { ErrorNotice, LinkButton, Loading, Notice } from './ui';

/** Friendly page instead of an error. The API enforces every permission itself. */
export function Guard({ roles, children }: { roles: Role[]; children: (u: User) => ReactNode }) {
  const { user, loading, error } = useUser();
  const { t } = useI18n();
  const path = usePathname();
  if (loading) return <Loading />;
  if (error) return <ErrorNotice error={error} />;
  if (!user)
    return (
      <Notice title={t('Bitte melden Sie sich an.', 'Please sign in.')} action={<LinkButton small href={`/login?weiter=${path}`}>{t('Anmelden', 'Sign in')}</LinkButton>}>
        {t('Dieser Bereich gehört zu einem Konto.', 'This area belongs to an account.')}
      </Notice>
    );
  if (!roles.includes(user.role)) return <Notice tone="warn">{t('Für diesen Bereich fehlt Ihrem Konto die Berechtigung.', 'Your account has no access to this area.')}</Notice>;
  return children(user);
}
