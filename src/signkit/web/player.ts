/**
 * SignKit WebView player.
 *
 * A framework-free port of yap-render's AvatarPlayer
 * (https://github.com/mitarthpathak/yap-render, components/avatar/AvatarPlayer.tsx).
 * It runs inside a react-native-webview and is bundled by scripts/build-signkit.mjs into
 * src/signkit/generated/playerBundle.ts. The same procedural sign tables
 * (animations/*) and playback rules (signQueue.ts) drive the Mixamo Y-Bot rig.
 *
 * Messages from React Native (JSON strings):
 *   { type: 'modelBegin', chunks } + { type: 'modelChunk', index, data } + { type: 'modelEnd' }
 *                                              load the avatar model (base64 GLB, chunked)
 *   { type: 'modelUrl', url }                  fallback: download the GLB over HTTP
 *   { type: 'play', tokens: string[], append?: boolean }
 *   { type: 'stop' } | { type: 'reset' }
 *   { type: 'speed', value: number }           0.1 – 2
 *   { type: 'avatar', variant: 'teal' | 'red' }
 * Messages to React Native:
 *   { type: 'boot' } once the page is listening
 *   { type: 'state', state: 'loading' | 'ready' | 'signing' | 'error', message? }
 *   { type: 'token', token: string | null, index: number }   sign now playing
 */
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import * as words from '../animations/words';
import * as alphabets from '../animations/alphabets';
import { NUMBER_ANIMATIONS } from '../animations/numbers';
import { defaultPose } from '../animations/defaultPose';
import { advanceFrame, appendSignFrames, stepForElapsed, type SignRuntimeLike } from '../signQueue';

type Variant = 'teal' | 'red';
type Play = (runtime: SignRuntimeLike) => void;
type SignSegment = { token: string; index: number; frames: number };
type BoneUserData = {
  restQuaternion?: THREE.Quaternion;
  restPosition?: THREE.Vector3;
  restScale?: THREE.Vector3;
  delta?: { x: number; y: number; z: number };
};

const wordAnimations = words as unknown as Record<string, Play>;
const alphabetAnimations = alphabets as unknown as Record<string, Play>;
const numberAnimations = NUMBER_ANIMATIONS as unknown as Record<string, Play>;

const VARIANT_COLORS: Record<Variant, { body: string; joints: string }> = {
  teal: { body: '#56c8c6', joints: '#2a3a3d' },
  red: { body: '#e8605c', joints: '#3a2b2d' },
};

const post = (message: Record<string, unknown>) => {
  const bridge = (window as any).ReactNativeWebView;
  if (bridge?.postMessage) bridge.postMessage(JSON.stringify(message));
};

const runtime: SignRuntimeLike & { segments: SignSegment[]; avatar?: THREE.Object3D } = {
  animations: [],
  characters: [],
  pending: true,
  segments: [],
};
let speed = 1;
let variant: Variant = 'teal';
let state: 'loading' | 'ready' | 'signing' | 'error' = 'loading';
let needsRender = true;
let lastToken: string | null = null;

const report = (next: typeof state, message?: string) => {
  state = next;
  post({ type: 'state', state: next, message });
};

// ---------- Scene ----------
let renderer: THREE.WebGLRenderer;
try {
  renderer = new THREE.WebGLRenderer({ antialias: true, alpha: false });
} catch (error) {
  report('error', 'This device could not start WebGL for the 3D avatar.');
  throw error;
}
const mount = document.getElementById('stage')!;
const scene = new THREE.Scene();
scene.background = new THREE.Color('#e2e2e2');
const camera = new THREE.PerspectiveCamera(31, 1, 0.1, 1000);
renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
renderer.outputColorSpace = THREE.SRGBColorSpace;
mount.appendChild(renderer.domElement);

