import React, { useMemo, useState } from 'react';
import { Alert, Linking, Modal, ScrollView, StyleSheet, Text, TouchableOpacity, useWindowDimensions, View } from 'react-native';
import { MaterialIcons } from '@expo/vector-icons';
import { api } from '../services/api';
import { errorMessage } from '../lib/cache';
import { refreshReminders } from '../lib/notifications';
import { useApiData } from '../hooks/useApiData';
import { Button, Card, CardTitle, Chip, DataPage, DifficultyText, formatDay, formatWhen, ProgressBar, SectionTitle, ui } from '../components/ui';
import { theme } from '../config/theme';

const LIST = 'neetcode-150';
const COLUMNS = 15;
const TILE_GAP = 2;

type Status = 'not_started' | 'solved' | 'needs_revision' | 'mastered';

// Each status has its own symbol, so the grid reads without colour.
const STATUS: Record<Status, { label: string; symbol: string; bg: string; fg: string }> = {
  not_started: { label: 'Not started', symbol: '', bg: theme.colors.surface, fg: theme.colors.textSecondary },
  solved: { label: 'Solved', symbol: '✓', bg: 'rgba(45, 90, 39, 0.25)', fg: theme.colors.text },
  needs_revision: { label: 'Needs revision', symbol: '!', bg: theme.colors.warning, fg: '#070705' },
  mastered: { label: 'Mastered', symbol: '★', bg: theme.colors.success, fg: '#ffffff' },
};
const STATUSES = Object.keys(STATUS) as Status[];

interface Question {
  id: string;
  position: number;
  topic: string;
  title: string;
  difficulty: string;
  leetcodeNumber: number;
  isPremium: boolean;
  leetcodeUrl: string | null;
  neetcodeUrl: string | null;
  status: Status;
  logId: string | null;
  notes: string | null;
  confidence: number | null;
  dateSolved: string | null;
  needsDetails: boolean;
}

function StatusMark({ status }: { status: Status }) {
  const s = STATUS[status];
  return (
    <View style={[styles.mark, { backgroundColor: s.bg }]}>
      <Text style={{ color: s.fg, fontSize: 12, fontWeight: '700' }}>{s.symbol}</Text>
    </View>
  );
}

function QuestionSheet({ question: q, onClose, onChanged, navigation }: { question: Question; onClose: () => void; onChanged: () => unknown; navigation: any }) {
  const [busy, setBusy] = useState(false);

  const act = async (title: string, fn: () => Promise<unknown>) => {
    setBusy(true);
    try {
      await fn();
    } catch (err) {
      Alert.alert(title, errorMessage(err));
    } finally {
      setBusy(false);
    }
  };
  const markSolved = () =>
    act("Couldn't mark it solved", async () => {
      await api.post(`/lists/${LIST}/problems/${q.id}/solve`);
      await onChanged();
      refreshReminders().catch(() => {});
    });
  const openLog = () =>
    act("Couldn't open it", async () => {
      const { data } = await api.get(`/problems/${q.logId}`);
      onClose();
      navigation.navigate('LogForm', { problem: data.problem });
    });

  // LeetCode Premium problems are free on NeetCode, so that link comes first.
  const neetcode = q.neetcodeUrl ? (
    <Button key="nc" title="Open on NeetCode" kind="secondary" style={styles.sheetButton} onPress={() => Linking.openURL(q.neetcodeUrl!)} />
  ) : null;
  const leetcode = q.leetcodeUrl ? (
    <Button key="lc" title={q.isPremium ? 'Open on LeetCode (Premium)' : 'Open on LeetCode'} kind="secondary" style={styles.sheetButton} onPress={() => Linking.openURL(q.leetcodeUrl!)} />
  ) : null;

  return (
    <Modal visible transparent animationType="slide" onRequestClose={onClose}>
      <View style={styles.overlay}>
        <TouchableOpacity style={{ flex: 1 }} onPress={onClose} accessibilityLabel="Close" />
        <ScrollView style={styles.sheet} contentContainerStyle={{ padding: theme.spacing.lg, paddingBottom: 40 }}>
          <CardTitle
            right={
              <TouchableOpacity onPress={onClose} hitSlop={12} accessibilityRole="button" accessibilityLabel="Close">
                <MaterialIcons name="close" size={24} color={theme.colors.primary} />
              </TouchableOpacity>
            }
          >
            #{q.leetcodeNumber} {q.title}
          </CardTitle>
          <View style={[ui.row, { gap: 8, marginBottom: 8, flexWrap: 'wrap' }]}>
            <StatusMark status={q.status} />
            <Text style={ui.text}>{STATUS[q.status].label}</Text>
            <DifficultyText difficulty={q.difficulty} />
            {q.isPremium ? <Text style={styles.premium}>LEETCODE PREMIUM</Text> : null}
          </View>
          <Text style={ui.muted}>
            {q.topic}
            {q.logId ? ` · Solved: ${q.dateSolved ? formatDay(q.dateSolved) : 'in the past, no date'}` : ''}
            {q.confidence ? ` · Confidence ${q.confidence}/5` : ''}
          </Text>
          {q.logId ? (
            <View style={styles.notes}>
              <Text style={ui.label}>Notes</Text>
              <Text style={ui.text}>{q.notes || 'No notes yet. Add them in the log entry.'}</Text>
            </View>
          ) : null}
          {q.logId ? (
            <Button title={q.needsDetails ? 'Add details and notes' : 'Open log entry'} onPress={openLog} busy={busy} style={styles.sheetButton} />
          ) : (
            <Button title="Mark solved" onPress={markSolved} busy={busy} style={styles.sheetButton} />
          )}
          {q.isPremium ? [neetcode, leetcode] : [leetcode, neetcode]}
        </ScrollView>
      </View>
    </Modal>
  );
}

