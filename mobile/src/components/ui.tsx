import React from 'react';
import {
  ActivityIndicator,
  RefreshControl,
  ScrollView,
  StyleProp,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
  ViewStyle,
} from 'react-native';
import { MaterialIcons } from '@expo/vector-icons';
import { theme } from '../config/theme';

export const DIFFICULTY_COLORS: Record<string, string> = {
  EASY: theme.colors.success,
  MEDIUM: theme.colors.warning,
  HARD: theme.colors.danger,
};

export function DifficultyText({ difficulty }: { difficulty: string | null | undefined }) {
  return (
    <Text style={[styles.mono, { color: DIFFICULTY_COLORS[difficulty ?? ''] ?? theme.colors.textSecondary }]}>
      [{difficulty ?? 'UNRATED'}]
    </Text>
  );
}

export const formatWhen = (at: string | number | null | undefined) =>
  at
    ? new Date(at).toLocaleString(undefined, { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' })
    : 'never';

export const formatDay = (at: string | number | null | undefined) =>
  at ? new Date(at).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' }) : 'No date';

export function Card({ children, style, accent, onPress, label }: {
  children: React.ReactNode;
  style?: StyleProp<ViewStyle>;
  accent?: string;
  onPress?: () => void;
  label?: string;
}) {
  const all = [styles.card, accent ? { borderTopWidth: 3, borderTopColor: accent } : null, style];
  if (!onPress) return <View style={all}>{children}</View>;
  return (
    <TouchableOpacity style={all} onPress={onPress} accessibilityRole="button" accessibilityLabel={label} activeOpacity={0.7}>
      {children}
    </TouchableOpacity>
  );
}

export function CardTitle({ children, right }: { children: React.ReactNode; right?: React.ReactNode }) {
  return (
    <View style={styles.titleRow}>
      <Text style={styles.cardTitle}>{children}</Text>
      {right}
    </View>
  );
}

export function SectionTitle({ children }: { children: React.ReactNode }) {
  return <Text style={styles.sectionTitle}>{children}</Text>;
}

export function Button({ title, onPress, busy, disabled, kind = 'primary', style, label }: {
  title: string;
  /** Read out instead of a title that is only a symbol. */
  label?: string;
  onPress: () => void;
  busy?: boolean;
  disabled?: boolean;
  kind?: 'primary' | 'secondary' | 'danger';
  style?: StyleProp<ViewStyle>;
}) {
  const off = busy || disabled;
  const color = kind === 'primary' ? '#ffffff' : kind === 'danger' ? theme.colors.danger : theme.colors.primary;
  return (
    <TouchableOpacity
      style={[styles.button, kind !== 'primary' && styles.buttonOutline, kind === 'danger' && { borderColor: theme.colors.danger }, off && { opacity: 0.5 }, style]}
      onPress={onPress}
      disabled={off}
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled: !!off, busy: !!busy }}
    >
      {busy ? <ActivityIndicator size="small" color={color} /> : <Text style={[styles.buttonText, { color }]}>{title}</Text>}
    </TouchableOpacity>
  );
}

export function Chip({ label, active, onPress }: { label: string; active?: boolean; onPress: () => void }) {
  return (
    <TouchableOpacity
      style={[styles.chip, active && styles.chipActive]}
      onPress={onPress}
      accessibilityRole="button"
      accessibilityState={{ selected: !!active }}
    >
      <Text style={[styles.chipText, active && { color: '#ffffff' }]}>{label}</Text>
    </TouchableOpacity>
  );
}

export function ProgressBar({ value, max, color = theme.colors.success }: { value: number; max: number; color?: string }) {
  const pct = max > 0 ? Math.min(100, (value / max) * 100) : 0;
  return (
    <View style={styles.track} accessibilityRole="progressbar" accessibilityValue={{ min: 0, max, now: value }}>
      <View style={[styles.fill, { width: `${pct}%`, backgroundColor: color }]} />
    </View>
  );
}

export function Stat({ label, value }: { label: string; value: React.ReactNode }) {
  return (
    <View style={styles.stat}>
      <Text style={styles.statValue}>{value}</Text>
      <Text style={styles.statLabel}>{label}</Text>
    </View>
  );
}

/** Says when a screen shows saved data, or that refreshing it failed. */
export function StaleBanner({ error, savedAt, onRetry }: { error: string | null; savedAt: number | null; onRetry: () => void }) {
  if (!error) return null;
  return (
    <TouchableOpacity style={styles.banner} onPress={onRetry} accessibilityRole="button" accessibilityLabel={`${error} Tap to retry.`}>
      <MaterialIcons name="cloud-off" size={18} color={theme.colors.danger} />
      <Text style={styles.bannerText}>
        {savedAt ? `OFFLINE · saved ${formatWhen(savedAt)}. ` : ''}
        {error} Tap to retry.
      </Text>
    </TouchableOpacity>
  );
}

/** Nothing to show and the request failed: never render this as "empty". */
export function ErrorState({ error, onRetry }: { error: string; onRetry: () => void }) {
  return (
    <View style={styles.center}>
      <MaterialIcons name="cloud-off" size={36} color={theme.colors.textSecondary} />
      <Text style={styles.errorText}>{error}</Text>
      <Button title="Try again" onPress={onRetry} />
    </View>
  );
}

export function Loading() {
  return (
    <View style={styles.center}>
      <ActivityIndicator size="large" color={theme.colors.primary} />
    </View>
  );
}

