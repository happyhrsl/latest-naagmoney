'use client';
import { usePathname } from 'next/navigation';
import { useEffect } from 'react';

export function FooterHideGuard() {
  const pathname = usePathname();
  useEffect(() => {
    if (pathname === '/') {
      document.body.classList.add('nm-hide-seo');
    } else {
      document.body.classList.remove('nm-hide-seo');
    }
    return () => { document.body.classList.remove('nm-hide-seo'); };
  }, [pathname]);
  return null;
}
