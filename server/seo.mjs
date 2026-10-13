import { pageMetadata } from '../src/shared/seo.ts';

export const escapeHtml = (value) =>
  String(value).replace(
    /[&<>"']/g,
    (char) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char],
  );

export function createSeo({ publicOrigin, indexSite, get, all }) {
  let origin = '';
  if (publicOrigin) {
    const parsed = new URL(publicOrigin);
    if (
      !['http:', 'https:'].includes(parsed.protocol) ||
      parsed.username ||
      parsed.password ||
      parsed.pathname !== '/' ||
      parsed.search ||
      parsed.hash
    )
      throw new Error('PUBLIC_ORIGIN must be an HTTP(S) origin without path or credentials.');
    origin = parsed.origin;
  }
  const enabled = Boolean(origin && indexSite);
  async function metadata(pathname) {
    const match = /^\/(profile|group)\/([^/]+)$/.exec(pathname);
    return pageMetadata(
      pathname,
      match
        ? (await get(match[1] === 'profile' ? 'profiles' : 'groups', decodeURIComponent(match[2])))
            ?.value
        : undefined,
    );
  }
  async function render(html, pathname, filtered = false) {
    const page = await metadata(pathname);
    const canonical = origin ? origin + pathname : '';
    const robots = enabled && page.indexable && !filtered ? 'index, follow' : 'noindex, follow';
    const head = `<title>${escapeHtml(page.title)}</title>
      <meta name="description" content="${escapeHtml(page.description)}">
      <meta name="robots" content="${robots}">
      <meta name="site-origin" content="${escapeHtml(origin)}">
      <meta name="site-indexable" content="${enabled}">
      <meta property="og:type" content="website">
      <meta property="og:locale" content="ru_RU">
      <meta property="og:site_name" content="Музыка вместе">
      <meta property="og:title" content="${escapeHtml(page.title)}">
      <meta property="og:description" content="${escapeHtml(page.description)}">
      <meta name="twitter:card" content="summary">
      <meta name="twitter:title" content="${escapeHtml(page.title)}">
      <meta name="twitter:description" content="${escapeHtml(page.description)}">
      ${canonical ? `<link rel="canonical" href="${escapeHtml(canonical)}"><meta property="og:url" content="${escapeHtml(canonical)}">` : ''}`;
    return {
      html: html
        .replace(
          /<title>[\s\S]*?<\/title>|<meta\s+(?:name="(?:description|robots|site-origin|site-indexable|twitter:[^"]+)"|property="og:[^"]+")[^>]*>|<link\s+rel="canonical"[^>]*>/gi,
          '',
        )
        .replace('</head>', head + '\n</head>'),
      status: page.missing ? 404 : 200,
      robots,
    };
  }
  async function sitemap() {
    const paths = [
      '/',
      '/search',
      '/listings',
      '/community',
      ...(await all('profiles')).filter((p) => !p.isDemo).map((p) => '/profile/' + p.id),
      ...(await all('groups')).filter((p) => !p.isDemo).map((p) => '/group/' + p.id),
    ];
    return `<?xml version="1.0" encoding="UTF-8"?><urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">${enabled ? paths.map((p) => `<url><loc>${escapeHtml(origin + p)}</loc></url>`).join('') : ''}</urlset>`;
  }
  return {
    render,
    sitemap,
    robots: () =>
      `User-agent: *\n${enabled ? 'Disallow: /api/\nDisallow: /uploads/\n' : 'Disallow: /\n'}${enabled ? `Sitemap: ${origin}/sitemap.xml\n` : ''}`,
  };
}
