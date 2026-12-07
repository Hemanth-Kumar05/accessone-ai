/**
 * Offline Punjabi (Gurmukhi) to ISL gloss.
 *
 * Punjabi shares subject-object-verb order with Hindi/ISL, so known words map
 * directly to the avatar's vocabulary while question words move to the end
 * and negation follows the verb. Unknown Gurmukhi words are transliterated to
 * uppercase Latin letters and fingerspelled rather than dropped.
 */

const NUKTA = /\u0A3C/g;
const ADDAK = /\u0A71/g;

export function normalizePunjabi(word) {
  return String(word)
    .normalize("NFC")
    .replace(NUKTA, "")
    .replace(ADDAK, "")
    .replace(/\u0A70/g, "\u0A02");
}

const LEXICON_SOURCE = {
  YOU: "ਤੂੰ ਤੁਸੀਂ ਤੁਹਾਨੂੰ ਤੁਹਾਡੇ ਤੇਰੇ",
  YOUR: "ਤੁਹਾਡਾ ਤੁਹਾਡੀ ਤੁਹਾਡੇ ਤੇਰਾ ਤੇਰੀ ਤੇਰੇ",
  I: "ਮੈਂ ਮੈਨੂੰ ਮੇਰੇ ਅਸੀਂ ਸਾਨੂੰ ਸਾਡੇ",
  MY: "ਮੇਰਾ ਮੇਰੀ ਮੇਰੇ ਸਾਡਾ ਸਾਡੀ ਸਾਡੇ",
  PERSON: "ਉਹ ਉਸਨੂੰ ਉਹਨਾਂ ਵਿਅਕਤੀ ਇਨਸਾਨ ਬੰਦਾ ਲੋਕ",
  HELLO: "ਸਤ ਸ੍ਰੀ ਅਕਾਲ ਨਮਸਤੇ ਹੈਲੋ",
  THANK_YOU: "ਧੰਨਵਾਦ ਸ਼ੁਕਰੀਆ",
  YES: "ਹਾਂ ਜੀ",
  NO: "ਨਹੀਂ ਨਾ ਮਤ ਨਹੀ",
  PLEASE: "ਕਿਰਪਾ ਪਲੀਜ਼ ਮਿਹਰਬਾਨੀ",
  SORRY: "ਮਾਫ਼ ਮਾਫ਼ੀ ਸੌਰੀ",
  WELCOME: "ਸੁਆਗਤ ਸਵਾਗਤ ਜੀਆਇਆਂ",
  GOOD: "ਚੰਗਾ ਚੰਗੀ ਚੰਗੇ ਵਧੀਆ ਠੀਕ",
  BAD: "ਮਾੜਾ ਮਾੜੀ ਮਾੜੇ ਖਰਾਬ",
  STOP: "ਰੁਕੋ ਰੋਕੋ ਬੰਦ",
  WAIT: "ਉਡੀਕ ਰੁਕੋ ਠਹਿਰੋ ਇੰਤਜ਼ਾਰ",
  COME: "ਆਓ ਆਉਣਾ ਆ ਆਇਆ ਆਈ ਆਏ ਆਉਂਦਾ",
  GO: "ਜਾਓ ਜਾਣਾ ਜਾ ਗਿਆ ਗਈ ਗਏ ਜਾਂਦਾ",
  WANT: "ਚਾਹੁੰਦਾ ਚਾਹੁੰਦੀ ਚਾਹੁੰਦੇ",
  NEED: "ਚਾਹੀਦਾ ਚਾਹੀਦੀ ਚਾਹੀਦੇ ਲੋੜ",
  LIKE: "ਪਸੰਦ",
  KNOW: "ਜਾਣਦਾ ਜਾਣਦੀ ਜਾਣਦੇ ਪਤਾ",
  UNDERSTAND: "ਸਮਝ ਸਮਝਣਾ ਸਮਝਿਆ ਸਮਝਦਾ ਸਮਝਦੇ",
  ASK: "ਪੁੱਛੋ ਪੁੱਛਣਾ ਪੁੱਛ ਪੁੱਛਿਆ",
  DRINK: "ਪੀਓ ਪੀਣਾ ਪੀ ਪੀਤਾ ਪੀਂਦਾ",
  EAT: "ਖਾਓ ਖਾਣਾ ਖਾ ਖਾਧਾ ਖਾਂਦਾ",
  FOOD: "ਖਾਣਾ ਰੋਟੀ ਭੋਜਨ",
  WATER: "ਪਾਣੀ ਜਲ",
  GIVE: "ਦਿਓ ਦੇਣਾ ਦੇ ਦਿੱਤਾ ਦਿੰਦਾ",
  TAKE: "ਲਓ ਲੈਣਾ ਲੈ ਲਿਆ ਲੈਂਦਾ",
  SHOW: "ਦਿਖਾਓ ਦਿਖਾਉਣਾ ਦਿਖਾ",
  LOOK: "ਵੇਖੋ ਦੇਖੋ ਤੱਕੋ",
  SEE: "ਵੇਖਣਾ ਦੇਖਣਾ ਵੇਖਿਆ ਦੇਖਿਆ",
  LISTEN: "ਸੁਣੋ ਸੁਣਨਾ ਸੁਣ ਸੁਣਿਆ",
  TALK: "ਗੱਲ ਬੋਲੋ ਬੋਲਣਾ ਬੋਲ",
  START: "ਸ਼ੁਰੂ",
  FINISH: "ਖ਼ਤਮ ਪੂਰਾ ਮੁੱਕ",
  AGAIN: "ਫਿਰ ਦੁਬਾਰਾ",
  SLEEP: "ਸੌਂ ਸੌਣਾ ਸੁੱਤਾ ਨੀਂਦ",
  TOILET: "ਟਾਇਲਟ ਬਾਥਰੂਮ ਪਖਾਨਾ",
  DOCTOR: "ਡਾਕਟਰ ਵੈਦ",
  HOSPITAL: "ਹਸਪਤਾਲ",
  PAIN: "ਦਰਦ ਪੀੜ ਦੁੱਖ",
  SCHOOL: "ਸਕੂਲ ਵਿਦਿਆਲਾ",
  CLASS: "ਕਲਾਸ ਜਮਾਤ",
  TEACHER: "ਅਧਿਆਪਕ ਮਾਸਟਰ ਟੀਚਰ ਗੁਰੂ",
  STUDENT: "ਵਿਦਿਆਰਥੀ",
  BOOK: "ਕਿਤਾਬ ਪੁਸਤਕ",
  READ: "ਪੜ੍ਹੋ ਪੜ੍ਹਨਾ ਪੜ੍ਹ ਪੜ੍ਹਿਆ",
  WRITE: "ਲਿਖੋ ਲਿਖਣਾ ਲਿਖ ਲਿਖਿਆ",
  STUDY: "ਪੜ੍ਹਾਈ",
  LEARN: "ਸਿੱਖੋ ਸਿੱਖਣਾ ਸਿੱਖ ਸਿੱਖਿਆ",
  EXAM: "ਇਮਤਿਹਾਨ ਪੇਪਰ",
  QUESTION: "ਸਵਾਲ ਪ੍ਰਸ਼ਨ",
  ANSWER: "ਜਵਾਬ ਉੱਤਰ",
  COMPUTER: "ਕੰਪਿਊਟਰ",
  COLLEGE: "ਕਾਲਜ",
  PHONE: "ਫ਼ੋਨ ਫੋਨ",
  MOBILE: "ਮੋਬਾਈਲ",
  EMERGENCY: "ਐਮਰਜੈਂਸੀ",
  DANGER: "ਖ਼ਤਰਾ ਖਤਰਾ",
  SAFE: "ਸੁਰੱਖਿਅਤ",
  POLICE: "ਪੁਲਿਸ",
  WHAT: "ਕੀ",
  WHY: "ਕਿਉਂ",
  WHEN: "ਕਦੋਂ ਕਦ",
  WHERE: "ਕਿੱਥੇ",
  WHO: "ਕੌਣ",
  HOW: "ਕਿਵੇਂ ਕਿੱਦਾਂ ਕਿਹੋ",
  WHICH: "ਕਿਹੜਾ ਕਿਹੜੀ ਕਿਹੜੇ",
  HOW_MUCH: "ਕਿੰਨਾ ਕਿੰਨੀ",
  HOW_MANY: "ਕਿੰਨੇ",
  ROAD: "ਸੜਕ ਰਸਤਾ ਰਾਹ",
  CAR: "ਕਾਰ ਗੱਡੀ",
  BUS: "ਬੱਸ",
  TRAIN: "ਰੇਲ ਗੱਡੀ ਟ੍ਰੇਨ",
  MARKET: "ਬਜ਼ਾਰ ਮੰਡੀ",
  SHOP: "ਦੁਕਾਨ",
  CITY: "ਸ਼ਹਿਰ",
  VILLAGE: "ਪਿੰਡ",
  PARK: "ਪਾਰਕ ਬਾਗ",
  OFFICE: "ਦਫ਼ਤਰ",
  MILK: "ਦੁੱਧ",
  TEA: "ਚਾਹ",
  COFFEE: "ਕੌਫ਼ੀ",
  FRUIT: "ਫਲ",
  VEGETABLE: "ਸਬਜ਼ੀ",
  RICE: "ਚੌਲ",
  BREAD: "ਰੋਟੀ ਬ੍ਰੈੱਡ",
  BREAKFAST: "ਨਾਸ਼ਤਾ",
  LUNCH: "ਦੁਪਹਿਰ",
  DINNER: "ਰਾਤ",
  HOUSE: "ਮਕਾਨ",
  HOME: "ਘਰ",
  ROOM: "ਕਮਰਾ ਕਮਰੇ",
  DOOR: "ਦਰਵਾਜ਼ਾ",
  WINDOW: "ਖਿੜਕੀ ਬਾਰੀ",
  CHAIR: "ਕੁਰਸੀ",
  TABLE: "ਮੇਜ਼",
  BAG: "ਬੈਗ ਬਸਤਾ",
  CLOTHES: "ਕੱਪੜੇ ਕੱਪੜਾ",
  KEY: "ਚਾਬੀ ਕੁੰਜੀ",
  MONEY: "ਪੈਸਾ ਪੈਸੇ ਰੁਪਏ",
  MAN: "ਆਦਮੀ ਬੰਦਾ ਮਰਦ",
  WOMAN: "ਔਰਤ",
  CHILD: "ਬੱਚਾ ਬੱਚੇ ਬੱਚੀ",
  BOY: "ਮੁੰਡਾ",
  GIRL: "ਕੁੜੀ",
  PARENT: "ਮਾਪੇ",
  FAMILY: "ਪਰਿਵਾਰ",
  FRIEND: "ਦੋਸਤ ਮਿੱਤਰ ਯਾਰ",
  NEIGHBOR: "ਗੁਆਂਢੀ",
  MOTHER: "ਮਾਂ ਮਾਤਾ ਮੰਮੀ",
  FATHER: "ਪਿਤਾ ਬਾਪੂ ਡੈਡੀ ਪਾਪਾ",
  BROTHER: "ਭਰਾ ਵੀਰ",
  SISTER: "ਭੈਣ ਦੀਦੀ",
  NAME: "ਨਾਮ ਨਾਂ",
  AGE: "ਉਮਰ",
  LIVE: "ਰਹਿੰਦਾ ਰਹਿੰਦੀ ਰਹਿੰਦੇ ਰਹਿਣਾ",
  WORK: "ਕੰਮ",
  PLAY: "ਖੇਡੋ ਖੇਡਣਾ ਖੇਡ",
  WALK: "ਤੁਰੋ ਤੁਰਨਾ ਚੱਲੋ",
  RUN: "ਦੌੜੋ ਭੱਜੋ",
  SIT: "ਬੈਠੋ ਬੈਠਣਾ ਬੈਠ",
  STAND: "ਖੜ੍ਹੇ ਖੜ੍ਹਾ ਖੜੋ",
  OPEN: "ਖੋਲ੍ਹੋ ਖੋਲ੍ਹਣਾ ਖੋਲ੍ਹ",
  CLOSE: "ਬੰਦ",
  BRING: "ਲਿਆਓ ਲਿਆਉਣਾ",
  SEND: "ਭੇਜੋ ਭੇਜਣਾ ਭੇਜ",
  KEEP: "ਰੱਖੋ ਰੱਖਣਾ ਰੱਖ",
  USE: "ਵਰਤੋਂ ਵਰਤਣਾ",
  MAKE: "ਬਣਾਓ ਬਣਾਉਣਾ",
  DO: "ਕਰੋ ਕਰਨਾ ਕਰ ਕੀਤਾ ਕਰਦਾ ਕਰਦੀ ਕਰਦੇ",
  TRY: "ਕੋਸ਼ਿਸ਼",
  CHANGE: "ਬਦਲੋ ਬਦਲਣਾ",
  REMEMBER: "ਯਾਦ",
  FORGET: "ਭੁੱਲ ਭੁੱਲਣਾ",
  THINK: "ਸੋਚੋ ਸੋਚਣਾ ਸੋਚ",
  FEEL: "ਮਹਿਸੂਸ",
  BELIEVE: "ਭਰੋਸਾ ਵਿਸ਼ਵਾਸ",
  BECAUSE: "ਕਿਉਂਕਿ",
  HAPPY: "ਖ਼ੁਸ਼ ਖੁਸ਼",
  SAD: "ਉਦਾਸ ਦੁਖੀ",
  ANGRY: "ਗੁੱਸਾ ਨਾਰਾਜ਼",
  SCARED: "ਡਰ ਡਰਿਆ",
  TIRED: "ਥੱਕਿਆ ਥੱਕੀ",
  READY: "ਤਿਆਰ",
  LATE: "ਦੇਰ",
  EARLY: "ਜਲਦੀ",
  IMPORTANT: "ਜ਼ਰੂਰੀ ਮਹੱਤਵਪੂਰਨ",
  LOVE: "ਪਿਆਰ",
  MEET: "ਮਿਲੋ ਮਿਲਣਾ ਮਿਲ",
  MORNING: "ਸਵੇਰ ਸਵੇਰੇ",
  TIME: "ਸਮਾਂ ਵੇਲਾ ਟਾਈਮ",
  HELP: "ਮਦਦ ਸਹਾਇਤਾ",
  TELL: "ਦੱਸੋ ਦੱਸਣਾ ਦੱਸ",
};

