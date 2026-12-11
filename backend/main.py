import base64
import io
import os
import re
import subprocess
import json
import time
import tempfile
import uuid
import socket
import threading
import urllib.request
import urllib.error
import asyncio
from typing import Optional, List, Dict, Any, Literal
from pathlib import Path

from fastapi import FastAPI, HTTPException, Request
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel, Field
from PIL import Image
import numpy as np
import cv2
import scipy.io.wavfile as wavfile
import speech_recognition as sr
import imageio_ffmpeg

from backend.app.signkit.recognizer import recognizer as signkit_recognizer
from backend.app.signkit import translator as signkit_translator

# Automatically load .env file from project root or backend folder
def _load_env_file():
    candidates = [
        Path(__file__).parent.parent / ".env",
        Path(__file__).parent / ".env",
        Path.cwd() / ".env"
    ]
    for env_path in candidates:
        if env_path.is_file():
            try:
                for line in env_path.read_text(encoding="utf-8").splitlines():
                    line = line.strip()
                    if not line or line.startswith("#") or "=" not in line:
                        continue
                    k, v = line.split("=", 1)
                    k = k.strip()
                    v = v.strip().strip("'\"")
                    if k and k not in os.environ:
                        os.environ[k] = v
            except Exception as e:
                print(f"[ENV] Notice: Could not read {env_path}: {e}")
            break

_load_env_file()

# Initialize FastAPI application
app = FastAPI(
    title="AccessOne AI - Clinical Assistive Backend",
    description="Multimodal neural assistive API providing OCR, Scene Description, and Object Identification",
    version="4.2.0"
)

# CORS middleware for mobile Expo client access
app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

MAX_IMAGE_BYTES = 10 * 1024 * 1024  # 10 MB limit
WIN_OCR_SCRIPT = Path(__file__).parent / "win_ocr.ps1"

# Cache YOLO model instance for object detection (thread-safe so concurrent startup/requests never double-load)
_yolo_model = None
_yolo_lock = threading.Lock()

_YOLO_WEIGHTS = Path(__file__).resolve().parent.parent / "yolov8n.pt"

def get_yolo():
    global _yolo_model
    if _yolo_model is None:
        with _yolo_lock:
            if _yolo_model is None:
                try:
                    from ultralytics import YOLO
                    # Lightweight nano model (resolve relative to repo root so CWD doesn't matter)
                    weights = str(_YOLO_WEIGHTS) if _YOLO_WEIGHTS.exists() else "yolov8n.pt"
                    _yolo_model = YOLO(weights)
                except Exception as e:
                    print(f"[YOLO] Warning: could not load YOLO: {e}")
                    _yolo_model = False
    return _yolo_model if _yolo_model is not False else None

# Request / Response Schemas
class VisionRequest(BaseModel):
    image: str = Field(..., description="Base64 encoded image string or data URI")
    mode: Literal["ocr", "describe", "objects", "scene", "barcode"] = Field("ocr", description="Vision analysis mode")
    language: Optional[str] = Field("en-US", description="Language code")

class VisionResponse(BaseModel):
    success: bool = True
    mode: str
    result_text: str
    confidence: float
    processing_ms: int
    title: str
    category: str
    warning_text: Optional[str] = None
    distance: str = "Approx. 30 cm"
    lux: int = 480
    entities: Optional[Dict[str, Any]] = None
    objects_detected: Optional[List[Dict[str, Any]]] = None
    hazards: Optional[List[str]] = None
    limitations: Optional[str] = None

class HearingTranscribeRequest(BaseModel):
    audio: str = Field(..., description="Base64 encoded audio chunk or file")
    format: Optional[str] = Field("m4a", description="Audio format: m4a, wav, webm, aac, mp3")
    language: Optional[str] = Field("en-US", description="Language code e.g. en-US, es-ES, hi-IN, ta-IN")
    session_id: Optional[str] = Field(None, description="Hearing session identifier")
    is_final: Optional[bool] = Field(True, description="Whether this audio represents a final segment")

class SoundEventItem(BaseModel):
    id: str
    title: str
    category: Literal["door", "alarm", "siren", "speech", "footsteps", "car", "animal", "music", "medical"]
    direction: str
    angleDeg: int
    db: int
    confidence: float
    time: str

class HearingTranscribeResponse(BaseModel):
    success: bool = True
    transcript: str
    is_final: bool = True
    confidence: Optional[float] = None
    timestamp: str
    status: str
    decibels: int
    is_speech: bool
    sound_events: List[SoundEventItem] = []
    processing_ms: int
    session_id: Optional[str] = None
    language: str

# Sign Kit Bridge Schemas (yap-render port)
class TranslateIslRequest(BaseModel):
    text: str = Field(..., description="English or Hindi text to translate into ISL gloss")

class SignToTextRequest(BaseModel):
    image: str = Field(..., description="Base64 encoded camera frame (JPEG/PNG, data URL allowed)")
    mode: Optional[Literal["auto", "letters", "numbers"]] = Field("auto", description="Which signs to consider")

# Helper: Decode and validate image
def decode_and_validate_image(b64_str: str) -> tuple[Image.Image, np.ndarray, int]:
    # Strip data URL header if present (e.g. data:image/jpeg;base64,...)
    if "," in b64_str:
        b64_str = b64_str.split(",", 1)[1]
    
    b64_str = b64_str.strip()
    try:
        raw_bytes = base64.b64decode(b64_str)
    except Exception as e:
        raise HTTPException(status_code=400, detail=f"Invalid base64 encoding: {e}")

    if len(raw_bytes) > MAX_IMAGE_BYTES:
        raise HTTPException(status_code=413, detail=f"Image size exceeds 10MB limit ({len(raw_bytes)} bytes)")
    
    if len(raw_bytes) < 100:
        raise HTTPException(status_code=400, detail="Image payload too small or corrupted")

    try:
        from PIL import ImageOps
        pil_img = Image.open(io.BytesIO(raw_bytes))
        # Respect the camera's EXIF orientation (skipProcessing photos and gallery uploads).
        pil_img = ImageOps.exif_transpose(pil_img).convert("RGB")
    except Exception as e:
        raise HTTPException(status_code=400, detail=f"Unrecognized or corrupted image format: {e}")

    np_img = np.array(pil_img)
    return pil_img, np_img, len(raw_bytes)

# Helper: Calculate real ambient illumination (Lux estimate) and sharpness
def calculate_image_metrics(np_img: np.ndarray) -> tuple[int, float]:
    gray = cv2.cvtColor(np_img, cv2.COLOR_RGB2GRAY)
    mean_val = float(np.mean(gray))
    # Approximate Lux: daylight/indoor baseline where mean 128 ~ 400-500 Lux
    lux = max(10, int(mean_val * 3.75))
    sharpness = float(cv2.Laplacian(gray, cv2.CV_64F).var())
    return lux, sharpness

# Helper: Resize image for faster OCR (max 1280px on longest side)
def _resize_for_ocr(pil_img: Image.Image) -> Image.Image:
    MAX_DIM = 1280
    w, h = pil_img.size
    if max(w, h) > MAX_DIM:
        scale = MAX_DIM / max(w, h)
        new_w, new_h = max(1, int(w * scale)), max(1, int(h * scale))
        pil_img = pil_img.resize((new_w, new_h), Image.LANCZOS)
    return pil_img

def _run_tesseract_ocr(pil_img: Image.Image) -> tuple[str, int, int]:
    import shutil
    tess = shutil.which("tesseract")
    if not tess:
        for candidate in ("/opt/homebrew/bin/tesseract", "/usr/local/bin/tesseract"):
            if Path(candidate).exists():
                tess = candidate
                break
    if not tess:
        return "", 0, 0
    pil_img = _resize_for_ocr(pil_img)
    temp_path = Path(__file__).parent / f"_temp_ocr_{time.time_ns()}.png"
    try:
        pil_img.save(temp_path, format="PNG", optimize=False, compress_level=1)
        res = subprocess.run(
            [tess, str(temp_path), "stdout"],
            capture_output=True,
            text=True,
            timeout=30,
        )
        if res.returncode == 0:
            text = res.stdout.strip()
            lines = [ln for ln in text.splitlines() if ln.strip()]
            return text, len(text.split()), len(lines)
        print(f"[OCR] Tesseract exit {res.returncode}: {res.stderr[:200]}")
    except Exception as e:
        print(f"[OCR] Tesseract error: {e}")
    finally:
        if temp_path.exists():
            try:
                temp_path.unlink()
            except Exception:
                pass
    return "", 0, 0

