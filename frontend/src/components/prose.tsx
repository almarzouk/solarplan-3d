'use client';

import type { ReactNode } from 'react';
import { useI18n } from '@/lib/i18n';
import { PageShell } from './shell';

export type Block = [title: string, ...text: ReactNode[]];

export function Prose({ de, en }: { de: { title: string; intro?: ReactNode; blocks: Block[] }; en: { title: string; intro?: ReactNode; blocks: Block[] } }) {
  const { locale } = useI18n();
  const d = locale === 'en' ? en : de;
  return (
    <PageShell>
      <article className="[&_a]:underline [&_a]:decoration-1 [&_a]:underline-offset-4 [&_a]:hover:decoration-2 [&_ul]:grid [&_ul]:list-disc [&_ul]:gap-1.5 [&_ul]:pl-5">
        <header className="max-w-4xl pb-10 sm:pt-4 sm:pb-14">
          <h1 className="text-4xl font-extrabold text-balance sm:text-6xl">{d.title}</h1>
          {d.intro && <div className="mt-5 max-w-prose text-lg leading-relaxed text-pretty sm:text-xl">{d.intro}</div>}
        </header>
        {d.blocks.map(([title, ...text]) => (
          <section key={title} className="grid gap-x-12 gap-y-3 border-t border-line py-7 lg:grid-cols-[20rem_minmax(0,1fr)] lg:py-9">
            <h2 className="text-xl leading-snug font-bold text-balance">{title}</h2>
            <div className="grid max-w-[44rem] gap-3 leading-relaxed">{text.map((x, i) => (typeof x === 'string' ? <p key={i}>{x}</p> : <div key={i}>{x}</div>))}</div>
          </section>
        ))}
      </article>
    </PageShell>
  );
}
