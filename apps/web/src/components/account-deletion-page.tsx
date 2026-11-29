'use client';

import Link from 'next/link';
import { useRef, useState, type FormEvent } from 'react';
import { CheckCircle2, LoaderCircle, Trash2 } from 'lucide-react';
import { ApiError, useAuth, useErrorMessage } from '@/lib/auth';
import { useLocale } from '@/lib/locale';

export function AccountDeletionPage() {
  const { user, loading, request, clearSession } = useAuth();
  const { pick } = useLocale();
  const errorMessage = useErrorMessage();
  const submitting = useRef(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [accepted, setAccepted] = useState(false);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!user || submitting.current || accepted) return;
    const form = event.currentTarget;
    const input = new FormData(form);
    const password = input.get('password');
    if (typeof password !== 'string' || !password || input.get('acknowledge') !== 'on') return;
    submitting.current = true;
    setBusy(true);
    setError('');
    try {
      const result = await request<{ status: string }>('/users/me', {
        method: 'DELETE',
        body: JSON.stringify({ password }),
      });
      if (result.status !== 'deletion_pending') throw new Error('Deletion was not confirmed.');
      form.reset();
      setAccepted(true);
      clearSession();
    } catch (reason) {
      setError(reason instanceof ApiError && reason.status === 401
        ? pick('تعذر تأكيد كلمة المرور أو انتهت جلستك. راجع كلمة المرور، أو سجّل الدخول مجددًا ثم حاول.', 'Your password could not be confirmed or your session expired. Check your password, or sign in again and retry.')
        : errorMessage(reason));
    } finally {
      submitting.current = false;
      setBusy(false);
    }
  }

  return <article className="card prose-card" data-testid="account-deletion-page">
    <p className="eyebrow">LIVESTAR</p>
    <h1>{pick('طلب حذف حساب LiveStar', 'Request deletion of your LiveStar account')}</h1>
    <p>{pick('يمكنك تقديم طلب حذف حسابك من هذه الصفحة في التطبيق أو من أي متصفح. نطلب تسجيل الدخول وكلمة المرور لحماية حسابك. فتح الصفحة وحده لا يرسل طلبًا.', 'You can request account deletion here in the app or in a web browser. Sign-in and your current password are required to protect your account. Opening this page does not submit a request.')}</p>

    <h2>{pick('ما الذي يحدث عند قبول الطلب؟', 'What happens when your request is accepted?')}</h2>
    <ul>
      <li>{pick('يُوقف الوصول إلى الحساب وتُلغى جلسات تسجيل الدخول. لا يمكنك استعادة الوصول إلى الحساب بهذا الإجراء.', 'Account access is disabled and sign-in sessions are revoked. This action does not provide a way to restore account access.')}</li>
      <li>{pick('يُزال البريد الإلكتروني الأصلي وكلمة المرور وتاريخ الميلاد وبيانات تأكيد البريد من بيانات الحساب النشطة.', 'Your original email address, password, date of birth and email-verification details are removed from the active account data.')}</li>
      <li>{pick('يُستبدل اسم المستخدم والاسم الظاهر ببيانات لحساب محذوف، وتُزال النبذة والصورة وبيانات البلد. لا يعود ملفك السابق متاحًا للعامة.', 'Your username and display name are replaced with deleted-account details, and your bio, profile photo and country are cleared. Your previous public profile is no longer available.')}</li>
    </ul>

    <h2>{pick('السجلات التي تبقى', 'Records that remain')}</h2>
    <p>{pick('الطلب لا يمحو جميع السجلات: قد تبقى الرسائل التي شاركتها، وبيانات جلسات البث، وعلاقات المتابعة، والبلاغات، وحركة DU وسجلات التدقيق والأمان والموافقات، مرتبطة بمعرّف مرجعي للحساب بعد إزالة بيانات هويتك المذكورة أعلاه. لا تتضمن المنصة حاليًا شراء عملات أو سحب أموال.', 'This request does not erase every record. Shared messages, broadcast-session metadata, follow relationships, reports, DU activity, audit and security records, and consent records may remain linked to a reference account ID after the identity fields listed above are removed. The platform currently has no coin purchases or cash withdrawals.')}</p>
    <p>{pick('لا يوجد موعد معلن لحذف جميع السجلات المتبقية. وقد توجد نسخ من المحتوى احتفظ بها مشاهدون خارج المنصة. راجع سياسة الخصوصية قبل المتابعة.', 'There is no published deadline for erasing all remaining records. Viewers may also hold copies of content outside the platform. Review the privacy policy before continuing.')}</p>
    <p><Link href="/privacy" className="link">{pick('سياسة الخصوصية', 'Privacy policy')}</Link></p>

    {accepted ? <div className="notice" role="status" data-testid="account-deletion-accepted">
      <CheckCircle2 size={20} aria-hidden="true" />
      <p>{pick('قُبل طلب حذف الحساب. أُلغي الوصول إلى حسابك وأُزيلت أو استُبدلت بيانات الهوية الموضحة أعلاه. السجلات المتبقية موضحة في هذه الصفحة.', 'Your account deletion request was accepted. Account access has been revoked and the identity fields listed above have been removed or replaced. The remaining records are described on this page.')}</p>
    </div> : loading ? <p role="status"><LoaderCircle size={18} className="spin" aria-hidden="true" /> {pick('جارٍ التحقق من الجلسة…', 'Checking your session…')}</p>
      : user ? <section aria-labelledby="account-deletion-confirmation">
        <h2 id="account-deletion-confirmation">{pick('تأكيد طلب الحذف', 'Confirm your deletion request')}</h2>
        <p>{pick('الحساب الذي ستقدّم الطلب له:', 'You are requesting deletion for:')} <bdi>{user.email}</bdi></p>
        <p>{pick('أنهِ أي بث مباشر بدأته قبل تقديم الطلب. احتفظ بما تحتاجه من بياناتك قبل المتابعة.', 'End any broadcast you started before submitting this request. Keep any account information you need before continuing.')}</p>
        <form className="form-stack" onSubmit={submit} data-testid="account-deletion-form">
          <label className="field">{pick('كلمة المرور الحالية', 'Current password')}
            <input name="password" type="password" autoComplete="current-password" required maxLength={1024} disabled={busy} />
          </label>
          <label className="checkbox-row">
            <input name="acknowledge" type="checkbox" required disabled={busy} />
            <span>{pick('أفهم أن الوصول إلى حسابي سيتوقف وأن بيانات هويتي ستُزال أو تُستبدل، وأن السجلات المذكورة قد تبقى. أريد تقديم طلب حذف الحساب.', 'I understand that account access will end, my identity details will be removed or replaced, and the records described above may remain. I want to request account deletion.')}</span>
          </label>
          {error && <p className="form-error" role="alert">{error}</p>}
          <button className="button secondary" type="submit" disabled={busy} data-testid="account-deletion-submit">
            {busy ? <LoaderCircle size={18} className="spin" aria-hidden="true" /> : <Trash2 size={18} aria-hidden="true" />}
            {busy ? pick('جارٍ إرسال الطلب…', 'Submitting request…') : pick('تأكيد طلب حذف حسابي', 'Confirm my account deletion request')}
          </button>
        </form>
      </section> : <section>
        <h2>{pick('قدّم طلبك بأمان', 'Submit your request securely')}</h2>
        <p>{pick('سجّل الدخول إلى الحساب الذي تريد حذفه، ثم ارجع إلى هذه الصفحة وأكّد الطلب بكلمة المرور. إذا تعذّر الدخول، راجع خيارات استعادة الحساب المتاحة في صفحة تسجيل الدخول.', 'Sign in to the account you want to delete, then return here and confirm with your password. If you cannot sign in, review the account-recovery options available on the sign-in page.')}</p>
        <Link className="button gold" href="/login?returnTo=%2Faccount-deletion" data-testid="account-deletion-sign-in">{pick('تسجيل الدخول لطلب الحذف', 'Sign in to request deletion')}</Link>
      </section>}
    <div className="inline-links"><Link href="/">{pick('العودة للبثوث', 'Back to streams')}</Link>{user && !accepted && <Link href="/settings">{pick('العودة للإعدادات', 'Back to settings')}</Link>}</div>
  </article>;
}
