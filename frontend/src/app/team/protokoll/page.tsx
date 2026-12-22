'use client';

import { useQuery } from '@tanstack/react-query';
import { Card, ErrorNotice, Loading, Table, td } from '@/components/ui';
import { api } from '@/lib/api';
import { dateTime } from '@/lib/format';
import { useI18n } from '@/lib/i18n';

interface Entry {
  id: string;
  at: string;
  user: string | null;
  action: string;
  entity: string;
  entity_id: string;
}

export default function Page() {
  const { t, locale } = useI18n();
  const q = useQuery({ queryKey: ['audit'], queryFn: () => api<Entry[]>('/admin/audit') });
  return (
    <>
      <h1 className="mb-2 text-3xl font-bold">{t('Protokoll', 'Audit log')}</h1>
      <p className="mb-6 text-muted">{t('Die letzten 100 Änderungen.', 'The last 100 changes.')}</p>
      {q.error ? (
        <ErrorNotice error={q.error} retry={() => void q.refetch()} />
      ) : !q.data ? (
        <Loading />
      ) : !q.data.length ? (
        <Card className="p-10 text-center font-semibold">{t('Seit dem letzten Zurücksetzen gab es keine Änderung.', 'No changes since the last reset.')}</Card>
      ) : (
        <Card className="p-0">
          <Table label={t('Protokoll', 'Audit log')} head={[t('Zeit', 'Time'), t('Wer', 'Who'), t('Aktion', 'Action'), t('Gegenstand', 'Object')]}>
            {q.data.map((a) => (
              <tr key={a.id}>
                <td className={`${td} tabular whitespace-nowrap`}>{dateTime(a.at, locale)}</td>
                <td className={td}>{a.user ?? t('gelöschtes Konto', 'deleted account')}</td>
                <td className={`${td} font-mono text-sm`}>{a.action}</td>
                <td className={`${td} font-mono text-sm break-all`}>{a.entity} {a.entity_id}</td>
              </tr>
            ))}
          </Table>
        </Card>
      )}
    </>
  );
}
