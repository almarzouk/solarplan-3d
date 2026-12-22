'use client';

import type { ReactNode } from 'react';
import { useI18n } from '@/lib/i18n';
import { PageShell } from './shell';

export type Block = [title: string, ...text: ReactNode[]];

export function Prose({ de, en }: { de: { title: string; intro?: ReactNode; blocks: Block[] }; en: { title: string; intro?: ReactNode; blocks: Block[] } }) {
  const { locale } = useI18n();
  const d = locale === 'en' ? en : de;
  return (
    <PageShell narrow>
      <article className="leading-relaxed [&_a]:text-petrol-700 [&_a]:underline [&_ul]:list-disc [&_ul]:pl-5">
        <h1 className="mb-4 text-3xl leading-tight font-bold sm:text-4xl">{d.title}</h1>
        {d.intro && <div className="text-lg text-muted">{d.intro}</div>}
        {d.blocks.map(([title, ...text]) => (
          <section key={title}>
            <h2 className="mt-8 mb-2 text-xl font-bold">{title}</h2>
            <div className="grid gap-3">{text.map((x, i) => (typeof x === 'string' ? <p key={i}>{x}</p> : <div key={i}>{x}</div>))}</div>
          </section>
        ))}
      </article>
    </PageShell>
  );
}
