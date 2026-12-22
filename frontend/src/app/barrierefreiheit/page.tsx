import type { Metadata } from 'next';
import { Accessibility } from '@/components/legal';

export const metadata: Metadata = { title: 'Barrierefreiheit' };
export default function Page() {
  return <Accessibility />;
}
