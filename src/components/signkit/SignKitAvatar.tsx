/**
 * Sign Kit 3D ISL avatar (Mixamo Y-Bot) rendered with three.js inside a WebView.
 * Animation engine ported from https://github.com/mitarthpathak/yap-render.
 * The player JS is bundled into the app and the model is a local asset (read with
 * expo-file-system), with the backend's copy as a fallback.
 */
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { WebView, WebViewMessageEvent } from 'react-native-webview';
import { Asset } from 'expo-asset';
import { readAsStringAsync } from 'expo-file-system/legacy';
import { API_BASE_URL } from '../../services/api';
import { SIGNKIT_PLAYER_JS } from '../../signkit/generated/playerBundle';

// react-native-webview's class typings don't line up with React 19.3's JSX types.
const WebViewComponent: any = WebView;

export type AvatarVariant = 'teal' | 'red';
export type AvatarStatus = 'loading' | 'ready' | 'signing' | 'error';
export type PlayRequest = { id: number; tokens: string[]; append?: boolean };

type Props = {
  request: PlayRequest | null;
  stopId?: number;
  speed: number;
  variant: AvatarVariant;
  height?: number;
  onStatus?: (status: AvatarStatus, message?: string) => void;
  onToken?: (token: string | null, index: number) => void;
};

const HTML = `<!doctype html><html><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1,maximum-scale=1,user-scalable=no">
<style>html,body,#stage{margin:0;padding:0;width:100%;height:100%;overflow:hidden;background:#e2e2e2}
canvas{display:block;width:100%!important;height:100%!important}</style></head>
<body><div id="stage"></div><script>${SIGNKIT_PLAYER_JS}</script></body></html>`;

const CHUNK_SIZE = 256 * 1024; // base64 characters per WebView message
// base64 of the 4-byte GLB magic "glTF".
const GLB_BASE64_MAGIC = 'Z2xURg';
/** Same file served by the FastAPI backend, used if the bundled copy cannot be read. */
const MODEL_FALLBACK_URL = `${API_BASE_URL.replace(/\/api\/v1\/?$/, '')}/signkit/ybot.glb`;

// The GLB is read once per app session and shared by every avatar instance.
let modelBase64Promise: Promise<string> | null = null;
const loadModelBase64 = () => {
  if (!modelBase64Promise) {
    modelBase64Promise = (async () => {
      const asset = Asset.fromModule(require('../../../assets/signkit/ybot.glb'));
      await asset.downloadAsync();
      if (!asset.localUri) throw new Error('model asset has no local file');
      // Read the binary straight from disk as base64 (no Blob/FileReader round trip).
      const base64 = (await readAsStringAsync(asset.localUri, { encoding: 'base64' })).replace(/\s+/g, '');
      if (!base64.startsWith(GLB_BASE64_MAGIC)) {
        throw new Error(`bundled file is not a GLB (${base64.length} base64 chars)`);
      }
      return base64;
    })().catch((e) => {
      modelBase64Promise = null;
      throw e;
    });
  }
  return modelBase64Promise;
};

