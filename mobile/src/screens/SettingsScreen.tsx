import React, { useEffect, useState } from 'react';
import { Alert, KeyboardAvoidingView, Linking, Switch, Text, TextInput, TouchableOpacity, View } from 'react-native';
import Constants from 'expo-constants';
import DateTimePicker from '@react-native-community/datetimepicker';
import { api } from '../services/api';
import { errorMessage } from '../lib/cache';
import { refreshReminders, requestReminderPermission } from '../lib/notifications';
import { useApiData } from '../hooks/useApiData';
import { useAuthStore } from '../store/useAuthStore';
import { ReminderTime, useSettingsStore } from '../store/useSettingsStore';
import { Button, Card, CardTitle, Chip, DataPage, ErrorState, formatWhen, ui } from '../components/ui';
import { syncNow } from '../components/SyncFooter';
import { ServerCard } from './ServerScreen';
import { theme } from '../config/theme';

function Field({ label, ...props }: { label: string } & React.ComponentProps<typeof TextInput>) {
  return (
    <>
      <Text style={ui.label}>{label}</Text>
      <TextInput style={ui.input} placeholderTextColor={theme.colors.textSecondary} autoCorrect={false} autoCapitalize="none" accessibilityLabel={label} {...props} />
    </>
  );
}

const SYNCED_REVIEWS = [
  ['ALL', 'All'],
  ['MEDIUM_HARD', 'Medium and Hard only'],
  ['NONE', 'None'],
] as const;

const clock = (t: ReminderTime) =>
  new Date(2027, 0, 1, t.hour, t.minute).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' });

function ReminderRow({ label, which }: { label: string; which: 'reviewReminder' | 'commit45Reminder' }) {
  const value = useSettingsStore((s) => s[which]);
  const setReminder = useSettingsStore((s) => s.setReminder);
  const [picking, setPicking] = useState(false);

  const update = async (next: ReminderTime) => {
    setReminder(which, next);
    if (next.enabled && !(await requestReminderPermission())) {
      Alert.alert('Notifications are off', "Allow them in Android's settings for this app to get reminders.", [
        { text: 'Not now', style: 'cancel' },
        { text: 'Open settings', onPress: () => Linking.openSettings() },
      ]);
    }
    refreshReminders().catch(() => {});
  };

  return (
    <View style={[ui.between, { paddingVertical: 6 }]}>
      <View style={{ flex: 1 }}>
        <Text style={ui.text}>{label}</Text>
        <TouchableOpacity onPress={() => setPicking(true)} disabled={!value.enabled} accessibilityRole="button" accessibilityLabel={`${label} time, ${clock(value)}`}>
          <Text style={[ui.link, !value.enabled && { color: theme.colors.textSecondary }]}>{value.enabled ? clock(value) : 'Off'}</Text>
        </TouchableOpacity>
      </View>
      <Switch
        value={value.enabled}
        onValueChange={(enabled) => update({ ...value, enabled })}
        trackColor={{ false: theme.colors.border, true: theme.colors.primary }}
        thumbColor={theme.colors.background}
        accessibilityLabel={label}
      />
      {picking ? (
        <DateTimePicker
          value={new Date(2027, 0, 1, value.hour, value.minute)}
          mode="time"
          display="default"
          onValueChange={(_event: any, date?: Date) => {
            setPicking(false);
            if (date) update({ ...value, hour: date.getHours(), minute: date.getMinutes() });
          }}
          onDismiss={() => setPicking(false)}
        />
      ) : null}
    </View>
  );
}