export default function NeetCodeScreen({ navigation }: any) {
  const state = useApiData<any>(`/lists/${LIST}`);
  const { width } = useWindowDimensions();
  const [openTopics, setOpenTopics] = useState<string[]>([]);
  const [statusFilter, setStatusFilter] = useState<Status | null>(null);
  const [difficulty, setDifficulty] = useState<string | null>(null);
  const [openId, setOpenId] = useState<string | null>(null);
  const [selected, setSelected] = useState<string[] | null>(null); // null = not selecting
  const [saving, setSaving] = useState(false);

  const d = state.data;
  const problems: Question[] = d?.problems ?? [];
  const open = problems.find((p) => p.id === openId) ?? null;
  const filtering = statusFilter !== null || difficulty !== null;
  const visible = useMemo(
    () => problems.filter((p) => (!statusFilter || p.status === statusFilter) && (!difficulty || p.difficulty === difficulty)),
    [problems, statusFilter, difficulty]
  );
  const visibleIds = useMemo(() => new Set(visible.map((p) => p.id)), [visible]);
  const tile = Math.floor((Math.min(width, 700) - theme.spacing.lg * 2 - theme.spacing.md * 2 - 2) / COLUMNS) - TILE_GAP;

  const toggle = (ids: string[], on: boolean) =>
    setSelected((cur) => (on ? [...new Set([...(cur ?? []), ...ids])] : (cur ?? []).filter((id) => !ids.includes(id))));

  const saveSelected = () =>
    Alert.alert(
      `Mark ${selected!.length} as solved in the past?`,
      "They get no solve date, so your streak and heatmap don't change. Their first reviews are spread out, at most 3 a day.",
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Mark solved',
          onPress: async () => {
            setSaving(true);
            try {
              await api.post(`/lists/${LIST}/bulk-solved`, { ids: selected }, { timeout: 60000 });
              setSelected(null);
              await state.reload();
              refreshReminders().catch(() => {});
            } catch (err) {
              Alert.alert("Couldn't save", errorMessage(err));
            } finally {
              setSaving(false);
            }
          },
        },
      ]
    );

  return (
    <View style={{ flex: 1, backgroundColor: theme.colors.background }}>
      <DataPage state={state}>
        {d && (
          <>
            <Card accent={theme.colors.success}>
              <CardTitle right={<Text style={styles.big}>{d.summary.solved}/{d.summary.total}</Text>}>{d.list.name}</CardTitle>
              <ProgressBar value={d.summary.solved} max={d.summary.total} />
              {(['easy', 'medium', 'hard'] as const).map((k) => (
                <View key={k} style={[ui.row, { gap: 10 }]}>
                  <Text style={[ui.muted, { width: 52 }]}>{k[0].toUpperCase() + k.slice(1)}</Text>
                  <View style={{ flex: 1 }}>
                    <ProgressBar
                      value={d.summary[k].solved}
                      max={d.summary[k].total}
                      color={{ easy: theme.colors.success, medium: theme.colors.warning, hard: theme.colors.danger }[k]}
                    />
                  </View>
                  <Text style={[ui.mono, { width: 48, textAlign: 'right' }]}>{d.summary[k].solved}/{d.summary[k].total}</Text>
                </View>
              ))}
              {d.nextUp ? (
                <Button title={`Next up: ${d.nextUp.title}`} onPress={() => setOpenId(d.nextUp.id)} style={{ marginTop: theme.spacing.sm }} />
              ) : null}
            </Card>

            <Card>
              <View style={styles.grid}>
                {problems.map((p) => (
                  <TouchableOpacity
                    key={p.id}
                    onPress={() => setOpenId(p.id)}
                    accessibilityRole="button"
                    accessibilityLabel={`${p.title}, ${STATUS[p.status].label}`}
                    style={[
                      styles.tile,
                      { width: tile, height: tile, margin: TILE_GAP / 2, backgroundColor: STATUS[p.status].bg },
                      !visibleIds.has(p.id) && { opacity: 0.2 },
                    ]}
                  >
                    <Text style={{ color: STATUS[p.status].fg, fontSize: tile * 0.6, lineHeight: tile * 0.85, fontWeight: '700' }}>{STATUS[p.status].symbol}</Text>
                  </TouchableOpacity>
                ))}
              </View>
              <View style={[ui.row, { flexWrap: 'wrap', gap: 10, marginTop: theme.spacing.sm }]}>
                {STATUSES.map((s) => (
                  <View key={s} style={[ui.row, { gap: 5 }]}>
                    <StatusMark status={s} />
                    <Text style={ui.muted}>{STATUS[s].label}</Text>
                  </View>
                ))}
              </View>
            </Card>

            <SectionTitle>Filter</SectionTitle>
            <View style={styles.chips}>
              <Chip label="Any status" active={!statusFilter} onPress={() => setStatusFilter(null)} />
              {STATUSES.map((s) => (
                <Chip key={s} label={STATUS[s].label} active={statusFilter === s} onPress={() => setStatusFilter(statusFilter === s ? null : s)} />
              ))}
            </View>
            <View style={styles.chips}>
              <Chip label="Any difficulty" active={!difficulty} onPress={() => setDifficulty(null)} />
              {['EASY', 'MEDIUM', 'HARD'].map((x) => (
                <Chip key={x} label={x[0] + x.slice(1).toLowerCase()} active={difficulty === x} onPress={() => setDifficulty(difficulty === x ? null : x)} />
              ))}
            </View>

            <View style={[ui.between, { marginVertical: theme.spacing.sm }]}>
              <Text style={ui.muted}>{filtering ? `${visible.length} match` : '18 topics in roadmap order'}</Text>
              <Text style={ui.link} accessibilityRole="button" onPress={() => setSelected(selected ? null : [])}>
                {selected ? 'Cancel selecting' : 'Select past solves'}
              </Text>
            </View>
            {selected ? <Text style={[ui.muted, { marginBottom: 8 }]}>Tick everything you solved before using this app, then save at the bottom.</Text> : null}
            {visible.length === 0 ? <Text style={ui.text}>No problems match these filters.</Text> : null}

            {d.topics.map((t: any) => {
              const items = visible.filter((p) => p.topic === t.name);
              if (items.length === 0) return null;
              const isOpen = filtering || openTopics.includes(t.name);
              const selectable = items.filter((p) => p.status === 'not_started').map((p) => p.id);
              const allSelected = selectable.length > 0 && selectable.every((id) => selected?.includes(id));
              return (
                <Card key={t.name}>
                  <TouchableOpacity
                    onPress={() => setOpenTopics(openTopics.includes(t.name) ? openTopics.filter((x) => x !== t.name) : [...openTopics, t.name])}
                    accessibilityRole="button"
                    accessibilityState={{ expanded: isOpen }}
                    accessibilityLabel={`${t.name}, ${t.solved} of ${t.total} solved`}
                  >
                    <View style={ui.between}>
                      <Text style={[ui.text, { fontWeight: '700', flex: 1 }]}>{t.name}</Text>
                      <Text style={ui.mono}>{t.solved}/{t.total}</Text>
                      <MaterialIcons name={isOpen ? 'expand-less' : 'expand-more'} size={22} color={theme.colors.textSecondary} />
                    </View>
                    <ProgressBar value={t.solved} max={t.total} />
                  </TouchableOpacity>
                  {isOpen && selected && selectable.length ? (
                    <Text style={ui.link} accessibilityRole="button" onPress={() => toggle(selectable, !allSelected)}>
                      {allSelected ? 'Clear this topic' : 'Select all in this topic'}
                    </Text>
                  ) : null}
                  {isOpen &&
                    items.map((p) => {
                      const canSelect = selected !== null && p.status === 'not_started';
                      const isSelected = !!selected?.includes(p.id);
                      return (
                        <TouchableOpacity
                          key={p.id}
                          style={styles.question}
                          onPress={() => (canSelect ? toggle([p.id], !isSelected) : setOpenId(p.id))}
                          accessibilityRole={canSelect ? 'checkbox' : 'button'}
                          accessibilityState={canSelect ? { checked: isSelected } : undefined}
                          accessibilityLabel={`${p.title}, ${STATUS[p.status].label}`}
                        >
                          {canSelect ? (
                            <MaterialIcons name={isSelected ? 'check-box' : 'check-box-outline-blank'} size={22} color={theme.colors.primary} />
                          ) : (
                            <StatusMark status={p.status} />
                          )}
                          <View style={{ flex: 1 }}>
                            <Text style={ui.text}>{p.title}</Text>
                            {p.isPremium ? <Text style={styles.premium}>LEETCODE PREMIUM</Text> : null}
                          </View>
                          <DifficultyText difficulty={p.difficulty} />
                        </TouchableOpacity>
                      );
                    })}
                </Card>
              );
            })}
            <Text style={ui.muted}>
              Status comes from your problem log{state.savedAt ? `, saved ${formatWhen(state.savedAt)}` : ''}. List from neetcode.io.
            </Text>
          </>
        )}
      </DataPage>
      {selected?.length ? (
        <View style={styles.saveBar}>
          <Button title={`Mark ${selected.length} as solved in the past`} onPress={saveSelected} busy={saving} />
        </View>
      ) : null}
      {open ? <QuestionSheet question={open} onClose={() => setOpenId(null)} onChanged={state.reload} navigation={navigation} /> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  big: { color: theme.colors.primary, fontFamily: theme.fonts.display, fontWeight: '700', fontSize: theme.typography.fontSizes.xxl },
  grid: { flexDirection: 'row', flexWrap: 'wrap' },
  tile: { alignItems: 'center', justifyContent: 'center', borderWidth: StyleSheet.hairlineWidth, borderColor: theme.colors.border, borderRadius: 2 },
  mark: { width: 20, height: 20, alignItems: 'center', justifyContent: 'center', borderWidth: 1, borderColor: theme.colors.border, borderRadius: 2 },
  chips: { flexDirection: 'row', flexWrap: 'wrap' },
  question: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: theme.spacing.md,
    minHeight: 44,
    paddingVertical: 8,
    borderTopWidth: 1,
    borderTopColor: theme.colors.outlineVariant,
  },
  premium: { color: theme.colors.primaryLight, fontFamily: theme.fonts.mono, fontSize: 10, fontWeight: '700' },
  overlay: { flex: 1, backgroundColor: 'rgba(7, 7, 5, 0.45)' },
  sheet: { maxHeight: '80%', flexGrow: 0, backgroundColor: theme.colors.background, borderTopWidth: 3, borderTopColor: theme.colors.primary },
  sheetButton: { marginTop: theme.spacing.sm },
  notes: { marginTop: theme.spacing.md, padding: theme.spacing.md, backgroundColor: theme.colors.surface, borderWidth: 1, borderColor: theme.colors.border, borderRadius: theme.borderRadius.md },
  saveBar: { padding: theme.spacing.md, backgroundColor: theme.colors.surface, borderTopWidth: 1, borderTopColor: theme.colors.border },
});