const LEXICON = new Map();
for (const [token, words] of Object.entries(LEXICON_SOURCE)) {
  for (const word of words.split(" ")) LEXICON.set(normalizePunjabi(word), token);
}

const STOPWORDS = new Set(
  "ਹੈ ਹਨ ਹਾਂ ਹੋ ਸੀ ਸਨ ਦਾ ਦੀ ਦੇ ਨੂੰ ਤੋਂ ਵਿੱਚ ਤੇ ਅਤੇ ਵੀ ਹੀ ਨੇ ਇਹ ਉਹ ਰਿਹਾ ਰਹੀ ਰਹੇ ਕਰਕੇ ਲਈ ਇੱਕ"
    .split(" ").map(normalizePunjabi),
);

const SUFFIXES = ["ੀਆਂ", "ਿਆਂ", "ਵਾਂ", "ਆਂ", "ੋਂ", "ਾਂ", "ੇ", "ੀ", "ਾ"];
const QUESTION_TOKENS = new Set(["WHAT", "WHY", "WHEN", "WHERE", "WHO", "HOW", "WHICH", "HOW_MUCH", "HOW_MANY"]);

function lookup(word) {
  if (STOPWORDS.has(word)) return "";
  if (LEXICON.has(word)) return LEXICON.get(word);
  for (const suffix of SUFFIXES) {
    if (word.length > suffix.length + 1 && word.endsWith(suffix)) {
      const stem = word.slice(0, -suffix.length);
      if (LEXICON.has(stem)) return LEXICON.get(stem);
    }
  }
  return null;
}

