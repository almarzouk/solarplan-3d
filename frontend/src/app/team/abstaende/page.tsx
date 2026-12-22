'use client';

import { useQuery } from '@tanstack/react-query';
import { Pencil } from 'lucide-react';
import { useState } from 'react';
import { useSave } from '@/components/team/use-save';
import { Badge, Button, Check, Dialog, ErrorNotice, Loading, NumberField, PageHead, Table, td, TextField, WIDE } from '@/components/ui';
import { api } from '@/lib/api';
import { num } from '@/lib/format';
import { useI18n } from '@/lib/i18n';

interface Rule {
  state: string;
  name: string;
  edge_m: number;
  obstacle_m: number;
  party_wall_m: number;
  source: string;
  confirmed: boolean;
}

export default function Page() {
  const { t, locale } = useI18n();
  const q = useQuery({ queryKey: ['setbacks'], queryFn: () => api<Rule[]>('/admin/setbacks') });
  const { save, busy, error } = useSave('setbacks');
  const [edit, setEdit] = useState<Rule | null>(null);
  if (q.error) return <ErrorNotice error={q.error} retry={() => void q.refetch()} />;
  if (!q.data) return <Loading />;
  return (
    <>
      <PageHead title={t('Abstandsregeln', 'Spacing rules')} text={t('Abstände der Module zum Dachrand, zu Hindernissen und zur Brandwand je Bundesland. Unbestätigte Werte sind Vorsichtswerte und werden im Ergebnis so benannt.', 'Module clearances to the roof edge, obstacles and party walls per federal state. Unconfirmed values are cautious defaults and labelled as such in results.')} />
        <Table label={t('Abstandsregeln', 'Spacing rules')} head={[t('Bundesland', 'Federal state'), t('Rand (m)', 'Edge (m)'), t('Hindernis (m)', 'Obstacle (m)'), t('Brandwand (m)', 'Party wall (m)'), [t('Status', 'Status'), WIDE], '']}>
          {q.data.map((r) => (
            <tr key={r.state}>
              <td className={`${td} font-semibold`}>{r.name}</td>
              <td className={td}>{num(r.edge_m, locale, 2)}</td>
              <td className={td}>{num(r.obstacle_m, locale, 2)}</td>
              <td className={td}>{num(r.party_wall_m, locale, 2)}</td>
              <td className={`${td} ${WIDE}`}>{r.confirmed ? <Badge tone="ok">{t('bestätigt', 'confirmed')}</Badge> : <Badge tone="warn">{t('Vorsichtswert', 'cautious default')}</Badge>}</td>
              <td className={`${td} text-right`}><Button small icon variant="secondary" aria-label={t(`${r.name} bearbeiten`, `Edit ${r.name}`)} title={t('Bearbeiten', 'Edit')} onClick={() => setEdit(r)}><Pencil className="size-4" aria-hidden /></Button></td>
            </tr>
          ))}
        </Table>
      <Dialog title={edit?.name ?? ''} open={!!edit} onClose={() => setEdit(null)}>
        {edit && (
          <form
            className="grid gap-4"
            onSubmit={async (e) => {
              e.preventDefault();
              const { edge_m, obstacle_m, party_wall_m, source, confirmed } = edit;
              if (await save(`/admin/setbacks/${edit.state}`, 'PUT', { edge_m, obstacle_m, party_wall_m, source, confirmed })) setEdit(null);
            }}
          >
            <div className="grid grid-cols-3 gap-3">
              <NumberField label={t('Rand', 'Edge')} unit="m" min={0} max={3} step={0.05} value={edit.edge_m} onChange={(edge_m) => setEdit({ ...edit, edge_m })} />
              <NumberField label={t('Hindernis', 'Obstacle')} unit="m" min={0} max={3} step={0.05} value={edit.obstacle_m} onChange={(obstacle_m) => setEdit({ ...edit, obstacle_m })} />
              <NumberField label={t('Brandwand', 'Party wall')} unit="m" min={0} max={5} step={0.05} value={edit.party_wall_m} onChange={(party_wall_m) => setEdit({ ...edit, party_wall_m })} />
            </div>
            <TextField label={t('Quelle', 'Source')} maxLength={500} value={edit.source} onChange={(e) => setEdit({ ...edit, source: e.target.value })} />
            <Check label={t('An der Landesbauordnung geprüft', 'Checked against the state building code')} checked={edit.confirmed} onChange={(confirmed) => setEdit({ ...edit, confirmed })} />
            {!!error && <ErrorNotice error={error} />}
            <Button type="submit" busy={busy}>{t('Speichern', 'Save')}</Button>
          </form>
        )}
      </Dialog>
    </>
  );
}
