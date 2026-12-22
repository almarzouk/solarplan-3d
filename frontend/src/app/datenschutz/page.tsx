import type { Metadata } from 'next';
import { Privacy } from '@/components/legal';

export const metadata: Metadata = { title: 'Datenschutzerklärung' };
export default function Page() {
  return <Privacy />;
}
