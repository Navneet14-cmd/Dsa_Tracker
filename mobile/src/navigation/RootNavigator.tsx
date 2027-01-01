import React from 'react';
import { View, ActivityIndicator, StyleSheet, TouchableOpacity, Text } from 'react-native';
import { createNativeStackNavigator } from '@react-navigation/native-stack';
import { createBottomTabNavigator, BottomTabBarProps } from '@react-navigation/bottom-tabs';
import { MaterialIcons } from '@expo/vector-icons';
import { useAuthStore } from '../store/useAuthStore';
import { theme } from '../config/theme';

// Import Screens
import LoginScreen from '../screens/LoginScreen';
import RegisterScreen from '../screens/RegisterScreen';
import HomeScreen from '../screens/HomeScreen';
import NeetCodeScreen from '../screens/NeetCodeScreen';
import Commit45Screen from '../screens/Commit45Screen';
import LeetCodeScreen from '../screens/LeetCodeScreen';
import GithubScreen from '../screens/GithubScreen';
import SettingsScreen from '../screens/SettingsScreen';
import ServerScreen from '../screens/ServerScreen';
import LogListScreen from '../screens/LogListScreen';
import LogFormScreen from '../screens/LogFormScreen';
import ProgressScreen from '../screens/ProgressScreen';
import PatternsScreen from '../screens/PatternsScreen';
import RevisionScreen from '../screens/RevisionScreen';

// Navigators
const Stack = createNativeStackNavigator();
const Tab = createBottomTabNavigator();

// Auth Stack Navigation Flow
function AuthNavigator() {
  return (
    <Stack.Navigator
      screenOptions={{
        headerShown: false,
        contentStyle: { backgroundColor: theme.colors.background },
      }}
    >
      <Stack.Screen name="Login" component={LoginScreen} />
      <Stack.Screen name="Register" component={RegisterScreen} />
      <Stack.Screen name="Server" component={ServerScreen} options={{ headerShown: true, title: 'Server', headerStyle: { backgroundColor: theme.colors.background } }} />
    </Stack.Navigator>
  );
}

// Custom Bottom Tab Bar aligned with Ledger Design System
function CustomTabBar({ state, descriptors, navigation, insets }: BottomTabBarProps) {
  return (
    <View style={[styles.tabBarContainer, { paddingBottom: Math.max(insets.bottom, 8) }]}>
      {state.routes.map((route, index) => {
        const { options } = descriptors[route.key];
        const label =
          options.tabBarLabel !== undefined
            ? options.tabBarLabel
            : options.title !== undefined
            ? options.title
            : route.name;

        const isFocused = state.index === index;

        const onPress = () => {
          const event = navigation.emit({
            type: 'tabPress',
            target: route.key,
            canPreventDefault: true,
          });

          if (!isFocused && !event.defaultPrevented) {
            navigation.navigate(route.name, route.params);
          }
        };

        // Icon mapping based on Stitch HTML classes
        let iconName: any = 'circle';
        if (route.name === 'Home') iconName = 'home';
        else if (route.name === 'NeetCode') iconName = 'grid-view';
        else if (route.name === 'Log') iconName = 'format-list-bulleted';
        else if (route.name === 'Progress') iconName = 'analytics';
        else if (route.name === 'Revision') iconName = 'history';

        return (
          <TouchableOpacity
            key={route.key}
            onPress={onPress}
            accessibilityRole="tab"
            accessibilityState={{ selected: isFocused }}
            style={[
              styles.tabButton,
              isFocused && styles.tabButtonActive
            ]}
          >
            <MaterialIcons 
              name={iconName} 
              size={24} 
              color={isFocused ? theme.colors.primary : theme.colors.textSecondary} 
            />
            <Text style={[
              styles.tabLabel,
              isFocused && styles.tabLabelActive
            ]}>
              {label as string}
            </Text>
          </TouchableOpacity>
        );
      })}
    </View>
  );
}

