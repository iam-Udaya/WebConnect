const mongoose = require('mongoose');

/** True only for a 24-hex-char ObjectId string (or an ObjectId instance). */
const isId = (value) =>
  (typeof value === 'string' && /^[a-f0-9]{24}$/i.test(value)) ||
  value instanceof mongoose.Types.ObjectId;

/** Normalizes a populated document, ObjectId, or string to a string id. */
const idOf = (value) => {
  if (!value) return '';
  if (typeof value === 'string') return value;
  if (value._id) return String(value._id);
  return String(value);
};

const sameId = (a, b) => {
  const x = idOf(a);
  return x !== '' && x === idOf(b);
};

/** Escapes every regex metacharacter so user input matches literally. */
const escapeRegex = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

const isNonEmptyString = (v, max = Infinity) =>
  typeof v === 'string' && v.trim().length > 0 && v.length <= max;

const USERNAME_RE = /^[a-zA-Z0-9_.-]{3,32}$/;
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

const isValidUsername = (v) => typeof v === 'string' && USERNAME_RE.test(v);
const isValidEmail = (v) => typeof v === 'string' && v.length <= 254 && EMAIL_RE.test(v);

/** bcrypt only uses the first 72 bytes, so longer passwords are rejected rather than silently truncated. */
const PASSWORD_MIN = 8;
const PASSWORD_MAX_BYTES = 72;
const isValidNewPassword = (v) =>
  typeof v === 'string' && v.length >= PASSWORD_MIN && Buffer.byteLength(v, 'utf8') <= PASSWORD_MAX_BYTES;

const ROOM_PASSWORD_MIN = 8;

/**
 * Visible text only: no control characters, zero-width / bidi-override characters
 * (\p{Cf}) or unassigned code points. Blocks invisible look-alike names and
 * right-to-left spoofing in room names and descriptions.
 */
const HIDDEN_CHARS_RE = /[\p{Cc}\p{Cf}\p{Co}\p{Cn}\u2028\u2029]/u;
// A zero-width joiner is legitimate only inside an emoji sequence (👨‍👩‍👧).
const EMOJI_ZWJ_RE = /(?<=\p{Extended_Pictographic}\uFE0F?)\u200D(?=\p{Extended_Pictographic})/gu;
const isVisibleText = (v) => typeof v === 'string' && !HIDDEN_CHARS_RE.test(v.replace(EMOJI_ZWJ_RE, ''));

/** Exactly one emoji grapheme (covers ZWJ sequences, skin tones, flags, keycaps). */
const segmenter = new Intl.Segmenter('en', { granularity: 'grapheme' });
const EMOJI_RE = /^(?:[\p{Extended_Pictographic}\p{Regional_Indicator}]|[#*0-9]\uFE0F?\u20E3)/u;
const isValidEmoji = (v) => {
  if (typeof v !== 'string' || v.length === 0 || v.length > 32) return false;
  const graphemes = [...segmenter.segment(v)];
  return graphemes.length === 1 && EMOJI_RE.test(v) && !/[\p{Cc}\s]/u.test(v);
};

module.exports = {
  isId,
  idOf,
  sameId,
  escapeRegex,
  isNonEmptyString,
  isValidUsername,
  isValidEmail,
  isValidNewPassword,
  isValidEmoji,
  PASSWORD_MIN,
  PASSWORD_MAX_BYTES,
  ROOM_PASSWORD_MIN,
  isVisibleText,
};
