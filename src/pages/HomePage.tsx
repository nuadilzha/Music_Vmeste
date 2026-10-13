import { useState, type FormEvent } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  ArrowUpRight,
  Search,
  Users,
  AudioLines,
  Guitar,
  Mic2,
  Disc3,
  Radio,
  Piano,
  Drum,
  Headphones,
  Music2,
} from 'lucide-react';
import { useApp } from '@/app/AppProvider';
import { EntityCard } from '@/components/UI';
import { MusicPlayer } from '@/components/MusicPlayer';
const genres = [
  ['Rock', Guitar],
  ['Indie', Radio],
  ['Jazz', Piano],
  ['Electronic', Disc3],
  ['Hip-Hop', Mic2],
  ['Pop', Headphones],
  ['Metal', Drum],
  ['Acoustic', Music2],
] as const;
export function HomePage() {
  const { data } = useApp();
  const navigate = useNavigate();
  const [q, setQ] = useState(''),
    [city, setCity] = useState('');
  const me = data.profiles.find((p) => p.id === data.user?.id);
  const completeness = (p: (typeof data.profiles)[number]) =>
    Number(Boolean(p.photo)) + Number(Boolean(p.description)) + p.portfolio.length;
  const people = [...data.profiles]
    .sort(
      (a, b) =>
        Number(Boolean(a.isDemo)) - Number(Boolean(b.isDemo)) || completeness(b) - completeness(a),
    )
    .slice(0, 6);
  const realPeople = data.profiles.filter((p) => !p.isDemo);
  function search(e: FormEvent) {
    e.preventDefault();
    const p = new URLSearchParams();
    if (q) p.set('q', q);
    if (city) p.set('city', city);
    navigate(`/search?${p}`);
  }
  return (
    <div className="page-shell container">
      <section className="hero-section">
        <div className="hero-copy">
          <div className="eyebrow">
            <span className="status-dot" />
            Сообщество для тех, кто создаёт
          </div>
          <h1>
            Ваш звук.
            <br />
            Ваша <em>команда.</em>
          </h1>
          <p>
            Найдите людей, с которыми хочется играть. Слушайте их музыку, знакомьтесь и создавайте
            своё.
          </p>
          <form className="hero-search" onSubmit={search}>
            <label>
              <span>Кого ищете?</span>
              <input
                aria-label="Кого ищете?"
                placeholder="Гитарист, вокалист, группа…"
                value={q}
                onChange={(e) => setQ(e.target.value)}
              />
            </label>
            <label>
              <span>Город</span>
              <input
                aria-label="Город поиска"
                placeholder="Например, Алматы"
                value={city}
                onChange={(e) => setCity(e.target.value)}
              />
            </label>
            <button className="primary-btn" aria-label="Найти музыкантов">
              <Search size={20} />
            </button>
          </form>
          <div className="hero-actions">
            <Link to={data.user ? '/my-profile' : '/auth?mode=register'} className="link-btn">
              {data.user ? 'Мой профиль' : 'Создать профиль'} <ArrowUpRight size={16} />
            </Link>
            <span className="muted">От первого знакомства до первого концерта</span>
          </div>
          <div className="early-community">
            <div className="community-symbol">
              <Users size={20} />
            </div>
            <div>
              <strong>Будьте у истоков новой сцены</strong>
              <span>Добавьте свой звук. Ваша будущая команда уже может искать вас.</span>
            </div>
          </div>
        </div>
        <MusicPlayer track={me?.music} vinyl editable={Boolean(data.user)} />
      </section>
      <section className="section-block">
        <div className="section-header">
          <div>
            <div className="eyebrow">Начните с настроения</div>
            <h2>Как звучит ваша музыка?</h2>
          </div>
          <AudioLines className="section-mark" size={36} />
        </div>
        <div className="tag-grid">
          {genres.map(([raw, Icon], i) => {
            const genre = raw.replace(',', '');
            return (
              <Link
                key={genre}
                to={`/search?genre=${encodeURIComponent(genre)}`}
                className={`genre-chip genre-${i}`}
              >
                <Icon size={24} />
                <span>{genre}</span>
                <ArrowUpRight size={16} />
              </Link>
            );
          })}
        </div>
      </section>
      <section className="section-block">
        <div className="section-header">
          <div>
            <div className="eyebrow">Люди и их звук</div>
            <h2>Знакомьтесь с участниками</h2>
          </div>
          <Link to="/search" className="link-btn">
            Все профили <ArrowUpRight size={17} />
          </Link>
        </div>
        {people.some((p) => p.isDemo) && (
          <p className="muted section-description">
            Профили с отметкой «Пример» демонстрируют возможности сообщества. Написать можно
            реальным участникам.
          </p>
        )}
        <div className="card-grid">
          {people.map((p) => (
            <EntityCard key={p.id} item={p} />
          ))}
        </div>
        {!realPeople.length && (
          <p className="muted">Станьте первым участником и пригласите своих музыкантов.</p>
        )}
      </section>
      <section className="section-block">
        <div className="section-header">
          <div>
            <div className="eyebrow">Идеи ищут людей</div>
            <h2>Присоединитесь к проекту</h2>
          </div>
          <Link to="/listings" className="link-btn">
            Все объявления ↗
          </Link>
        </div>
        <div className="opportunity-grid">
          {data.listings.slice(0, 3).map((l) => (
            <Link className="panel-card opportunity" to="/listings" key={l.id}>
              <span className="eyebrow">
                {l.city} · {l.format}
              </span>
              <h3>{l.title}</h3>
              <p className="muted">{l.role || 'Ищем единомышленников'}</p>
              <span className="tag">{l.payment || 'Условия обсуждаются'}</span>
              {l.isDemo && <span className="demo-label">Пример</span>}
            </Link>
          ))}
        </div>
      </section>
      <section className="section-block">
        <div className="section-header">
          <div>
            <div className="eyebrow">Собираем состав</div>
            <h2>Группы и коллективы</h2>
          </div>
          <Link to="/search?tab=groups" className="link-btn">
            Все группы ↗
          </Link>
        </div>
        <div className="card-grid">
          {data.groups.slice(0, 3).map((g) => (
            <EntityCard key={g.id} item={g} />
          ))}
        </div>
      </section>
      <section className="how-it-works section-block">
        {[
          ['01', 'Расскажите о себе', 'Город, инструмент и музыка, которую любите.'],
          [
            '02',
            'Добавьте свой звук',
            'Запись репетиции или любимая работа расскажет больше слов.',
          ],
          ['03', 'Найдите свою команду', 'Сохраните профиль и предложите сыграть вместе.'],
        ].map(([n, title, copy]) => (
          <div key={n}>
            <span>{n}</span>
            <h3>{title}</h3>
            <p>{copy}</p>
          </div>
        ))}
      </section>
      <section className="join-banner">
        <Users size={40} />
        <div>
          <h2>Хорошая музыка начинается с людей</h2>
          <p>Пригласите недостающую часть вашей команды.</p>
        </div>
        <Link to="/listings/new" className="primary-btn">
          Создать объявление <ArrowUpRight size={17} />
        </Link>
      </section>
    </div>
  );
}