/** Scrolling page with pull-to-refresh, offline banner and load/error states. */
export function DataPage({ state, children }: {
  state: {
    data: unknown;
    error: string | null;
    savedAt: number | null;
    loading: boolean;
    refreshing: boolean;
    refresh: () => void | Promise<void>;
  };
  children: React.ReactNode;
}) {
  if (state.data === null) {
    return state.error ? <ErrorState error={state.error} onRetry={state.refresh} /> : <Loading />;
  }
  return (
    <ScrollView
      style={styles.page}
      contentContainerStyle={styles.pageContent}
      keyboardShouldPersistTaps="handled"
      refreshControl={
        <RefreshControl refreshing={state.refreshing} onRefresh={state.refresh} colors={[theme.colors.primary]} tintColor={theme.colors.primary} />
      }
    >
      <StaleBanner error={state.error} savedAt={state.savedAt} onRetry={state.refresh} />
      {children}
    </ScrollView>
  );
}

export const ui = StyleSheet.create({
  text: { color: theme.colors.text, fontFamily: theme.fonts.sans, fontSize: theme.typography.fontSizes.sm, lineHeight: 20 },
  muted: { color: theme.colors.textSecondary, fontFamily: theme.fonts.sans, fontSize: theme.typography.fontSizes.xs, lineHeight: 17 },
  mono: { color: theme.colors.textSecondary, fontFamily: theme.fonts.mono, fontSize: 11 },
  link: { color: theme.colors.primaryLight, fontFamily: theme.fonts.sans, fontSize: theme.typography.fontSizes.sm, paddingVertical: 6 },
  row: { flexDirection: 'row', alignItems: 'center' },
  between: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  divider: { borderTopWidth: 1, borderTopColor: theme.colors.outlineVariant, borderStyle: 'dashed' },
  input: {
    backgroundColor: theme.colors.surface,
    color: theme.colors.text,
    fontFamily: theme.fonts.sans,
    fontSize: theme.typography.fontSizes.sm,
    borderWidth: 1,
    borderColor: theme.colors.border,
    borderRadius: theme.borderRadius.md,
    paddingHorizontal: theme.spacing.md,
    paddingVertical: 10,
    marginBottom: theme.spacing.sm,
  },
  label: {
    color: theme.colors.textSecondary,
    fontFamily: theme.fonts.sans,
    fontSize: theme.typography.fontSizes.xs,
    fontWeight: theme.typography.fontWeights.semibold,
    marginBottom: 4,
  },
});

const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: theme.colors.background },
  pageContent: { padding: theme.spacing.lg, paddingBottom: theme.spacing.xxl },
  mono: { fontFamily: theme.fonts.mono, fontSize: 11 },
  card: {
    backgroundColor: theme.colors.surface,
    borderWidth: 1,
    borderColor: theme.colors.border,
    borderRadius: theme.borderRadius.md,
    padding: theme.spacing.md,
    marginBottom: theme.spacing.md,
  },
  titleRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: theme.spacing.sm },
  cardTitle: {
    flexShrink: 1,
    color: theme.colors.primary,
    fontFamily: theme.fonts.display,
    fontStyle: 'italic',
    fontWeight: theme.typography.fontWeights.bold,
    fontSize: theme.typography.fontSizes.lg,
  },
  sectionTitle: {
    color: theme.colors.text,
    fontFamily: theme.fonts.sans,
    fontWeight: theme.typography.fontWeights.bold,
    fontSize: theme.typography.fontSizes.sm,
    marginTop: theme.spacing.md,
    marginBottom: theme.spacing.sm,
  },
  button: {
    backgroundColor: theme.colors.primary,
    borderWidth: 1,
    borderColor: theme.colors.primary,
    borderRadius: theme.borderRadius.md,
    minHeight: 44,
    paddingHorizontal: theme.spacing.lg,
    paddingVertical: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  buttonOutline: { backgroundColor: 'transparent', borderColor: theme.colors.border },
  buttonText: { fontFamily: theme.fonts.sans, fontWeight: theme.typography.fontWeights.semibold, fontSize: theme.typography.fontSizes.sm },
  chip: {
    backgroundColor: theme.colors.surface,
    borderWidth: 1,
    borderColor: theme.colors.border,
    borderRadius: theme.borderRadius.md,
    paddingHorizontal: theme.spacing.md,
    paddingVertical: 7,
    marginRight: theme.spacing.sm,
    marginBottom: theme.spacing.sm,
  },
  chipActive: { backgroundColor: theme.colors.primary, borderColor: theme.colors.primary },
  chipText: { color: theme.colors.text, fontFamily: theme.fonts.sans, fontSize: theme.typography.fontSizes.xs },
  track: { height: 8, borderRadius: 4, backgroundColor: theme.colors.outlineVariant, overflow: 'hidden', marginVertical: 6 },
  fill: { height: 8, borderRadius: 4 },
  stat: { flex: 1, alignItems: 'flex-start' },
  statValue: {
    color: theme.colors.primary,
    fontFamily: theme.fonts.display,
    fontWeight: theme.typography.fontWeights.bold,
    fontSize: theme.typography.fontSizes.xl,
  },
  statLabel: { color: theme.colors.textSecondary, fontFamily: theme.fonts.sans, fontSize: 11 },
  banner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: theme.spacing.sm,
    backgroundColor: 'rgba(142, 33, 23, 0.07)',
    borderWidth: 1,
    borderColor: theme.colors.danger,
    borderRadius: theme.borderRadius.md,
    padding: theme.spacing.md,
    marginBottom: theme.spacing.md,
  },
  bannerText: { flex: 1, color: theme.colors.danger, fontFamily: theme.fonts.sans, fontSize: theme.typography.fontSizes.xs, lineHeight: 17 },
  center: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: theme.spacing.md,
    padding: theme.spacing.xl,
    backgroundColor: theme.colors.background,
  },
  errorText: { color: theme.colors.text, fontFamily: theme.fonts.sans, fontSize: theme.typography.fontSizes.sm, textAlign: 'center', lineHeight: 20 },
});
