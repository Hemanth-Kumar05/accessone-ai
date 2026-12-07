"""
Sign-to-text recognizer for ISL letters (A-Z) and numbers (0-9).

Python port of yap-render's static sign pipeline
(https://github.com/mitarthpathak/yap-render):
  * lib/sign/features.ts       -> wrist-maxdist-v1 hand features + two-hand relation
  * lib/sign/knn-classifier.ts -> distance-weighted 5-NN with confidence gate
using the same MediaPipe `hand_landmarker.task` (SHA-256 fbc2a300...) the bundled
reference poses were extracted with.

Reference data: models/isl-samples.json, 3,664 real ISL hand poses derived from
"Indian Sign Language (ISL)" by Prathum Arikeri (Kaggle), CC BY-SA 4.0, and digit-0
poses from Hambir et al. (Mendeley Data, CC BY 4.0). See models/SIGN-DATA-NOTICE.md.
"""
from __future__ import annotations

import json
import threading
from pathlib import Path
from typing import Any, Dict, List, Optional

import numpy as np

MODELS_DIR = Path(__file__).parent / "models"
LANDMARKER_PATH = MODELS_DIR / "hand_landmarker.task"
SAMPLES_PATH = MODELS_DIR / "isl-samples.json"

FEATURES_PER_HAND = 63
FEATURE_LENGTH = FEATURES_PER_HAND * 2
RELATION_LENGTH = 3
RELATION_WEIGHT = 0.02
MIN_SAMPLES_PER_LABEL = 3
K = 5
MAX_DISTANCE = 0.22
# Digit-0 reference photos are identical to letter-O photos: offer 0 only in numbers mode.
NUMBERS_INTENT_ONLY = {"0"}


def _ordered_hands(hands: List[List[tuple]]) -> List[List[tuple]]:
    valid = [h for h in hands if len(h) == 21 and all(np.isfinite(c) for p in h for c in p)]
    return sorted(valid[:2], key=lambda h: h[0][0])


def _hand_scale(hand: List[tuple]) -> float:
    w = hand[0]
    return max(float(np.sqrt((p[0] - w[0]) ** 2 + (p[1] - w[1]) ** 2 + (p[2] - w[2]) ** 2)) for p in hand)


def extract_features(hands: List[List[tuple]]) -> np.ndarray:
    vector = np.zeros(FEATURE_LENGTH, dtype=np.float64)
    for index, hand in enumerate(_ordered_hands(hands)):
        wrist = hand[0]
        scale = _hand_scale(hand)
        if scale < 1e-6:
            continue
        for joint, p in enumerate(hand):
            offset = index * FEATURES_PER_HAND + joint * 3
            vector[offset] = (p[0] - wrist[0]) / scale
            vector[offset + 1] = (p[1] - wrist[1]) / scale
            vector[offset + 2] = (p[2] - wrist[2]) / scale
    return vector


def extract_relation(hands: List[List[tuple]]) -> Optional[np.ndarray]:
    ordered = _ordered_hands(hands)
    if len(ordered) != 2:
        return None
    scale = (_hand_scale(ordered[0]) + _hand_scale(ordered[1])) / 2
    if not scale > 1e-6:
        return None
    a, b = ordered[0][0], ordered[1][0]
    return np.array([(b[0] - a[0]) / scale, (b[1] - a[1]) / scale, (b[2] - a[2]) / scale])


def feature_hand_count(vector: np.ndarray) -> int:
    return int(np.any(np.abs(vector[:FEATURES_PER_HAND]) > 1e-6)) + int(np.any(np.abs(vector[FEATURES_PER_HAND:]) > 1e-6))