export default function SettingsScreen() {
  const state = useApiData<any>('/settings');
  const { user, setUser, clearAuth } = useAuthStore();
  const [leetcode, setLeetcode] = useState('');
  const [github, setGithub] = useState('');
  const [repo, setRepo] = useState('');
  const [name, setName] = useState(user?.name ?? '');
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [busy, setBusy] = useState<string | null>(null);

  const saved = state.data?.settings;
  useEffect(() => {
    if (saved) {
      setLeetcode(saved.leetcodeUsername ?? '');
      setGithub(saved.githubUsername ?? '');
    }
  }, [saved?.leetcodeUsername, saved?.githubUsername]);

  const run = async (key: string, fn: () => Promise<unknown>) => {
    setBusy(key);
    try {
      await fn();
    } catch (err) {
      Alert.alert("That didn't work", errorMessage(err));
    } finally {
      setBusy(null);
    }
  };

  const saveUsernames = () =>
    run('usernames', async () => {
      await api.patch('/settings', { leetcodeUsername: leetcode, githubUsername: github });
      if (leetcode.trim() || github.trim()) await syncNow(['leetcode', 'github']);
      await state.reload();
    });
  const addRepo = () =>
    run('repo', async () => {
      await api.post('/settings/repos', { repo });
      setRepo('');
      await syncNow(['repos']);
      await state.reload();
    });
  const removeRepo = (r: any) =>
    Alert.alert(`Remove ${r.fullName}?`, 'Solves already imported from it stay in your log.', [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Remove', style: 'destructive', onPress: () => run('repo', async () => { await api.delete(`/settings/repos/${r.id}`); await state.reload(); }) },
    ]);
  const saveName = () =>
    run('name', async () => {
      const { data } = await api.patch('/auth/me', { name: name.trim() || null });
      setUser(data.user);
      Alert.alert('Saved', 'Your profile name was updated.');
    });
  const changePassword = () =>
    run('password', async () => {
      const { data } = await api.post('/auth/change-password', { currentPassword, newPassword });
      if (user) await useAuthStore.getState().setAuth(data.token, user);
      setCurrentPassword('');
      setNewPassword('');
      Alert.alert('Password changed', 'Use the new password next time you log in.');
    });

  const saveReviews = (patch: object) =>
    run('reviews', async () => {
      await api.patch('/settings', patch);
      await state.reload();
      refreshReminders().catch(() => {});
    });
  const easyPending: number = state.data?.easyPendingReviews ?? 0;
  const removeEasy = () =>
    Alert.alert(
      `Remove ${easyPending} Easy ${easyPending === 1 ? 'review' : 'reviews'}?`,
      'This includes Easy problems you logged by hand. They stay solved, and reviews you already finished stay in their history.',
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Remove',
          style: 'destructive',
          onPress: () =>
            run('reviews', async () => {
              await api.delete('/revisions/easy');
              await state.reload();
              refreshReminders().catch(() => {});
            }),
        },
      ]
    );

  // The server address must stay reachable here even when the server isn't.
  const server = <ServerCard onSaved={state.reload} />;
  const logout = (
    <Button
      title="Log out"
      kind="danger"
      onPress={() =>
        Alert.alert('Log out', 'Log out of this phone? Your data stays on the server.', [
          { text: 'Cancel', style: 'cancel' },
          { text: 'Log out', style: 'destructive', onPress: () => clearAuth() },
        ])
      }
    />
  );

  if (!state.data && state.error) {
    return (
      <KeyboardAvoidingView behavior="padding" style={{ flex: 1, backgroundColor: theme.colors.background, padding: theme.spacing.lg }}>
        {server}
        <ErrorState error={state.error} onRetry={state.refresh} />
        {logout}
      </KeyboardAvoidingView>
    );
  }

  return (
    <KeyboardAvoidingView behavior="padding" style={{ flex: 1 }}>
      <DataPage state={state}>
        <Card>
          <CardTitle>Accounts to sync</CardTitle>
          <Field label="LeetCode username" value={leetcode} onChangeText={setLeetcode} placeholder="From leetcode.com/u/..." />
          <Field label="GitHub username" value={github} onChangeText={setGithub} placeholder="From github.com/..." />
          <Text style={[ui.muted, { marginBottom: 8 }]}>Public data only. Never enter a password here.</Text>
          <Button title="Save and sync" onPress={saveUsernames} busy={busy === 'usernames'} disabled={!!busy} />
        </Card>

        <Card>
          <CardTitle>Solution repos</CardTitle>
          <Text style={[ui.muted, { marginBottom: 8 }]}>
            Repos that NeetCode's GitHub Sync or TUFHub push to. Set NeetCode's sync to accepted submissions only: failed ones can't be told apart.
          </Text>
          {(state.data?.repos ?? []).map((r: any) => (
            <View key={r.id} style={[ui.divider, ui.between, { paddingVertical: 8 }]}>
              <View style={{ flex: 1 }}>
                <Text style={ui.text}>{r.fullName}</Text>
                <Text style={[ui.muted, r.lastError ? { color: theme.colors.danger } : null]}>
                  {r.lastError ?? `${r.kind === 'tufhub' ? 'TUFHub' : r.kind === 'neetcode' ? 'NeetCode' : 'No solves found yet'} · ${r.solvesFound} commits read · ${formatWhen(r.lastSyncedAt)}`}
                </Text>
              </View>
              <Text style={[ui.link, { color: theme.colors.danger }]} accessibilityRole="button" onPress={() => removeRepo(r)}>Remove</Text>
            </View>
          ))}
          <Field label="Add a repo" value={repo} onChangeText={setRepo} placeholder="owner/name or GitHub link" />
          <Button title="Add and sync" kind="secondary" onPress={addRepo} busy={busy === 'repo'} disabled={!!busy || !repo.trim()} />
        </Card>

        {saved?.syncedReviews ? (
          <Card>
            <CardTitle>Reviews</CardTitle>
            <Text style={ui.label}>Add synced solves to reviews</Text>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap' }}>
              {SYNCED_REVIEWS.map(([value, label]) => (
                <Chip key={value} label={label} active={saved.syncedReviews === value} onPress={() => !busy && saveReviews({ syncedReviews: value })} />
              ))}
            </View>
            <Text style={[ui.muted, { marginBottom: theme.spacing.md }]}>
              For LeetCode, solution repos, Commit45 and NeetCode ticks from now on. Unknown difficulty counts as Medium. Problems you log by hand use their own switch.
            </Text>
            <View style={ui.between}>
              <Text style={[ui.text, { flex: 1 }]}>Reviews per day</Text>
              <Button title="−" label="Fewer reviews per day" kind="secondary" disabled={!!busy || saved.dailyReviewLimit <= 1} onPress={() => saveReviews({ dailyReviewLimit: saved.dailyReviewLimit - 1 })} />
              <Text style={[ui.text, { width: 44, textAlign: 'center', fontWeight: '700' }]} accessibilityLabel={`${saved.dailyReviewLimit} reviews per day`}>{saved.dailyReviewLimit}</Text>
              <Button title="+" label="More reviews per day" kind="secondary" disabled={!!busy || saved.dailyReviewLimit >= 50} onPress={() => saveReviews({ dailyReviewLimit: saved.dailyReviewLimit + 1 })} />
            </View>
            <Button
              title={easyPending ? `Remove ${easyPending} pending Easy ${easyPending === 1 ? 'review' : 'reviews'}` : 'No pending Easy reviews'}
              kind="danger"
              disabled={!!busy || easyPending === 0}
              onPress={removeEasy}
              style={{ marginTop: theme.spacing.md }}
            />
          </Card>
        ) : null}

        <Card>
          <CardTitle>Reminders</CardTitle>
          <ReminderRow label="Reviews due" which="reviewReminder" />
          <ReminderRow label="Commit45 not finished" which="commit45Reminder" />
          <Text style={ui.muted}>The phone schedules these from the latest data it has. On Realme phones, also allow auto-launch and background activity for this app.</Text>
        </Card>

        {server}

        <Card>
          <CardTitle>Profile</CardTitle>
          <Text style={[ui.muted, { marginBottom: 8 }]}>{user?.email}</Text>
          <Field label="Name" value={name} onChangeText={setName} autoCapitalize="words" maxLength={100} />
          <Button title="Save name" kind="secondary" onPress={saveName} busy={busy === 'name'} disabled={!!busy || name.trim() === (user?.name ?? '')} />
        </Card>

        <Card>
          <CardTitle>Change password</CardTitle>
          <Field label="Current password" value={currentPassword} onChangeText={setCurrentPassword} secureTextEntry />
          <Field label="New password (8 or more characters)" value={newPassword} onChangeText={setNewPassword} secureTextEntry />
          <Button title="Change password" kind="secondary" onPress={changePassword} busy={busy === 'password'} disabled={!!busy || !currentPassword || newPassword.length < 8} />
        </Card>

        {logout}
        <Text style={[ui.muted, { textAlign: 'center', marginTop: theme.spacing.lg }]}>Version {Constants.expoConfig?.version}</Text>
      </DataPage>
    </KeyboardAvoidingView>
  );
}
