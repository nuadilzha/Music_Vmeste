import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { Music2, Play, Pause, ExternalLink, Disc3 } from 'lucide-react';
import { ExternalMusic } from './ExternalMusic';
import { DEFAULT_TRACK, musicSource, type MusicTrack } from '@/shared/music';

const audioEvent = 'music-vmeste:play';
export function stopOtherPlayers(owner: unknown) {
  document.querySelectorAll('video').forEach((video) => {
    if (video !== owner && !video.paused) video.pause();
  });
  window.dispatchEvent(new window.CustomEvent(audioEvent, { detail: owner }));
}
export function MusicPlayer({
  track = DEFAULT_TRACK,
  vinyl = false,
  editable = false,
  waveform = false,
}: {
  track?: MusicTrack;
  vinyl?: boolean;
  editable?: boolean;
  waveform?: boolean;
}) {
  const source = musicSource(track.url);
  const audio = useRef<HTMLAudioElement>(null);
  const wave = useRef<HTMLDivElement>(null);
  const [playing, setPlaying] = useState(false);
  const [opened, setOpened] = useState(false);
  const [error, setError] = useState('');
  const [progress, setProgress] = useState(0);
  const [duration, setDuration] = useState(0);
  const playerId = useRef({});
  const waveInstance = useRef<{ destroy: () => void } | null>(null);
  useEffect(() => {
    setPlaying(false);
    setOpened(false);
    setError('');
    setProgress(0);
    setDuration(0);
  }, [track.url]);
  useEffect(() => {
    const pause = (event: Event) => {
      if ((event as CustomEvent).detail === playerId.current) return;
      audio.current?.pause();
      setOpened(false);
      setPlaying(false);
    };
    window.addEventListener(audioEvent, pause);
    return () => window.removeEventListener(audioEvent, pause);
  }, []);
  useEffect(() => {
    let cancelled = false;
    if (!waveform || !opened || source?.kind !== 'audio' || !wave.current || !audio.current) return;
    void import('wavesurfer.js')
      .then(({ default: WaveSurfer }) => {
        if (cancelled || !wave.current || !audio.current) return;
        const instance = WaveSurfer.create({
          container: wave.current,
          media: audio.current,
          height: 48,
          waveColor: '#515d47',
          progressColor: '#c6f36a',
          cursorColor: '#eeeeef',
          barWidth: 2,
          barGap: 3,
          normalize: true,
        });
        // Cross-origin sources may play normally but disallow waveform analysis.
        instance.on('error', () => {});
        waveInstance.current = instance;
      })
      .catch(() => {});
    return () => {
      cancelled = true;
      waveInstance.current?.destroy();
      waveInstance.current = null;
    };
  }, [waveform, opened, track.url, source?.kind]);
  async function toggle() {
    if (source?.kind !== 'audio') {
      stopOtherPlayers(playerId.current);
      setOpened((v) => !v);
      setPlaying(false);
      return;
    }
    const el = audio.current;
    if (!el) return;
    if (!el.paused) {
      el.pause();
      return;
    }
    setOpened(true);
    setError('');
    stopOtherPlayers(playerId.current);
    try {
      await el.play();
    } catch {
      setError('Не удалось воспроизвести. Проверьте ссылку или откройте источник.');
    }
  }
  const format = (value: number) =>
    `${Math.floor(value / 60)}:${String(Math.floor(value % 60)).padStart(2, '0')}`;
  return (
    <section
      className={`music-player ${vinyl ? 'vinyl-player' : 'compact-player'}`}
      aria-label={`Музыка: ${track.title}`}
    >
      {vinyl && (
        <div className="hero-art">
          <button
            type="button"
            className={`record ${playing ? 'is-playing' : ''}`}
            onClick={() => void toggle()}
            aria-label={playing ? 'Поставить пластинку на паузу' : 'Слушать пластинку'}
          >
            <span className="record-label">
              <Music2 size={36} />
              <span>PLAY TOGETHER</span>
              <i className="record-hole" />
            </span>
          </button>
          <span className="art-caption">ВАШ ЗВУК · ВАШЕ НАСТРОЕНИЕ</span>
          <span className="tonearm" aria-hidden="true" />
        </div>
      )}
      <div className="player-console">
        <div className="player-top">
          <button
            type="button"
            className="play-button"
            onClick={() => void toggle()}
            aria-label={playing ? `Пауза: ${track.title}` : `Слушать: ${track.title}`}
          >
            {playing ? <Pause size={19} /> : <Play size={19} />}
          </button>
          <div className="player-title">
            <span className="eyebrow">
              <Disc3 size={12} /> {playing ? 'Сейчас играет' : 'На одной волне'}
            </span>
            <strong>{track.title}</strong>
          </div>
          <a
            href={track.url}
            target="_blank"
            rel="noopener noreferrer"
            className="icon-btn"
            aria-label="Открыть источник музыки"
          >
            <ExternalLink size={16} />
          </a>
        </div>
        {source?.kind === 'audio' && (
          <>
            <audio
              ref={audio}
              src={track.url}
              preload="none"
              onPlay={() => stopOtherPlayers(playerId.current)}
              onPlaying={() => setPlaying(true)}
              onWaiting={() => setPlaying(false)}
              onPause={() => setPlaying(false)}
              onEnded={() => setPlaying(false)}
              onError={() => {
                setPlaying(false);
                setError('Источник музыки недоступен. Выберите другую ссылку.');
              }}
              onLoadedMetadata={() =>
                setDuration(Number.isFinite(audio.current?.duration) ? audio.current!.duration : 0)
              }
              onTimeUpdate={() => setProgress(audio.current?.currentTime || 0)}
            />
            {waveform && opened && <div ref={wave} className="audio-wave" />}
            <div className="player-progress">
              <span>{format(progress)}</span>
              <input
                type="range"
                min="0"
                max={duration || 1}
                step="0.1"
                value={Math.min(progress, duration || 1)}
                disabled={!duration}
                aria-label="Позиция воспроизведения"
                onChange={(e) => {
                  if (audio.current) audio.current.currentTime = Number(e.target.value);
                }}
              />
              <span>{format(duration)}</span>
            </div>
          </>
        )}
        {source && source.kind !== 'audio' && source.kind !== 'link' && opened && (
          <ExternalMusic
            source={source}
            title={track.title}
            onPlaying={(active) => {
              setPlaying(active);
              if (active) stopOtherPlayers(playerId.current);
            }}
          />
        )}
        {opened && source?.kind === 'link' && (
          <p className="field-hint">
            Для этой площадки доступно прослушивание по ссылке «Открыть источник музыки».
          </p>
        )}
        {!source && <p className="form-error">Нужна корректная HTTPS-ссылка на музыку.</p>}
        {error && (
          <p className="form-error" role="alert">
            {error}
          </p>
        )}
        {editable && (
          <Link className="link-btn player-edit" to="/my-profile?step=music">
            Выбрать свою музыку ↗
          </Link>
        )}
      </div>
    </section>
  );
}