# Helper: Run Windows Native OCR (runs in thread pool via asyncio.to_thread)
def run_windows_ocr(pil_img: Image.Image) -> tuple[str, int, int]:
    if os.name != "nt" or not WIN_OCR_SCRIPT.exists():
        return _run_tesseract_ocr(pil_img)
    # Resize large images first — dramatically reduces OCR time
    pil_img = _resize_for_ocr(pil_img)
    temp_path = Path(__file__).parent / f"_temp_ocr_{time.time_ns()}.png"
    try:
        pil_img.save(temp_path, format="PNG", optimize=False, compress_level=1)
        res = subprocess.run(
            [
                "powershell",
                "-NoProfile",          # skip user profile (saves ~1-2s startup)
                "-NonInteractive",
                "-ExecutionPolicy", "Bypass",
                "-File", str(WIN_OCR_SCRIPT),
                "-ImagePath", str(temp_path)
            ],
            capture_output=True,
            text=True,
            timeout=45              # increased from 15s — Windows OCR can be slow
        )
        if res.returncode == 0 and res.stdout.strip():
            # Find first valid JSON line (PowerShell may output warnings before it)
            for line in res.stdout.strip().splitlines():
                line = line.strip()
                if line.startswith("{"):
                    try:
                        data = json.loads(line)
                        if data.get("success"):
                            return data.get("text", "").strip(), data.get("words_count", 0), data.get("lines_count", 0)
                        break
                    except Exception:
                        continue
        if res.returncode != 0:
            print(f"[OCR] PowerShell exit {res.returncode}: {res.stderr[:200]}")
    except subprocess.TimeoutExpired:
        print("[OCR] PowerShell OCR timed out after 45s — image may be too complex")
    except Exception as e:
        print(f"[OCR] Windows native OCR error: {e}")
    finally:
        if temp_path.exists():
            try:
                temp_path.unlink()
            except Exception:
                pass
    return "", 0, 0

# Helper: Parse prescription medication details if present
def parse_prescription_entities(text: str) -> Dict[str, Any]:
    entities = {}
    lower = text.lower()
    
    # Common clinical antibiotics and medications
    med_match = re.search(r'\b(amoxicillin|ibuprofen|acetaminophen|lisinopril|metformin|atorvastatin|levothyroxine|azithromycin|ciprofloxacin|omeprazole|prednisone)\b(?:\s*(\d+\s*(?:mg|mcg|ml)))?', text, re.IGNORECASE)
    if med_match:
        med_name = med_match.group(1).capitalize()
        dose = med_match.group(2) if med_match.group(2) else ""
        entities["medication_name"] = f"{med_name} {dose}".strip()

    # Dosage / Frequency instructions
    freq_match = re.search(r'(take\s+\d+.*?(?:daily|times|hours|food|water|needed))', text, re.IGNORECASE)
    if freq_match:
        entities["frequency"] = freq_match.group(1).strip()

    # Warnings
    warning_match = re.search(r'(finish\s+all|rash|allergy|warning|caution|side\s+effects?|keep\s+out).*?(\.|$)', text, re.IGNORECASE)
    if warning_match:
        entities["warning"] = warning_match.group(0).strip()

    return entities

# Mode Handlers
def process_ocr_mode(pil_img: Image.Image, np_img: np.ndarray, lux: int) -> Dict[str, Any]:
    # Prefer Gemini Vision AI text extraction (much more accurate on
    # prescriptions, curved labels and handwriting); fall back to the
    # local Windows OCR engine when Gemini is unavailable.
    gemini_text = _ocr_with_gemini(pil_img)
    if gemini_text is not None:
        text = gemini_text
        words_count = len(text.split())
        lines_count = len([l for l in text.splitlines() if l.strip()])
    else:
        text, words_count, lines_count = run_windows_ocr(pil_img)

    if not text:
        return {
            "result_text": "No legible text detected. Please hold the document or medicine bottle steady with good lighting.",
            "confidence": 0.0,
            "title": "No Text Detected",
            "category": "Optical Character Recognition",
            "warning_text": "Ensure the camera is focused on printed text and avoid glare or motion blur.",
            "entities": {}
        }

    entities = parse_prescription_entities(text)
    is_prescription = "medication_name" in entities or any(w in text.lower() for w in ["rx", "capsule", "tablet", "refill", "pharmacy", "dr."])
    
    # Calculate confidence based on word count and text consistency
    confidence = min(99.4, max(85.0, 88.0 + min(words_count, 20) * 0.5))

    title = entities.get("medication_name")
    if title:
        title = f"Medication: {title}"
    elif is_prescription:
        title = "Prescription Label Detected"
    else:
        title = "Document Text Extracted"

    category = "Pharmaceutical Prescription" if is_prescription else "Printed Document Text"
    warning = entities.get("warning")
    if not warning and is_prescription:
        warning = "Verify dosage and frequency with your healthcare provider or pharmacist before taking."

    return {
        "result_text": text,
        "confidence": round(confidence, 1),
        "title": title,
        "category": category,
        "warning_text": warning,
        "entities": entities
    }

def process_objects_mode(np_img: np.ndarray, lux: int, language: str = "en-US") -> Dict[str, Any]:
    lang = _normalize_vision_lang(language)
    model = get_yolo()
    objects = []
    
    if model:
        try:
            results = model(np_img, verbose=False)
            h, w = np_img.shape[:2]
            for r in results:
                for box in r.boxes:
                    cls_id = int(box.cls[0])
                    label = model.names[cls_id]
                    conf = float(box.conf[0])
                    if conf >= 0.35:
                        x1, y1, x2, y2 = box.xyxy[0].tolist()
                        center_x = (x1 + x2) / 2.0
                        pos = "left" if center_x < w * 0.35 else ("right" if center_x > w * 0.65 else "center")
                        objects.append({
                            "label": label.capitalize(),
                            "confidence": round(conf * 100, 1),
                            "position": pos,
                            "box": [round(x1), round(y1), round(x2), round(y2)]
                        })
        except Exception as e:
            print(f"[YOLO] Detection error: {e}")

    if not objects:
        if lang == "hi":
            return {
                "result_text": "इस फ़्रेम में कोई स्पष्ट वस्तु पहचानी नहीं जा सकी।",
                "confidence": 0.0,
                "title": "कोई वस्तु नहीं मिली",
                "category": "वस्तु पहचान",
                "warning_text": None,
                "objects_detected": [],
                "limitations": "सुनिश्चित करें कि वस्तुएँ फ़्रेम के बीच में हों और रोशनी पर्याप्त हो।"
            }
        if lang == "pa":
            return {
                "result_text": "ਇਸ ਫਰੇਮ ਵਿੱਚ ਕੋਈ ਸਪਸ਼ਟ ਚੀਜ਼ ਪਛਾਣੀ ਨਹੀਂ ਜਾ ਸਕੀ।",
                "confidence": 0.0,
                "title": "ਕੋਈ ਚੀਜ਼ ਨਹੀਂ ਮਿਲੀ",
                "category": "ਚੀਜ਼ ਪਛਾਣ",
                "warning_text": None,
                "objects_detected": [],
                "limitations": "ਯਕੀਨੀ ਬਣਾਓ ਕਿ ਚੀਜ਼ਾਂ ਫਰੇਮ ਦੇ ਵਿਚਕਾਰ ਹਨ ਅਤੇ ਰੋਸ਼ਨੀ ਕਾਫ਼ੀ ਹੈ।"
            }
        return {
            "result_text": "No distinct everyday objects identified with high certainty in this frame.",
            "confidence": 0.0,
            "title": "No Objects Detected",
            "category": "Object Identification",
            "warning_text": None,
            "objects_detected": [],
            "limitations": "Ensure objects are in the center of the frame and sufficiently illuminated."
        }

    # Format human-friendly summary
    from backend.app.walking import _LABELS_HI, _LABELS_PA
    pos_hi = {"left": "बाएँ", "right": "दाएँ", "center": "सामने"}
    pos_pa = {"left": "ਖੱਬੇ", "right": "ਸੱਜੇ", "center": "ਸਾਹਮਣੇ"}
    summary_parts = []
    for obj in objects[:6]:
        raw_lbl = obj["label"].lower()
        if lang == "hi":
            lbl = _LABELS_HI.get(raw_lbl, obj["label"])
            pos_str = pos_hi.get(obj["position"], obj["position"])
            summary_parts.append(f"{pos_str} ओर {lbl} ({obj['confidence']}%)")
        elif lang == "pa":
            lbl = _LABELS_PA.get(raw_lbl, obj["label"])
            pos_str = pos_pa.get(obj["position"], obj["position"])
            summary_parts.append(f"{pos_str} ਵੱਲ {lbl} ({obj['confidence']}%)")
        else:
            summary_parts.append(f"{obj['label']} on the {obj['position']} ({obj['confidence']}%)")

    if lang == "hi":
        result_text = "पहचानी गई वस्तुएँ: " + ", ".join(summary_parts) + "।"
        title = f"{len(objects)} वस्तुएँ पहचानी गईं"
        cat = "स्थानिक वस्तु पहचान"
    elif lang == "pa":
        result_text = "ਪਛਾਣੀਆਂ ਗਈਆਂ ਚੀਜ਼ਾਂ: " + ", ".join(summary_parts) + "।"
        title = f"{len(objects)} ਚੀਜ਼ਾਂ ਪਛਾਣੀਆਂ ਗਈਆਂ"
        cat = "ਸਥਾਨਕ ਚੀਜ਼ ਪਛਾਣ"
    else:
        result_text = "Identified: " + ", ".join(summary_parts) + "."
        title = f"{len(objects)} Object{'s' if len(objects) > 1 else ''} Identified"
        cat = "Spatial Object Recognition"

    avg_conf = round(sum(o["confidence"] for o in objects) / len(objects), 1)

    return {
        "result_text": result_text,
        "confidence": avg_conf,
        "title": title,
        "category": cat,
        "objects_detected": objects,
        "distance": "0.3 m - 2.5 m"
    }

