import React from 'react';
import { Linking, Text, View } from 'react-native';
import { useApiData } from '../hooks/useApiData';
import { Button, Card, CardTitle, DataPage, formatWhen, Stat, ui } from '../components/ui';
import { SyncFooter } from '../components/SyncFooter';
import { theme } from '../config/theme';

export default function LeetCodeScreen({ navigation }: any) {
  const state = useApiData<any>('/sync/leetcode');
  const s = state.data;
  const d = s?.data;
  return (
    <DataPage state={state}>
      {s && !s.username ? <Button title="Add your LeetCode username" onPress={() => navigation.navigate('Settings')} /> : null}
      {s?.username ? (
        <>
          <SyncFooter lastSuccessAt={s.lastSuccessAt} lastError={s.lastError} sources={['leetcode']} onDone={state.reload} />
          {d ? (
            <>
              <Card accent={theme.colors.primary}>
                <CardTitle right={d.ranking ? <Text style={ui.mono}>RANK {d.ranking.toLocaleString()}</Text> : null}>{d.username}</CardTitle>
                <View style={ui.row}>
                  <Stat label="Solved" value={d.solved.all} />
                  <Stat label="Easy" value={d.solved.easy} />
                  <Stat label="Medium" value={d.solved.medium} />
                  <Stat label="Hard" value={d.solved.hard} />
                </View>
                {d.streak !== null ? <Text style={[ui.muted, { marginTop: 8 }]}>{d.streak}-day longest streak (past year) · {d.activeDays} active days</Text> : null}
              </Card>
              <Card>
                <CardTitle>Recent accepted</CardTitle>
                {d.recent.length === 0 ? <Text style={ui.text}>No public recent submissions.</Text> : null}
                {d.recent.map((r: any) => (
                  <View key={r.id} style={[ui.divider, { paddingVertical: 8 }]}>
                    <Text style={[ui.text, { color: theme.colors.primaryLight }]} accessibilityRole="link" onPress={() => Linking.openURL(`https://leetcode.com/problems/${r.titleSlug}/`)}>
                      {r.title}
                    </Text>
                    <Text style={ui.muted}>{formatWhen(r.solvedAt)}</Text>
                  </View>
                ))}
              </Card>
              <Text style={ui.muted}>LeetCode shares only your latest 20 accepted submissions, so the server checks regularly.</Text>
            </>
          ) : null}
        </>
      ) : null}
    </DataPage>
  );
}