scene.add(new THREE.HemisphereLight('#ffffff', '#8c9a9a', 2.2));
const keyLight = new THREE.DirectionalLight('#ffffff', 3.4);
keyLight.position.set(2.5, 4, 4);
scene.add(keyLight);
const fillLight = new THREE.DirectionalLight('#ffffff', 1.2);
fillLight.position.set(-3, 2, 3);
scene.add(fillLight);

const resize = () => {
  const width = mount.clientWidth;
  const height = mount.clientHeight;
  if (!width || !height) return;
  const aspect = width / height;
  camera.aspect = aspect;
  // Head-to-waist close-up (like the Sign Kit reference). Keep at least ~1.1
  // units of height and ~1.3 units of width visible so raised hands and
  // outstretched arms stay in frame on narrow portrait phone stages.
  const distance = 2.1;
  const halfHeight = Math.max(0.58, 0.74 / aspect);
  camera.fov = THREE.MathUtils.radToDeg(2 * Math.atan(halfHeight / distance));
  camera.position.set(0, 0.6, distance);
  camera.lookAt(0, 0.6, 0);
  camera.updateProjectionMatrix();
  renderer.setSize(width, height, false);
  needsRender = true;
};
window.addEventListener('resize', resize);
resize();

// ---------- Bones ----------
function getAvatarBone(avatar: THREE.Object3D, boneName: string) {
  const compact = boneName.replace(/^mixamorig:?/, '');
  for (const candidate of [boneName, `mixamorig:${compact}`, compact]) {
    const bone = avatar.getObjectByName(candidate);
    if (bone) return bone;
  }
  let resolved: THREE.Object3D | undefined;
  avatar.traverse((child) => {
    if (resolved || child.type !== 'Bone') return;
    const normalized = child.name.split('|').pop()?.replace(/^mixamorig:?/, '');
    if (normalized === compact) resolved = child;
  });
  return resolved;
}

const bones = new Map<string, THREE.Object3D | undefined>();
const boneFor = (name: string) => {
  if (!bones.has(name)) bones.set(name, runtime.avatar && getAvatarBone(runtime.avatar, name));
  return bones.get(name);
};
const deltaFor = (name: string) => {
  const bone = boneFor(name);
  if (!bone) return undefined;
  const data = bone.userData as BoneUserData;
  return data.delta ?? (data.delta = { x: 0, y: 0, z: 0 });
};

const _euler = new THREE.Euler();
const _deltaQ = new THREE.Quaternion();
function applyBoneDelta(bone: THREE.Object3D) {
  const data = bone.userData as BoneUserData;
  const delta = data.delta ?? (data.delta = { x: 0, y: 0, z: 0 });
  _euler.set(delta.x, delta.y, delta.z);
  _deltaQ.setFromEuler(_euler);
  if (data.restQuaternion) bone.quaternion.copy(data.restQuaternion).multiply(_deltaQ);
  else bone.quaternion.copy(_deltaQ);
}

function resetAvatar() {
  const avatar = runtime.avatar;
  runtime.animations = [];
  runtime.segments = [];
  runtime.characters = [];
  if (!avatar) return;
  avatar.traverse((child) => {
    if (child.type !== 'Bone') return;
    const data = child.userData as BoneUserData;
    if (data.restQuaternion) child.quaternion.copy(data.restQuaternion);
    if (data.restPosition) child.position.copy(data.restPosition);
    if (data.restScale) child.scale.copy(data.restScale);
    data.delta = { x: 0, y: 0, z: 0 };
  });
  // Snap straight to the authored neutral pose (every sign starts from it).
  defaultPose(runtime);
  for (const frame of runtime.animations) {
    for (const [boneName, , axis, target] of frame) {
      const bone = boneFor(boneName);
      if (!bone) continue;
      const data = bone.userData as BoneUserData;
      const delta = data.delta ?? (data.delta = { x: 0, y: 0, z: 0 });
      delta[axis] = target;
      applyBoneDelta(bone);
    }
  }
  runtime.animations = [];
  runtime.characters = [];
  needsRender = true;
}

