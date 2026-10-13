import type { City, Role } from './types';
export const cities: City[] = [
  'Алматы',
  'Астана',
  'Шымкент',
  'Караганда',
  'Нур-Султан',
  'Павлодар',
];
export const genresList = [
  'Rock',
  'Indie',
  'Jazz',
  'Electronic',
  'Funk',
  'Hip-Hop',
  'Metal',
  'Pop',
  'Soul',
  'Punk',
  'Acoustic',
  'Alternative',
];
export const rolesList: Role[] = [
  'Вокалист',
  'Гитарист',
  'Барабанщик',
  'Басист',
  'Клавишник',
  'Продюсер',
  'Звукорежиссёр',
  'Битмейкер',
  'Композитор',
  'Автор текстов',
  'Аранжировщик',
];

export function getAccentForName(name: string) {
  const gradients = [
    'linear-gradient(135deg, #f59e0b, #ef4444)',
    'linear-gradient(135deg, #8b5cf6, #ec4899)',
    'linear-gradient(135deg, #22c55e, #14b8a6)',
    'linear-gradient(135deg, #06b6d4, #3b82f6)',
    'linear-gradient(135deg, #f472b6, #a855f7)',
    'linear-gradient(135deg, #2dd4bf, #0ea5e9)',
    'linear-gradient(135deg, #f97316, #fb7185)',
  ];

  const index =
    name.split('').reduce((total, char) => total + char.charCodeAt(0), 0) % gradients.length;
  return gradients[index];
}
