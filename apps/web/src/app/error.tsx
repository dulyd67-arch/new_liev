'use client';

import { CircleAlert, RotateCw } from 'lucide-react';
import { useLocale } from '@/lib/locale';

export default function ErrorPage({ reset }: { reset: () => void }) {
  const { pick } = useLocale();
  return <section className="empty-state card" role="alert">
    <span className="icon-orb"><CircleAlert size={24} aria-hidden="true" /></span>
    <h1>{pick('تعذر فتح الصفحة', 'We couldn’t open this page')}</h1>
    <p className="muted">{pick('حاول مرة أخرى. إذا استمرت المشكلة، يمكنك العودة إلى البثوث.', 'Try again. If this continues, you can return to live streams.')}</p>
    <button type="button" className="button secondary" onClick={reset}><RotateCw size={17} aria-hidden="true" />{pick('إعادة المحاولة', 'Try again')}</button>
    <a className="link" href="/">{pick('العودة إلى البثوث', 'Back to streams')}</a>
  </section>;
}
