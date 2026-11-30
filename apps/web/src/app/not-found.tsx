'use client';

import Link from 'next/link';
import { ArrowUpRight, Compass } from 'lucide-react';
import { useLocale } from '@/lib/locale';

export default function NotFound() {
  const { pick } = useLocale();
  return <section className="empty-state card">
    <span className="icon-orb"><Compass size={24} aria-hidden="true" /></span>
    <span className="eyebrow">404</span>
    <h1>{pick('هذا الرابط غير متاح', 'This link isn’t available')}</h1>
    <p className="muted">{pick('ربما تغيّر العنوان أو انتهت صلاحية الرابط. اكتشف البثوث المتاحة الآن.', 'The address may have changed or the link may have expired. Explore what’s live now.')}</p>
    <Link href="/" className="button secondary">{pick('اكتشف البثوث', 'Explore live streams')}<ArrowUpRight size={17} aria-hidden="true" /></Link>
  </section>;
}
