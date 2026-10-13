export type Experience = 'Начинающий' | 'Любитель' | 'Опытный' | 'Профи';
export type City = string;
export type Role =
  | 'Вокалист'
  | 'Гитарист'
  | 'Барабанщик'
  | 'Басист'
  | 'Клавишник'
  | 'Продюсер'
  | 'Звукорежиссёр'
  | 'Битмейкер'
  | 'Композитор'
  | 'Автор текстов'
  | 'Аранжировщик';

export type ProfileType = 'musician' | 'group' | 'specialist';

export type MediaItem = {
  id: string;
  title: string;
  description: string;
  type: 'audio' | 'video' | 'image';
  url: string;
  duration?: string;
};

export type UserProfile = {
  id: string;
  type: ProfileType;
  name: string;
  city: City;
  genres: string[];
  role: string;
  roleLabel?: string;
  description: string;
  experience: Experience;
  lookingFor?: string;
  openToProjects?: boolean;
  status?: string;
  availability?: string;
  goals?: string[];
  instruments?: string[];
  favoriteInfluences?: string[];
  links?: string[];
  portfolio: MediaItem[];
  photo: string;
  cover: string;
  isOnline?: boolean;
  music?: { title: string; url: string };
};

export type GroupProfile = {
  id: string;
  type: 'group';
  name: string;
  city: City;
  genres: string[];
  description: string;
  cover: string;
  photo?: string;
  members: { name: string; role: string }[];
  openPositions: string[];
  rehearsalSchedule: string;
  collaboration: string;
  portfolio: MediaItem[];
};

export type Profile = UserProfile & { ownerId: string | null; isDemo?: boolean };
export type Group = GroupProfile & { ownerId: string | null; isDemo?: boolean; createdAt?: string };
export type Listing = {
  id: string;
  ownerId: string | null;
  isDemo?: boolean;
  type: string;
  title: string;
  description: string;
  city: string;
  genres: string[];
  role: string;
  format: string;
  payment: string;
  createdAt?: string;
  expiresAt?: string | null;
};
export type Post = {
  id: string;
  ownerId: string | null;
  isDemo?: boolean;
  author: string;
  text: string;
  tags: string[];
  createdAt: string;
  portfolio?: MediaItem[];
};
export type CatalogResult<T> = { items: T[]; total: number; page: number; pages: number };
export type MusicEvent = {
  id: string;
  ownerId: string;
  title: string;
  city: string;
  description: string;
  startsAt: string;
  place: string;
  createdAt: string;
};
export type Message = {
  id: string;
  sender: string;
  receiver: string;
  text: string;
  createdAt: string;
};
export type User = { id: string; email: string };
export type Chat = {
  id: string;
  name: string;
  ownerId: string | null;
  createdAt: string;
  memberIds: string[];
  memberCount: number;
  lastMessage: { text: string; createdAt: string } | null;
};
export type ChatMessage = Omit<Message, 'receiver'> & { sequence: number; authorName?: string };
export type ChatHistory = { messages: ChatMessage[]; hasMore: boolean };
export type Snapshot = {
  user: User | null;
  profiles: Profile[];
  groups: Group[];
  listings: Listing[];
  posts: Post[];
  favorites: { kind: string; id: string }[];
};
