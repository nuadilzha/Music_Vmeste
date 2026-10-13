import { lazy, Suspense } from 'react';
import { Route, Routes } from 'react-router-dom';
import { AppLayout } from '@/components/AppLayout';
const HomePage = lazy(() => import('@/pages/HomePage').then((m) => ({ default: m.HomePage })));
const SearchPage = lazy(() =>
  import('@/pages/SearchPage').then((m) => ({ default: m.SearchPage })),
);
const ProfilePage = lazy(() =>
  import('@/pages/ProfilePage').then((m) => ({ default: m.ProfilePage })),
);
const GroupPage = lazy(() => import('@/pages/GroupPage').then((m) => ({ default: m.GroupPage })));
const MyProfilePage = lazy(() =>
  import('@/pages/MyProfilePage').then((m) => ({ default: m.MyProfilePage })),
);
const CommunityPage = lazy(() =>
  import('@/pages/CommunityPage').then((m) => ({ default: m.CommunityPage })),
);
const FavoritesPage = lazy(() =>
  import('@/pages/FavoritesPage').then((m) => ({ default: m.FavoritesPage })),
);
const ListingsPage = lazy(() =>
  import('@/pages/ListingsPage').then((m) => ({ default: m.ListingsPage })),
);
const ListingEditorPage = lazy(() =>
  import('@/pages/ListingsPage').then((m) => ({ default: m.ListingEditorPage })),
);
const GroupEditorPage = lazy(() =>
  import('@/pages/GroupPage').then((m) => ({ default: m.GroupEditorPage })),
);
const AuthPage = lazy(() => import('@/pages/AuthPage').then((m) => ({ default: m.AuthPage })));
const MessagesPage = lazy(() =>
  import('@/pages/MessagesPage').then((m) => ({ default: m.MessagesPage })),
);
const ChatsPage = lazy(() => import('@/pages/ChatsPage').then((m) => ({ default: m.ChatsPage })));
const NotFoundPage = lazy(() =>
  import('@/pages/NotFoundPage').then((m) => ({ default: m.NotFoundPage })),
);
const EventsPage = lazy(() =>
  import('@/pages/EventsPage').then((m) => ({ default: m.EventsPage })),
);
import { NotificationsPage } from '@/components/Notifications';
import { Seo } from './Seo';

export default function App() {
  return (
    <AppLayout>
      <Seo />
      <Suspense
        fallback={
          <div className="page-shell container" role="status">
            Загружаем страницу…
          </div>
        }
      >
        <Routes>
          <Route path="/" element={<HomePage />} />
          <Route path="/search" element={<SearchPage />} />
          <Route path="/profile/:id" element={<ProfilePage />} />
          <Route path="/group/:id" element={<GroupPage />} />
          <Route path="/my-profile" element={<MyProfilePage />} />
          <Route path="/events" element={<EventsPage />} />
          <Route path="/notifications" element={<NotificationsPage />} />
          <Route path="/community" element={<CommunityPage />} />
          <Route path="/favorites" element={<FavoritesPage />} />
          <Route path="/listings" element={<ListingsPage />} />
          <Route path="/auth" element={<AuthPage />} />
          <Route path="/messages" element={<MessagesPage />} />
          <Route path="/chats" element={<ChatsPage />} />
          <Route path="/groups/new" element={<GroupEditorPage />} />
          <Route path="/groups/:id/edit" element={<GroupEditorPage />} />
          <Route path="/listings/new" element={<ListingEditorPage />} />
          <Route path="/listings/:id/edit" element={<ListingEditorPage />} />
          <Route path="*" element={<NotFoundPage />} />
        </Routes>
      </Suspense>
    </AppLayout>
  );
}