// App Tab Dashboard Navigation Flow
function AppTabNavigator() {
  return (
    <Tab.Navigator
      tabBar={(props) => <CustomTabBar {...props} />}
      screenOptions={{
        headerStyle: {
          backgroundColor: theme.colors.background,
          shadowColor: 'transparent',
          borderBottomWidth: 1,
          borderBottomColor: theme.colors.border,
        },
        headerTintColor: theme.colors.text,
        headerTitleStyle: {
          fontFamily: theme.fonts.display,
          fontStyle: 'italic',
          fontWeight: theme.typography.fontWeights.bold,
          fontSize: theme.typography.fontSizes.xl,
        },
      }}
    >
      <Tab.Screen name="Home" component={HomeScreen} options={{ title: 'Today' }} />
      <Tab.Screen name="Log" component={LogListScreen} options={{ title: 'Ledger' }} />
      <Tab.Screen name="NeetCode" component={NeetCodeScreen} options={{ title: 'NeetCode' }} />
      <Tab.Screen name="Revision" component={RevisionScreen} options={{ title: 'Review' }} />
      <Tab.Screen name="Progress" component={ProgressScreen} options={{ title: 'Stats' }} />
    </Tab.Navigator>
  );
}

// Tabs plus the screens that open on top of them
function AppNavigator() {
  return (
    <Stack.Navigator
      screenOptions={{
        headerStyle: { backgroundColor: theme.colors.background },
        headerShadowVisible: false,
        headerTintColor: theme.colors.text,
        headerTitleStyle: {
          fontFamily: theme.fonts.display,
          fontWeight: theme.typography.fontWeights.bold,
          fontSize: theme.typography.fontSizes.xl,
        },
        contentStyle: { backgroundColor: theme.colors.background },
      }}
    >
      <Stack.Screen name="Tabs" component={AppTabNavigator} options={{ headerShown: false }} />
      <Stack.Screen
        name="LogForm"
        component={LogFormScreen}
        options={({ route }: any) => ({ title: route.params?.problem ? 'Edit Problem' : 'Log New Problem' })}
      />
      <Stack.Screen name="Commit45" component={Commit45Screen} options={{ title: 'Commit45' }} />
      <Stack.Screen name="LeetCode" component={LeetCodeScreen} options={{ title: 'LeetCode' }} />
      <Stack.Screen name="GitHub" component={GithubScreen} options={{ title: 'GitHub' }} />
      <Stack.Screen name="Patterns" component={PatternsScreen} options={{ title: 'Patterns' }} />
      <Stack.Screen name="Settings" component={SettingsScreen} options={{ title: 'Settings' }} />
    </Stack.Navigator>
  );
}

// Root Navigator coordinates Login Stack vs Tab layout
export default function RootNavigator() {
  const token = useAuthStore((state) => state.token);
  const isHydrated = useAuthStore((state) => state.isHydrated);

  // Hydration Guard: Render Loading Spinner while restoring Zustand state/token
  if (!isHydrated) {
    return (
      <View style={styles.loadingContainer}>
        <ActivityIndicator size="large" color={theme.colors.primary} />
      </View>
    );
  }

  // Switch navigation hierarchy based on token availability
  return token ? <AppNavigator /> : <AuthNavigator />;
}

const styles = StyleSheet.create({
  loadingContainer: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    backgroundColor: theme.colors.background,
  },
  tabBarContainer: {
    flexDirection: 'row',
    backgroundColor: theme.colors.surface,
    borderTopWidth: 1,
    borderTopColor: theme.colors.border,
    paddingTop: 0,
  },
  tabButton: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingTop: 8,
    borderTopWidth: 2,
    borderTopColor: 'transparent',
  },
  tabButtonActive: {
    borderTopColor: theme.colors.primary,
  },
  tabLabel: {
    fontFamily: theme.fonts.sans,
    fontSize: 10,
    marginTop: 4,
    color: theme.colors.textSecondary,
  },
  tabLabelActive: {
    color: theme.colors.primary,
  },
});
