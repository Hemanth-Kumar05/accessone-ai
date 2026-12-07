"""
English/Hindi text -> ISL gloss tokens via Gemini.

Port of yap-render's app/api/translate-isl/route.ts and lib/islVocabulary.ts
(https://github.com/mitarthpathak/yap-render). The app falls back to the same
offline rule engine (src/signkit/textToGloss.js) whenever this endpoint fails.
"""
from __future__ import annotations

import json
import re
import time
from typing import Callable, List, Optional, Tuple

MAX_ONLINE_TEXT_LENGTH = 600

# Keep aligned with src/signkit/islVocabulary.ts (the avatar's playable word signs).
SUPPORTED_TOKENS: List[str] = [
    'YOU', 'HOME', 'TIME', 'PERSON', 'HELLO', 'HELP', 'PLEASE', 'SORRY', 'WELCOME', 'GOOD', 'BAD', 'STOP', 'WAIT',
    'COME', 'GO', 'WANT', 'NEED', 'LIKE', 'KNOW', 'UNDERSTAND', 'ASK', 'DRINK', 'EAT', 'WATER', 'GIVE', 'TAKE',
    'SHOW', 'LOOK', 'SEE', 'LISTEN', 'TALK', 'START', 'FINISH', 'AGAIN', 'SLEEP', 'TOILET', 'DOCTOR', 'HOSPITAL',
    'ANSWER', 'TELL', 'FOOD',
    'PAIN', 'SCHOOL', 'CLASS', 'TEACHER', 'STUDENT', 'BOOK', 'READ', 'WRITE', 'STUDY', 'LEARN', 'EXAM', 'QUESTION',
    'PROJECT', 'COMPUTER', 'COLLEGE', 'PHONE', 'MOBILE', 'EMERGENCY', 'DANGER', 'SAFE', 'POLICE', 'WHAT', 'WHY',
    'WHEN', 'WHERE', 'WHO', 'HOW', 'WHICH', 'HOW_MUCH', 'HOW_MANY', 'ROAD', 'CAR', 'BUS', 'TRAIN', 'MARKET', 'SHOP',
    'CITY', 'VILLAGE', 'PARK', 'OFFICE', 'MILK', 'TEA', 'COFFEE', 'FRUIT', 'VEGETABLE', 'RICE', 'BREAD', 'BREAKFAST',
    'LUNCH', 'DINNER', 'HOUSE', 'ROOM', 'DOOR', 'WINDOW', 'CHAIR', 'TABLE', 'BAG', 'CLOTHES', 'KEY', 'MONEY', 'MAN',
    'WOMAN', 'CHILD', 'BOY', 'GIRL', 'PARENT', 'FAMILY', 'FRIEND', 'NEIGHBOR', 'MOTHER', 'FATHER', 'BROTHER', 'SISTER',
    'NAME', 'AGE', 'LIVE', 'WORK', 'PLAY', 'WALK', 'RUN', 'SIT', 'STAND', 'COME_IN', 'GO_OUT', 'OPEN', 'CLOSE', 'BRING',
    'SEND', 'RECEIVE', 'KEEP', 'USE', 'MAKE', 'DO', 'TRY', 'NEED_HELP', 'BEGIN', 'CHANGE', 'WAIT_MINUTE', 'REMEMBER',
    'FORGET', 'THINK', 'FEEL', 'BELIEVE', 'BECAUSE', 'HAPPY', 'SAD', 'ANGRY', 'SCARED', 'CONFUSED', 'TIRED', 'READY',
    'LATE', 'EARLY', 'IMPORTANT', 'YES', 'NO', 'THANK_YOU',
    'I', 'MY', 'YOUR', 'LOVE', 'MEET', 'MORNING',
]
SUPPORTED_TOKEN_SET = set(SUPPORTED_TOKENS)