function applyVariant() {
  const avatar = runtime.avatar;
  if (!avatar) return;
  const colors = VARIANT_COLORS[variant];
  avatar.traverse((child) => {
    const mesh = child as THREE.Mesh;
    if (!mesh.isMesh) return;
    const material = mesh.material as THREE.MeshStandardMaterial;
    if (!material?.color) return;
    if (mesh.name === 'Alpha_Surface') material.color.set(colors.body);
    if (mesh.name === 'Alpha_Joints') material.color.set(colors.joints);
    material.roughness = 0.35;
    material.metalness = 0.15;
  });
  needsRender = true;
}

// ---------- Queue ----------
function enqueue(tokens: string[], append: boolean) {
  if (!runtime.avatar) return;
  if (!append) resetAvatar();
  tokens.forEach((raw, index) => {
    const word = raw.toUpperCase();
    // Hyphenated tokens are always spelled; plain tokens play their word sign when one exists.
    const wordAnimation = word.includes('-') ? undefined : wordAnimations[word];
    let added = 0;
    if (wordAnimation) added = appendSignFrames(runtime, wordAnimation);
    else
      for (const character of word.replace(/-/g, '')) {
        const play = alphabetAnimations[character] ?? numberAnimations[character];
        if (play) added += appendSignFrames(runtime, play);
      }
    if (added > 0) runtime.segments.push({ token: word, index, frames: added });
  });
  runtime.characters = [];
  needsRender = true;
  report(runtime.animations.length ? 'signing' : 'ready');
}

// ---------- Model ----------
// Errors carry a `code` so React Native can fall back to loading the model by URL.
const fail = (code: 'decode' | 'parse' | 'fetch', message: string) => {
  state = 'error';
  post({ type: 'state', state: 'error', code, message });
};

function parseModel(buffer: ArrayBuffer, source: string) {
  const head = new Uint8Array(buffer, 0, Math.min(4, buffer.byteLength));
  const magic = String.fromCharCode(...head);
  if (magic !== 'glTF') {
    fail('decode', `Avatar model from ${source} is not a GLB file (${buffer.byteLength} bytes, header "${magic}").`);
    return;
  }
  try {
    new GLTFLoader().parse(
      buffer,
      '',
      (gltf) => {
        if (runtime.avatar) scene.remove(runtime.avatar);
        bones.clear();
        const avatar = gltf.scene;
        avatar.traverse((child) => {
          child.frustumCulled = false;
          if (child.type === 'Bone') {
            const data = child.userData as BoneUserData;
            data.restQuaternion = child.quaternion.clone();
            data.restPosition = child.position.clone();
            data.restScale = child.scale.clone();
          }
        });
        avatar.position.y = -0.85;
        scene.add(avatar);
        runtime.avatar = avatar;
        applyVariant();
        resetAvatar();
        report('ready');
      },
      (error) => fail('parse', `Avatar model could not be parsed (${source}): ${(error as unknown as Error)?.message || error}`),
    );
  } catch (error) {
    fail('parse', `Avatar model could not be parsed (${source}): ${(error as Error)?.message || error}`);
  }
}

function decodeBase64(base64: string): ArrayBuffer {
  // Tolerate data-URL prefixes, whitespace/newlines and URL-safe alphabets.
  let clean = base64.slice(base64.indexOf(',') + 1).replace(/[^A-Za-z0-9+/=_-]/g, '').replace(/-/g, '+').replace(/_/g, '/');
  clean = clean.replace(/=+$/, '');
  while (clean.length % 4) clean += '=';
  const binary = atob(clean);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes.buffer;
}

let modelChunks: string[] = [];
let expectedChunks = 0;

