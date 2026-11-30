'use client';

import { useEffect, useRef, useState, type FormEvent } from 'react';
import Link from 'next/link';
import { ArrowUpLeft, ArrowUpRight, AudioLines, Gamepad2, Mic2, Music2, Play, Radio, RefreshCw, Search, Sparkles, Swords, Users, Video, Wallet, X } from 'lucide-react';
import { useAuth } from '@/lib/auth';
import { useLocale } from '@/lib/locale';
import type { LiveStream } from '@/lib/streams';
import styles from './home.module.css';

const categories = [
  { id: '', ar: 'الكل', en: 'All live', icon: Radio },
  { id: 'chat', ar: 'دردشة', en: 'Chatting', icon: Mic2 },
  { id: 'music', ar: 'موسيقى', en: 'Music', icon: Music2 },
  { id: 'gaming', ar: 'ألعاب', en: 'Gaming', icon: Gamepad2 },
  { id: 'talent', ar: 'مواهب', en: 'Talent', icon: Sparkles },
];

export function HomePage() {
  const { pick, locale } = useLocale();
  const { request } = useAuth();
  const [category, setCategory] = useState('');
  const [query, setQuery] = useState('');
  const [search, setSearch] = useState('');
  const [streams, setStreams] = useState<LiveStream[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState(false);
  const [retry, setRetry] = useState(0);
  const loadedFilter = useRef<string | null>(null);
  const filtered = Boolean(category || search);
  const DirectionArrow = locale === 'ar' ? ArrowUpLeft : ArrowUpRight;

  useEffect(() => {
    let disposed = false;
    let inFlight = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let deadline: ReturnType<typeof setTimeout> | undefined;
    let controller: AbortController | null = null;
    const parameters = new URLSearchParams();
    if (category) parameters.set('category', category);
    if (search) parameters.set('query', search);
    const filterKey = parameters.toString();
    const needsInitialResult = loadedFilter.current !== filterKey;

    async function load() {
      if (disposed || inFlight || document.hidden) return;
      if (timer) clearTimeout(timer);
      inFlight = true;
      setRefreshing(true);
      controller = new AbortController();
      deadline = setTimeout(() => controller?.abort(), 15_000);
      try {
        const result = await request<{ items: LiveStream[] }>('/streams?' + parameters, { auth: false, signal: controller.signal });
        if (!disposed) {
          setStreams(result.items);
          loadedFilter.current = filterKey;
          setError(false);
        }
      } catch {
        if (!disposed) setError(true);
      } finally {
        if (deadline) clearTimeout(deadline);
        inFlight = false;
        if (!disposed) {
          setLoading(false);
          setRefreshing(false);
          if (!document.hidden) timer = setTimeout(() => void load(), 15_000);
        }
      }
    }

    function visibility() {
      if (timer) clearTimeout(timer);
      if (!document.hidden) void load();
    }

    // Keep a successful directory visible during refreshes. A new filter gets
    // its own loading state, so previous results never masquerade as matches.
    if (needsInitialResult) setStreams([]);
    setLoading(needsInitialResult);
    setError(false);
    void load();
    document.addEventListener('visibilitychange', visibility);
    window.addEventListener('online', visibility);
    return () => {
      disposed = true;
      controller?.abort();
      if (timer) clearTimeout(timer);
      if (deadline) clearTimeout(deadline);
      document.removeEventListener('visibilitychange', visibility);
      window.removeEventListener('online', visibility);
    };
  }, [category, search, retry, request]);

  function submit(event: FormEvent) {
    event.preventDefault();
    const next = query.trim();
    if (next === search) setRetry(value => value + 1);
    else setSearch(next);
  }
  function reset() { setCategory(''); setQuery(''); setSearch(''); }

  return <div className={styles.page} data-testid="home-discovery">
    <section className={styles.intro} aria-labelledby="home-title">
      <div className={styles.introCopy}>
        <p className={styles.kicker}><span aria-hidden="true" />{pick('LIVESTAR · معًا على الهواء', 'LIVESTAR · LIVE, TOGETHER')}</p>
        <h1 id="home-title">{pick('لكل صوت، مساحة.', 'There’s a live for you.')}</h1>
        <p className={styles.introText}>{pick('حديث يستحق المتابعة. وأشخاص يستحقون أن تعرفهم.', 'Good conversations. New faces. A moment worth joining.')}</p>
      </div>
      <Link href="/go-live" className={styles.introAction}><Video size={18} /><span>{pick('ابدأ بثًا', 'Go live')}</span><DirectionArrow size={17} /></Link>
    </section>

    <div className={styles.workspace}>
      <section id="live-streams" className={styles.discovery} aria-labelledby="streams-title">
        <form className={styles.search} role="search" onSubmit={submit}>
          <Search size={19} aria-hidden="true" />
          <input value={query} maxLength={80} onChange={event => setQuery(event.target.value)} aria-label={pick('البحث في البثوث', 'Search live streams')} placeholder={pick('ابحث عن بث أو مبدع', 'Find a stream or creator')} data-testid="home-search" />
          {query && <button type="button" className={styles.clearSearch} onClick={() => { setQuery(''); setSearch(''); }} aria-label={pick('مسح البحث', 'Clear search')}><X size={17} /></button>}
          <button type="submit" className={styles.searchSubmit}>{pick('بحث', 'Search')}</button>
        </form>

        <div className={styles.discoveryHeading}>
          <div className={styles.headingText}><h2 id="streams-title">{pick('على الهواء الآن', 'On air now')}</h2>{!loading && streams.length > 0 && <span className={styles.resultCount}>{new Intl.NumberFormat(locale).format(streams.length)} {pick('بث متاح', 'available')}</span>}</div>
          <button type="button" className={styles.refresh} onClick={() => setRetry(value => value + 1)} disabled={refreshing} aria-label={pick('تحديث البثوث', 'Refresh streams')}><RefreshCw size={16} className={refreshing ? styles.spinning : undefined} /><span>{pick('تحديث', 'Refresh')}</span></button>
        </div>
        <div className={styles.categories} role="group" aria-label={pick('تصنيفات البث', 'Stream categories')}>
          {categories.map(item => <button type="button" className={styles.category + (category === item.id ? ' ' + styles.selectedCategory : '')} aria-pressed={category === item.id} key={item.id} onClick={() => setCategory(item.id)} data-category={item.id}><item.icon size={16} />{pick(item.ar, item.en)}</button>)}
        </div>
        {search && <div className={styles.appliedSearch}><span>{pick('نتائج البحث عن', 'Results for')} <b>“{search}”</b></span><button type="button" onClick={() => { setQuery(''); setSearch(''); }} aria-label={pick('إزالة بحث البثوث', 'Remove stream search')}><X size={16} /></button></div>}

        <div className={styles.results} aria-busy={loading}>
          {loading ? <div className={styles.grid} role="status" aria-label={pick('جارٍ تحميل البثوث', 'Loading streams')}>
            {[0, 1, 2].map(index => <div className={styles.skeletonCard} key={index} aria-hidden="true"><span /><i /><i /></div>)}
            <span className={styles.screenReader}>{pick('جارٍ تحميل البثوث', 'Loading streams')}</span>
          </div> : error && !streams.length ? <div className={styles.empty} role="alert" data-testid="home-error">
            <span className={styles.emptyIcon}><RefreshCw size={32} strokeWidth={1.25} /></span>
            <p className={styles.emptyEyebrow}>{pick('لنحاول مرة أخرى', 'LET’S RECONNECT')}</p>
            <h3>{pick('تعذّر تحميل البثوث.', 'Couldn’t load the live directory.')}</h3>
            <p>{pick('تحقق من اتصالك، ثم أعد المحاولة.', 'Check your connection and try again.')}</p>
            <button type="button" className={styles.secondaryButton} onClick={() => setRetry(value => value + 1)} disabled={refreshing}><RefreshCw size={16} />{pick('إعادة المحاولة', 'Try again')}</button>
          </div> : streams.length ? <>
            {error && <p className={styles.staleNotice} role="status" data-testid="home-refresh-error"><RefreshCw size={15} />{pick('تعذّر التحديث. هذه نتائج آخر اتصال ناجح؛ سنحاول مجددًا.', 'Refresh failed. Showing the last available results; we’ll try again.')}</p>}
            <div className={styles.grid} data-testid="home-stream-grid">
              {streams.map(stream => {
                const itemCategory = categories.find(item => item.id === stream.category);
                const CategoryIcon = itemCategory?.icon ?? Radio;
                return <Link className={styles.streamCard} href={'/live/' + stream.id} key={stream.id} data-testid="home-stream-card">
                  <div className={styles.cover} data-category={stream.category || 'chat'}>
                    <div className={styles.coverTop}><span className={styles.liveBadge}><i aria-hidden="true" />{pick('مباشر', 'LIVE')}</span>{stream.viewerCount !== null && <span className={styles.viewerCount}><Users size={12} /><span>{new Intl.NumberFormat(locale).format(stream.viewerCount)}</span></span>}</div>
                    <span className={styles.coverInitial} aria-hidden="true">{Array.from(stream.creator.displayName.trim())[0] || 'L'}</span>
                    <AudioLines className={styles.coverAudio} size={58} strokeWidth={1} aria-hidden="true" />
                    <span className={styles.play} aria-hidden="true"><Play size={20} fill="currentColor" /></span>
                    <span className={styles.coverCategory}><CategoryIcon size={13} />{itemCategory ? pick(itemCategory.ar, itemCategory.en) : pick('مباشر', 'Live')}</span>
                  </div>
                  <div className={styles.streamDetails}><span className={styles.creatorAvatar} aria-hidden="true">{Array.from(stream.creator.displayName.trim())[0] || 'L'}</span><div><h3>{stream.title}</h3><p>{stream.creator.displayName}</p></div><DirectionArrow size={17} className={styles.streamArrow} aria-hidden="true" /></div>
                </Link>;
              })}
            </div>
          </> : <div className={styles.empty} data-testid="home-empty">
            <span className={styles.emptyIcon}>{filtered ? <Search size={34} strokeWidth={1.25} /> : <Radio size={38} strokeWidth={1.1} />}</span>
            <p className={styles.emptyEyebrow}>{filtered ? pick('جرّب شيئًا آخر', 'KEEP EXPLORING') : pick('الموعد القادم يبدأ بك', 'THE NEXT LIVE COULD BE YOURS')}</p>
            <h3>{filtered ? pick('لا توجد نتائج مطابقة.', 'No matching streams.') : pick('لا توجد بثوث مباشرة الآن.', 'It’s quiet on air right now.')}</h3>
            <p>{filtered ? pick('اختر تصنيفًا آخر أو امسح البحث.', 'Try another category or clear your search.') : pick('ابدأ بثًا وشارك لحظتك، أو عد بعد قليل للمشاهدة.', 'Share a moment of your own, or come back soon to watch.')}</p>
            {filtered ? <button type="button" className={styles.secondaryButton} onClick={reset}><X size={16} />{pick('عرض كل البثوث', 'Show all streams')}</button> : <Link href="/go-live" className={styles.secondaryButton}><Video size={17} />{pick('ابدأ أول بث', 'Start a live stream')}</Link>}
          </div>}
        </div>
      </section>

      <aside className={styles.creatorRail} aria-label={pick('مساحتك على LiveStar', 'Your space on LiveStar')}>
        <section className={styles.creatorNote}>
          <span className={styles.railLabel}><Video size={15} />{pick('من المشاهدة إلى المشاركة', 'YOUR NEXT CHAPTER')}</span>
          <h2>{pick('حديثك له جمهور.', 'Make room for your voice.')}</h2>
          <p>{pick('اختر موضوعك، افتح الكاميرا، وابدأ الحديث.', 'Pick a topic, turn on your camera, and start a conversation.')}</p>
          <Link href="/go-live" className={styles.creatorAction}>{pick('افتح الاستوديو', 'Open your studio')}<DirectionArrow size={17} /></Link>
        </section>
        <nav className={styles.quickLinks} aria-label={pick('اكتشف المزيد', 'Explore more')}>
          <Link className={styles.quickLink} href="/go-live"><Swords size={21} /><span><b>{pick('تحدّيات PK', 'PK battles')}</b><small>{pick('مذيعان، وجولة تجمع الجمهور.', 'Two creators. One shared stage.')}</small></span><DirectionArrow size={16} /></Link>
          <Link className={styles.quickLink + ' ' + styles.walletLink} href="/wallet"><Wallet size={21} /><span><b>{pick('محفظة DU', 'Your DU wallet')}</b><small>{pick('هدايا ترويجية للحظات تعجبك.', 'Free promotional gifts for live moments.')}</small></span><DirectionArrow size={16} /></Link>
        </nav>
        <p className={styles.railFootnote}>{pick('كن حاضرًا. واحترم من يشاركك المساحة.', 'Show up as yourself. Make space for others.')}</p>
      </aside>
    </div>
  </div>;
}
