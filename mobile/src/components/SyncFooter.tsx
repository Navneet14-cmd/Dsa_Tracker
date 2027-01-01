import React, { useState } from 'react';
import { Alert, Text, View } from 'react-native';
import { api, SYNC_TIMEOUT_MS } from '../services/api';
import { errorMessage } from '../lib/cache';
import { Button, formatWhen, ui } from './ui';
import { theme } from '../config/theme';

/** Runs a sync and tells the user what came of it. Returns when it's finished. */
export async function syncNow(sources?: string[]) {
  try {
    const { data } = await api.post('/sync', sources ? { sources } : {}, { timeout: SYNC_TIMEOUT_MS });
    const results: { source: string; ok: boolean; error: string | null; added: number; reattempts: number }[] = data.results;
    if (results.length === 0) {
      Alert.alert('Nothing to sync yet', 'Add your LeetCode or GitHub username, or a solution repo, in Settings.');
      return;
    }
    const failed = results.filter((r) => !r.ok);
    const added = results.reduce((n, r) => n + r.added, 0);
    const again = results.reduce((n, r) => n + r.reattempts, 0);
    if (failed.length) Alert.alert('Sync had a problem', failed.map((r) => r.error).join('\n\n'));
    else if (added + again > 0) Alert.alert('Synced', `${added} new, ${again} re-solved.`);
  } catch (err) {
    Alert.alert("Couldn't sync", errorMessage(err));
  }
}

/** "Last synced ..." with the last error, and a button to sync now. */
export function SyncFooter({ lastSuccessAt, lastError, sources, onDone }: {
  lastSuccessAt?: string | null;
  lastError?: string | null;
  sources: string[];
  onDone: () => unknown;
}) {
  const [busy, setBusy] = useState(false);
  return (
    <View style={{ marginBottom: theme.spacing.md }}>
      <Text style={ui.muted}>Last synced: {formatWhen(lastSuccessAt)}</Text>
      {lastError ? <Text style={[ui.muted, { color: theme.colors.danger }]}>Last sync failed: {lastError}</Text> : null}
      <Button
        title="Sync now"
        kind="secondary"
        busy={busy}
        style={{ marginTop: theme.spacing.sm }}
        onPress={async () => {
          setBusy(true);
          await syncNow(sources);
          await onDone();
          setBusy(false);
        }}
      />
    </View>
  );
}