def process_scene_mode(np_img: np.ndarray, lux: int, language: str = "en-US") -> Dict[str, Any]:
    obj_data = process_objects_mode(np_img, lux, language)
    objects = obj_data.get("objects_detected", [])
    
    hazards = []
    if lux < 120:
        hazards.append("Low ambient lighting may reduce obstacle visibility.")
    
    positions = []
    important_objects = []
    for obj in objects:
        important_objects.append(obj["label"])
        positions.append(f"{obj['label']} situated toward the {obj['position']}")

    if objects:
        desc = f"Surrounding scene contains {', '.join(important_objects[:4])}. " + "; ".join(positions[:3]) + "."
        if hazards:
            desc += " Caution: " + " ".join(hazards)
    else:
        desc = "Scene scanned. No major foreground obstacles or hazardous obstructions currently recognized."

    return {
        "result_text": desc,
        "confidence": obj_data.get("confidence", 91.5) if objects else 85.0,
        "title": "Scene Spatial Mapping",
        "category": "Spatial Environmental Overview",
        "objects_detected": objects,
        "hazards": hazards if hazards else None,
        "distance": "1.0 m - 3.5 m",
        "limitations": "Detection limited to optical camera field of view. Proceed with normal navigational caution."
    }

# ── Gemini Vision AI — Describe Surroundings ─────────────────────────────────
# Uses the official Gemini REST API directly (no SDK dependency needed).
# Auto-discovers an available flash vision model so model-name changes on
# Google's side never break scene understanding.
# Falls back to enhanced YOLO-based spatial description if no key / API error.

_GEMINI_API_BASE = "https://generativelanguage.googleapis.com/v1beta"
_gemini_cache: Dict[str, Any] = {"key": None, "model": None, "models": [], "cooldowns": {}}

# Preferred models, in order — highest free-tier quota & fastest reliable models first.
# gemini-3.8-flash / gemini-flash-latest hang on generateContent for this
# endpoint, and tts/image/0-quota models are skipped.
_GEMINI_MODEL_PREFERENCES = [
    "gemini-3.5-flash-lite",
    "gemini-3.1-flash-lite",
    "gemini-3.6-flash",
    "gemini-3-flash-preview",
    "gemini-4-hydrogen",
    "gemma-4-26b-a4b-it",
    "gemma-4-31b-it",
]


def _gemini_rest_request(url: str, payload: Optional[dict] = None, timeout: int = 25) -> dict:
    """Perform a GET (payload None) or POST against the Gemini REST API."""
    data = json.dumps(payload).encode("utf-8") if payload is not None else None
    headers = {"Content-Type": "application/json"} if data else {}
    req = urllib.request.Request(url, data=data, headers=headers)
    with urllib.request.urlopen(req, timeout=timeout) as resp:
        return json.loads(resp.read().decode("utf-8"))


def _get_gemini_candidates() -> Optional[tuple]:
    """Return (api_key, [candidate model names in preference order]) or None."""
    cached_key = _gemini_cache["key"]
    cached_model = _gemini_cache["model"]
    cached_models = _gemini_cache["models"]
    if cached_key and cached_models:
        now = time.time()
        cooldowns = _gemini_cache["cooldowns"]
        ready = [m for m in cached_models if now >= cooldowns.get(m, 0)]
        ordered = ready if ready else list(cached_models)
        if cached_model and cached_model in ordered:
            ordered = [cached_model] + [m for m in ordered if m != cached_model]
        return cached_key, ordered

    api_key = os.environ.get("GEMINI_API_KEY", "").strip()
    if not api_key:
        print("[Gemini] GEMINI_API_KEY not set — using YOLO fallback for describe mode")
        return None

    try:
        # Discover available vision-capable text-out models for this API key
        listing = _gemini_rest_request(
            f"{_GEMINI_API_BASE}/models?key={api_key}", timeout=15
        )
        available = [
            m["name"].split("models/", 1)[-1]
            for m in listing.get("models", [])
            if "generateContent" in m.get("supportedGenerationMethods", [])
        ]
        skip = ("-tts", "-image", "omni", "gemini-3.8-flash", "gemini-flash-latest")
        candidates = [m for pref in _GEMINI_MODEL_PREFERENCES for m in available if m == pref]
        candidates += [
            m for m in available
            if "flash" in m and not any(x in m for x in skip) and m not in candidates
        ]
        if not candidates:
            print("[Gemini] No generateContent-capable model available for this key")
            return None
        _gemini_cache["key"] = api_key
        _gemini_cache["models"] = candidates
        print(f"[Gemini] Model candidates: {candidates[:6]}")
        return api_key, candidates
    except Exception as e:
        print(f"[Gemini] Model discovery failed: {e}")
        return None


def _groq_vision_fallback(parts: list, max_tokens: int, timeout: float, temperature: float = 0.0) -> Optional[tuple]:
    """Backup AI fallback: Groq (text-only) + OpenRouter (:free vision/text models)."""
    content = []
    has_image = False
    for p in parts:
        if "text" in p:
            content.append({"type": "text", "text": p["text"]})
        elif "inline_data" in p:
            mime = p["inline_data"].get("mime_type", "image/jpeg")
            b64 = p["inline_data"].get("data", "")
            if b64:
                has_image = True
                content.append({"type": "image_url", "image_url": {"url": f"data:{mime};base64,{b64}"}})
    if not content:
        return None

    def _call_openai(url: str, key: str, model: str) -> Optional[tuple]:
        payload = {"model": model, "messages": [{"role": "user", "content": content}], "temperature": temperature, "max_tokens": max_tokens}
        req = urllib.request.Request(
            url,
            data=json.dumps(payload).encode("utf-8"),
            headers={"Authorization": f"Bearer {key}", "Content-Type": "application/json", "User-Agent": "AccessOneAI/1.0"},
            method="POST",
        )
        with urllib.request.urlopen(req, timeout=max(5.0, float(timeout))) as resp:
            data = json.loads(resp.read().decode("utf-8"))
        text = (data.get("choices", [{}])[0].get("message", {}).get("content") or "").strip()
        return (text, model) if text else None

    if not has_image:
        groq_key = os.environ.get("GROQ_API_KEY", "").strip()
        if groq_key:
            for gm in ("openai/gpt-oss-120b", "qwen/qwen3.8-27b", "openai/gpt-oss-20b"):
                try:
                    res = _call_openai("https://api.groq.com/openai/v1/chat/completions", groq_key, gm)
                    if res:
                        print(f"[Groq] Text fallback succeeded ({gm})")
                        return res
                except Exception as e:
                    print(f"[Groq] {gm} failed: {e}")

    or_key = os.environ.get("OPENROUTER_API_KEY", "").strip()
    if or_key:
        or_models = (
            "google/gemma-4-26b-a4b-it:free",
            "google/gemma-4-31b-it:free",
            "nvidia/nemotron-3.5-super-vl:free",
            "meta/muse-ember-1.1:free",
            "nvidia/nemotron-3-nano-omni-30b-a3b-reasoning:free",
        )
        for om in or_models:
            try:
                res = _call_openai("https://openrouter.ai/api/v1/chat/completions", or_key, om)
                if res:
                    print(f"[OpenRouter] Fallback succeeded ({om})")
                    return res
            except Exception as e:
                print(f"[OpenRouter] {om} failed: {e}")
    return None


def _gemini_generate(parts: list, max_tokens: int, timeout: float, temperature: float = 0.0) -> Optional[tuple]:
    """
    Run one Gemini generateContent call with low-latency settings.
    Returns (text, model_name) or None. Tries the next model on timeouts and
    rate limits, and retries once without thinkingConfig if a model rejects it.
    """
    config = _get_gemini_candidates()
    if config is None:
        return _groq_vision_fallback(parts, max_tokens, timeout, temperature)
    api_key, model_candidates = config
    deadline = time.time() + float(timeout)
    for model_name in model_candidates[:7]:
        remaining = deadline - time.time()
        if remaining < 0.4:
            break
        for use_thinking_cfg in (True, False):
            generation = {"temperature": temperature, "maxOutputTokens": max_tokens}
            if use_thinking_cfg:
                generation["thinkingConfig"] = {"thinkingLevel": "minimal"}
            payload = {"contents": [{"parts": parts}], "generationConfig": generation}
            try:
                req_timeout = max(0.4, deadline - time.time())
                response = _gemini_rest_request(
                    f"{_GEMINI_API_BASE}/models/{model_name}:generateContent?key={api_key}",
                    payload=payload,
                    timeout=min(float(timeout), req_timeout),
                )
                candidates = response.get("candidates", [])
                cparts = candidates[0].get("content", {}).get("parts", []) if candidates else []
                text = "".join(p.get("text", "") for p in cparts if "text" in p and not p.get("thought")).strip()
                if text:
                    _gemini_cache["model"] = model_name
                    return text, model_name
                break  # empty answer: try the next model
            except urllib.error.HTTPError as e:
                if e.code == 400 and use_thinking_cfg:
                    continue  # model doesn't accept thinkingConfig: retry plain
                if _gemini_cache["model"] == model_name:
                    _gemini_cache["model"] = None
                if e.code == 429:
                    _gemini_cache["cooldowns"][model_name] = time.time() + 60
                    print(f"[Gemini] {model_name} HTTP 429 (cooldown 60s) — trying next model")
                elif e.code == 503:
                    _gemini_cache["cooldowns"][model_name] = time.time() + 15
                    print(f"[Gemini] {model_name} HTTP 503 (cooldown 15s) — trying next model")
                elif e.code == 404:
                    _gemini_cache["cooldowns"][model_name] = time.time() + 3600
                    print(f"[Gemini] {model_name} HTTP 404 (disabled 1h) — trying next model")
                else:
                    print(f"[Gemini] {model_name} HTTP {e.code} — trying next model")
                break
            except Exception as e:
                print(f"[Gemini] {model_name} error ({e}) — trying next model")
                break
    return _groq_vision_fallback(parts, max_tokens, timeout, temperature)


