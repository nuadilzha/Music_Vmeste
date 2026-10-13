export const siteName = 'Музыка вместе';
export const siteDescription =
  'Найдите музыкантов, группы и музыкальных специалистов. Собирайте команду, делитесь портфолио и общайтесь в чатах.';

export function pageMetadata(
  pathname: string,
  entity?: { name: string; description: string; isDemo?: boolean } | null,
) {
  pathname = pathname.replace(/\/+$/, '') || '/';
  const pages: Record<string, [string, string, boolean]> = {
    '/': ['Музыка вместе — музыканты, группы и совместные проекты', siteDescription, true],
    '/search': [
      'Поиск музыкантов и групп — Музыка вместе',
      'Находите музыкантов и специалистов по городу, жанру и роли. Знакомьтесь и создавайте музыкальные проекты.',
      true,
    ],
    '/listings': [
      'Музыкальные объявления — Музыка вместе',
      'Поиск участников для групп, записи и выступлений. Объявления о музыкальных проектах и сотрудничестве.',
      true,
    ],
    '/community': [
      'Сообщество музыкантов — Музыка вместе',
      'Идеи, знакомства и обсуждения в музыкальном сообществе.',
      true,
    ],
    '/events': [
      'Джемы и встречи — Музыка вместе',
      'Музыкальные джемы, репетиции и встречи в вашем городе.',
      true,
    ],
    '/notifications': ['Уведомления — Музыка вместе', 'Приглашения и сообщения.', false],
    '/chats': ['Чаты — Музыка вместе', 'Общий чат и закрытые чаты музыкальных команд.', false],
    '/messages': [
      'Личные сообщения — Музыка вместе',
      'Личная переписка участников сообщества.',
      false,
    ],
    '/auth': [
      'Вход и регистрация — Музыка вместе',
      'Присоединяйтесь к музыкальному сообществу.',
      false,
    ],
    '/my-profile': ['Мой профиль — Музыка вместе', siteDescription, false],
    '/favorites': ['Избранное — Музыка вместе', siteDescription, false],
  };
  if (/^\/(profile|group)\/[^/]+$/.test(pathname)) {
    return entity
      ? {
          title: `${entity.name} — ${siteName}`,
          description: entity.description.slice(0, 180) || siteDescription,
          indexable: !entity.isDemo,
          missing: false,
        }
      : {
          title: `Страница не найдена — ${siteName}`,
          description: siteDescription,
          indexable: false,
          missing: true,
        };
  }
  const page = pages[pathname];
  const editor =
    pathname === '/groups/new' ||
    /^\/(groups|listings)\/[^/]+\/edit$/.test(pathname) ||
    pathname === '/listings/new';
  return {
    title: page?.[0] || (editor ? `Редактор — ${siteName}` : `Страница не найдена — ${siteName}`),
    description: page?.[1] || siteDescription,
    indexable: page?.[2] || false,
    missing: !page && !editor,
  };
}
