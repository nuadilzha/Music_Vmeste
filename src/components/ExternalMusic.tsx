import { useEffect, useRef, useState } from 'react';
import type { MusicSource } from '@/shared/music';
type YouTubePlayer = { destroy: () => void };
type SoundCloudWidget = {
  bind: (event: string, listener: () => void) => void;
  unbind: (event: string) => void;
};
type SpotifyController = {
  addListener: (
    event: string,
    listener: (event: { data: { isPaused: boolean; isBuffering: boolean } }) => void,
  ) => void;
  destroy: () => void;
};
type SpotifyApi = {
  createController: (
    element: HTMLElement,
    options: { uri: string; width: string; height: number },
    ready: (controller: SpotifyController) => void,
  ) => void;
};
declare global {
  interface Window {
    YT?: {
      Player: new (
        element: HTMLIFrameElement,
        options: {
          events: { onStateChange: (event: { data: number }) => void; onError: () => void };
        },
      ) => YouTubePlayer;
    };
    SC?: {
      Widget: ((frame: HTMLIFrameElement) => SoundCloudWidget) & {
        Events: { PLAY: string; PAUSE: string; FINISH: string; ERROR: string };
      };
    };
    onYouTubeIframeAPIReady?: () => void;
    onSpotifyIframeApiReady?: (api: SpotifyApi) => void;
  }
}
const loaders = new Map<string, Promise<unknown>>();
function loadSdk(kind: string): Promise<unknown> {
  const existing = loaders.get(kind);
  if (existing) return existing;
  const promise = new Promise((resolve, reject) => {
    const timer = window.setTimeout(
      () => reject(new Error('Площадка не отвечает. Откройте трек по ссылке на источник.')),
      15000,
    );
    const done = (value: unknown) => {
      window.clearTimeout(timer);
      resolve(value);
    };
    const script = document.createElement('script');
    script.async = true;
    if (kind === 'youtube') {
      if (window.YT?.Player) {
        done(window.YT);
        return;
      }
      window.onYouTubeIframeAPIReady = () => done(window.YT);
      script.src = 'https://www.youtube.com/iframe_api';
    } else if (kind === 'soundcloud') {
      script.src = 'https://w.soundcloud.com/player/api.js';
      script.onload = () => done(window.SC);
    } else {
      window.onSpotifyIframeApiReady = (api) => done(api);
      script.src = 'https://open.spotify.com/embed/iframe-api/v1';
    }
    script.onerror = () => {
      window.clearTimeout(timer);
      reject(new Error('Не удалось загрузить плеер площадки.'));
    };
    document.head.appendChild(script);
  }).catch((error) => {
    loaders.delete(kind);
    throw error;
  });
  loaders.set(kind, promise);
  return promise;
}
export function ExternalMusic({
  source,
  title,
  onPlaying,
}: {
  source: MusicSource;
  title: string;
  onPlaying: (playing: boolean) => void;
}) {
  const host = useRef<HTMLDivElement>(null),
    callback = useRef(onPlaying);
  callback.current = onPlaying;
  const [error, setError] = useState('');
  useEffect(() => {
    let stopped = false,
      dispose: undefined | (() => void);
    const element = host.current;
    if (!element) return;
    const state = (playing: boolean) => {
      if (!stopped) callback.current(playing);
    };
    const fail = () => {
      if (!stopped) {
        state(false);
        setError('Трек недоступен для встраивания. Откройте источник или выберите другую запись.');
      }
    };
    void loadSdk(source.kind)
      .then((api) => {
        if (stopped) return;
        if (source.kind === 'spotify') {
          const mount = document.createElement('div');
          element.appendChild(mount);
          const path = new URL(source.url).pathname.split('/');
          (api as SpotifyApi).createController(
            mount,
            { uri: `spotify:${path[2]}:${path[3]}`, width: '100%', height: 180 },
            (controller) => {
              if (stopped) {
                controller.destroy();
                return;
              }
              dispose = () => controller.destroy();
              controller.addListener('playback_update', (event) =>
                state(!event.data.isPaused && !event.data.isBuffering),
              );
            },
          );
          return;
        }
        const frame = document.createElement('iframe');
        frame.title = `Плеер ${title}`;
        frame.className = `music-embed ${source.kind}`;
        frame.allow = 'autoplay; encrypted-media; fullscreen; picture-in-picture';
        frame.referrerPolicy = 'strict-origin-when-cross-origin';
        frame.src =
          source.kind === 'youtube'
            ? `${source.url}&origin=${encodeURIComponent(window.location.origin)}`
            : source.url;
        element.appendChild(frame);
        if (source.kind === 'youtube') {
          const player = new window.YT!.Player(frame, {
            events: { onStateChange: (event) => state(event.data === 1), onError: fail },
          });
          dispose = () => player.destroy();
        } else if (window.SC) {
          const widget = window.SC.Widget(frame),
            events = window.SC.Widget.Events;
          widget.bind(events.PLAY, () => state(true));
          widget.bind(events.PAUSE, () => state(false));
          widget.bind(events.FINISH, () => state(false));
          widget.bind(events.ERROR, fail);
          dispose = () => Object.values(events).forEach((event) => widget.unbind(event));
        }
      })
      .catch((e) => {
        if (!stopped) setError(e.message);
      });
    return () => {
      stopped = true;
      dispose?.();
      element.replaceChildren();
    };
  }, [source.kind, source.url, title]);
  return (
    <>
      <div ref={host} />
      {error && (
        <p className="form-error" role="alert">
          {error}
        </p>
      )}
    </>
  );
}
