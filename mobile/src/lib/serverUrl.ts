/** "192.168.1.5:3000/" -> "http://192.168.1.5:3000"; null when it isn't an address. */
export function normalizeServerUrl(input: string): string | null {
  const text = input.trim().replace(/\/+$/, '');
  if (!text) return null;
  const url = /^https?:\/\//i.test(text) ? text : `http://${text}`;
  return /^https?:\/\/[a-z0-9.-]+(:\d{1,5})?(\/\S*)?$/i.test(url) ? url : null;
}
