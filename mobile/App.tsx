import { useEffect, useRef } from 'react';
import { StatusBar } from 'expo-status-bar';
import * as Notifications from 'expo-notifications';
import { createNavigationContainerRef, NavigationContainer } from '@react-navigation/native';
import RootNavigator from './src/navigation/RootNavigator';
import { useAuthStore } from './src/store/useAuthStore';
import { cancelReminders, requestReminderPermission, startBackgroundRefresh } from './src/lib/notifications';

const navigationRef = createNavigationContainerRef<any>();

/** Opens the screen a tapped reminder is about, once the app is ready for it. */
function useReminderTaps(ready: boolean) {
  const response = Notifications.useLastNotificationResponse();
  const handled = useRef<string | null>(null);
  useEffect(() => {
    const id = response ? `${response.notification.request.identifier}-${response.notification.date}` : null;
    const screen = response?.notification.request.content.data?.screen;
    if (!ready || !id || handled.current === id || typeof screen !== 'string') return;
    const timer = setInterval(() => {
      if (!navigationRef.isReady()) return;
      clearInterval(timer);
      handled.current = id;
      if (screen === 'Revision') navigationRef.navigate('Tabs', { screen: 'Revision' });
      else if (screen === 'Commit45') navigationRef.navigate('Commit45');
      Notifications.clearLastNotificationResponse();
    }, 150);
    return () => clearInterval(timer);
  }, [response, ready]);
}

export default function App() {
  const isHydrated = useAuthStore((s) => s.isHydrated);
  const loggedIn = useAuthStore((s) => s.token !== null);
  useReminderTaps(isHydrated && loggedIn);

  useEffect(() => {
    if (!isHydrated) return;
    if (loggedIn) {
      requestReminderPermission().catch(() => {});
      startBackgroundRefresh();
    } else {
      cancelReminders();
    }
  }, [isHydrated, loggedIn]);

  return (
    <NavigationContainer ref={navigationRef}>
      <StatusBar style="dark" />
      <RootNavigator />
    </NavigationContainer>
  );
}
