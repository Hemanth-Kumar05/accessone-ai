# AccessOne AI — Multimodal Assistive Intelligence Platform

<div align="center">

<img src="assets/logo.png" alt="AccessOne AI Logo" width="120" />

![AccessOne AI](https://img.shields.io/badge/AccessOne_AI-Multimodal_Assistive_Suite-0D7A5F?style=for-the-badge)
![React Native](https://img.shields.io/badge/React_Native-0.88-61DAFB?style=for-the-badge&logo=react&logoColor=black)
![Expo SDK](https://img.shields.io/badge/Expo_SDK-58.0-000020?style=for-the-badge&logo=expo&logoColor=white)
![FastAPI](https://img.shields.io/badge/FastAPI-0.162-009688?style=for-the-badge&logo=fastapi&logoColor=white)
![Languages](https://img.shields.io/badge/Languages-English_%7C_हिन्दी_%7C_ਪੰਜਾਬੀ-6E72E0?style=for-the-badge)

**An all-in-one assistive mobile companion bridging vision, hearing, and sign-language communication barriers across English, Hindi (हिन्दी), and Punjabi (ਪੰਜਾਬੀ).**

[Core Modules](#-core-assistive-modules) • [Guardian & NGO Auth](#-guardian--ngo-primary-authentication) • [Multilingual Support](#-multilingual-support-en--hi--pa) • [Architecture](#%EF%B8%8F-system-architecture) • [Running & APK Build](#-installation--running-instructions) • [API Endpoints](#-api-endpoints)

</div>

---

## 📖 Project Overview

**AccessOne AI** empowers blind/low-vision, deaf/hard-of-hearing, and non-verbal users with real-time sensory and communication tools in one mobile app backed by FastAPI, YOLOv8, MediaPipe, and Gemini Vision/Audio AI.

Because blind or severely disabled users should not face email/password barriers before receiving assistance, **the primary account belongs to a Guardian or an NGO**. After the Guardian or NGO signs in and registers the assisted person's profile and disabilities, the bottom navigation adapts dynamically to expose only the relevant modules:
1. **Vision AI (`VisionScreen`):** Document & prescription OCR (on-device ML Kit + Gemini Vision fallback), real-time Gemini scene description, YOLOv8 object identification, and continuous **Walking Mode** obstacle guidance.
2. **Hearing Captions (`HearingScreen`):** Live voice-activity-segmented (VAD) speech captions paired with a **360° Spatial Sound Radar** detecting 8 real environmental sound categories.
3. **Sign Bridge (`BridgeScreen`):** Three-way Sign Kit communication — **Voice → Sign**, **Sign → Voice**, and **Text → Sign** powered by a 3D Y-Bot GLB Indian Sign Language (ISL) avatar and MediaPipe hand recognizer.
4. **Accessibility & Settings (`ProfileScreen`):** Primary Guardian/NGO owner card, editable Assisted Person & Disability profile, global language selector (English / हिन्दी / ਪੰਜਾਬੀ), dynamic font scaling (`A-` / `Std` / `A+`), High-Contrast mode, TTS voice/rate calibration, and haptic controls.

---

## 🛡️ Guardian / NGO Primary Authentication

1. **Primary Account Creation (`AuthScreen`):**
   - **Guardian / Caregiver** registers with full name, relationship (`Parent`, `Spouse`, `Sibling`, `Child`, `Caregiver`, `Other`), phone number, email, and password — **or**
   - **NGO / Organization** registers with NGO name, coordinator name, optional registration number, phone, official email, and password.
2. **4-Step Onboarding (`OnboardingScreen`):**
   - **Step 1 — Guardian / NGO:** Confirms primary owner contact details; NGOs (and NGO-affiliated guardians) verify their office with live GPS capture.
   - **Step 2 — Assisted Person:** Captures the disabled person's full name, preferred app language, optional phone, date of birth, and UDID / disability card number.
   - **Step 3 — Disability Needs:** Selects all applicable disabilities (`visual`, `hearing`, `speech`, `deafblind`, `locomotor`, `cognitive`) and accessibility notes.
   - **Step 4 — Terms & Sign:** Captures guardian / NGO consent and digital signature stored in Supabase.
3. **Daily Usage:** The home greeting and active assistive tabs adapt personally for the assisted person while clearly displaying the managing Guardian or NGO in Settings and the top bar.

---

## 🌟 Core Assistive Modules

### 1. Vision AI (`VisionScreen` & `WalkingGuide`)
- **Read Text (OCR):** Uses on-device ML Kit OCR (when available in native builds) or high-res Gemini Vision / Windows WinRT OCR for prescriptions, medicine labels, and documents, with structured medication/dosage/warning extraction.
- **Describe Surroundings:** Real-time Gemini Vision AI spoken-first summaries highlighting hazards first and left/right/ahead positions in **English**, **Hindi**, or **Punjabi**.
- **Walking Mode (`WalkingGuide`):** Continuous back-to-back camera frame analysis running **YOLOv8n** + **Gemini Vision** in parallel, delivering `STOP` / `CAUTION` / `PATH CLEAR` haptic vibrations and spoken instructions in the user's selected language.
- **Identify Objects & Live Scan:** Spatial left/center/right object recognition with distance estimation, ambient Lux estimation, Live auto-scan loop, and full `expo-speech` TTS playback controls (`Read Aloud`, `Pause`, `Resume`, `Replay`).

### 2. Hearing Captions & Sound Radar (`HearingScreen`)
- **Live VAD Speech-to-Text:** Adaptive noise-floor metering and voice-activity segmentation automatically finalize spoken phrases with real-time dB metering, interactive interim feedback, and multilingual transcription (`en-US`, `hi-IN`, `pa-IN`, `es-ES`, `ta-IN`, `fr-FR`).
- **360° Spatial Sound Radar & 8 Live Acoustic Detections:** FFT spectral & transient crest-factor classifier detects and alerts on:
  - 🔥 **Fire / Smoke Alarm** (2800–3400 Hz tonal peak)
  - 🚨 **Emergency Siren** (650–1650 Hz sustained alert)
  - 🚪 **Door Knock / Entry Alert** (sharp percussive impulse bursts)
  - 🗣️ **Someone is Speaking** (human vocal cadence + ASR confirmation)
  - 👣 **Someone is Walking** (rhythmic low-mid footsteps)
  - 🚗 **Car Sound** (road/engine rumble & vehicle horn harmonics)
  - 🐾 **Animal Sound** (bursty bark/meow/chirp harmonic calls)
  - 🎵 **Music is Playing** (full-spectrum sustained harmony)
- **Session Tools:** Copy, Save (local clipboard + Supabase activity sync), Reset, Voice Boost (`ANC`) toggle, and `md` / `lg` / `xl` caption sizing.

### 3. Sign Bridge (`BridgeScreen` & `SignKitPanel`)
- **Voice → Sign:** Continuous phrase listener transcribes live speech in English, Hindi, or Punjabi, converts grammar into **Indian Sign Language (ISL)** SOV gloss via Gemini (with offline rule engine fallback), and animates the 3D avatar.
- **Text → Sign:** Supports English, **Hindi (Devanagari)**, **Punjabi (Gurmukhi)**, and mixed inputs via offline ISL gloss engines ([textToGloss.js](src/signkit/textToGloss.js), [hindiToGloss.js](src/signkit/hindiToGloss.js), [punjabiToGloss.js](src/signkit/punjabiToGloss.js)) + online Gemini translator ([translator.py](backend/app/signkit/translator.py)).
- **Sign → Voice:** Camera hand tracking via **MediaPipe Hand Landmarker** + KNN classifier (`Auto`, `Letters A–Z`, `Numbers 0–9`) converts held ISL signs into transcript text and speaks them aloud in the active language.

---

## 🌐 Multilingual Support (`en-US` | `hi-IN` | `pa-IN`)

Selecting **English**, **हिन्दी (Hindi)**, or **ਪੰਜਾਬੀ (Punjabi)** from Home, Settings, Auth, Onboarding, or Hearing synchronously updates:
- UI navigation tabs, buttons, empty states, alerts, and sound radar labels ([src/i18n/translations.ts](src/i18n/translations.ts))
- `expo-speech` TTS language (`Vision`, `Walking Mode`, and `Sign → Voice`)
- Hearing live ASR language (`en-US` / `hi-IN` / `pa-IN`)
- Backend Gemini Vision scene descriptions, YOLOv8 object labels, and Walking Mode audio warnings
- Sign Bridge quick sample phrases, online Gemini ISL translation, and offline Devanagari + Gurmukhi ISL glossing

---

## 🏗️ System Architecture

```mermaid
flowchart TD
    subgraph Mobile_Client["Mobile Frontend (React Native + Expo Go SDK 58)"]
        UI["Accessible Multilingual UI\n(EN / HI / PA · High-Contrast · Font Scale)"]
        Nav["Dynamic Tab Navigator\n(Dashboard, Vision, Hearing, Bridge, Settings)"]
        Stores["Zustand Stores\n(userStore, visionStore, hearingStore, bridgeStore, signKitStore)"]
        SignKit["Sign Kit 3D Y-Bot Avatar\n(Offline GLB Player + EN/HI/PA Gloss Engine)"]
        Dev["Expo Hardware APIs\n(expo-camera, expo-audio, expo-speech, expo-location)"]
    end

    subgraph Backend_Server["FastAPI Backend (Python 3.13)"]
        Router["FastAPI Async & Worker Pool\n(backend/main.py)"]
        OCR["Gemini Vision & Windows WinRT OCR\n(win_ocr.ps1)"]
        Walk["Walking Guide Engine\n(YOLOv8n + Parallel Gemini Vision)"]
        AudioProc["Audio Pipeline\n(FFmpeg + FFT Event Classifier + Google/Gemini ASR)"]
        SignRec["Sign Kit Backend\n(MediaPipe HandLandmarker KNN + Gemini ISL)"]
    end

    subgraph Cloud["Cloud Layer"]
        Supa["Supabase\n(Auth, Profiles, Disability Onboarding, Activity Logs)"]
        GeminiAPI["Google Gemini API\n(Vision, Walking, Audio Fallback, ISL Grammar)"]
    end

    Mobile_Client <-->|REST / HTTP| Backend_Server
    Mobile_Client <-->|Supabase JS SDK| Supa
    Backend_Server <-->|Multimodal Inference| GeminiAPI
```

---

## 📁 Repository Structure

```
accessone-ai/
├── App.tsx                             # Root auth/onboarding gate, splash logo & provider tree
├── app.json                            # Expo SDK 58 config, permissions, icons & splash assets
├── eas.json                            # EAS Build profiles (preview local LAN & production APK)
├── Dockerfile                          # Cloud backend container (Python 3.12, FFmpeg, CPU PyTorch)
├── render.yaml                         # Render deployment blueprint (health check: /health)
├── requirements.txt                    # Python dependencies for cloud/local backend
├── assets/                             # Updated AccessOne logo, icon, adaptive-icon, splash & ybot.glb
├── backend/
│   ├── main.py                         # FastAPI server: Vision, Walking, Hearing ASR/Radar, Sign Bridge
│   ├── win_ocr.ps1                     # Windows WinRT local OCR fallback script
│   └── app/
│       ├── walking.py                  # Parallel YOLOv8n + Gemini multilingual walking guidance
│       └── signkit/
│           ├── translator.py           # Gemini EN/HI/PA -> ISL gloss translator
│           ├── recognizer.py           # MediaPipe hand landmark + KNN classifier
│           └── models/                 # hand_landmarker.task + ISL reference samples
├── src/
│   ├── i18n/translations.ts            # English, Hindi (हिन्दी), and Punjabi (ਪੰਜਾਬੀ) localization
│   ├── components/
│   │   ├── AppLogo.tsx                 # Reusable AccessOne brand logo image
│   │   ├── PersistentHeader.tsx        # Top bar with assisted user greeting, owner tag, A-/Std/A+ & Contrast
│   │   ├── SoundRadar.tsx              # 360° directional environmental alert radar
│   │   ├── vision/WalkingGuide.tsx     # Continuous multilingual walking safety guide
│   │   ├── signkit/SignKitPanel.tsx    # Voice->Sign, Text->Sign, Sign->Voice workspace
│   │   └── onboarding/                 # Assisted user / Disability profile card & signature pad
│   ├── navigation/                     # RootNavigator & FloatingTabBar
│   ├── screens/                        # Home, Vision, Hearing, Bridge, Profile, Auth, Onboarding
│   ├── services/                       # API client, on-device OCR, speech/phrase listeners, Supabase
│   ├── signkit/                        # 3D avatar web bundle, English/Hindi/Punjabi gloss engines
│   ├── store/                          # userStore, visionStore, hearingStore, bridgeStore, signKitStore
│   └── theme/                          # Light / High-Contrast palettes & scaled typography
└── supabase/migrations/                # Foundation, auth trigger, onboarding & guardian/NGO primary SQL
```

---

## 🚀 Installation & Running Instructions

### Prerequisites
- **Node.js** `v20+` and **npm** `v10+`
- **Python** `3.10+` (`3.13` recommended)
- **Expo Go** on Android/iOS (connected to the same Wi-Fi network as your PC)

### 1. Environment Variables (`.env`)
Create or verify `.env` in the repository root:

```env
EXPO_PUBLIC_SUPABASE_URL=https://your-project-id.supabase.co
EXPO_PUBLIC_SUPABASE_ANON_KEY=your-supabase-anon-key

# Development API URL (the app also auto-detects Metro's LAN IP in dev mode)
EXPO_PUBLIC_API_URL=http://<YOUR_PC_LAN_IP>:8000/api/v1

# Backend-only Gemini API key (do NOT prefix with EXPO_PUBLIC_)
GEMINI_API_KEY=your-gemini-api-key-here
```

### 2. Start the FastAPI Backend
```powershell
python -m venv .venv
.\.venv\Scripts\activate
pip install fastapi uvicorn pillow numpy opencv-python-headless scipy mediapipe speechrecognition imageio-ffmpeg ultralytics python-multipart

.venv\Scripts\python.exe -m uvicorn backend.main:app --host 0.0.0.0 --port 8000 --reload
```
Verify backend health at `http://localhost:8000/health` (`supportedLanguages` includes `en-US`, `hi-IN`, `pa-IN`).

### 3. Supabase Database Migrations
Run the SQL migrations inside `supabase/migrations/` in order in your Supabase **SQL Editor**:
1. `20261114000000_accessone_foundation.sql`
2. `20261114000001_fix_auth_trigger.sql`
3. `20261127000000_disability_onboarding.sql`
4. `20261201000000_guardian_ngo_primary.sql` *(Guardian / NGO primary account ownership & assisted person profile)*

### 4. Start Expo Go Metro Bundler
In a second terminal:
```bash
npm install
npx tsc --noEmit
npx expo start --clear
```
Open **Expo Go** on your phone and scan the QR code to launch AccessOne AI.

### 5. Building Standalone Android APK & Cloud Backend
- **Cloud Backend (Render / Docker):** Deploy the repo using `Dockerfile` / `render.yaml` with `GEMINI_API_KEY` set in Render environment variables.
- **Standalone APK (EAS Build):** Point `eas.json` (`build.production.env.EXPO_PUBLIC_API_URL`) to your live backend URL (`https://<your-backend>/api/v1`) and run:
```bash
npx eas-cli build -p android --profile production --non-interactive --no-wait
```

---

## 📡 API Endpoints

| Method | Endpoint | Description | Request Payload |
|---|---|---|---|
| `GET` | `/health` | Engine status & supported languages (`en-US`, `hi-IN`, `pa-IN`, …) | *None* |
| `POST` | `/api/v1/vision` | OCR, Object Identification, or Scene Description | `{ "image", "mode", "language" }` |
| `POST` | `/api/v1/vision/describe` | Gemini Vision scene description in active language | `{ "image", "language" }` |
| `POST` | `/api/v1/vision/walk` | Continuous YOLOv8n + Gemini walking safety guidance | `{ "image", "language" }` |
| `POST` | `/api/v1/hearing/transcribe` | Multilingual ASR transcription + 8 acoustic sound events | `{ "audio", "format", "language" }` |
| `POST` | `/api/v1/bridge/voice-to-sign` | Speech audio → transcript + ISL gloss tokens | `{ "audio", "format", "language", "ai_gloss" }` |
| `POST` | `/api/v1/bridge/translate-isl` | EN/HI/PA text → ISL gloss tokens | `{ "text" }` |
| `POST` | `/api/v1/bridge/sign-to-text` | Camera frame → MediaPipe landmarks & predicted sign | `{ "image", "mode" }` |
| `GET` | `/api/v1/bridge/sign-capabilities` | Supported ISL vocabulary & recognizer status | *None* |

---

## 🗺️ Future Scope & Roadmap
- **On-Device Edge Inference:** Run quantized Whisper/Vosk ASR and TFLite gesture models fully offline on-device.
- **Regional Voice & Dialect Expansion:** Custom neural TTS voices and regional sign dialects across India.
- **Wearable Haptic & Smart Glasses HUD:** BLE directional wrist feedback synced with Spatial Sound Radar alerts.
- **Clinical EHR Integration:** Structured HL7 FHIR export for consultation captions and prescription OCR logs.
