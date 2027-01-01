import React from 'react';
import { Linking, Text, View } from 'react-native';
import { useApiData } from '../hooks/useApiData';
import { Button, Card, CardTitle, DataPage, formatDay, formatWhen, Stat, ui } from '../components/ui';
import { SyncFooter } from '../components/SyncFooter';
import { theme } from '../config/theme';

export default function GithubScreen({ navigation }: any) {
  const state = useApiData<any>('/sync/github');
  const s = state.data;
  const d = s?.data;
  const max = Math.max(1, ...(d?.activity ?? []).map((a: any) => a.count));
  const total = (d?.activity ?? []).reduce((n: number, a: any) => n + a.count, 0);
  return (
    <DataPage state={state}>
      {s && !s.username ? <Button title="Add your GitHub username" onPress={() => navigation.navigate('Settings')} /> : null}
      {s?.username ? (
        <>
          <SyncFooter lastSuccessAt={s.lastSuccessAt} lastError={s.lastError} sources={['github']} onDone={state.reload} />
          {d ? (
            <>
              <Card accent={theme.colors.primary}>
                <CardTitle>{d.name ?? d.username}</CardTitle>
                <View style={ui.row}>
                  <Stat label="Repos" value={d.publicRepos} />
                  <Stat label="Stars" value={d.stars} />
                  <Stat label="Commits" value={d.totalCommits} />
                  <Stat label="Followers" value={d.followers} />
                </View>
                <Text style={[ui.muted, { marginTop: 8 }]}>{d.languages.map((l: any) => `${l.name} (${l.repos})`).join(' · ')}</Text>
              </Card>
              <Card>
                <CardTitle right={<Text style={ui.mono}>{total} COMMITS</Text>}>Last 30 days</CardTitle>
                <View
                  style={{ flexDirection: 'row', alignItems: 'flex-end', height: 64, gap: 2 }}
                  accessible
                  accessibilityLabel={`${total} commits in the last 30 days, at most ${max} in one day`}
                >
                  {d.activity.map((a: any) => (
                    <View
                      key={a.date}
                      style={{ flex: 1, height: a.count ? 6 + (a.count / max) * 58 : 2, backgroundColor: a.count ? theme.colors.success : theme.colors.outlineVariant }}
                    />
                  ))}
                </View>
                <View style={[ui.between, { marginTop: 4 }]}>
                  <Text style={ui.muted}>{formatDay(`${d.activity[0].date}T12:00:00`)}</Text>
                  <Text style={ui.muted}>Most in a day: {total ? max : 0}</Text>
                </View>
              </Card>
              <Card>
                <CardTitle>Recent commits</CardTitle>
                {d.commits.map((c: any) => (
                  <View key={c.sha} style={[ui.divider, { paddingVertical: 8 }]}>
                    <Text style={ui.text} accessibilityRole="link" onPress={() => Linking.openURL(c.url)} numberOfLines={2}>{c.message}</Text>
                    <Text style={ui.muted}>{c.repo} · {formatWhen(c.at)}</Text>
                  </View>
                ))}
              </Card>
              <Card>
                <CardTitle>Repos</CardTitle>
                {d.repos.map((r: any) => (
                  <View key={r.name} style={[ui.divider, { paddingVertical: 8 }]}>
                    <Text style={[ui.text, { color: theme.colors.primaryLight }]} accessibilityRole="link" onPress={() => Linking.openURL(r.url)}>{r.name}</Text>
                    {r.description ? <Text style={ui.muted} numberOfLines={2}>{r.description}</Text> : null}
                    <Text style={ui.muted}>{[r.language, `${r.stars} stars`, `pushed ${formatDay(r.pushedAt)}`].filter(Boolean).join(' · ')}</Text>
                  </View>
                ))}
              </Card>
            </>
          ) : null}
        </>
      ) : null}
    </DataPage>
  );
}
