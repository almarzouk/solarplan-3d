import type { Metadata } from 'next';
import { Sources } from '@/components/legal';

export const metadata: Metadata = { title: 'Rechenweg und Quellen' };
export default function Page() {
  return <Sources />;
}