def _encode_jpeg(img: Image.Image, max_side: int, quality: int) -> str:
    img = img.copy()
    if max(img.size) > max_side:
        img.thumbnail((max_side, max_side), Image.LANCZOS)
    buf = io.BytesIO()
    img.save(buf, format="JPEG", quality=quality)
    return base64.b64encode(buf.getvalue()).decode("ascii")


def _normalize_vision_lang(language: Optional[str]) -> str:
    raw = (language or "en-US").lower()
    if raw.startswith("hi"):
        return "hi"
    if raw.startswith("pa"):
        return "pa"
    return "en"


def _describe_with_gemini(pil_img: Image.Image, lux: int, language: str = "en-US") -> Dict[str, Any]:
    """
    Short, spoken-first scene description for blind and low-vision users:
    one sentence, hazards first, positions as left/right/ahead, in English, Hindi, or Punjabi.
    """
    lang = _normalize_vision_lang(language)
    lighting = "bright" if lux > 400 else ("moderate" if lux > 150 else "dim")
    if lang == "hi":
        lang_instruction = (
            "Write your reply ONLY in natural, simple Hindi (Devanagari script), ready to be spoken aloud. "
            "Use phrases like 'आगे', 'आपके बाएँ', 'आपके दाएँ', 'पास', 'दूर'."
        )
        title_str = "आसपास का दृश्य"
    elif lang == "pa":
        lang_instruction = (
            "Write your reply ONLY in natural, simple Punjabi (Gurmukhi script ਪੰਜਾਬੀ), ready to be spoken aloud. "
            "Use phrases like 'ਅੱਗੇ', 'ਤੁਹਾਡੇ ਖੱਬੇ', 'ਤੁਹਾਡੇ ਸੱਜੇ', 'ਨੇੜੇ', 'ਦੂਰ'."
        )
        title_str = "ਆਲੇ-ਦੁਆਲੇ ਦਾ ਦ੍ਰਿਸ਼"
    else:
        lang_instruction = (
            "Write your reply in natural English, using 'ahead', 'on your left', 'on your right', 'close', 'far'."
        )
        title_str = "Surroundings"

    prompt = (
        "You help a blind person understand what is in front of them. "
        f"Lighting is {lighting}.\n"
        f"{lang_instruction}\n"
        "Reply with ONE short sentence of at most 22 words, ready to be spoken aloud:\n"
        "- Mention any hazard or obstacle first (steps, cars, wet floor, sharp or hot objects).\n"
        "- Then the 2-3 most important things and where they are.\n"
        "- Include short visible text only if it matters (signs, labels).\n"
        "No preamble like 'The image shows' or 'This is'. No markdown. Do not guess beyond what is clearly visible."
    )
    parts = [
        {"text": prompt},
        {"inline_data": {"mime_type": "image/jpeg", "data": _encode_jpeg(pil_img, 768, 80)}},
    ]
    result = _gemini_generate(parts, max_tokens=110, timeout=12, temperature=0.2)
    if not result:
        return {"gemini_error": "Scene description is unavailable right now. Check the backend's Gemini key and network."}
    text, model_name = result
    text = re.sub(r"^(the image shows|this image shows|in this image,?|this is)\s+", "", text.strip(), flags=re.I)
    text = text[:1].upper() + text[1:] if text else text
    print(f"[Gemini] Scene described ({lang}) using {model_name}")
    return {
        "result_text": text,
        "confidence": 94.0,
        "title": title_str,
        "category": "Gemini Vision AI",
        "distance": "Environmental overview",
        "limitations": f"Described by {model_name}. May miss small details.",
    }


def _ocr_with_gemini(pil_img: Image.Image) -> Optional[str]:
    """
    Accurate text extraction for labels, prescriptions and documents.
    Sends a high-resolution image (small print stays legible), boosts contrast for
    dim photos, and asks for an exact transcription in reading order.
    Returns "" when there is no text, None when Gemini is unavailable.
    """
    from PIL import ImageOps

    img = pil_img
    gray_mean = float(np.mean(np.asarray(img.convert("L"))))
    if gray_mean < 90 or gray_mean > 200:
        img = ImageOps.autocontrast(img, cutoff=1)  # rescue dim or washed-out photos

    prompt = (
        "Transcribe ALL readable text in this photo exactly as printed, for a blind person.\n"
        "Rules:\n"
        "- Read in natural reading order (top to bottom, left to right); one line per printed line.\n"
        "- Copy numbers, doses, units (mg, ml, mcg), dates and times character-for-character.\n"
        "- Do not correct, summarise, translate or add anything. Do not describe the image.\n"
        "- If a word is partly unreadable, write your best reading followed by (?).\n"
        "- Ignore text that is cut off at the edge or too blurry to read.\n"
        "- If there is no readable text at all, reply exactly: NO_TEXT"
    )
    parts = [
        {"text": prompt},
        {"inline_data": {"mime_type": "image/jpeg", "data": _encode_jpeg(img, 2048, 90)}},
    ]
    result = _gemini_generate(parts, max_tokens=2048, timeout=20, temperature=0.0)
    if not result:
        return None
    text, model_name = result
    if text.upper().strip(".\"' ") == "NO_TEXT":
        return ""
    text = re.sub(r"^```[a-z]*\n?|```$", "", text.strip(), flags=re.M).strip()
    # Re-join words hyphenated across line breaks ("medi-\ncation" -> "medication").
    text = re.sub(r"(\w)-\n(\w)", r"\1\2", text)
    print(f"[Gemini] OCR extracted {len(text)} chars using {model_name}")
    return text


def process_describe_mode(pil_img: Image.Image, np_img: np.ndarray, lux: int, language: str = "en-US") -> Dict[str, Any]:
    """
    Describe Surroundings — Gemini Vision AI only. No YOLO fallback:
    scene understanding must be realtime AI, never heuristic mock data.
    Returns {"gemini_error": ...} when Gemini is unavailable so the caller
    can surface an honest error to the user.
    """
    # Attempt Gemini multimodal description
    gemini_result = _describe_with_gemini(pil_img, lux, language)
    if gemini_result:
        return gemini_result

    return {
        "gemini_error": "Scene understanding is unavailable right now. "
        "The Gemini AI service could not be reached. Check the backend console "
        "for the [Gemini] error details and try again."
    }

# Vision API Endpoint — unified handler for OCR, describe, objects, scene, barcode
@app.post("/api/v1/vision", response_model=VisionResponse)
@app.post("/vision", response_model=VisionResponse)
async def analyze_vision(req: VisionRequest):
    import asyncio
    start_time = time.time()

    # 1. Decode & validate image (fast — stays on event loop)
    pil_img, np_img, byte_size = decode_and_validate_image(req.image)

    # 2. Extract ambient metrics (fast)
    lux, sharpness = calculate_image_metrics(np_img)

    # 3. Process according to mode — all blocking ops run in thread pool
    mode = req.mode.lower()
    lang = req.language or "en-US"
    if mode in ["ocr", "barcode"]:
        # run_windows_ocr calls subprocess.run (blocking) — offload to thread
        res_dict = await asyncio.to_thread(process_ocr_mode, pil_img, np_img, lux)
    elif mode == "objects":
        res_dict = await asyncio.to_thread(process_objects_mode, np_img, lux, lang)
    elif mode == "describe":
        # Gemini multimodal only — no YOLO fallback
        res_dict = await asyncio.to_thread(process_describe_mode, pil_img, np_img, lux, lang)
        if "gemini_error" in res_dict:
            return VisionResponse(
                success=False,
                mode="describe",
                result_text=res_dict["gemini_error"],
                confidence=0.0,
                processing_ms=int((time.time() - start_time) * 1000),
                title="Scene Understanding Unavailable",
                category="Gemini Vision AI",
                warning_text="Gemini AI could not describe this scene. Check backend logs and try again.",
                distance="Not Available",
                lux=lux,
            )
    else:  # "scene"
        res_dict = await asyncio.to_thread(process_scene_mode, np_img, lux, lang)

    processing_ms = int((time.time() - start_time) * 1000)

    return VisionResponse(
        success=True,
        mode=mode,
        result_text=res_dict.get("result_text", ""),
        confidence=res_dict.get("confidence", 0.0),
        processing_ms=processing_ms,
        title=res_dict.get("title", "Analysis Complete"),
        category=res_dict.get("category", "Vision Assist"),
        warning_text=res_dict.get("warning_text"),
        distance=res_dict.get("distance", "Approx. 30 cm"),
        lux=lux,
        entities=res_dict.get("entities"),
        objects_detected=res_dict.get("objects_detected"),
        hazards=res_dict.get("hazards"),
        limitations=res_dict.get("limitations")
    )