SYSTEM_INSTRUCTION = f"""You are an expert Indian Sign Language (ISL) interpreter. You convert English, Hindi (Devanagari or romanized), or Punjabi (Gurmukhi ਪੰਜਾਬੀ or romanized) text into an ordered list of ISL gloss tokens for a signing avatar.

# ISL GRAMMAR (apply strictly, in this order)
1. TEMPORAL FIRST: time words (YESTERDAY, TODAY, TOMORROW, NOW, LATER, MORNING, NIGHT, TIME, ...) come first.
2. SOV ORDER: then SUBJECT, then OBJECT, then VERB. Drop articles (a, an, the), copulas (is, am, are, was, were, be), and auxiliaries (do, does, will, have).
3. NEGATION LAST-ISH: negation (not, no, never, cannot) is the token "NO" at the END of the clause, after the verb.
4. WH-QUESTIONS AT THE VERY END: question words (WHAT, WHY, WHEN, WHERE, WHO, HOW, WHICH, HOW_MUCH, HOW_MANY) always come last.
Never drop a word that carries meaning. A time word with no sign of its own is fingerspelled in the time position.
Example: "Where did you go yesterday?" -> ["Y-E-S-T-E-R-D-A-Y","YOU","GO","WHERE"].
Example: "I do not understand" -> ["I","UNDERSTAND","NO"].
Example: "मुझे पानी चाहिए" -> ["I","WATER","NEED"].
Example: "ਮੈਨੂੰ ਪਾਣੀ ਚਾਹੀਦਾ ਹੈ" -> ["I","WATER","NEED"].

# VOCABULARY (you may ONLY output tokens from this exact list)
{json.dumps(SUPPORTED_TOKENS)}

# MAPPING RULES
- If an input word is not in the list, map it to the CLOSEST supported synonym. Examples: "automobile"->"CAR", "vehicle"->"CAR", "sick"/"ill"/"hurt"->"PAIN", "instructor"/"professor"->"TEACHER", "buy"/"purchase"->"TAKE", "physician"->"DOCTOR", "kid"->"CHILD", "cellphone"->"MOBILE", "restroom"/"washroom"->"TOILET", "cash"->"MONEY", "cannot"->"NO".
- Pronouns have dedicated signs: "I"/"me"/"myself"/"we"/"us" -> "I"; "my"/"mine"/"our" -> "MY"; "you" -> "YOU"; "your"/"yours" -> "YOUR". Third person "he"/"she"/"they"/"him"/"her" -> "PERSON".
- "good morning" -> ["GOOD","MORNING"]; "love"/"loves"/"loved" -> "LOVE"; "meet"/"met"/"meeting" -> "MEET".
- Multi-word signs must use the underscore form exactly as in the list: THANK_YOU, HOW_MUCH, HOW_MANY, COME_IN, GO_OUT, NEED_HELP, WAIT_MINUTE.
- PROPER NOUNS & UNKNOWNS: if a word is a person's name (e.g. "Amit"), a brand, or has no reasonable supported equivalent, output it as ONE token of uppercase letters joined by hyphens for fingerspelling, e.g. "Amit" -> "A-M-I-T". Write Hindi or Punjabi names in Latin letters first ("अमित" -> "A-M-I-T", "ਅਮਿਤ" -> "A-M-I-T"). Never split a spelled word into separate one-letter tokens: a lone "I" always means the pronoun.
- NUMBERS: keep every number as digits joined by hyphens, e.g. "112" -> "1-1-2", "two books" -> ["2","BOOK"]. Never drop a quantity.
- Never invent tokens. Never output lowercase. Never output punctuation or empty strings.

# OUTPUT
Return ONLY a JSON array of strings, e.g. ["YOU","HOME","GO"]. No explanation, no markdown."""

_candidate_cache: dict = {"value": None, "at": 0.0}
_SPELL_RE = re.compile(r"^[A-Z0-9](-[A-Z0-9])*$")


def is_playable(token: str) -> bool:
    return token in SUPPORTED_TOKEN_SET or bool(_SPELL_RE.match(token))


def sanitize_tokens(values) -> List[str]:
    if not isinstance(values, list):
        return []
    out: List[str] = []
    for entry in values:
        raw = str(entry or "").upper().strip()
        compact = re.sub(r"\s+", "_", raw)
        if is_playable(compact):
            out.append(compact)
            continue
        spelled = "-".join(re.sub(r"[^A-Z0-9]", "", raw))
        if spelled:
            out.append(spelled)
    return out


def translate_with_gemini(
    text: str,
    get_candidates: Callable[[], Optional[Tuple[str, List[str]]]],
    rest_request: Callable[..., dict],
    api_base: str,
    timeout: float = 8,
    max_models: int = 3,
) -> Tuple[List[str], str]:
    """Returns (tokens, model). Raises RuntimeError on failure."""
    now = time.time()
    if _candidate_cache["value"] and now - _candidate_cache["at"] < 600:
        config = _candidate_cache["value"]
    else:
        config = get_candidates()
        if config:
            _candidate_cache.update(value=config, at=now)
    if config is None:
        raise RuntimeError("Online translation is not configured (GEMINI_API_KEY missing).")
    api_key, models = config
    payload = {
        "systemInstruction": {"parts": [{"text": SYSTEM_INSTRUCTION}]},
        "contents": [{"role": "user", "parts": [{"text": text}]}],
        "generationConfig": {
            "temperature": 0,
            "responseMimeType": "application/json",
            "responseSchema": {"type": "ARRAY", "items": {"type": "STRING"}},
        },
    }
    last_error: Exception = RuntimeError("No model available")
    for model in models[:max_models]:
        try:
            data = rest_request(f"{api_base}/models/{model}:generateContent?key={api_key}", payload, timeout=timeout)
            raw = "".join(
                p.get("text", "") for p in data["candidates"][0]["content"]["parts"]
            ).strip()
            tokens = sanitize_tokens(json.loads(raw or "[]"))
            if tokens:
                # Remember the model that worked so later calls try it first.
                _candidate_cache["value"] = (api_key, [model] + [m for m in models if m != model])
                return tokens, model
            last_error = RuntimeError("Model produced no usable tokens.")
        except Exception as e:
            last_error = e
    raise RuntimeError(f"Online translation failed: {last_error}")
