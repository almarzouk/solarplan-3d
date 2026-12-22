'use client';

import { useQuery } from '@tanstack/react-query';
import { Lock, LockOpen, Search } from 'lucide-react';
import { useState } from 'react';
import { useDebounced } from '@/components/designer/data';
import { useSave } from '@/components/team/use-save';
import { Badge, Button, Card, Dialog, ErrorNotice, Loading, PageHead, Pager, SelectField, Table, td, TextField, WIDE } from '@/components/ui';
import { api } from '@/lib/api';
import { date } from '@/lib/format';
import { useI18n } from '@/lib/i18n';
import type { Page as Paged, Role } from '@/lib/types';

interface Row {
  id: string;
  name: string;
  email: string;
  role: Role;
  is_active: boolean;
  is_demo: boolean;
  created_at: string;
}

export default function Page() {
  const { t, locale } = useI18n();
  const [q, setQ] = useState('');
  const [role, setRole] = useState('');
  const [page, setPage] = useState(1);
  const [open, setOpen] = useState(false);
  const search = useDebounced(q, 300);
  const list = useQuery({ queryKey: ['users', search, role, page], queryFn: () => api<Paged<Row>>(`/admin/users?${new URLSearchParams({ q: search, role, page: String(page) })}`), placeholderData: (p) => p });
  const { save, busy, error } = useSave('users');
  const roles: Record<Role, string> = { customer: t('Kunde', 'Customer'), planner: t('Planer', 'Planner'), installer: t('Monteur', 'Installer'), admin: t('Verwaltung', 'Administration') };
  return (
    <>
      <PageHead title={t('Nutzer', 'Users')}>
        <Button onClick={() => setOpen(true)}>{t('Mitarbeiterkonto anlegen', 'Create staff account')}</Button>
      </PageHead>
      <div className="mb-6 grid gap-4 sm:grid-cols-[1fr_16rem]">
        <TextField label={t('Suche nach Name oder E-Mail', 'Search by name or e-mail')} icon={Search} type="search" value={q} onChange={(e) => { setQ(e.target.value); setPage(1); }} />
        <SelectField label={t('Rolle', 'Role')} value={role} onChange={(e) => { setRole(e.target.value); setPage(1); }}>
          <option value="">{t('Alle', 'All')}</option>
          {Object.entries(roles).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
        </SelectField>
      </div>
      {!!error && !open && <div className="mb-4"><ErrorNotice error={error} /></div>}
      {list.error ? (
        <ErrorNotice error={list.error} retry={() => void list.refetch()} />
      ) : !list.data ? (
        <Loading />
      ) : !list.data.items.length ? (
        <Card className="px-6 py-14 text-center text-lg font-semibold">{t('Niemand passt zur Suche.', 'Nobody matches your search.')}</Card>
      ) : (
        <>
          <Table label={t('Nutzer', 'Users')} head={[t('Name', 'Name'), [t('Rolle', 'Role'), WIDE], [t('Angelegt', 'Created'), WIDE], [t('Status', 'Status'), WIDE], '']}>
            {list.data.items.map((u) => (
              <tr key={u.id}>
                <td className={td}>
                  <span className="flex items-center gap-4">
                    <span className="grid size-10 shrink-0 place-items-center rounded-full bg-surface-2 text-sm font-bold max-sm:hidden" aria-hidden>
                      {u.name.split(' ').map((w) => w[0]).slice(0, 2).join('')}
                    </span>
                    <span className="min-w-0">
                      <span className="block font-semibold">{u.name}</span>
                      <span className="block text-sm break-all text-muted">{u.email}</span>
                      <span className="block text-sm sm:hidden">{roles[u.role]}{!u.is_active && `, ${t('gesperrt', 'locked')}`}</span>
                    </span>
                  </span>
                </td>
                <td className={`${td} ${WIDE}`}>{roles[u.role]} {u.is_demo && <Badge>Demo</Badge>}</td>
                <td className={`${td} ${WIDE}`}>{date(u.created_at, locale)}</td>
                <td className={`${td} ${WIDE}`}>{u.is_active ? <Badge tone="ok">{t('aktiv', 'active')}</Badge> : <Badge tone="danger">{t('gesperrt', 'locked')}</Badge>}</td>
                <td className={`${td} text-right`}><Button small variant="secondary" disabled={busy} aria-label={`${u.name}: ${u.is_active ? t('Sperren', 'Lock') : t('Entsperren', 'Unlock')}`} onClick={() => void save(`/admin/users/${u.id}`, 'PATCH', { is_active: !u.is_active })}>{u.is_active ? <Lock className="size-4 sm:hidden" aria-hidden /> : <LockOpen className="size-4 sm:hidden" aria-hidden />}<span className="max-sm:hidden">{u.is_active ? t('Sperren', 'Lock') : t('Entsperren', 'Unlock')}</span></Button></td>
              </tr>
            ))}
          </Table>
          <Pager page={list.data.page} pages={list.data.pages} onPage={setPage} />
        </>
      )}
      <Dialog title={t('Mitarbeiterkonto anlegen', 'Create staff account')} open={open} onClose={() => setOpen(false)}>
        <form
          className="grid gap-4"
          onSubmit={async (e) => {
            e.preventDefault();
            if (await save('/admin/users', 'POST', Object.fromEntries(new FormData(e.currentTarget)))) setOpen(false);
          }}
        >
          <TextField label={t('Name', 'Name')} name="name" required minLength={2} />
          <TextField label={t('E-Mail', 'E-mail')} name="email" type="email" required />
          <SelectField label={t('Rolle', 'Role')} name="role">
            {(['planner', 'installer', 'admin'] as const).map((r) => <option key={r} value={r}>{roles[r]}</option>)}
          </SelectField>
          <TextField label={t('Startpasswort', 'Initial password')} name="password" type="password" autoComplete="new-password" required minLength={12} hint={t('Mindestens 12 Zeichen', 'At least 12 characters')} />
          {!!error && <ErrorNotice error={error} />}
          <Button type="submit" busy={busy}>{t('Anlegen', 'Create')}</Button>
        </form>
      </Dialog>
    </>
  );
}