# Dedicated describe endpoint (POST /api/v1/vision/describe)
# Accepts multipart/form-data image upload as well as base64 JSON.
from fastapi import UploadFile, File, Form

class DescribeRequest(BaseModel):
    image: str = Field(..., description="Base64 encoded image or data URI")
    language: Optional[str] = Field("en-US", description="Language code")

@app.post("/api/v1/vision/describe", response_model=VisionResponse)
@app.post("/vision/describe", response_model=VisionResponse)
async def describe_surroundings_json(req: DescribeRequest):
    """
    POST /api/v1/vision/describe
    Accepts base64 JSON image → returns AI-generated accessibility scene description.
    Uses Gemini 1.5 Flash if GEMINI_API_KEY is set, YOLO spatial fallback otherwise.
    """
    import asyncio
    start_time = time.time()
    pil_img, np_img, _ = decode_and_validate_image(req.image)
    lux, _ = calculate_image_metrics(np_img)
    res_dict = await asyncio.to_thread(process_describe_mode, pil_img, np_img, lux, req.language or "en-US")
    processing_ms = int((time.time() - start_time) * 1000)
    if "gemini_error" in res_dict:
        return VisionResponse(
            success=False, mode="describe",
            result_text=res_dict["gemini_error"],
            confidence=0.0,
            processing_ms=processing_ms,
            title="Scene Understanding Unavailable",
            category="Gemini Vision AI",
            warning_text="Gemini AI could not describe this scene. Check backend logs and try again.",
            distance="Not Available",
            lux=lux,
        )
    return VisionResponse(
        success=True, mode="describe",
        result_text=res_dict.get("result_text", ""),
        confidence=res_dict.get("confidence", 0.0),
        processing_ms=processing_ms,
        title=res_dict.get("title", "Scene Description"),
        category=res_dict.get("category", "Vision AI"),
        distance=res_dict.get("distance", "Environmental overview"),
        lux=lux,
        limitations=res_dict.get("limitations"),
        objects_detected=res_dict.get("objects_detected"),
        hazards=res_dict.get("hazards"),
    )


class WalkRequest(BaseModel):
    image: str = Field(..., description="Base64 camera frame from the walking user's phone")
    language: Optional[str] = Field("en-US", description="Language code (en-US, hi-IN, pa-IN)")


@app.post("/api/v1/vision/walk")
@app.post("/vision/walk")
def vision_walk_guidance(req: WalkRequest):
    """
    Walking mode: one short spoken instruction per frame (clear / caution / stop).
    Plain `def` so it runs in a worker thread; YOLO + Gemini run in parallel.
    """
    from backend.app.walking import walk_guidance

    pil_img, np_img, _ = decode_and_validate_image(req.image)
    if max(pil_img.size) > 640:
        pil_img = pil_img.copy()
        pil_img.thumbnail((640, 640))
        np_img = np.array(pil_img)
    return walk_guidance(pil_img, np_img, get_yolo(), _gemini_generate, _encode_jpeg, language=req.language or "en-US")


@app.post("/api/v1/vision/describe/upload", response_model=VisionResponse)
@app.post("/vision/describe/upload", response_model=VisionResponse)
async def describe_surroundings_upload(file: UploadFile = File(...), language: str = Form("en-US")):
    """
    POST /api/v1/vision/describe/upload
    Accepts multipart/form-data image upload → returns accessibility scene description.
    """
    import asyncio
    start_time = time.time()
    try:
        raw_bytes = await file.read()
        if len(raw_bytes) > MAX_IMAGE_BYTES:
            raise HTTPException(status_code=413, detail="Image exceeds 10MB limit")
        pil_img = Image.open(io.BytesIO(raw_bytes)).convert("RGB")
        np_img = np.array(pil_img)
    except HTTPException:
        raise
    except Exception as e:
        raise HTTPException(status_code=400, detail=f"Invalid image file: {e}")

    lux, _ = calculate_image_metrics(np_img)
    res_dict = await asyncio.to_thread(process_describe_mode, pil_img, np_img, lux, language or "en-US")
    processing_ms = int((time.time() - start_time) * 1000)
    if "gemini_error" in res_dict:
        return VisionResponse(
            success=False, mode="describe",
            result_text=res_dict["gemini_error"],
            confidence=0.0,
            processing_ms=processing_ms,
            title="Scene Understanding Unavailable",
            category="Gemini Vision AI",
            warning_text="Gemini AI could not describe this scene. Check backend logs and try again.",
            distance="Not Available",
            lux=lux,
        )
    return VisionResponse(
        success=True, mode="describe",
        result_text=res_dict.get("result_text", ""),
        confidence=res_dict.get("confidence", 0.0),
        processing_ms=processing_ms,
        title=res_dict.get("title", "Scene Description"),
        category=res_dict.get("category", "Vision AI"),
        distance=res_dict.get("distance", "Environmental overview"),
        lux=lux,
        limitations=res_dict.get("limitations"),
        objects_detected=res_dict.get("objects_detected"),
        hazards=res_dict.get("hazards"),
    )

# Helper: Convert audio payload to 16kHz mono WAV using bundled FFmpeg
def convert_audio_payload_to_wav(b64_str: str, input_format: str = "m4a") -> tuple[str, np.ndarray, int]:
    if "," in b64_str:
        b64_str = b64_str.split(",", 1)[1]
    
    b64_str = b64_str.strip()
    try:
        raw_bytes = base64.b64decode(b64_str)
    except Exception as e:
        raise HTTPException(status_code=400, detail=f"Invalid base64 audio payload: {e}")

    if len(raw_bytes) < 32:
        # Generate 0.5s silent 16kHz mono WAV for empty/ambient chunks
        silent_samples = np.zeros(8000, dtype=np.int16)
        temp_dir = tempfile.gettempdir()
        out_file = os.path.join(temp_dir, f"accessone_audio_silent_{uuid.uuid4().hex[:8]}.wav")
        wavfile.write(out_file, 16000, silent_samples)
        return out_file, silent_samples, 16000

    temp_dir = tempfile.gettempdir()
    unique_id = uuid.uuid4().hex[:10]
    cleaned_fmt = (input_format or "m4a").lower().replace(".", "").strip()
    if not cleaned_fmt:
        cleaned_fmt = "m4a"

    in_file = os.path.join(temp_dir, f"accessone_audio_in_{unique_id}.{cleaned_fmt}")
    out_file = os.path.join(temp_dir, f"accessone_audio_out_{unique_id}.wav")

    with open(in_file, "wb") as f:
        f.write(raw_bytes)

    try:
        # If already standard WAV, try reading directly in-memory first
        if cleaned_fmt == "wav":
            try:
                sample_rate, samples = wavfile.read(io.BytesIO(raw_bytes))
                if len(samples.shape) > 1:
                    samples = samples.mean(axis=1).astype(np.int16)
                with open(out_file, "wb") as f_out:
                    f_out.write(raw_bytes)
                return out_file, samples, int(sample_rate)
            except Exception:
                pass

        ffmpeg_exe = imageio_ffmpeg.get_ffmpeg_exe()
        res = subprocess.run(
            [ffmpeg_exe, "-nostdin", "-y", "-i", in_file, "-ac", "1", "-ar", "16000", "-c:a", "pcm_s16le", out_file],
            stdin=subprocess.DEVNULL,
            stdout=subprocess.DEVNULL,
            stderr=subprocess.DEVNULL,
            timeout=10
        )
        if res.returncode != 0 or not os.path.exists(out_file):
            raise ValueError(f"FFmpeg conversion failed with return code {res.returncode}")

        with open(out_file, "rb") as f_read:
            converted_bytes = f_read.read()
        sample_rate, samples = wavfile.read(io.BytesIO(converted_bytes))
        if len(samples.shape) > 1:
            samples = samples.mean(axis=1).astype(np.int16)
        return out_file, samples, int(sample_rate)
    except Exception as e:
        if os.path.exists(out_file):
            try:
                os.remove(out_file)
            except Exception:
                pass
        raise HTTPException(status_code=422, detail=f"Could not decode audio stream ({e})")
    finally:
        if os.path.exists(in_file):
            try:
                os.remove(in_file)
            except Exception:
                pass

