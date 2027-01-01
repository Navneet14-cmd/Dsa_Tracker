import React, { useState } from 'react';
import { KeyboardAvoidingView, ScrollView, Text, TextInput, View } from 'react-native';
import { testServer } from '../services/api';
import { useAuthStore, removeSavedResponses } from '../store/useAuthStore';
import { normalizeServerUrl } from '../lib/serverUrl';
import { BUILT_IN_URL, useSettingsStore } from '../store/useSettingsStore';
import { Button, Card, CardTitle, ui } from '../components/ui';
import { theme } from '../config/theme';

/** Server address with a connection test. Also used before logging in. */
export function ServerCard({ onSaved }: { onSaved?: () => void }) {
  const serverUrl = useSettingsStore((s) => s.serverUrl);
  const setServerUrl = useSettingsStore((s) => s.setServerUrl);
  const [text, setText] = useState(serverUrl ?? BUILT_IN_URL);
  const [busy, setBusy] = useState<'test' | 'save' | null>(null);
  const [result, setResult] = useState<{ ok: boolean; message: string } | null>(null);

  const run = async (save: boolean) => {
    const url = normalizeServerUrl(text);
    if (!url) {
      setResult({ ok: false, message: 'Enter an address like 100.101.102.103:3000' });
      return;
    }
    setText(url);
    setBusy(save ? 'save' : 'test');
    setResult(null);
    let message = 'Connected. The server and its database are working.';
    let ok = true;
    try {
      await testServer(url);
    } catch (err: any) {
      ok = false;
      message = err.message;
    }
    if (save) {
      if (url !== (serverUrl ?? BUILT_IN_URL)) await removeSavedResponses();
      setServerUrl(url);
      message = ok ? 'Saved. Connected.' : `Saved, but: ${message}`;
    }
    setResult({ ok, message });
    setBusy(null);
    if (save && ok) onSaved?.();
  };

  return (
    <Card>
      <CardTitle>Server</CardTitle>
      <Text style={[ui.muted, { marginBottom: 8 }]}>Your laptop's Tailscale address works at home and away. On home Wi-Fi only, its LAN address works too.</Text>
      <TextInput
        style={ui.input}
        value={text}
        onChangeText={(t) => {
          setText(t);
          setResult(null);
        }}
        placeholder="http://100.101.102.103:3000"
        placeholderTextColor={theme.colors.textSecondary}
        autoCapitalize="none"
        autoCorrect={false}
        keyboardType="url"
        accessibilityLabel="Server address"
      />
      {result ? <Text style={[ui.muted, { color: result.ok ? theme.colors.success : theme.colors.danger, marginBottom: 8 }]}>{result.message}</Text> : null}
      <View style={[ui.row, { gap: theme.spacing.sm }]}>
        <Button title="Test connection" kind="secondary" style={{ flex: 1 }} busy={busy === 'test'} disabled={!!busy} onPress={() => run(false)} />
        <Button title="Save" style={{ flex: 1 }} busy={busy === 'save'} disabled={!!busy} onPress={() => run(true)} />
      </View>
    </Card>
  );
}

export default function ServerScreen({ navigation }: any) {
  const token = useAuthStore((s) => s.token);
  return (
    <KeyboardAvoidingView behavior="padding" style={{ flex: 1, backgroundColor: theme.colors.background }}>
      <ScrollView contentContainerStyle={{ padding: theme.spacing.lg }} keyboardShouldPersistTaps="handled">
        <ServerCard onSaved={token ? undefined : () => navigation.goBack()} />
      </ScrollView>
    </KeyboardAvoidingView>
  );
}
