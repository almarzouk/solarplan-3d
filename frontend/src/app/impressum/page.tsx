import type { Metadata } from 'next';
import { Imprint } from '@/components/legal';

export const metadata: Metadata = { title: 'Impressum' };
export default function Page() {
  return <Imprint />;
}
