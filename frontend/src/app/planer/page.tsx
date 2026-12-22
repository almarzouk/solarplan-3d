import type { Metadata } from 'next';
import { Designer } from '@/components/designer/designer';

export const metadata: Metadata = { title: 'Dach planen' };
export default function Page() {
  return <Designer />;
}
