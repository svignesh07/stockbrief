import { lazy, Suspense } from 'react';
import { AppProvider } from './hooks/useApp';
import { useRoute } from './hooks/useRoute';
import { Shell } from './layouts/Shell';
import { Dashboard } from './pages/Dashboard';
import { NewsPage } from './pages/NewsPage';
const DiscoverPage = lazy(() => import('./pages/DiscoverPage').then((m) => ({ default: m.DiscoverPage })));
const PortfolioPage = lazy(() => import('./pages/PortfolioPage').then((m) => ({ default: m.PortfolioPage })));
import { CompanyPage } from './pages/CompanyPage';
const AboutPage = lazy(() => import('./pages/AboutPage').then((m) => ({ default: m.AboutPage })));
const SettingsPage = lazy(() => import('./pages/SettingsPage').then((m) => ({ default: m.SettingsPage })));

function Routes() {
  const route = useRoute();
  return (
    <Shell route={route}>
      <Suspense fallback={<p className="muted p-4 text-sm" role="status">Loading…</p>}>
      {route.name === 'home' && <Dashboard />}
      {route.name === 'news' && <NewsPage />}
      {route.name === 'discover' && <DiscoverPage />}
      {route.name === 'portfolio' && <PortfolioPage />}
      {route.name === 'settings' && <SettingsPage />}
      {route.name === 'about' && <AboutPage />}
      {route.name === 'company' && <CompanyPage key={route.id} id={route.id} />}
      </Suspense>
    </Shell>
  );
}

export default function App() {
  return (
    <AppProvider>
      <Routes />
    </AppProvider>
  );
}
