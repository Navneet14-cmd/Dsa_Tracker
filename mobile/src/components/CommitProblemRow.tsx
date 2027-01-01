import React, { useState } from 'react';
import { ActivityIndicator, Alert, Linking, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { MaterialIcons } from '@expo/vector-icons';
import { api } from '../services/api';
import { errorMessage } from '../lib/cache';
import { refreshReminders } from '../lib/notifications';
import { DifficultyText, formatDay, ui } from './ui';
import { theme } from '../config/theme';

export interface CommitProblem {
  id: string;
  day: number;
  title: string;
  url: string | null;
  difficulty: string | null;
  leetcodeNumber: number | null;
  leetcodeTitle: string | null;
  leetcodeUrl: string | null;
  solvedAt: string | null;
  points: number;
  suggestedAt: string | null;
}

/** One Commit45 problem with the user's own tick box. */
export default function CommitProblemRow({ problem: p, today, ended, unlockDate, onChanged }: {
  problem: CommitProblem;
  /** Current challenge day */
  today: number;
  ended?: boolean;
  /** YYYY-MM-DD the problem unlocked; needed to tick missed problems. */
  unlockDate?: string;
  onChanged: () => unknown;
}) {
  const [busy, setBusy] = useState(false);

  const send = async (body: object) => {
    setBusy(true);
    try {
      await api.patch(`/commit45/problems/${p.id}`, body);
      await onChanged();
      refreshReminders().catch(() => {});
    } catch (err) {
      Alert.alert("Couldn't save", errorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  const toggle = () => {
    if (p.solvedAt) {
      Alert.alert('Untick this problem?', p.title, [
        { text: 'Cancel', style: 'cancel' },
        { text: 'Untick', style: 'destructive', onPress: () => send({ solved: false }) },
      ]);
    } else if (p.day === today && !ended) {
      send({ solved: true });
    } else {
      Alert.alert('When did you solve it on takeUforward?', p.title, [
        { text: 'Cancel', style: 'cancel' },
        { text: 'The day it unlocked (20)', onPress: () => send({ solved: true, solvedOn: unlockDate }) },
        { text: ended ? 'Later (15)' : 'Today (15)', onPress: () => send(ended ? { solved: true, solvedOn: '2027-02-14' } : { solved: true }) },
      ]);
    }
  };

  const link = p.url ?? p.leetcodeUrl;
  return (
    <View style={styles.row}>
      <TouchableOpacity
        onPress={toggle}
        disabled={busy}
        hitSlop={10}
        accessibilityRole="checkbox"
        accessibilityState={{ checked: !!p.solvedAt, busy }}
        accessibilityLabel={`${p.title}, solved on takeUforward`}
      >
        {busy ? (
          <ActivityIndicator size="small" color={theme.colors.primary} style={{ width: 26 }} />
        ) : (
          <MaterialIcons name={p.solvedAt ? 'check-box' : 'check-box-outline-blank'} size={26} color={p.solvedAt ? theme.colors.success : theme.colors.textSecondary} />
        )}
      </TouchableOpacity>
      <View style={{ flex: 1 }}>
        <Text style={[ui.text, p.solvedAt && { color: theme.colors.textSecondary }]}>{p.title}</Text>
        <Text style={ui.muted}>
          {p.leetcodeNumber ? `LeetCode #${p.leetcodeNumber} ` : 'No LeetCode version '}
          {p.difficulty ? <DifficultyText difficulty={p.difficulty} /> : null}
          {p.solvedAt ? ` · ${formatDay(p.solvedAt)} · ${p.points} pts` : ''}
        </Text>
        {p.suggestedAt ? (
          <Text style={[ui.muted, { color: theme.colors.primaryLight }]}>
            You solved this elsewhere on {formatDay(p.suggestedAt)}. Tick it once it's solved on takeUforward too.
          </Text>
        ) : null}
      </View>
      {link ? (
        <TouchableOpacity onPress={() => Linking.openURL(link)} hitSlop={10} accessibilityRole="link" accessibilityLabel={`Open ${p.title}`}>
          <MaterialIcons name="open-in-new" size={20} color={theme.colors.primaryLight} />
        </TouchableOpacity>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: theme.spacing.md,
    paddingVertical: theme.spacing.sm,
    borderTopWidth: 1,
    borderTopColor: theme.colors.outlineVariant,
  },
});
