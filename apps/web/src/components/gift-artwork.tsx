import { Coffee, Crown, Diamond, Flame, Flower2, Gift, Hand, Heart, Orbit, Rocket, Star } from 'lucide-react';

/** Catalog artwork only. Names, prices and effects still come from the server. */
export function GiftArtwork({ slug, size = 36, className }: { slug: string; size?: number; className?: string }) {
  const common = { width: size, height: size, className, 'aria-hidden': true as const, focusable: false as const };
  if (slug === 'butterfly') return <svg {...common} viewBox="0 0 48 48" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
    <path d="M24 23C19 9 5 7 7 20c1 6 8 9 17 7M24 23C29 9 43 7 41 20c-1 6-8 9-17 7M23 27C10 23 9 38 16 38c5 0 7-7 8-11M25 27c13-4 14 11 7 11-5 0-7-7-8-11M24 20v15M24 20l-4-5m4 5 4-5" />
  </svg>;
  if (slug === 'lion') return <svg {...common} viewBox="0 0 48 48" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
    <path d="m24 5 5 3 6-1 3 6 5 3-1 7 2 6-5 4-2 7-7 1-6 3-6-3-7-1-2-7-5-4 2-6-1-7 5-3 3-6 6 1Z" />
    <path d="M16 17c0-5 5-6 8-2 3-4 8-3 8 2v11a8 8 0 0 1-16 0ZM24 29v5m-4-8 4 3 4-3m-11-4h3m8 0h3" />
  </svg>;
  const icons = { rose: Flower2, heart: Heart, coffee: Coffee, clap: Hand, star: Star, crown: Crown, fire: Flame, rocket: Rocket, diamond: Diamond, galaxy: Orbit };
  const Artwork = icons[slug as keyof typeof icons] || Gift;
  return <Artwork {...common} strokeWidth={1.65} />;
}