class SignKitRecognizer:
    def __init__(self) -> None:
        self._lock = threading.Lock()
        self._landmarker = None
        self._groups: Dict[int, Dict[str, Any]] = {}
        self._labels: List[str] = []
        self._sample_count = 0
        self._error: Optional[str] = None

    # ---------- loading ----------
    def _ensure_loaded(self) -> None:
        if self._landmarker is not None or self._error:
            return
        try:
            from mediapipe.tasks.python import BaseOptions, vision

            options = vision.HandLandmarkerOptions(
                base_options=BaseOptions(model_asset_path=str(LANDMARKER_PATH)),
                running_mode=vision.RunningMode.IMAGE,
                num_hands=2,
                min_hand_detection_confidence=0.4,
                min_hand_presence_confidence=0.4,
            )
            self._landmarker = vision.HandLandmarker.create_from_options(options)
            self._load_samples()
        except Exception as e:  # pragma: no cover - environment dependent
            self._error = f"Sign recognizer unavailable: {e}"
            print(f"[SignKit] {self._error}")

    def _load_samples(self) -> None:
        data = json.loads(SAMPLES_PATH.read_text(encoding="utf-8"))
        samples = data["samples"]
        self._sample_count = len(samples)
        rows: Dict[int, Dict[str, list]] = {}
        for s in samples:
            features = np.asarray(s["features"], dtype=np.float64)
            hands = feature_hand_count(features)
            if hands == 0:
                continue
            group = rows.setdefault(hands, {"labels": [], "features": [], "relation": [], "has_relation": []})
            group["labels"].append(s["label"])
            group["features"].append(features)
            rel = s.get("relation")
            group["relation"].append(np.asarray(rel, dtype=np.float64) if rel else np.zeros(RELATION_LENGTH))
            group["has_relation"].append(bool(rel))
        labels = set()
        for hands, group in rows.items():
            lab = np.array(group["labels"])
            # Each label/hand-count group needs MIN_SAMPLES_PER_LABEL references.
            keep = np.array([np.sum(lab == l) >= MIN_SAMPLES_PER_LABEL for l in lab])
            self._groups[hands] = {
                "labels": lab[keep],
                "features": np.stack(group["features"])[keep],
                "relation": np.stack(group["relation"])[keep],
                "has_relation": np.array(group["has_relation"])[keep],
            }
            labels.update(lab[keep].tolist())
        self._labels = sorted(labels)

    # ---------- inference ----------
    def detect_hands(self, rgb: np.ndarray) -> List[List[tuple]]:
        import mediapipe as mp

        image = mp.Image(image_format=mp.ImageFormat.SRGB, data=np.ascontiguousarray(rgb))
        result = self._landmarker.detect(image)
        return [[(lm.x, lm.y, lm.z) for lm in hand] for hand in (result.hand_landmarks or [])]

    def predict_features(self, vector: np.ndarray, relation: Optional[np.ndarray], mode: str) -> Dict[str, Any]:
        hands = feature_hand_count(vector)
        group = self._groups.get(hands)
        if not hands or group is None:
            return {"label": None, "confidence": 0.0}
        labels = group["labels"]
        if mode == "numbers":
            allowed = np.array([l.isdigit() for l in labels])
        elif mode == "letters":
            allowed = np.array([l.isalpha() for l in labels])
        else:
            allowed = np.array([l not in NUMBERS_INTENT_ONLY for l in labels])
        if not allowed.any():
            return {"label": None, "confidence": 0.0}
        dims = hands * FEATURES_PER_HAND
        squared = np.sum((group["features"][allowed] - vector) ** 2, axis=1)
        placement = np.zeros_like(squared)
        if relation is not None:
            has = group["has_relation"][allowed]
            diff = np.sum((group["relation"][allowed] - relation) ** 2, axis=1)
            placement = np.where(has, diff, 0.0)
        distances = np.sqrt(squared / dims + RELATION_WEIGHT * placement / RELATION_LENGTH)
        order = np.argsort(distances)[:K]
        neighbour_labels = labels[allowed][order]
        neighbour_dist = distances[order]
        if not len(order) or neighbour_dist[0] > MAX_DISTANCE:
            return {"label": None, "confidence": 0.0, "nearest": float(neighbour_dist[0]) if len(order) else None}
        votes: Dict[str, Dict[str, float]] = {}
        total = 0.0
        for label, dist in zip(neighbour_labels, neighbour_dist):
            weight = 1.0 / max(float(dist), 0.002)
            v = votes.setdefault(str(label), {"weight": 0.0, "distance": 0.0, "count": 0})
            v["weight"] += weight
            v["distance"] += float(dist)
            v["count"] += 1
            total += weight
        label, best = max(votes.items(), key=lambda kv: kv[1]["weight"])
        confidence = (best["weight"] / total) * max(0.0, 1 - best["distance"] / best["count"] / MAX_DISTANCE)
        return {"label": label, "confidence": round(float(confidence), 4)}

    def recognize(self, rgb: np.ndarray, mode: str = "auto") -> Dict[str, Any]:
        with self._lock:
            self._ensure_loaded()
            if self._error:
                return {"success": False, "status": "unavailable", "label": None, "confidence": 0.0,
                        "hands": 0, "landmarks": [], "message": self._error}
            hands = self.detect_hands(rgb)
        if not hands:
            return {"success": True, "status": "no_hand", "label": None, "confidence": 0.0, "hands": 0,
                    "landmarks": [], "message": "No hand detected. Hold your hand inside the frame."}
        prediction = self.predict_features(extract_features(hands), extract_relation(hands), mode)
        landmarks = [[[round(p[0], 4), round(p[1], 4)] for p in h] for h in hands]
        if not prediction["label"]:
            return {"success": True, "status": "uncertain", "label": None, "confidence": 0.0,
                    "hands": len(hands), "landmarks": landmarks,
                    "message": "Hand found, but the shape does not match a known ISL letter or number."}
        return {"success": True, "status": "recognized", "label": prediction["label"],
                "confidence": prediction["confidence"], "hands": len(hands), "landmarks": landmarks,
                "message": f"Recognized ISL sign: {prediction['label']}"}

    def status(self) -> Dict[str, Any]:
        with self._lock:
            self._ensure_loaded()
        return {
            "operational": self._error is None,
            "engine": "MediaPipe HandLandmarker + KNN (yap-render wrist-maxdist-v1)",
            "reference_poses": self._sample_count,
            "labels": self._labels,
            "message": self._error or "Ready: ISL fingerspelling A-Z and numbers 0-9.",
        }


recognizer = SignKitRecognizer()