# Helper: Acoustic telemetry and genuine sound event detection
def analyze_acoustic_events(samples: np.ndarray, sample_rate: int = 16000) -> tuple[int, List[Dict[str, Any]], bool, float]:
    if len(samples) < 320:
        return 34, [], False, 0.0

    # Normalize samples to -1.0 to 1.0 and remove DC offset
    samples_float = samples.astype(np.float32) / 32768.0
    samples_float = samples_float - float(np.mean(samples_float))

    rms = float(np.sqrt(np.mean(samples_float**2)))
    peak_amp = float(np.max(np.abs(samples_float)))
    # Ambient dB estimation with realistic mobile mic SPL reference
    decibels = max(28, min(108, int(20 * np.log10(rms + 1e-6) + 96)))

    # Short-frame temporal envelope (~25 ms frames) for onset / steadiness analysis
    frame_len = max(160, int(sample_rate * 0.025))
    num_frames = max(1, len(samples_float) // frame_len)
    trimmed = samples_float[: num_frames * frame_len].reshape(num_frames, frame_len)
    frame_rms = np.sqrt(np.mean(trimmed**2, axis=1))
    median_frame_rms = float(np.median(frame_rms)) + 1e-6
    mean_frame_rms = float(np.mean(frame_rms)) + 1e-6
    frame_cv = float(np.std(frame_rms)) / mean_frame_rms

    # Count distinct transient spikes (> 2.2x median frame RMS, spaced >= 150 ms apart)
    spike_indices: List[int] = []
    for idx, val in enumerate(frame_rms):
        if float(val) > max(0.015, median_frame_rms * 2.2):
            if not spike_indices or (idx - spike_indices[-1]) >= 6:
                spike_indices.append(idx)
    spike_count = len(spike_indices)
    zcr = float(np.mean(np.abs(np.diff(np.signbit(samples_float)))))

    # Compute FFT power spectrum (Hann window reduces spectral leakage)
    window = np.hanning(len(samples_float)).astype(np.float32)
    fft_vals = np.abs(np.fft.rfft(samples_float * window))
    freqs = np.fft.rfftfreq(len(samples_float), 1.0 / sample_rate)

    peak_idx = int(np.argmax(fft_vals))
    peak_freq = float(freqs[peak_idx])
    peak_mag = float(fft_vals[peak_idx])
    mean_mag = float(np.mean(fft_vals)) + 1e-6
    prominence = peak_mag / mean_mag

    # Transient crest factor (peak amplitude vs RMS)
    crest_factor = peak_amp / (rms + 1e-6)

    # Frequency band energy ratios
    total_energy = float(np.sum(fft_vals**2)) + 1e-6
    sub_bass_ratio = float(np.sum(fft_vals[(freqs >= 40) & (freqs <= 220)]**2)) / total_energy
    low_mid_ratio = float(np.sum(fft_vals[(freqs > 220) & (freqs <= 600)]**2)) / total_energy
    speech_band_ratio = float(np.sum(fft_vals[(freqs >= 250) & (freqs <= 3800)]**2)) / total_energy
    treble_ratio = float(np.sum(fft_vals[(freqs > 3500) & (freqs <= 7500)]**2)) / total_energy

    is_speech_candidate = bool(
        (speech_band_ratio > 0.35)
        and (decibels >= 32 or peak_amp >= 0.015)
        and (prominence < 25)
    )

    events: List[Dict[str, Any]] = []
    now_time = time.strftime("%I:%M %p")

    # 1. Fire / Smoke Alarm: 2700 - 3600 Hz narrowband harmonic peak
    if 2700 <= peak_freq <= 3600 and prominence > 10.0 and decibels >= 54:
        events.append({
            "id": f"s-{uuid.uuid4().hex[:6]}",
            "title": f"Fire / Smoke Alarm ({int(peak_freq)}Hz Tone)",
            "category": "alarm",
            "direction": "Overhead Sensor (0°)",
            "angleDeg": 0,
            "db": decibels,
            "confidence": min(0.99, round(float(prominence / 25.0), 2)),
            "time": now_time,
        })
    # 2. Emergency Siren: 650 - 1650 Hz strong tonal peak
    elif 650 <= peak_freq <= 1650 and prominence > 7.5 and decibels >= 60 and frame_cv < 0.65:
        events.append({
            "id": f"s-{uuid.uuid4().hex[:6]}",
            "title": f"Emergency Siren Alert ({int(peak_freq)}Hz)",
            "category": "siren",
            "direction": "External / Perimeter (45°)",
            "angleDeg": 45,
            "db": decibels,
            "confidence": min(0.96, round(float(prominence / 18.0), 2)),
            "time": now_time,
        })
    # 3. Music is Playing: steady sustained full-spectrum harmony (avoid voice bursts)
    elif sub_bass_ratio >= 0.14 and speech_band_ratio >= 0.25 and treble_ratio >= 0.06 and frame_cv < 0.40 and decibels >= 52:
        events.append({
            "id": f"s-{uuid.uuid4().hex[:6]}",
            "title": "Music is Playing",
            "category": "music",
            "direction": "Room Ambient (135°)",
            "angleDeg": 135,
            "db": decibels,
            "confidence": min(0.90, round(float(0.65 + treble_ratio), 2)),
            "time": now_time,
        })
    # 4. Car Sound: continuous engine/road rumble OR narrowband vehicle horn
    elif (
        (sub_bass_ratio > 0.55 and frame_cv < 0.40 and treble_ratio < 0.06 and decibels >= 52)
        or (380 <= peak_freq <= 620 and prominence > 8.0 and frame_cv < 0.50 and treble_ratio < 0.04 and decibels >= 56)
    ):
        horn_note = "Horn" if peak_freq >= 380 else "Engine / Traffic"
        events.append({
            "id": f"s-{uuid.uuid4().hex[:6]}",
            "title": f"Car Sound ({horn_note})",
            "category": "car",
            "direction": "Roadside (65°)",
            "angleDeg": 65,
            "db": decibels,
            "confidence": min(0.92, round(max(sub_bass_ratio, prominence / 16.0), 2)),
            "time": now_time,
        })
    # 5. Door Knock: 1-4 sharp isolated low-frequency percussive knocks (not vocal plosives)
    elif 70 <= peak_freq <= 320 and crest_factor >= 5.8 and 1 <= spike_count <= 4 and speech_band_ratio < 0.45 and decibels >= 52:
        events.append({
            "id": f"s-{uuid.uuid4().hex[:6]}",
            "title": "Door Knock / Entry Alert",
            "category": "door",
            "direction": "Corridor Entrance (280°)",
            "angleDeg": 280,
            "db": decibels,
            "confidence": min(0.93, round(float(crest_factor / 7.5), 2)),
            "time": now_time,
        })
    # 6. Someone is Walking (Footsteps): rhythmic low-mid percussive pulses
    elif (sub_bass_ratio + low_mid_ratio) > 0.55 and 2 <= spike_count <= 10 and crest_factor >= 2.8 and zcr < 0.10 and decibels >= 46:
        events.append({
            "id": f"s-{uuid.uuid4().hex[:6]}",
            "title": "Someone is Walking",
            "category": "footsteps",
            "direction": "Hallway (210°)",
            "angleDeg": 210,
            "db": decibels,
            "confidence": min(0.90, round(float(0.60 + spike_count * 0.04), 2)),
            "time": now_time,
        })
    # 7. Animal Sound (bark / meow / bird chirp): bursty harmonic calls
    elif 500 <= peak_freq <= 4500 and prominence > 6.5 and frame_cv >= 0.55 and spike_count >= 1 and decibels >= 50:
        events.append({
            "id": f"s-{uuid.uuid4().hex[:6]}",
            "title": "Animal Sound",
            "category": "animal",
            "direction": "Exterior (315°)",
            "angleDeg": 315,
            "db": decibels,
            "confidence": min(0.89, round(float(prominence / 14.0), 2)),
            "time": now_time,
        })

    return decibels, events, is_speech_candidate, peak_amp


# Helper: Prepare normalized WAV for accurate speech recognition
def _prepare_speech_wav(wav_path: str, samples: np.ndarray, sample_rate: int) -> Optional[str]:
    """Boost quiet speech gain cleanly without clipping so distant voices transcribe accurately."""
    if len(samples) < int(sample_rate * 0.15):
        return None
    floats = samples.astype(np.float32) / 32768.0
    floats = floats - float(np.mean(floats))
    peak = float(np.max(np.abs(floats)))
    if peak < 0.004:
        return None
    # Normalize quiet clips toward 0.65 peak (max 10x gain to avoid magnifying pure noise)
    if peak < 0.45:
        gain = min(10.0, 0.65 / peak)
        floats = np.clip(floats * gain, -0.98, 0.98)
    # Pad 150ms silence at start & end (helps recognizer anchor word boundaries)
    pad = np.zeros(int(sample_rate * 0.15), dtype=np.float32)
    padded = np.concatenate([pad, floats, pad])
    pcm = (padded * 32767.0).astype(np.int16)
    norm_path = wav_path.replace(".wav", "_norm.wav")
    wavfile.write(norm_path, sample_rate, pcm)
    return norm_path


# Helper: Genuine Speech-to-Text Recognition
def transcribe_speech_file(wav_path: str, language: str = "en-US") -> tuple[str, Optional[float], bool]:
    recognizer = sr.Recognizer()
    recognizer.energy_threshold = 150
    recognizer.dynamic_energy_threshold = False

    try:
        with sr.AudioFile(wav_path) as source:
            audio_data = recognizer.record(source)
    except Exception as e:
        print(f"[ASR] Error opening audio file: {e}")
        return "", None, False

    try:
        prev_timeout = socket.getdefaulttimeout()
        socket.setdefaulttimeout(6.0)
        try:
            result = recognizer.recognize_google(audio_data, language=language, show_all=False, with_confidence=True)
        finally:
            socket.setdefaulttimeout(prev_timeout)

        if isinstance(result, tuple) and len(result) >= 2:
            transcript, confidence = result[0], float(result[1])
            return str(transcript).strip(), round(confidence * 100, 1), True
        elif isinstance(result, str) and result.strip():
            return result.strip(), 92.5, True
        elif isinstance(result, list) and len(result) > 0:
            first = result[0]
            if isinstance(first, dict):
                return first.get("transcript", "").strip(), round(float(first.get("confidence", 0.9)) * 100, 1), True
            return str(first).strip(), 90.0, True
    except sr.UnknownValueError:
        return "", None, False
    except sr.RequestError as e:
        print(f"[ASR] Google ASR unavailable ({e}); attempting Gemini audio fallback")
        # Fallback to Gemini multimodal audio transcription when key is present
        try:
            with open(wav_path, "rb") as f:
                audio_b64 = base64.b64encode(f.read()).decode("ascii")
            prompt = (
                f"Transcribe the exact spoken words in this audio clip (language: {language}). "
                "Output ONLY the spoken transcript text with proper punctuation. "
                "If there is only background noise or no intelligible speech, output nothing."
            )
            gem_res = _gemini_generate(
                [{"text": prompt}, {"inline_data": {"mime_type": "audio/wav", "data": audio_b64}}],
                max_tokens=200,
                timeout=8.0,
                temperature=0.0,
            )
            if gem_res and gem_res[0].strip():
                return gem_res[0].strip(), 88.0, True
        except Exception as gem_err:
            print(f"[ASR] Gemini audio fallback failed: {gem_err}")
        raise HTTPException(
            status_code=503,
            detail=f"Speech recognition service network error: {e}"
        )
    except Exception as e:
        print(f"[ASR] General recognition error: {e}")
        return "", None, False

    return "", None, False

# Hearing Transcribe API Endpoint — plain `def` runs in FastAPI worker thread pool
@app.post("/api/v1/hearing/transcribe", response_model=HearingTranscribeResponse)
@app.post("/hearing/transcribe", response_model=HearingTranscribeResponse)
def transcribe_hearing_audio(req: HearingTranscribeRequest):
    start_time = time.time()
    wav_path = None
    norm_wav_path = None

    # Handle ambient silence or empty chunks gracefully
    if not req.audio or len(req.audio.strip()) < 32:
        now_str = time.strftime("%I:%M %p")
        return HearingTranscribeResponse(
            success=True,
            transcript="",
            is_final=req.is_final if req.is_final is not None else True,
            confidence=None,
            timestamp=now_str,
            status="ambient_silence",
            decibels=32,
            is_speech=False,
            sound_events=[],
            processing_ms=0,
            session_id=req.session_id,
            language=req.language or "en-US"
        )

    try:
        # 1. Convert base64 audio payload to standard 16kHz mono WAV
        wav_path, samples, sample_rate = convert_audio_payload_to_wav(req.audio, req.format or "m4a")

        # 2. Extract acoustic telemetry & detect real environmental sound events
        decibels, raw_events, is_speech_candidate, peak_amp = analyze_acoustic_events(samples, sample_rate)
        sound_events = [SoundEventItem(**ev) for ev in raw_events]

        # 3. Transcribe speech whenever meaningful vocal energy is present
        target_lang = req.language or "en-US"
        transcript = ""
        confidence = None
        recognized = False

        if is_speech_candidate or peak_amp >= 0.012 or decibels >= 33:
            norm_wav_path = _prepare_speech_wav(wav_path, samples, sample_rate)
            asr_input = norm_wav_path or wav_path
            try:
                transcript, confidence, recognized = transcribe_speech_file(asr_input, target_lang)
            except HTTPException:
                raise
            except Exception as e:
                print(f"[Hearing API] ASR invocation failed: {e}")

        # If real speech was transcribed, drop non-emergency false triggers (music/footsteps/animal/door)
        if transcript:
            sound_events = [ev for ev in sound_events if ev.category in ("alarm", "siren")]

        # Add "Someone is Speaking" sound event when voice is transcribed or detected clearly
        if (transcript or (is_speech_candidate and decibels >= 44)) and not sound_events:
            sound_events.append(SoundEventItem(
                id=f"sp-{uuid.uuid4().hex[:6]}",
                title="Someone is Speaking",
                category="speech",
                direction="Front Field (0°)",
                angleDeg=0,
                db=decibels,
                confidence=round((confidence or 88.0) / 100.0, 2),
                time=time.strftime("%I:%M %p"),
            ))

        processing_ms = int((time.time() - start_time) * 1000)
        now_str = time.strftime("%I:%M %p")

        status = "completed"
        if not transcript:
            if sound_events:
                status = "sound_event_detected"
            elif is_speech_candidate:
                status = "speech_detected_unclear"
            else:
                status = "ambient_silence"

        return HearingTranscribeResponse(
            success=True,
            transcript=transcript,
            is_final=req.is_final if req.is_final is not None else True,
            confidence=confidence,
            timestamp=now_str,
            status=status,
            decibels=decibels,
            is_speech=recognized or is_speech_candidate,
            sound_events=sound_events,
            processing_ms=processing_ms,
            session_id=req.session_id,
            language=target_lang
        )
    finally:
        for p in (norm_wav_path, wav_path):
            if p and os.path.exists(p):
                try:
                    os.remove(p)
                except Exception:
                    pass

@app.on_event("startup")
def _warm_signkit_recognizer():
    # Load MediaPipe + reference poses in the background so the first frame is fast.
    import threading
    threading.Thread(target=signkit_recognizer.status, daemon=True).start()
    # Load YOLO now so Walking mode's first frame is instant.
    threading.Thread(target=get_yolo, daemon=True).start()


# Sign Kit Bridge Endpoints (yap-render port)
@app.post("/api/v1/bridge/translate-isl")
@app.post("/bridge/translate-isl")
def bridge_translate_isl(req: TranslateIslRequest):
    text = (req.text or "").strip()
    if not text:
        raise HTTPException(status_code=400, detail="Missing text.")
    if len(text) > signkit_translator.MAX_ONLINE_TEXT_LENGTH:
        raise HTTPException(status_code=413, detail="Online translation accepts up to 600 characters.")
    try:
        tokens, model = signkit_translator.translate_with_gemini(
            text, _get_gemini_candidates, _gemini_rest_request, _GEMINI_API_BASE
        )
    except RuntimeError as e:
        raise HTTPException(status_code=503, detail=str(e))
    return {"success": True, "tokens": tokens, "mode": "online", "model": model}


class VoiceToSignRequest(BaseModel):
    audio: str = Field(..., description="Base64 audio clip of one spoken phrase")
    format: Optional[str] = Field("m4a", description="Audio container/codec extension")
    language: Optional[str] = Field("en-US", description="Speech language (BCP-47)")
    ai_gloss: Optional[bool] = Field(True, description="Use Gemini for ISL grammar (falls back to app's offline engine)")


@app.post("/api/v1/bridge/voice-to-sign")
@app.post("/bridge/voice-to-sign")
def bridge_voice_to_sign(req: VoiceToSignRequest):
    """
    One round trip per spoken phrase: speech -> text -> ISL gloss tokens.
    Plain `def` so FastAPI runs it in a worker thread (ffmpeg + ASR + Gemini are
    blocking) and concurrent phrases are processed in parallel.
    """
    t0 = time.time()
    wav_path = None
    try:
        wav_path, samples, sample_rate = convert_audio_payload_to_wav(req.audio, req.format or "m4a")
        floats = samples.astype(np.float32) / 32768.0 if len(samples) else np.zeros(1, np.float32)
        rms = float(np.sqrt(np.mean(floats ** 2))) if len(floats) else 0.0
        t_convert = time.time()
        if rms < 0.004 or len(samples) < sample_rate * 0.25:
            return {"success": True, "status": "no_speech", "transcript": "", "tokens": None,
                    "gloss_mode": None, "timings_ms": {"convert": int((t_convert - t0) * 1000)}}

        transcript, confidence, _ = transcribe_speech_file(wav_path, req.language or "en-US")
        t_asr = time.time()
        transcript = (transcript or "").strip()
        if not transcript:
            return {"success": True, "status": "no_speech", "transcript": "", "tokens": None, "gloss_mode": None,
                    "timings_ms": {"convert": int((t_convert - t0) * 1000), "asr": int((t_asr - t_convert) * 1000)}}

        tokens, gloss_mode = None, None
        if req.ai_gloss:
            try:
                tokens, _model = signkit_translator.translate_with_gemini(
                    transcript, _get_gemini_candidates, _gemini_rest_request, _GEMINI_API_BASE,
                    timeout=3.5, max_models=1,
                )
                gloss_mode = "online"
            except RuntimeError as e:
                print(f"[VoiceToSign] AI gloss skipped: {e}")
        t_gloss = time.time()
        return {
            "success": True,
            "status": "recognized",
            "transcript": transcript,
            "confidence": confidence,
            "tokens": tokens,
            "gloss_mode": gloss_mode,
            "timings_ms": {
                "convert": int((t_convert - t0) * 1000),
                "asr": int((t_asr - t_convert) * 1000),
                "gloss": int((t_gloss - t_asr) * 1000),
                "total": int((t_gloss - t0) * 1000),
            },
        }
    finally:
        if wav_path and os.path.exists(wav_path):
            try:
                os.remove(wav_path)
            except Exception:
                pass


@app.post("/api/v1/bridge/sign-to-text")
@app.post("/bridge/sign-to-text")
def bridge_sign_to_text(req: SignToTextRequest):
    from PIL import ImageOps

    b64 = req.image.split(",", 1)[1] if "," in req.image else req.image
    try:
        pil_img = Image.open(io.BytesIO(base64.b64decode(b64)))
        # Camera photos often carry EXIF rotation; hand shapes are orientation-sensitive.
        pil_img = ImageOps.exif_transpose(pil_img).convert("RGB")
    except Exception as e:
        raise HTTPException(status_code=400, detail=f"Invalid image payload: {e}")
    if max(pil_img.size) > 640:
        pil_img.thumbnail((640, 640))
    start = time.time()
    result = signkit_recognizer.recognize(np.array(pil_img), req.mode or "auto")
    result["processing_ms"] = int((time.time() - start) * 1000)
    return result


_SIGNKIT_MODEL = Path(__file__).resolve().parent.parent / "assets" / "signkit" / "ybot.glb"


@app.get("/signkit/ybot.glb")
def signkit_avatar_model():
    """Fallback source for the Sign Kit avatar model if the app's bundled copy can't be read."""
    from fastapi.responses import FileResponse

    if not _SIGNKIT_MODEL.exists():
        raise HTTPException(status_code=404, detail="Avatar model not found.")
    return FileResponse(_SIGNKIT_MODEL, media_type="model/gltf-binary")


@app.get("/api/v1/bridge/sign-capabilities")
@app.get("/bridge/sign-capabilities")
def bridge_sign_capabilities():
    return {
        "success": True,
        "engine": "Sign Kit (yap-render port): Y-Bot avatar, ISL gloss, MediaPipe + KNN recognition",
        "vocabulary": signkit_translator.SUPPORTED_TOKENS,
        "fingerspelling_supported": True,
        "recognizer": signkit_recognizer.status(),
    }

class SosContactIn(BaseModel):
    name: str
    phone: str
    is_primary: bool = False

class SosDispatchRequest(BaseModel):
    userName: str = "User"
    note: str = ""
    latitude: float = 0.0
    longitude: float = 0.0
    guardianEmail: Optional[str] = None
    contacts: List[SosContactIn] = []
    placeVoiceCall: bool = False

def _send_sos_sync(req: SosDispatchRequest) -> Dict[str, Any]:
    import base64
    import html
    import smtplib
    import ssl
    import urllib.parse
    from email.message import EmailMessage

    has_gps = (req.latitude != 0.0 or req.longitude != 0.0)
    maps_url = f"https://maps.google.com/?q={req.latitude},{req.longitude}" if has_gps else "Not shared"
    note_line = req.note.strip() if req.note.strip() else "None"
    body_text = (
        f"EMERGENCY SOS ALERT\n"
        f"Person: {req.userName}\n"
        f"Note: {note_line}\n"
        f"Location: {maps_url}\n"
    )

    email_sent = False
    sms_sent_count = 0
    call_placed = False
    errors: List[str] = []

    smtp_user = os.environ.get("SMTP_USER", "").strip()
    smtp_pass = os.environ.get("SMTP_APP_PASSWORD", "").strip()
    smtp_host = os.environ.get("SMTP_HOST", "smtp.gmail.com").strip()
    smtp_port = int(os.environ.get("SMTP_PORT", "465"))
    recipients = [e.strip() for e in [req.guardianEmail or "", os.environ.get("SOS_FALLBACK_EMAIL", "")] if e and "@" in e]
    recipients = list(dict.fromkeys(recipients))

    sos_webhook_url = os.environ.get("SOS_WEBHOOK_URL", "").strip()
    if sos_webhook_url and recipients:
        try:
            payload = json.dumps({
                "to": ", ".join(recipients),
                "subject": f"URGENT: Emergency SOS from {req.userName}",
                "body": body_text,
            }).encode("utf-8")
            wh_req = urllib.request.Request(
                sos_webhook_url,
                data=payload,
                headers={"Content-Type": "application/json"},
                method="POST",
            )
            with urllib.request.urlopen(wh_req, timeout=15) as resp:
                resp.read()
            email_sent = True
            print(f"[SOS] Email alert sent via webhook to {recipients}")
        except Exception as e:
            errors.append(f"Webhook email failed: {e}")
            print(f"[SOS] Webhook email error: {e}")

    if not email_sent and smtp_user and smtp_pass and recipients:
        try:
            msg = EmailMessage()
            msg["Subject"] = f"URGENT: Emergency SOS from {req.userName}"
            msg["From"] = smtp_user
            msg["To"] = ", ".join(recipients)
            msg.set_content(body_text)
            with smtplib.SMTP_SSL(smtp_host, smtp_port, context=ssl.create_default_context(), timeout=15) as srv:
                srv.login(smtp_user, smtp_pass)
                srv.send_message(msg)
            email_sent = True
            print(f"[SOS] Email alert sent to {recipients}")
        except Exception as e:
            errors.append(f"Email failed: {e}")
            print(f"[SOS] Email error: {e}")

    tw_sid = os.environ.get("TWILIO_ACCOUNT_SID", "").strip()
    tw_tok = os.environ.get("TWILIO_AUTH_TOKEN", "").strip()
    tw_from = os.environ.get("TWILIO_FROM_NUMBER", "").strip()
    if tw_sid and tw_tok and tw_from and req.contacts:
        auth = base64.b64encode(f"{tw_sid}:{tw_tok}".encode()).decode()
        headers = {"Authorization": f"Basic {auth}", "Content-Type": "application/x-www-form-urlencoded"}
        for c in req.contacts:
            phone = c.phone.strip()
            if not phone:
                continue
            try:
                data = urllib.parse.urlencode({"To": phone, "From": tw_from, "Body": body_text}).encode()
                r = urllib.request.Request(f"https://api.twilio.com/2010-04-01/Accounts/{tw_sid}/Messages.json", data=data, headers=headers)
                with urllib.request.urlopen(r, timeout=12):
                    sms_sent_count += 1
            except Exception as e:
                errors.append(f"SMS {phone}: {e}")

        if req.placeVoiceCall and os.environ.get("TWILIO_VOICE_ENABLED", "1") == "1":
            primary = next((c for c in req.contacts if c.is_primary), req.contacts[0])
            if primary.phone.strip():
                try:
                    spoken = html.escape(f"Emergency SOS alert from {req.userName}. Note: {note_line}. Check your SMS or email for GPS location.")
                    twiml = f"<Response><Say>{spoken}</Say></Response>"
                    data = urllib.parse.urlencode({"To": primary.phone.strip(), "From": tw_from, "Twiml": twiml}).encode()
                    r = urllib.request.Request(f"https://api.twilio.com/2010-04-01/Accounts/{tw_sid}/Calls.json", data=data, headers=headers)
                    with urllib.request.urlopen(r, timeout=12):
                        call_placed = True
                except Exception as e:
                    errors.append(f"Voice call: {e}")

    return {
        "success": True,
        "emailSent": email_sent,
        "smsSentCount": sms_sent_count,
        "callPlaced": call_placed,
        "errors": errors,
    }

@app.post("/api/v1/safety/sos")
async def dispatch_safety_sos(req: SosDispatchRequest):
    return await asyncio.to_thread(_send_sos_sync, req)

@app.get("/")
async def root_health():
    return {
        "service": "AccessOne AI Backend",
        "status": "healthy",
        "version": "4.2.0",
        "health": "/health",
        "docs": "/docs",
    }

@app.get("/auth/verified")
async def auth_verified():
    from fastapi.responses import HTMLResponse
    return HTMLResponse(
        """<!DOCTYPE html><html><head><meta name="viewport" content="width=device-width,initial-scale=1">
        <title>Email Verified</title>
        <style>body{font-family:system-ui,sans-serif;background:#F2F2F5;display:flex;align-items:center;justify-content:center;min-height:100vh;margin:0;padding:20px}
        .card{background:#fff;border-radius:20px;padding:28px;max-width:400px;text-align:center;box-shadow:0 8px 24px rgba(0,0,0,0.08)}
        h1{color:#22A45D;margin:0 0 10px;font-size:22px}p{color:#55555F;line-height:1.5;margin:0}</style></head>
        <body><div class="card"><h1>Email Verified!</h1>
        <p>Your account is confirmed. You can now close this page and sign in to the app.</p></div></body></html>"""
    )

@app.api_route("/health", methods=["GET", "HEAD"])
async def health_check():
    return {
        "status": "healthy",
        "version": "4.2.0",
        "neuralEngine": "Local Neural YOLOv8 + Windows Native OCR",
        "speechRecognition": "Google Cloud Multilingual ASR Engine + Spectral Sound Event Classifier",
        "signLanguageEngine": "Sign Kit: ISL gloss + Y-Bot avatar + MediaPipe KNN recognizer",
        "supportedLanguages": ["en-US", "hi-IN", "pa-IN", "es-ES", "ta-IN", "fr-FR", "de-DE"],
        "timestamp": time.time()
    }
