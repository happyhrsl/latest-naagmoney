'use client';

// Shared clip platform icon used by the public clip-showcase panel and the
// admin clips moderation tab. Created to remove verbatim duplication of
// `PlatformIcon` between:
//   - src/components/panels/admin/clips-tab.tsx
//   - src/components/panels/clip-showcase.tsx

import { Film, Instagram, Smartphone, Youtube } from 'lucide-react';

export function PlatformIcon({ platform, size = 'sm' }: { platform: string; size?: 'sm' | 'lg' }) {
  const p = platform.toLowerCase();
  const isShort = p.includes('shorts');
  if (p.includes('youtube')) return size === 'lg'
    ? <Youtube className={`mx-auto ${isShort ? 'w-7 h-7' : 'w-8 h-8'} text-red-500`} />
    : <Youtube className={`w-3 h-3 ${isShort ? 'text-red-400' : 'text-red-500'}`} />;
  if (p.includes('instagram')) return size === 'lg' ? <Instagram className="w-8 h-8 text-pink-400 mx-auto" /> : <Instagram className="w-3 h-3 text-pink-400" />;
  if (isShort) return size === 'lg' ? <Smartphone className="w-7 h-7 text-red-400 mx-auto" /> : <Smartphone className="w-3 h-3 text-red-400" />;
  return size === 'lg' ? <Film className="w-8 h-8 text-slate-500 mx-auto" /> : <Film className="w-3 h-3 text-slate-400" />;
}
