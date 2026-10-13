export type MusicTrack = { title: string; url: string };
export const DEFAULT_TRACK: MusicTrack = {
  title: 'SoundHelix · Song 1',
  url: 'https://www.soundhelix.com/examples/mp3/SoundHelix-Song-1.mp3',
};
export type MusicSource = {
  kind: 'audio' | 'youtube' | 'soundcloud' | 'spotify' | 'link';
  url: string;
};
export function musicSource(value: string): MusicSource | null {
  if (/^\/uploads\/[a-f0-9-]+\.(mp3|wav|ogg)$/.test(value)) return { kind: 'audio', url: value };
  try {
    const u = new URL(value);
    if (u.protocol !== 'https:' || u.username || u.password) return null;
    const host = u.hostname.replace(/^www\./, '');
    if (['youtube.com', 'm.youtube.com', 'youtu.be', 'youtube-nocookie.com'].includes(host)) {
      const id =
        host === 'youtu.be'
          ? u.pathname.slice(1)
          : u.searchParams.get('v') || u.pathname.split('/')[2];
      return /^[\w-]{11}$/.test(id || '')
        ? { kind: 'youtube', url: `https://www.youtube-nocookie.com/embed/${id}?enablejsapi=1` }
        : null;
    }
    if (host === 'soundcloud.com' && u.pathname.split('/').filter(Boolean).length >= 2)
      return {
        kind: 'soundcloud',
        url: `https://w.soundcloud.com/player/?url=${encodeURIComponent(u.href)}&auto_play=false&color=%23c6f36a`,
      };
    if (host === 'open.spotify.com') {
      const m = /^\/(?:intl-[a-z]+\/)?(track|album|playlist)\/([a-zA-Z0-9]+)$/.exec(u.pathname);
      return m ? { kind: 'spotify', url: `https://open.spotify.com/embed/${m[1]}/${m[2]}` } : null;
    }
    return {
      kind: /\.(mp3|wav|ogg|m4a|aac|flac)$/i.test(u.pathname) ? 'audio' : 'link',
      url: u.href,
    };
  } catch {
    return null;
  }
}