const VOWELS = {
  "ਅ": "A", "ਆ": "A", "ਇ": "I", "ਈ": "I", "ਉ": "U", "ਊ": "U", "ਏ": "E", "ਐ": "AI", "ਓ": "O", "ਔ": "AU",
};
const MATRAS = {
  "ਾ": "A", "ਿ": "I", "ੀ": "I", "ੁ": "U", "ੂ": "U", "ੇ": "E", "ੈ": "AI", "ੋ": "O", "ੌ": "AU",
};
const CONSONANTS = {
  "ਕ": "K", "ਖ": "KH", "ਗ": "G", "ਘ": "GH", "ਙ": "N", "ਚ": "CH", "ਛ": "CHH", "ਜ": "J", "ਝ": "JH", "ਞ": "N",
  "ਟ": "T", "ਠ": "TH", "ਡ": "D", "ਢ": "DH", "ਣ": "N", "ਤ": "T", "ਥ": "TH", "ਦ": "D", "ਧ": "DH", "ਨ": "N",
  "ਪ": "P", "ਫ": "PH", "ਬ": "B", "ਭ": "BH", "ਮ": "M", "ਯ": "Y", "ਰ": "R", "ਲ": "L", "ਵ": "V", "ਸ਼": "SH",
  "ਸ": "S", "ਹ": "H", "ੜ": "R",
};
const NUKTA_CONSONANTS = { "ਖ": "KH", "ਗ": "G", "ਜ": "Z", "ਫ": "F", "ਲ": "L", "ਸ": "SH" };
const VIRAMA = "੍";

