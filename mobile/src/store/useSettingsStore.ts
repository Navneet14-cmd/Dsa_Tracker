import { Platform } from 'react-native';
import { create } from 'zustand';
import { persist, createJSONStorage } from 'zustand/middleware';
import AsyncStorage from '@react-native-async-storage/async-storage';

export interface ReminderTime {
  enabled: boolean;
  hour: number;
  minute: number;
}

interface SettingsState {
  /** Chosen in the app; wins over the address the app was built with. */
  serverUrl: string | null;
  reviewReminder: ReminderTime;
  commit45Reminder: ReminderTime;
  setServerUrl: (url: string | null) => void;
  setReminder: (which: 'reviewReminder' | 'commit45Reminder', value: ReminderTime) => void;
}

// Handy while developing; an installed app has to be given the server's address.
const DEV_URL = __DEV__ ? Platform.select({ android: 'http://10.0.2.2:3000', default: 'http://localhost:3000' }) : '';
export const BUILT_IN_URL = process.env.EXPO_PUBLIC_API_URL || DEV_URL || '';

export const useSettingsStore = create<SettingsState>()(
  persist(
    (set) => ({
      serverUrl: null,
      reviewReminder: { enabled: true, hour: 9, minute: 0 },
      commit45Reminder: { enabled: true, hour: 20, minute: 30 },
      setServerUrl: (serverUrl) => set({ serverUrl }),
      setReminder: (which, value) => set({ [which]: value }),
    }),
    { name: 'dsa-tracker-settings', storage: createJSONStorage(() => AsyncStorage) }
  )
);

export const currentServerUrl = () => useSettingsStore.getState().serverUrl ?? BUILT_IN_URL;
