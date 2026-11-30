'use client';

import { useLocale } from '@/lib/locale';

export default function Loading() {
  const { pick } = useLocale();
  return <div className="loading-layout" role="status" aria-live="polite" aria-busy="true">
    <p className="muted">{pick('جارٍ فتح الصفحة…', 'Opening your page…')}</p>
    <div className="skeleton" aria-hidden="true" />
    <div className="skeleton" aria-hidden="true" />
  </div>;
}
