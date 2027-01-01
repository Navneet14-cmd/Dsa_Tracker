import { Platform } from 'react-native';
import * as BackgroundTask from 'expo-background-task';
import * as Notifications from 'expo-notifications';
import * as TaskManager from 'expo-task-manager';
import { useAuthStore } from '../store/useAuthStore';
import { useSettingsStore } from '../store/useSettingsStore';
import { getWithCache } from './cache';
import { planReminders, ReminderData } from './reminders';

const CHANNEL = 'reminders';
const REFRESH_TASK = 'refresh-reminders';

Notifications.setNotificationHandler({
  handleNotification: async () => ({ shouldShowBanner: true, shouldShowList: true, shouldPlaySound: true, shouldSetBadge: false }),
});

/** Asks once; Android only shows the prompt after a channel exists. */
export async function requestReminderPermission(): Promise<boolean> {
  if (Platform.OS === 'web') return false;
  if (Platform.OS === 'android') {
    await Notifications.setNotificationChannelAsync(CHANNEL, {
      name: 'Study reminders',
      importance: Notifications.AndroidImportance.HIGH,
    });
  }
  const current = await Notifications.getPermissionsAsync();
  if (current.granted) return true;
  if (!current.canAskAgain) return false;
  return (await Notifications.requestPermissionsAsync()).granted;
}

let queue: Promise<unknown> = Promise.resolve();

/** Replaces every scheduled reminder with a fresh plan. */
export function scheduleReminders(data: ReminderData): Promise<void> {
  const run = async () => {
    if (Platform.OS === 'web') return;
    const { granted } = await Notifications.getPermissionsAsync();
    await Notifications.cancelAllScheduledNotificationsAsync();
    if (!granted) return;
    for (const r of planReminders(data, useSettingsStore.getState(), new Date())) {
      await Notifications.scheduleNotificationAsync({
        identifier: r.id,
        content: { title: r.title, body: r.body, data: { screen: r.screen } },
        trigger: { type: Notifications.SchedulableTriggerInputTypes.DATE, date: r.at, channelId: CHANNEL },
      });
    }
  };
  const next = queue.then(run, run);
  queue = next.catch(() => {});
  return next;
}

/** Re-plans from the server's current state (or the saved copy when offline). */
export async function refreshReminders() {
  if (!useAuthStore.getState().token) return;
  const { data } = await getWithCache<ReminderData>('/home');
  await scheduleReminders(data);
}

export const cancelReminders = () => Notifications.cancelAllScheduledNotificationsAsync().catch(() => {});

// While the app is closed: pick up solves the server has synced, so tonight's
// reminder goes away when the work is already done. Android decides the timing.
TaskManager.defineTask(REFRESH_TASK, async () => {
  try {
    await useSettingsStore.persist.rehydrate();
    if (!useAuthStore.getState().token) await useAuthStore.getState().loadTokenFromStorage();
    await refreshReminders();
    return BackgroundTask.BackgroundTaskResult.Success;
  } catch {
    return BackgroundTask.BackgroundTaskResult.Failed;
  }
});

export async function startBackgroundRefresh() {
  try {
    await BackgroundTask.registerTaskAsync(REFRESH_TASK, { minimumInterval: 60 });
  } catch (err) {
    console.warn('[Reminders] Background refresh is not available:', err);
  }
}