/** Romanize one Gurmukhi word for fingerspelling, e.g. "ਅਮਿਤ" -> "AMIT". */
export function transliteratePunjabi(word) {
  const chars = Array.from(String(word).normalize("NFC"));
  let out = "";
  for (let index = 0; index < chars.length; index += 1) {
    const char = chars[index];
    if (CONSONANTS[char]) {
      const hasNukta = chars[index + 1] === "\u0A3C";
      if (hasNukta) index += 1;
      out += hasNukta ? NUKTA_CONSONANTS[char] ?? CONSONANTS[char] : CONSONANTS[char];
      const next = chars[index + 1];
      if (!MATRAS[next] && next !== VIRAMA && next !== "\u0A71" && index + 1 < chars.length) out += "A";
    } else if (MATRAS[char]) out += MATRAS[char];
    else if (VOWELS[char]) out += VOWELS[char];
    else if (char === "\u0A02" || char === "\u0A70") out += "N";
    else if (char === "\u0A03") out += "H";
    else if (char >= "\u0A66" && char <= "\u0A6F") out += String(char.charCodeAt(0) - 0x0A66);
    else if (/[A-Za-z0-9]/.test(char)) out += char.toUpperCase();
  }
  return out;
}

const GURMUKHI = /[\u0A00-\u0A7F]/;
const GURMUKHI_DIGITS = /[\u0A66-\u0A6F]/g;

