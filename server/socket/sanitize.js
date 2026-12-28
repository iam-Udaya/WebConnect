/**
 * Rebuilds client-supplied socket objects from whitelisted, bounded fields.
 * Nothing from the client is relayed as-is.
 */

const COORD_LIMIT = 100000;
const MAX_POINTS = 5000;
const MAX_TEXT = 200;
const TOOLS = new Set(['pen', 'eraser', 'line', 'rect', 'circle', 'text']);
const COLOR_RE = /^#(?:[0-9a-fA-F]{3}|[0-9a-fA-F]{6}|[0-9a-fA-F]{8})$/;
const STROKE_ID_RE = /^[A-Za-z0-9_-]{1,64}$/;

const num = (v, min, max) => (typeof v === 'number' && Number.isFinite(v) && v >= min && v <= max ? v : null);
const coord = (v) => num(v, -COORD_LIMIT, COORD_LIMIT);

/**
 * @returns {object|null} a safe stroke owned by `userId`, or null if invalid.
 */
function sanitizeStroke(input, userId) {
  if (!input || typeof input !== 'object') return null;
  const { id, tool } = input;
  if (typeof id !== 'string' || !STROKE_ID_RE.test(id) || !TOOLS.has(tool)) return null;

  const color = typeof input.color === 'string' && COLOR_RE.test(input.color) ? input.color : '#ffffff';
  const size = num(input.size, 1, 100) ?? 3;
  const opacity = num(input.opacity, 0, 1) ?? 1;
  const stroke = { id, tool, color, size, opacity, userId: String(userId) };

  if (tool === 'pen' || tool === 'eraser') {
    if (!Array.isArray(input.points) || input.points.length === 0 || input.points.length > MAX_POINTS) return null;
    const points = [];
    for (const p of input.points) {
      const x = coord(p?.x);
      const y = coord(p?.y);
      if (x === null || y === null) return null;
      points.push({ x, y });
    }
    stroke.points = points;
    return stroke;
  }

  if (tool === 'text') {
    if (typeof input.text !== 'string') return null;
    const text = input.text.trim().slice(0, MAX_TEXT);
    const x = coord(input.x);
    const y = coord(input.y);
    if (!text || x === null || y === null) return null;
    return { ...stroke, text, x, y };
  }

  // line / rect / circle
  const fields = ['x', 'y', 'w', 'h', 'x1', 'y1', 'x2', 'y2'];
  for (const f of fields) {
    const v = coord(input[f]);
    if (v === null) return null;
    stroke[f] = v;
  }
  return stroke;
}

const strokeCost = (s) => (s.points ? s.points.length : 1);

/* ------------------------------ WebRTC ----------------------------------- */

const MAX_SDP = 30000;

function sanitizeDescription(input, expectedType) {
  if (!input || typeof input !== 'object') return null;
  if (input.type !== expectedType || typeof input.sdp !== 'string' || input.sdp.length > MAX_SDP) return null;
  return { type: input.type, sdp: input.sdp };
}

function sanitizeCandidate(input) {
  if (!input || typeof input !== 'object' || typeof input.candidate !== 'string' || input.candidate.length > 1000) return null;
  const out = { candidate: input.candidate };
  if (input.sdpMid === null || (typeof input.sdpMid === 'string' && input.sdpMid.length <= 64)) out.sdpMid = input.sdpMid;
  if (input.sdpMLineIndex === null || num(input.sdpMLineIndex, 0, 64) !== null) out.sdpMLineIndex = input.sdpMLineIndex;
  if (typeof input.usernameFragment === 'string' && input.usernameFragment.length <= 256) {
    out.usernameFragment = input.usernameFragment;
  }
  return out;
}

module.exports = { sanitizeStroke, strokeCost, sanitizeDescription, sanitizeCandidate, MAX_POINTS };
