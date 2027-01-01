import React, { useCallback, useState } from 'react';
import { Alert, KeyboardAvoidingView, Modal, TextInput, View, Text, StyleSheet, ActivityIndicator } from 'react-native';
import { useFocusEffect } from '@react-navigation/native';
import { api } from '../services/api';
import { errorMessage } from '../lib/cache';
import { Button, CardTitle, Chip, ui } from './ui';
import { theme } from '../config/theme';

type Entry =
  | { kind: 'attempt'; at: string; id: string; timeTakenMins: number | null; solvedAlone: boolean | null; confidence: number | null; notes: string | null }
  | { kind: 'review'; at: string; id: string; rating: string | null; intervalDays: number };

type Attempt = Extract<Entry, { kind: 'attempt' }>;

const RATING_COLORS: Record<string, string> = {
  AGAIN: theme.colors.danger,
  HARD: theme.colors.warning,
  GOOD: theme.colors.success,
  EASY: theme.colors.primaryLight,
};

const fmt = (iso: string) =>
  new Date(iso).toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' });

/** Time, confidence and hints for one re-attempt; synced ones start empty. */
function AttemptModal({ problemId, attempt, onClose, onSaved }: { problemId: string; attempt: Attempt; onClose: () => void; onSaved: () => unknown }) {
  const [mins, setMins] = useState(attempt.timeTakenMins?.toString() ?? '');
  const [confidence, setConfidence] = useState(attempt.confidence);
  const [alone, setAlone] = useState(attempt.solvedAlone);
  const [busy, setBusy] = useState(false);
  const minutes = /^\d+$/.test(mins.trim()) ? Number(mins) : null;

  const save = async () => {
    setBusy(true);
    try {
      await api.patch(`/problems/${problemId}/attempts/${attempt.id}`, { timeTakenMins: minutes, confidence, solvedAlone: alone });
      await onSaved();
      onClose();
    } catch (err) {
      Alert.alert("Couldn't save", errorMessage(err));
      setBusy(false);
    }
  };

  return (
    <Modal visible transparent animationType="fade" onRequestClose={onClose}>
      <KeyboardAvoidingView behavior="padding" style={{ flex: 1, justifyContent: 'center', padding: theme.spacing.lg, backgroundColor: 'rgba(7, 7, 5, 0.45)' }}>
        <View style={{ backgroundColor: theme.colors.background, padding: theme.spacing.lg, borderRadius: theme.borderRadius.md }}>
          <CardTitle>Re-attempt, {fmt(attempt.at)}</CardTitle>
          <Text style={ui.label}>Time taken (mins)</Text>
          <TextInput style={ui.input} value={mins} onChangeText={setMins} keyboardType="number-pad" accessibilityLabel="Time taken in minutes" />
          <Text style={ui.label}>Confidence (1-5)</Text>
          <View style={{ flexDirection: 'row' }}>
            {[1, 2, 3, 4, 5].map((n) => <Chip key={n} label={String(n)} active={confidence === n} onPress={() => setConfidence(n)} />)}
          </View>
          <Text style={ui.label}>Solved alone</Text>
          <View style={{ flexDirection: 'row' }}>
            <Chip label="Yes" active={alone === true} onPress={() => setAlone(true)} />
            <Chip label="No" active={alone === false} onPress={() => setAlone(false)} />
          </View>
          <Button title="Save" onPress={save} busy={busy} disabled={minutes === null || confidence === null || alone === null} style={{ marginTop: theme.spacing.sm }} />
          <Button title="Cancel" kind="secondary" onPress={onClose} disabled={busy} style={{ marginTop: theme.spacing.sm }} />
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

/** Revision + re-attempt timeline for one problem (GET /problems/:id/revisions). */
export default function ProblemHistory({ problemId }: { problemId: string }) {
  const [data, setData] = useState<any>(null);
  const [error, setError] = useState(false);

  const [editing, setEditing] = useState<Attempt | null>(null);

  const load = useCallback(
    () =>
      api
        .get(`/problems/${problemId}/revisions`)
        .then((res) => {
          setData(res.data);
          setError(false);
        })
        .catch(() => setError(true)),
    [problemId]
  );

  useFocusEffect(
    useCallback(() => {
      load();
    }, [load])
  );

  const remove = (id: string) =>
    Alert.alert('Delete this re-attempt?', 'It will no longer count toward your streak and heatmap.', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Delete',
        style: 'destructive',
        onPress: () =>
          api
            .delete(`/problems/${problemId}/attempts/${id}`)
            .then(load)
            .catch((err) => Alert.alert("Couldn't delete it", errorMessage(err))),
      },
    ]);

  if (error) return <Text style={styles.empty}>Couldn't load history.</Text>;
  if (!data) return <ActivityIndicator style={{ marginVertical: theme.spacing.md }} color={theme.colors.primary} />;

  const entries: Entry[] = [
    ...(data.attempts ?? []).map((a: any) => ({ kind: 'attempt' as const, at: a.attemptedAt, ...a })),
    ...(data.revisions ?? [])
      .filter((r: any) => r.completed && r.completedAt)
      .map((r: any) => ({ kind: 'review' as const, at: r.completedAt, id: r.id, rating: r.rating, intervalDays: r.intervalDays })),
  ].sort((a, b) => new Date(b.at).getTime() - new Date(a.at).getTime());

  const pending = (data.revisions ?? []).find((r: any) => !r.completed);

  return (
    <View style={styles.card}>
      <View style={styles.statsRow}>
        <Text style={styles.stat}>REVIEWS: <Text style={styles.statValue}>{data.stats?.completedCount ?? 0}</Text></Text>
        <Text style={styles.stat}>RE-ATTEMPTS: <Text style={styles.statValue}>{data.stats?.attemptCount ?? 0}</Text></Text>
        <Text style={styles.stat}>
          NEXT: <Text style={styles.statValue}>{pending ? fmt(pending.scheduledFor) : '—'}</Text>
        </Text>
      </View>

      {entries.length === 0 ? (
        <Text style={styles.empty}>No reviews or re-attempts yet.</Text>
      ) : (
        entries.map((e) => (
          <View key={`${e.kind}-${e.id}`} style={styles.entry}>
            <Text style={styles.date}>{fmt(e.at)}</Text>
            {e.kind === 'attempt' ? (
              <View style={styles.entryBody}>
                <Text style={styles.entryTitle}>Re-attempt</Text>
                <Text style={styles.entryMeta}>
                  {[
                    e.timeTakenMins !== null ? `${e.timeTakenMins} min` : null,
                    e.confidence !== null ? `confidence ${e.confidence}/5` : null,
                    e.solvedAlone !== null ? (e.solvedAlone ? 'no hints' : 'with hints') : null,
                  ].filter(Boolean).join(' · ') || 'Synced, needs details'}
                </Text>
                {e.notes ? <Text style={styles.entryNotes} numberOfLines={3}>{e.notes}</Text> : null}
                <View style={{ flexDirection: 'row', gap: 20 }}>
                  <Text style={ui.link} accessibilityRole="button" onPress={() => setEditing(e)}>{e.confidence === null || e.timeTakenMins === null ? 'Add details' : 'Edit'}</Text>
                  <Text style={[ui.link, { color: theme.colors.danger }]} accessibilityRole="button" onPress={() => remove(e.id)}>Delete</Text>
                </View>
              </View>
            ) : (
              <View style={styles.entryBody}>
                <Text style={styles.entryTitle}>
                  Review{' '}
                  {e.rating ? (
                    <Text style={{ color: RATING_COLORS[e.rating] ?? theme.colors.text }}>{e.rating}</Text>
                  ) : null}
                </Text>
                <Text style={styles.entryMeta}>{e.intervalDays}-day interval</Text>
              </View>
            )}
          </View>
        ))
      )}
      {editing ? <AttemptModal problemId={problemId} attempt={editing} onClose={() => setEditing(null)} onSaved={load} /> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    backgroundColor: theme.colors.surface,
    borderRadius: theme.borderRadius.md,
    borderWidth: 1,
    borderColor: theme.colors.border,
    padding: theme.spacing.md,
  },
  statsRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    backgroundColor: theme.colors.surfaceSecondary,
    borderWidth: 1,
    borderColor: theme.colors.border,
    borderRadius: theme.borderRadius.md,
    padding: theme.spacing.sm,
    marginBottom: theme.spacing.sm,
  },
  stat: { color: theme.colors.textSecondary, fontFamily: theme.fonts.mono, fontSize: 10 },
  statValue: { color: theme.colors.text, fontWeight: theme.typography.fontWeights.semibold },
  entry: {
    flexDirection: 'row',
    paddingVertical: theme.spacing.sm,
    borderTopWidth: 1,
    borderTopColor: theme.colors.outlineVariant,
    borderStyle: 'dashed',
  },
  date: { width: 92, color: theme.colors.textSecondary, fontFamily: theme.fonts.mono, fontSize: 11 },
  entryBody: { flex: 1 },
  entryTitle: {
    color: theme.colors.text,
    fontFamily: theme.fonts.sans,
    fontSize: theme.typography.fontSizes.xs,
    fontWeight: theme.typography.fontWeights.bold,
  },
  entryMeta: { color: theme.colors.textSecondary, fontFamily: theme.fonts.mono, fontSize: 11, marginTop: 2 },
  entryNotes: { color: theme.colors.textSecondary, fontFamily: theme.fonts.sans, fontSize: 11, fontStyle: 'italic', marginTop: 2 },
  empty: {
    color: theme.colors.textSecondary,
    fontFamily: theme.fonts.sans,
    fontSize: theme.typography.fontSizes.xs,
    fontStyle: 'italic',
    paddingVertical: theme.spacing.sm,
  },
});
