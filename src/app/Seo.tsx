import { useEffect } from 'react';
import { useLocation } from 'react-router-dom';
import { useApp } from './AppProvider';
import { pageMetadata } from '@/shared/seo';

export function Seo() {
  const { data } = useApp();
  const { pathname, search } = useLocation();
  useEffect(() => {
    const normalizedPath = pathname.replace(/\/+$/, '') || '/';
    const match = /^\/(profile|group)\/([^/]+)$/.exec(normalizedPath);
    let entityId = match?.[2];
    try {
      if (entityId) entityId = decodeURIComponent(entityId);
    } catch {
      /* Malformed URLs have no matching entity. */
    }
    const entity = match
      ? (match[1] === 'profile' ? data.profiles : data.groups).find((p) => p.id === entityId)
      : undefined;
    const page = pageMetadata(normalizedPath, entity);
    const origin = document.querySelector<HTMLMetaElement>('meta[name="site-origin"]')?.content;
    const enabled =
      document.querySelector<HTMLMetaElement>('meta[name="site-indexable"]')?.content === 'true';
    document.title = page.title;
    function meta(key: string, value: string, property = false) {
      const attr = property ? 'property' : 'name';
      let tag = document.querySelector<HTMLMetaElement>(`meta[${attr}="${key}"]`);
      if (!tag) {
        tag = document.createElement('meta');
        tag.setAttribute(attr, key);
        document.head.append(tag);
      }
      tag.content = value;
    }
    meta('description', page.description);
    meta('robots', enabled && page.indexable && !search ? 'index, follow' : 'noindex, follow');
    meta('og:title', page.title, true);
    meta('og:description', page.description, true);
    meta('twitter:title', page.title);
    meta('twitter:description', page.description);
    if (origin) {
      let link = document.querySelector<HTMLLinkElement>('link[rel="canonical"]');
      if (!link) {
        link = document.createElement('link');
        link.rel = 'canonical';
        document.head.append(link);
      }
      link.href = origin + normalizedPath;
      meta('og:url', origin + normalizedPath, true);
    }
  }, [pathname, search, data.profiles, data.groups]);
  return null;
}
