/**
 * Text -> ISL gloss for the Sign Kit avatar.
 * Port of yap-render's lib/islTranslator.ts: Gemini (via our backend) first,
 * raced against a timeout, with the offline rule engine as a guaranteed fallback.
 */
import { textToGloss } from './textToGloss';
import { MAX_ONLINE_TEXT_LENGTH, sanitizeTokens } from './islVocabulary';
import { API_BASE_URL } from '../services/api';

export type GlossMode = 'online' | 'offline';
export type GlossResult = { tokens: string[]; mode: GlossMode };

const ONLINE_TIMEOUT_MS = 4000;

export function translateOffline(text: string): GlossResult {
  try {
    const tokens = sanitizeTokens(textToGloss(text)?.tokens ?? []);
    if (tokens.length) return { tokens, mode: 'offline' };
  } catch (e) {
    console.warn('[SignKit] offline gloss failed:', e);
  }
  return { tokens: sanitizeTokens(text.toUpperCase().split(/\s+/)), mode: 'offline' };
}

export async function translateToGloss(text: string, useOnline: boolean): Promise<GlossResult> {
  const trimmed = text.trim();
  if (!trimmed) return { tokens: [], mode: 'offline' };
  if (!useOnline || trimmed.length > MAX_ONLINE_TEXT_LENGTH) return translateOffline(trimmed);

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), ONLINE_TIMEOUT_MS);
  try {
    const res = await fetch(`${API_BASE_URL}/bridge/translate-isl`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ text: trimmed }),
      signal: controller.signal,
    });
    if (!res.ok) throw new Error(`status ${res.status}`);
    const data = await res.json();
    const tokens = sanitizeTokens(data?.tokens);
    if (tokens.length) return { tokens, mode: 'online' };
  } catch (e: any) {
    console.warn('[SignKit] online gloss unavailable, using offline engine:', e?.message || e);
  } finally {
    clearTimeout(timer);
  }
  return translateOffline(trimmed);
}