/**
 * Converts one Punjabi (optionally mixed with English) sentence to gloss tokens.
 */
export function punjabiSentenceToGloss(sentence, englishWord) {
  const words = sentence
    .replace(GURMUKHI_DIGITS, (digit) => String(digit.charCodeAt(0) - 0x0A66))
    .split(/[\s,;:"'()\-–—]+/)
    .map((word) => word.replace(/[?!.।॥]/g, ""))
    .filter(Boolean);
  const lead = [];
  const body = [];
  const negation = [];
  const questions = [];
  let skipNext = 0;
  for (let i = 0; i < words.length; i += 1) {
    if (skipNext > 0) {
      skipNext -= 1;
      continue;
    }
    const raw = words[i];
    if (!GURMUKHI.test(raw)) {
      body.push(...englishWord(raw));
      continue;
    }
    // Collapse 3-word greeting "ਸਤ ਸ੍ਰੀ ਅਕਾਲ" cleanly into HELLO
    if (
      words[i] === "ਸਤ" &&
      words[i + 1] === "ਸ੍ਰੀ" &&
      words[i + 2] === "ਅਕਾਲ"
    ) {
      if (!body.length) lead.push("HELLO");
      else body.push("HELLO");
      skipNext = 2;
      continue;
    }
    const token = lookup(normalizePunjabi(raw));
    if (token === "") continue;
    if (token === null) {
      const spelled = transliteratePunjabi(raw);
      if (spelled) body.push(Array.from(spelled).join("-"));
      continue;
    }
    if (QUESTION_TOKENS.has(token)) questions.push(token);
    else if (token === "NO" && body.length) negation.push(token);
    else if (!body.length && ["HELLO", "THANK_YOU", "SORRY", "PLEASE", "YES", "NO"].includes(token)) lead.push(token);
    else body.push(token);
  }
  return [...lead, ...body, ...negation, ...questions];
}

export function containsGurmukhi(text) {
  return GURMUKHI.test(String(text));
}
