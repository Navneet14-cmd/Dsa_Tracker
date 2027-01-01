import { create } from 'zustand';
import { persist, createJSONStorage } from 'zustand/middleware';
import AsyncStorage from '@react-native-async-storage/async-storage';
import * as SecureStore from 'expo-secure-store';

// Saved API responses; the same prefix as src/lib/cache.ts (which imports the
// API client, which imports this store).
const API_CACHE_PREFIX = 'api-cache:';
/** Forget saved responses (logout, or switching to another server). */
export async function removeSavedResponses() {
  const keys = (await AsyncStorage.getAllKeys()).filter((k) => k.startsWith(API_CACHE_PREFIX));
  if (keys.length) await AsyncStorage.multiRemove(keys);
}

export interface User {
  id: string;
  email: string;
  name: string | null;
  createdAt: string;
}

export interface Topic {
  id: string;
  name: string;
}

export interface Pattern {
  id: string;
  name: string;
}

interface AuthState {
  token: string | null;
  user: User | null;
  topics: Topic[];
  patterns: Pattern[];
  isHydrated: boolean;
  setAuth: (token: string, user: User) => Promise<void>;
  setUser: (user: User) => void;
  clearAuth: () => Promise<void>;
  setTaxonomy: (topics: Topic[], patterns: Pattern[]) => void;
  loadTokenFromStorage: () => Promise<void>;
}

export const useAuthStore = create<AuthState>()(
  persist(
    (set, get) => ({
      token: null,
      user: null,
      topics: [],
      patterns: [],
      isHydrated: false,

      setAuth: async (token: string, user: User) => {
        try {
          await SecureStore.setItemAsync('jwt_token', token);
          set({ token, user });
        } catch (error) {
          console.error('[Store Error] Failed to write secure token:', error);
        }
      },

      setUser: (user: User) => set({ user }),

      clearAuth: async () => {
        set({ token: null, user: null, topics: [], patterns: [] });
        try {
          await SecureStore.deleteItemAsync('jwt_token');
          await removeSavedResponses();
        } catch (error) {
          console.error('[Store Error] Failed to clear saved data:', error);
        }
      },

      setTaxonomy: (topics: Topic[], patterns: Pattern[]) => {
        set({ topics, patterns });
      },

      loadTokenFromStorage: async () => {
        try {
          const token = await SecureStore.getItemAsync('jwt_token');
          set({ token, isHydrated: true });
        } catch (error) {
          console.error('[Store Error] Failed to read secure token:', error);
          set({ token: null, isHydrated: true });
        }
      },
    }),
    {
      name: 'dsa-tracker-auth-storage',
      storage: createJSONStorage(() => AsyncStorage),
      // Only persist non-sensitive properties to AsyncStorage (exclude token and hydration state)
      partialize: (state) => ({
        user: state.user,
        topics: state.topics,
        patterns: state.patterns,
      }),
      // Run token SecureStore retrieval after AsyncStorage rehydrates
      onRehydrateStorage: () => {
        return (state, error) => {
          if (error) {
            console.error('[Store Error] AsyncStorage hydration failed:', error);
          }
          // Also after a failed read, or the app would wait on the spinner forever.
          (state ?? useAuthStore.getState()).loadTokenFromStorage();
        };
      },
    }
  )
);