function loadModelFromChunks() {
  report('loading');
  if (modelChunks.length !== expectedChunks || modelChunks.some((c) => typeof c !== 'string')) {
    fail('decode', `Avatar model transfer was incomplete (${modelChunks.filter(Boolean).length}/${expectedChunks} parts).`);
    return;
  }
  let buffer: ArrayBuffer;
  try {
    buffer = decodeBase64(modelChunks.join(''));
  } catch (error) {
    fail('decode', `Avatar model could not be decoded: ${(error as Error)?.message || error}`);
    return;
  } finally {
    modelChunks = [];
  }
  parseModel(buffer, 'app');
}

async function loadModelFromUrl(url: string) {
  report('loading');
  try {
    const response = await fetch(url);
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    parseModel(await response.arrayBuffer(), 'server');
  } catch (error) {
    fail('fetch', `Avatar model could not be downloaded from ${url}: ${(error as Error)?.message || error}`);
  }
}

// ---------- Render loop ----------
let nextFrameAt = 0;
let lastStepAt = performance.now();
let wasSigning = false;
const animate = (now: number) => {
  requestAnimationFrame(animate);
  const queue = runtime.animations;
  if (!queue.length && !wasSigning && !needsRender) {
    lastStepAt = now;
    return;
  }
  const elapsed = now - lastStepAt;
  lastStepAt = now;
  if (runtime.avatar && queue.length && now >= nextFrameAt) {
    wasSigning = true;
    const segment = runtime.segments[0];
    const current = segment ? segment.token : null;
    if (current !== lastToken) {
      lastToken = current;
      post({ type: 'token', token: current, index: segment ? segment.index : -1 });
    }
    const moved = new Set<string>();
    const done = advanceFrame(queue[0], deltaFor, stepForElapsed(elapsed, speed), moved);
    for (const name of moved) {
      const bone = boneFor(name);
      if (bone) applyBoneDelta(bone);
    }
    if (done) {
      queue.shift();
      if (segment && --segment.frames <= 0) runtime.segments.shift();
      // Brief hold on each key pose so the movement still reads.
      nextFrameAt = now + 170 / speed;
    }
  }
  if (wasSigning && !queue.length) {
    wasSigning = false;
    lastToken = null;
    post({ type: 'token', token: null, index: -1 });
    report('ready');
  }
  renderer.render(scene, camera);
  needsRender = false;
};
requestAnimationFrame(animate);

// ---------- Messaging ----------
let lastSeq = 0;
const onMessage = (event: MessageEvent) => {
  let message: any;
  try {
    message = typeof event.data === 'string' ? JSON.parse(event.data) : event.data;
  } catch {
    return;
  }
  if (!message || typeof message !== 'object') return;
  // Android may deliver the same message on both window and document: drop repeats.
  if (typeof message.seq === 'number') {
    if (message.seq <= lastSeq) return;
    lastSeq = message.seq;
  }
  switch (message.type) {
    case 'modelBegin':
      modelChunks = [];
      expectedChunks = Number(message.chunks) || 0;
      report('loading');
      break;
    case 'modelChunk':
      if (typeof message.data === 'string' && typeof message.index === 'number') modelChunks[message.index] = message.data;
      break;
    case 'modelEnd':
      loadModelFromChunks();
      break;
    case 'modelUrl':
      if (typeof message.url === 'string') loadModelFromUrl(message.url);
      break;
    case 'play':
      if (Array.isArray(message.tokens)) enqueue(message.tokens.map(String), !!message.append);
      break;
    case 'stop':
      runtime.animations = [];
      runtime.segments = [];
      if (state === 'signing') report('ready');
      break;
    case 'reset':
      resetAvatar();
      if (state === 'signing') report('ready');
      break;
    case 'speed':
      speed = Math.min(2, Math.max(0.1, Number(message.value) || 1));
      break;
    case 'avatar':
      variant = message.variant === 'red' ? 'red' : 'teal';
      applyVariant();
      break;
  }
};
window.addEventListener('message', onMessage);
// Android delivers react-native-webview messages on `document`.
document.addEventListener('message', onMessage as unknown as EventListener);
post({ type: 'boot' });
