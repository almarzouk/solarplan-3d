'use client';

import { useQuery } from '@tanstack/react-query';
import { Card, ErrorNotice, Loading, PageHead, Table, td } from '@/components/ui';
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
      <PageHead title={t('Protokoll', 'Audit log')} text={t('Die letzten 100 Änderungen.', 'The last 100 changes.')} />
      {q.error ? (
        <ErrorNotice error={q.error} retry={() => void q.refetch()} />
      ) : !q.data ? (
        <Loading />
      ) : !q.data.length ? (
        <Card className="px-6 py-14 text-center text-lg font-semibold">{t('Seit dem letzten Zurücksetzen gab es keine Änderung.', 'No changes since the last reset.')}</Card>
      ) : (
          <Table label={t('Protokoll', 'Audit log')} head={[t('Zeit', 'Time'), t('Wer', 'Who'), t('Aktion', 'Action'), t('Gegenstand', 'Object')]}>
            {q.data.map((a) => (
              <tr key={a.id}>
                <td className={`${td} whitespace-nowrap`}>{dateTime(a.at, locale)}</td>
                <td className={td}>{a.user ?? t('gelöschtes Konto', 'deleted account')}</td>
                <td className={`${td} font-mono text-sm`}>{a.action}</td>
                <td className={`${td} font-mono text-sm break-all`}>{a.entity} {a.entity_id}</td>
              </tr>
            ))}
          </Table>
      )}
    </>
  );
}