export const SignKitAvatar: React.FC<Props> = ({ request, stopId = 0, speed, variant, height = 340, onStatus, onToken }) => {
  const webRef = useRef<WebView>(null);
  const seqRef = useRef(0);
  const triedUrlRef = useRef(false);
  const [status, setStatus] = useState<AvatarStatus>('loading');
  const [error, setError] = useState<string | null>(null);
  const [reloadKey, setReloadKey] = useState(0);
  const readyRef = useRef(false);
  const pendingRef = useRef<PlayRequest | null>(null);
  const playedIdRef = useRef(0);
  const stopSeenRef = useRef(stopId);
  const propsRef = useRef({ speed, variant });
  propsRef.current = { speed, variant };

  const send = useCallback((message: Record<string, unknown>) => {
    seqRef.current += 1;
    webRef.current?.postMessage(JSON.stringify({ ...message, seq: seqRef.current }));
  }, []);

  const report = useCallback(
    (next: AvatarStatus, message?: string) => {
      setStatus(next);
      setError(next === 'error' ? message || 'The avatar could not start.' : null);
      onStatus?.(next, message);
    },
    [onStatus],
  );

  const playNow = useCallback(
    (req: PlayRequest) => {
      playedIdRef.current = req.id;
      send({ type: 'play', tokens: req.tokens, append: !!req.append });
    },
    [send],
  );

  const onMessage = useCallback(
    async (event: WebViewMessageEvent) => {
      let msg: any;
      try {
        msg = JSON.parse(event.nativeEvent.data);
      } catch {
        return;
      }
      if (msg.type === 'boot') {
        readyRef.current = false;
        send({ type: 'speed', value: propsRef.current.speed });
        send({ type: 'avatar', variant: propsRef.current.variant });
        try {
          const data = await loadModelBase64();
          const chunks = Math.ceil(data.length / CHUNK_SIZE);
          send({ type: 'modelBegin', chunks });
          for (let index = 0; index < chunks; index++) {
            send({ type: 'modelChunk', index, data: data.slice(index * CHUNK_SIZE, (index + 1) * CHUNK_SIZE) });
          }
          send({ type: 'modelEnd' });
        } catch (e: any) {
          console.warn('[SignKit] bundled model unavailable, loading from backend:', e?.message || e);
          triedUrlRef.current = true;
          send({ type: 'modelUrl', url: MODEL_FALLBACK_URL });
        }
      } else if (msg.type === 'state') {
        // The in-app copy failed to decode/parse: try the backend copy once before giving up.
        if (msg.state === 'error' && (msg.code === 'decode' || msg.code === 'parse') && !triedUrlRef.current) {
          console.warn('[SignKit]', msg.message, '- retrying from backend');
          triedUrlRef.current = true;
          send({ type: 'modelUrl', url: MODEL_FALLBACK_URL });
          return;
        }
        if (msg.state === 'error') console.warn('[SignKit] avatar error:', msg.message);
        if (msg.state === 'ready' && !readyRef.current) {
          readyRef.current = true;
          const pending = pendingRef.current;
          pendingRef.current = null;
          if (pending && pending.id > playedIdRef.current) {
            playNow(pending);
            return;
          }
        }
        report(msg.state, msg.message);
      } else if (msg.type === 'token') {
        onToken?.(msg.token ?? null, typeof msg.index === 'number' ? msg.index : -1);
      }
    },
    [send, report, playNow, onToken],
  );

  // New play request -> send now, or queue until the model is ready.
  useEffect(() => {
    if (!request || request.id <= playedIdRef.current) return;
    if (readyRef.current) playNow(request);
    else pendingRef.current = request;
  }, [request, playNow]);

  useEffect(() => {
    if (stopId === stopSeenRef.current) return;
    stopSeenRef.current = stopId;
    pendingRef.current = null;
    send({ type: 'stop' });
  }, [stopId, send]);

  useEffect(() => {
    send({ type: 'speed', value: speed });
  }, [speed, send]);

  useEffect(() => {
    send({ type: 'avatar', variant });
  }, [variant, send]);

  const retry = () => {
    readyRef.current = false;
    triedUrlRef.current = false;
    modelBase64Promise = null;
    playedIdRef.current = 0;
    if (request) pendingRef.current = request;
    report('loading');
    setReloadKey((k) => k + 1);
  };

  return (
    <View style={[styles.stage, { height }]} accessible accessibilityRole="image" accessibilityLabel="Animated Indian Sign Language avatar">
      <WebViewComponent
        key={reloadKey}
        ref={webRef}
        originWhitelist={['*']}
        source={{ html: HTML }}
        onMessage={onMessage}
        javaScriptEnabled
        domStorageEnabled
        scrollEnabled={false}
        bounces={false}
        overScrollMode="never"
        androidLayerType="hardware"
        style={styles.webview}
        onError={() => report('error', 'The avatar view failed to load.')}
        onRenderProcessGone={() => report('error', 'The avatar view stopped. Tap retry.')}
      />
      {status === 'loading' && (
        <View style={styles.overlay} pointerEvents="none">
          <ActivityIndicator color="#0d6efd" />
          <Text style={styles.overlayText}>Loading 3D signer…</Text>
        </View>
      )}
      {status === 'error' && (
        <View style={styles.overlay}>
          <Text style={styles.overlayText}>{error}</Text>
          <TouchableOpacity style={styles.retry} onPress={retry} accessibilityRole="button" accessibilityLabel="Retry loading avatar">
            <Text style={styles.retryText}>Retry</Text>
          </TouchableOpacity>
        </View>
      )}
    </View>
  );
};

const styles = StyleSheet.create({
  stage: {
    width: '100%',
    backgroundColor: '#e2e2e2',
    borderRadius: 14,
    overflow: 'hidden',
  },
  webview: { flex: 1, backgroundColor: '#e2e2e2' },
  overlay: {
    ...StyleSheet.absoluteFill,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 10,
    padding: 20,
    backgroundColor: 'rgba(226,226,226,0.85)',
  },
  overlayText: { color: '#333', fontSize: 14, textAlign: 'center' },
  retry: { backgroundColor: '#0d6efd', paddingHorizontal: 22, paddingVertical: 10, borderRadius: 8 },
  retryText: { color: '#fff', fontWeight: '700' },
});
