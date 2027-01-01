import React, { useEffect, useState } from 'react';
import { ActivityIndicator, Linking, Text, TouchableOpacity, View } from 'react-native';
import { MaterialIcons } from '@expo/vector-icons';
import { useApiData } from '../hooks/useApiData';
import { scheduleReminders } from '../lib/notifications';
import { Button, Card, CardTitle, DataPage, DifficultyText, formatWhen, ProgressBar, Stat, ui } from '../components/ui';
import CommitProblemRow from '../components/CommitProblemRow';
import { syncNow } from '../components/SyncFooter';
import { theme } from '../config/theme';

const problemName = (p: { leetcodeNumber: number | null; title: string }) => (p.leetcodeNumber ? `#${p.leetcodeNumber} ${p.title}` : p.title);

function Synced({ at, error }: { at?: string | null; error?: string | null }) {
  return (
    <Text style={[ui.muted, { marginTop: 6 }, error ? { color: theme.colors.danger } : null]}>
      {error ? `Last sync failed: ${error} ` : ''}Synced: {formatWhen(at)}
    </Text>
  );
}

export default function HomeScreen({ navigation }: any) {
  const home = useApiData<any>('/home');
  const [syncing, setSyncing] = useState(false);
  const d = home.data;

  // Every fresh load re-plans the phone's reminders.
  useEffect(() => {
    if (d) scheduleReminders(d).catch((err) => console.warn('[Reminders]', err));
  }, [d]);

  const sync = async () => {
    setSyncing(true);
    await syncNow();
    await home.reload();
    setSyncing(false);
  };

  useEffect(() => {
    navigation.setOptions({
      headerRight: () => (
        <View style={[ui.row, { gap: 20, paddingHorizontal: theme.spacing.lg }]}>
          <TouchableOpacity onPress={sync} disabled={syncing} hitSlop={10} accessibilityRole="button" accessibilityLabel="Sync now">
            {syncing ? <ActivityIndicator size="small" color={theme.colors.primary} /> : <MaterialIcons name="sync" size={24} color={theme.colors.primary} />}
          </TouchableOpacity>
          <TouchableOpacity onPress={() => navigation.navigate('Settings')} hitSlop={10} accessibilityRole="button" accessibilityLabel="Settings">
            <MaterialIcons name="settings" size={24} color={theme.colors.primary} />
          </TouchableOpacity>
        </View>
      ),
    });
  }, [navigation, syncing]);

  const c = d?.commit45;
  return (
    <DataPage state={home}>
      {d && (
        <>
          <Card accent={theme.colors.danger}>
            <TouchableOpacity onPress={() => navigation.navigate('Commit45')} accessibilityRole="button" accessibilityLabel="Open Commit45">
              <CardTitle right={<Text style={ui.mono}>{c.phase === 'ended' ? 'ENDED' : `DAY ${c.day}/${c.totalDays}`}</Text>}>Commit45 today</CardTitle>
              <Text style={ui.muted}>
                {c.points} pts (estimated) · {c.streak}-day streak · {c.missed} missed
              </Text>
            </TouchableOpacity>
            {c.phase === 'live' &&
              (c.problems.length ? (
                <View style={{ marginTop: theme.spacing.sm }}>
                  {c.problems.map((p: any) => (
                    <CommitProblemRow key={p.id} problem={p} today={c.day} onChanged={home.reload} />
                  ))}
                  {c.problems.length < c.perDay ? (
                    <Button title={`Add the other ${c.perDay - c.problems.length}`} kind="secondary" onPress={() => navigation.navigate('Commit45', { paste: c.day })} />
                  ) : null}
                </View>
              ) : (
                <Button title="Paste today's problems" style={{ marginTop: theme.spacing.sm }} onPress={() => navigation.navigate('Commit45', { paste: c.day })} />
              ))}
          </Card>

          <Card accent={theme.colors.warning} onPress={() => navigation.navigate('Revision')} label="Open reviews">
            <CardTitle right={<Text style={ui.mono}>{d.reviews.due} TODAY</Text>}>Reviews</CardTitle>
            {d.reviews.due === 0 ? (
              <Text style={ui.text}>{d.reviews.backlog > 0 ? "Today's reviews are done." : 'Nothing due right now.'}</Text>
            ) : null}
            {d.reviews.next.map((r: any) => (
              <View key={r.id} style={[ui.between, { paddingVertical: 4 }]}>
                <Text style={[ui.text, { flex: 1 }]} numberOfLines={1}>{problemName(r.problem)}</Text>
                <DifficultyText difficulty={r.problem.difficulty} />
              </View>
            ))}
            {d.reviews.due > d.reviews.next.length ? <Text style={ui.muted}>and {d.reviews.due - d.reviews.next.length} more</Text> : null}
          </Card>

          <Card onPress={() => navigation.navigate(d.leetcode.username ? 'LeetCode' : 'Settings')} label="Open LeetCode">
            <CardTitle>LeetCode</CardTitle>
            {d.leetcode.username ? (
              <>
                {d.leetcode.solved ? (
                  <View style={ui.row}>
                    <Stat label="Solved" value={d.leetcode.solved.all} />
                    <Stat label="Easy" value={d.leetcode.solved.easy} />
                    <Stat label="Medium" value={d.leetcode.solved.medium} />
                    <Stat label="Hard" value={d.leetcode.solved.hard} />
                  </View>
                ) : (
                  <Text style={ui.text}>Waiting for the first sync.</Text>
                )}
                {d.leetcode.lastSolve ? <Text style={[ui.muted, { marginTop: 6 }]} numberOfLines={1}>Latest: {d.leetcode.lastSolve.title}</Text> : null}
                <Synced at={d.leetcode.lastSuccessAt} error={d.leetcode.lastError} />
              </>
            ) : (
              <Text style={ui.link}>Add your LeetCode username</Text>
            )}
          </Card>

          {d.needsDetails > 0 ? (
            <Card onPress={() => navigation.navigate('Log', { needsDetails: true })} label="Open problems that need details">
              <Text style={ui.text}>
                {d.needsDetails} {d.needsDetails === 1 ? 'solve needs' : 'solves need'} details (time, confidence, solved alone)
              </Text>
            </Card>
          ) : null}

          {d.neetcode ? (
            <Card accent={theme.colors.success} onPress={() => navigation.navigate('NeetCode')} label="Open NeetCode 150">
              <CardTitle right={<Text style={ui.mono}>{d.neetcode.solved}/{d.neetcode.total}</Text>}>NeetCode 150</CardTitle>
              <ProgressBar value={d.neetcode.solved} max={d.neetcode.total} />
              <Text style={ui.muted} numberOfLines={1}>
                {d.neetcode.nextUp ? `Next up: ${d.neetcode.nextUp.title}` : 'All 150 solved.'}
              </Text>
              <Synced at={d.generatedAt} />
            </Card>
          ) : null}

          <Card onPress={() => navigation.navigate(d.github.username ? 'GitHub' : 'Settings')} label="Open GitHub">
            <CardTitle>GitHub</CardTitle>
            {d.github.username ? (
              <>
                <View style={ui.row}>
                  <Stat label="Commits, 7 days" value={d.github.last7Days ?? '--'} />
                  <Stat label="Public commits" value={d.github.totalCommits ?? '--'} />
                </View>
                {d.github.lastCommit ? <Text style={[ui.muted, { marginTop: 6 }]} numberOfLines={1}>Latest: {d.github.lastCommit.message}</Text> : null}
                <Synced at={d.github.lastSuccessAt} error={d.github.lastError} />
              </>
            ) : (
              <Text style={ui.link}>Add your GitHub username</Text>
            )}
          </Card>

          <Text style={ui.link} accessibilityRole="link" onPress={() => Linking.openURL(c.url)}>Open Commit45 on takeUforward</Text>
        </>
      )}
    </DataPage>
  );
}
