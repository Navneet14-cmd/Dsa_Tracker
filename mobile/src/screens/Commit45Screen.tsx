import React, { useEffect, useState } from 'react';
import { Alert, KeyboardAvoidingView, Modal, ScrollView, Text, TextInput, TouchableOpacity, View } from 'react-native';
import { MaterialIcons } from '@expo/vector-icons';
import { api, SYNC_TIMEOUT_MS } from '../services/api';
import { errorMessage } from '../lib/cache';
import { refreshReminders } from '../lib/notifications';
import { useApiData } from '../hooks/useApiData';
import { Button, Card, CardTitle, DataPage, DifficultyText, ProgressBar, SectionTitle, Stat, ui } from '../components/ui';
import CommitProblemRow, { CommitProblem } from '../components/CommitProblemRow';
import { theme } from '../config/theme';

interface Day { day: number; date: string; problems: CommitProblem[] }
interface Parsed { title: string; url: string | null; match: { catalogProblemId: string; title: string; leetcodeNumber: number | null; difficulty: string | null } | null }

const dayLabel = (date: string) => new Date(`${date}T12:00:00`).toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'short' });

/** Paste box -> preview with LeetCode matches -> save. */
function PasteModal({ day, existing, onClose, onSaved }: { day: number; existing: CommitProblem[]; onClose: () => void; onSaved: () => unknown }) {
  const [text, setText] = useState('');
  const [parsed, setParsed] = useState<Parsed[] | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const preview = async () => {
    setBusy(true);
    setNote(null);
    try {
      // Problems already saved for the day stay; new ones are added to them.
      const keep = existing.map((p) => (p.url ? `${p.title} ${p.url}` : p.title));
      const { data } = await api.post('/commit45/parse', { text: [...keep, text].join('\n') }, { timeout: SYNC_TIMEOUT_MS });
      setParsed(data.problems);
      if (data.lookupFailed) setNote("LeetCode couldn't be reached, so some matches may be missing. You can still save.");
    } catch (err) {
      setNote(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  const save = async () => {
    setBusy(true);
    setNote(null);
    try {
      await api.put(`/commit45/days/${day}`, {
        problems: parsed!.map((p) => ({ title: p.title, url: p.url, catalogProblemId: p.match?.catalogProblemId ?? null })),
      });
      await onSaved();
      onClose();
    } catch (err) {
      setNote(errorMessage(err));
      setBusy(false);
    }
  };

  return (
    <Modal visible animationType="slide" onRequestClose={onClose} transparent>
      <KeyboardAvoidingView behavior="padding" style={{ flex: 1, justifyContent: 'flex-end', backgroundColor: 'rgba(7, 7, 5, 0.45)' }}>
        <ScrollView
          style={{ maxHeight: '88%', flexGrow: 0, backgroundColor: theme.colors.background }}
          contentContainerStyle={{ padding: theme.spacing.lg, paddingBottom: theme.spacing.xxl }}
          keyboardShouldPersistTaps="handled"
        >
          <CardTitle
            right={
              <TouchableOpacity onPress={onClose} hitSlop={12} accessibilityRole="button" accessibilityLabel="Close">
                <MaterialIcons name="close" size={24} color={theme.colors.primary} />
              </TouchableOpacity>
            }
          >
            Day {day} problems
          </CardTitle>
          {parsed === null ? (
            <>
              <Text style={[ui.muted, { marginBottom: theme.spacing.sm }]}>
                Paste names or links from takeUforward, one per line.{existing.length ? ` The ${existing.length} already saved will stay.` : ''}
              </Text>
              <TextInput
                style={[ui.input, { minHeight: 130, textAlignVertical: 'top' }]}
                multiline
                autoFocus
                autoCorrect={false}
                value={text}
                onChangeText={setText}
                placeholder={'Problem name\nhttps://leetcode.com/problems/...'}
                placeholderTextColor={theme.colors.textSecondary}
                accessibilityLabel="Problems"
              />
              <Button title="Check problems" onPress={preview} busy={busy} disabled={!text.trim()} />
            </>
          ) : (
            <>
              {parsed.map((p, i) => (
                <View key={p.title} style={[ui.row, ui.divider, { paddingVertical: theme.spacing.sm, gap: theme.spacing.md }]}>
                  <View style={{ flex: 1 }}>
                    <Text style={ui.text}>{p.title}</Text>
                    {p.match?.leetcodeNumber ? (
                      <Text style={ui.muted}>
                        Matches LeetCode #{p.match.leetcodeNumber} {p.match.title} <DifficultyText difficulty={p.match.difficulty} />
                      </Text>
                    ) : (
                      <Text style={ui.muted}>No LeetCode version found. Saved as takeUforward only.</Text>
                    )}
                    {p.match ? (
                      <Text style={ui.link} accessibilityRole="button" onPress={() => setParsed(parsed.map((x, j) => (j === i ? { ...x, match: null } : x)))}>
                        Wrong match? Remove it
                      </Text>
                    ) : null}
                  </View>
                  <TouchableOpacity onPress={() => setParsed(parsed.filter((_, j) => j !== i))} hitSlop={12} accessibilityRole="button" accessibilityLabel={`Remove ${p.title}`}>
                    <MaterialIcons name="delete-outline" size={22} color={theme.colors.danger} />
                  </TouchableOpacity>
                </View>
              ))}
              <Button title={`Save ${parsed.length} ${parsed.length === 1 ? 'problem' : 'problems'}`} onPress={save} busy={busy} style={{ marginTop: theme.spacing.sm }} />
              <Button title="Back" kind="secondary" onPress={() => setParsed(null)} disabled={busy} style={{ marginTop: theme.spacing.sm }} />
            </>
          )}
          {note ? <Text style={[ui.muted, { color: theme.colors.danger, marginTop: theme.spacing.sm }]}>{note}</Text> : null}
        </ScrollView>
      </KeyboardAvoidingView>
    </Modal>
  );
}

export default function Commit45Screen({ route, navigation }: any) {
  const state = useApiData<{ summary: any; days: Day[] }>('/commit45');
  const [pasteDay, setPasteDay] = useState<number | null>(route.params?.paste ?? null);

  useEffect(() => {
    if (route.params?.paste) {
      setPasteDay(route.params.paste);
      navigation.setParams({ paste: undefined });
    }
  }, [route.params?.paste]);

  const s = state.data?.summary;
  const days = state.data?.days ?? [];
  const ended = s?.phase === 'ended';
  const today = !ended ? days.find((d) => d.day === s?.day) : undefined;
  const missed = days.filter((d) => d !== today && d.problems.some((p) => !p.solvedAt));
  const empty = days.filter((d) => d !== today && d.problems.length === 0);
  const done = days.filter((d) => d !== today && d.problems.length > 0 && d.problems.every((p) => p.solvedAt));

  const clearDay = (d: Day) =>
    Alert.alert(`Clear day ${d.day}?`, 'Removes its unsolved problems so you can paste them again. Ticked ones stay.', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Clear',
        style: 'destructive',
        onPress: async () => {
          try {
            await api.put(`/commit45/days/${d.day}`, { problems: d.problems.filter((p) => p.solvedAt).map((p) => ({ title: p.title, url: p.url })) });
            await state.reload();
          } catch (err) {
            Alert.alert("Couldn't clear it", errorMessage(err));
          }
        },
      },
    ]);

  const renderDay = (d: Day) => (
    <Card key={d.day}>
      <CardTitle right={<Text style={ui.mono}>{d.problems.filter((p) => p.solvedAt).length}/{d.problems.length}</Text>}>
        Day {d.day} · {dayLabel(d.date)}
      </CardTitle>
      {d.problems.map((p) => (
        <CommitProblemRow key={p.id} problem={p} today={s.day} ended={ended} unlockDate={d.date} onChanged={state.reload} />
      ))}
      <View style={ui.between}>
        <Text style={ui.link} accessibilityRole="button" onPress={() => setPasteDay(d.day)}>Add problems</Text>
        {d.problems.some((p) => !p.solvedAt) ? <Text style={[ui.link, { color: theme.colors.danger }]} accessibilityRole="button" onPress={() => clearDay(d)}>Clear</Text> : null}
      </View>
    </Card>
  );

  return (
    <>
      <DataPage state={state}>
        {s && (
          <>
            <Card accent={theme.colors.danger}>
              <View style={ui.row}>
                <Stat label="Day" value={`${s.day}/${s.totalDays}`} />
                <Stat label="Est. points" value={s.points} />
                <Stat label="Streak" value={s.streak} />
                <Stat label="Missed" value={s.missed} />
              </View>
              <ProgressBar value={s.day} max={s.totalDays} color={theme.colors.danger} />
              <Text style={ui.muted}>
                New problems at 00:00 IST. 20 points on the day, 15 later. Points are estimated from your ticks; takeUforward's leaderboard is the real score.
              </Text>
            </Card>

            {ended ? <Text style={ui.text}>Commit45 has ended.</Text> : null}
            {today ? (
              <>
                <SectionTitle>Today</SectionTitle>
                {today.problems.length ? (
                  renderDay(today)
                ) : (
                  <Card>
                    <Text style={[ui.text, { marginBottom: theme.spacing.sm }]}>Copy today's 4 problems from takeUforward and paste them here.</Text>
                    <Button title="Paste today's problems" onPress={() => setPasteDay(today.day)} />
                  </Card>
                )}
              </>
            ) : null}

            {missed.length ? <SectionTitle>Missed (15 points each)</SectionTitle> : null}
            {missed.map(renderDay)}

            {empty.length ? (
              <>
                <SectionTitle>Days with no problems added</SectionTitle>
                <View style={{ flexDirection: 'row', flexWrap: 'wrap' }}>
                  {empty.map((d) => (
                    <Button key={d.day} title={`Day ${d.day}`} kind="secondary" style={{ marginRight: 8, marginBottom: 8 }} onPress={() => setPasteDay(d.day)} />
                  ))}
                </View>
              </>
            ) : null}

            {done.length ? <SectionTitle>Finished days</SectionTitle> : null}
            {[...done].reverse().map(renderDay)}
          </>
        )}
      </DataPage>
      {pasteDay !== null && state.data ? (
        <PasteModal
          day={pasteDay}
          existing={days.find((d) => d.day === pasteDay)?.problems ?? []}
          onClose={() => setPasteDay(null)}
          onSaved={async () => {
            await state.reload();
            refreshReminders().catch(() => {});
          }}
        />
      ) : null}
    </>
  );
}
