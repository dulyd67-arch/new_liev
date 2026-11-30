'use client';

import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { Compass, Globe2, LoaderCircle, LogOut, Radio, ShieldCheck, Star, UserRound, Video, Wallet } from 'lucide-react';
import { useState, type ReactNode } from 'react';
import { useAuth } from '@/lib/auth';
import { useLocale } from '@/lib/locale';
import { safeAvatarSource } from '@/lib/profiles';
import styles from './shell.module.css';

export function Brand() {
  return <Link href="/" className={'brand ' + styles.brand} aria-label="LiveStar">
    <span className={styles.brandMark} aria-hidden="true"><Star size={21} strokeWidth={1.8} /></span>
    <span className={styles.wordmark}>Live<span>Star</span><i aria-hidden="true" /></span>
  </Link>;
}

export function Shell({ children }: { children: ReactNode }) {
  const { pick, locale, setLocale } = useLocale();
  const { user, actor, logout } = useAuth();
  const pathname = usePathname();
  const router = useRouter();
  const [signingOut, setSigningOut] = useState(false);
  const [logoutError, setLogoutError] = useState(false);
  const isHome = pathname === '/';
  const isAdmin = pathname === '/admin';
  const isWallet = pathname === '/wallet';
  const ownProfileHref = user?.profile?.username ? '/u/' + encodeURIComponent(user.profile.username) : '/profile';
  const isOwnProfile = pathname === '/profile' || (!!user?.profile?.username && pathname === ownProfileHref);
  const canManage = actor?.roles.some(role => role === 'ADMIN' || role === 'SUPER_ADMIN');
  const avatar = safeAvatarSource(user?.profile?.avatarKey);

  async function signOut() {
    if (signingOut) return;
    setSigningOut(true);
    setLogoutError(false);
    try {
      await logout();
      router.replace('/');
    } catch {
      setLogoutError(true);
    } finally {
      setSigningOut(false);
    }
  }

  // Watching and broadcasting keep their dedicated full-screen controls.
  if (pathname === '/go-live' || /^\/live\/[^/]+$/.test(pathname)) return <main id="main-content">{children}</main>;

  return <div className={'app-shell ' + styles.shell}>
    <a className="skip-link" href="#main-content">{pick('انتقل إلى المحتوى', 'Skip to content')}</a>
    <header className={'topbar ' + styles.header}>
      <Brand />
      <nav className={'main-navigation ' + styles.mainNavigation} aria-label={pick('القائمة الرئيسية', 'Main navigation')}>
        <Link href="/" className={styles.navLink} aria-current={isHome ? 'page' : undefined}><Compass size={18} /><span>{pick('اكتشف', 'Discover')}</span></Link>
        <Link href="/go-live" className={styles.navLink}><Video size={18} /><span>{pick('استوديو البث', 'Your studio')}</span></Link>
        <Link href="/wallet" className={styles.navLink} aria-current={isWallet ? 'page' : undefined}><Wallet size={18} /><span>{pick('محفظة DU', 'DU wallet')}</span></Link>
      </nav>
      <div className={'top-actions ' + styles.actions}>
        {canManage && <Link href="/admin" className={styles.iconButton + ' ' + styles.adminLink} aria-current={isAdmin ? 'page' : undefined} aria-label={pick('لوحة الإدارة', 'Admin dashboard')} title={pick('لوحة الإدارة', 'Admin dashboard')} data-testid="admin-navigation-link"><ShieldCheck size={19} /></Link>}
        <button type="button" className={styles.localeButton} onClick={() => setLocale(locale === 'ar' ? 'en' : 'ar')} aria-label={pick('Switch to English', 'التبديل إلى العربية')}><Globe2 size={17} /><span>{locale === 'ar' ? 'EN' : 'عربي'}</span></button>
        {user ? <>
          <Link href={ownProfileHref} className={styles.accountButton + (canManage ? ' ' + styles.adminAccountButton : '')} aria-label={pick('ملفي الشخصي', 'My profile')}><span className={styles.accountInitial}>{avatar ? <img className={styles.accountAvatar} src={avatar} alt="" width={32} height={32} /> : Array.from(user.profile?.displayName || user.profile?.username || 'L')[0]}</span><span className={styles.accountName}>{user.profile?.displayName || user.profile?.username}</span></Link>
          <button type="button" className={styles.iconButton} disabled={signingOut} aria-label={pick('تسجيل الخروج', 'Sign out')} onClick={() => void signOut()}>{signingOut ? <LoaderCircle size={18} className={styles.spinning} /> : <LogOut size={18} />}</button>
        </> : <Link className={styles.login} href="/login">{pick('تسجيل الدخول', 'Sign in')}</Link>}
      </div>
    </header>

    {logoutError && user && <div className={styles.sessionNotice} role="alert" data-testid="logout-error"><p>{pick('تعذّر تسجيل الخروج. تحقق من اتصالك وحاول مجددًا.', 'Couldn’t sign out. Check your connection and try again.')}</p><button type="button" onClick={() => void signOut()} disabled={signingOut}>{pick('إعادة المحاولة', 'Try again')}</button></div>}

    <main id="main-content" className={'page-content ' + styles.content}>{children}</main>

    <footer className={'site-footer ' + styles.footer}>
      <span className={styles.footerIdentity}><Radio size={15} aria-hidden="true" />LiveStar</span>
      <span className={styles.footerCopy}>{pick('لحظات تجمعنا.', 'Live moments, shared.')}</span>
      <nav aria-label={pick('معلومات المنصة', 'Platform information')}><Link href="/privacy">{pick('الخصوصية', 'Privacy')}</Link><Link href="/terms">{pick('الشروط', 'Terms')}</Link></nav>
    </footer>

    <nav className={styles.mobileNavigation} aria-label={pick('التنقل السريع', 'Quick navigation')} data-testid="home-mobile-navigation">
      <Link href="/" aria-current={isHome ? 'page' : undefined}><Compass size={21} /><span>{pick('اكتشف', 'Discover')}</span></Link>
      <Link href="/go-live" className={styles.broadcast}><span className={styles.broadcastIcon}><Video size={21} /></span><span>{pick('ابدأ بثًا', 'Go live')}</span></Link>
      <Link href="/wallet" aria-current={isWallet ? 'page' : undefined}><Wallet size={21} /><span>{pick('المحفظة', 'Wallet')}</span></Link>
      <Link href={ownProfileHref} aria-current={isOwnProfile ? 'page' : undefined}><UserRound size={21} /><span>{pick('حسابي', 'Account')}</span></Link>
    </nav>
  </div>;
}
