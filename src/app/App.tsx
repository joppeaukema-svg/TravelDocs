import { useEffect, type ReactNode } from 'react';
import { BackupScreen } from '../features/backup/BackupScreen';
import { CountriesScreen, CountryScreen } from '../features/countries/CountriesScreen';
import { DocScreen, DocsScreen, NewDocScreen } from '../features/docs/DocsScreens';
import { EmergencyEditScreen, EmergencyScreen } from '../features/emergency/EmergencyScreens';
import { InsuranceScreen } from '../features/insurance/InsuranceScreen';
import { MoreScreen } from '../features/more/MoreScreen';
import { ConverterScreen } from '../features/money/Converter';
import { ExpenseScreen, MoneyScreen } from '../features/money/MoneyScreen';
import { LanguageScreen, PhrasesScreen } from '../features/phrases/PhrasesScreen';
import { SourcesScreen } from '../features/sources/SourcesScreen';
import { PrintScreen } from '../features/print/PrintScreen';
import { WeatherScreen } from '../features/weather/WeatherScreen';
import { requestPersistentStorage } from '../lib/storage';
import { useLiveRefresh } from '../live/useLive';
import { useTrip } from '../trip/store';
import { DemoBanner } from '../demo/DemoBanner';
import { TogetherScreen } from '../features/together/TogetherScreen';
import { UnsentPrompt } from '../features/together/UnsentPrompt';
import { usePushSync } from '../push/usePush';
import { PersonalScreen } from '../features/personal/PersonalScreen';
import { SettingsScreen } from '../features/settings/SettingsScreen';
import { TodayScreen } from '../features/today/TodayScreen';
import { ChecklistByIndex, ChecklistScreen, ChecklistsScreen } from '../features/checklists/ChecklistScreens';
import { ProfileScreen } from '../features/profile/ProfileScreen';
import { BookingScreen, StayScreen } from '../features/trip/EditScreens';
import { TripScreen } from '../features/trip/TripScreen';
import { useSettings } from '../settings/settings';
import { startAutoLock } from '../vault/autoLock';
import { vaultSession } from '../vault/session';
import { Header } from './Header';
import { matchPath, usePath, useVaultState } from './hooks';
import { TabBar, type Tab } from './TabBar';
import { useAutoUpdate } from './updates';
import { useAutoSync } from '../sync/useSync';

interface Route {
  pattern: string;
  tab: Tab | null;
  render: (params: Record<string, string>) => ReactNode;
}

// More specific patterns first.
const routes: Route[] = [
  { pattern: '/today', tab: 'today', render: () => <TodayScreen /> },
  { pattern: '/trip', tab: 'trip', render: () => <TripScreen /> },
  { pattern: '/trip/stay/:id', tab: 'trip', render: ({ id }) => <StayScreen id={id!} /> },
  { pattern: '/trip/booking/:id', tab: 'trip', render: ({ id }) => <BookingScreen id={id!} /> },
  { pattern: '/docs', tab: 'docs', render: () => <DocsScreen /> },
  { pattern: '/docs/new', tab: 'docs', render: () => <NewDocScreen /> },
  { pattern: '/docs/:id', tab: 'docs', render: ({ id }) => <DocScreen id={id!} /> },
  { pattern: '/countries', tab: 'countries', render: () => <CountriesScreen /> },
  { pattern: '/countries/:code', tab: 'countries', render: ({ code }) => <CountryScreen code={code!} /> },
  { pattern: '/countries/:code/:tab', tab: 'countries', render: ({ code, tab }) => <CountryScreen code={code!} tab={tab} /> },
  { pattern: '/sources', tab: 'countries', render: () => <SourcesScreen /> },
  { pattern: '/weather', tab: 'today', render: () => <WeatherScreen /> },
  { pattern: '/more', tab: 'more', render: () => <MoreScreen /> },
  { pattern: '/together', tab: 'more', render: () => <TogetherScreen /> },
  { pattern: '/insurance', tab: 'more', render: () => <InsuranceScreen /> },
  { pattern: '/personal', tab: 'more', render: () => <PersonalScreen /> },
  { pattern: '/backup', tab: 'more', render: () => <BackupScreen /> },
  { pattern: '/settings', tab: 'more', render: () => <SettingsScreen /> },
  { pattern: '/print', tab: 'more', render: () => <PrintScreen /> },
  { pattern: '/checklists', tab: 'more', render: () => <ChecklistsScreen /> },
  { pattern: '/checklists/:group', tab: 'more', render: ({ group }) => <ChecklistScreen group={group!} /> },
  // Links from push notifications name the stay by its position, not its id.
  { pattern: '/checklists/n/:index', tab: 'more', render: ({ index }) => <ChecklistByIndex index={Number(index)} /> },
  { pattern: '/profile', tab: 'more', render: () => <ProfileScreen /> },
  { pattern: '/money', tab: 'money', render: () => <MoneyScreen /> },
  { pattern: '/money/add', tab: 'money', render: () => <ExpenseScreen /> },
  { pattern: '/money/convert', tab: 'money', render: () => <ConverterScreen /> },
  { pattern: '/money/expense/:id', tab: 'money', render: ({ id }) => <ExpenseScreen id={id!} /> },
  { pattern: '/phrases', tab: 'more', render: () => <PhrasesScreen /> },
  { pattern: '/phrases/:lang', tab: 'more', render: ({ lang }) => <LanguageScreen lang={lang!} /> },
  { pattern: '/emergency', tab: null, render: () => <EmergencyScreen /> },
  { pattern: '/emergency/edit', tab: null, render: () => <EmergencyEditScreen /> },
];

function resolve(path: string): { route: Route; params: Record<string, string> } {
  for (const route of routes) {
    const params = matchPath(route.pattern, path);
    if (params) return { route, params };
  }
  return { route: routes[0]!, params: {} };
}

function useAutoLock() {
  const settings = useSettings();
  const state = useVaultState();
  useEffect(() => {
    if (state !== 'unlocked') return;
    return startAutoLock({
      idleMs: settings.autoLockMinutes * 60_000,
      backgroundGraceMs: settings.backgroundGraceSeconds * 1000,
      lock: () => vaultSession.lock(),
    });
  }, [state, settings.autoLockMinutes, settings.backgroundGraceSeconds]);
}

/**
 * Asks the phone, each time the app starts, to keep its data: without that promise a phone low on
 * space may delete it (the vault included). Browsers grant it by how the app is used, often only
 * once it's on the home screen, so asking once isn't enough.
 */
function useKeepData() {
  useEffect(() => {
    void requestPersistentStorage();
  }, []);
}

function useTheme() {
  const { theme } = useSettings();
  useEffect(() => {
    document.documentElement.dataset.theme = theme;
  }, [theme]);
}

function useLiveData() {
  const trip = useTrip();
  useLiveRefresh([...new Set(trip?.stays.map((s) => s.country) ?? [])]);
}

export function App() {
  const path = usePath();
  const { route, params } = resolve(path);
  useAutoLock();
  useKeepData();
  useTheme();
  useLiveData();
  useAutoUpdate();
  usePushSync();
  useAutoSync();

  useEffect(() => {
    window.scrollTo(0, 0);
  }, [path]);

  return (
    <div className="flex min-h-dvh flex-col">
      <DemoBanner />
      <Header emergencyActive={route.pattern.startsWith('/emergency')} />
      <main className="mx-auto w-full max-w-xl flex-1 px-4 pb-32 pt-2">{route.render(params)}</main>
      <UnsentPrompt />
      <TabBar active={route.tab} />
    </div>
  );
}
