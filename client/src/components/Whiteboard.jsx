import { useState, useEffect, useRef, useCallback } from 'react';
import { getSocket } from '../socket';
import { useAuth } from '../context/AuthContext';
import './Whiteboard.css';
import Avatar from './Avatar';
import Icon from './Icon';
import Modal from './Modal';
import { btn } from '../ui/styles';

const QUICK_COLORS = ['#6366f1', '#8b5cf6', '#10b981', '#f59e0b', '#ffffff'];

// ── Color palette ───────────────────────────────────────────
const COLORS = [
  '#ffffff', '#94a3b8', '#ef4444', '#f97316',
  '#eab308', '#22c55e', '#06b6d4', '#3b82f6',
  '#8b5cf6', '#ec4899', '#f43f5e', '#14b8a6',
];

const CURSOR_COLORS = [
  '#818cf8', '#f472b6', '#34d399', '#fbbf24',
  '#fb923c', '#a78bfa', '#22d3ee', '#f87171',
];

// Unique stroke ID generator
let strokeCounter = 0;
const generateStrokeId = (userId) => `${userId}-${Date.now()}-${++strokeCounter}`;

// ── Tool SVG Icons ──────────────────────────────────────────
const Icons = {
  pen: (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M12 19l7-7 3 3-7 7-3-3z" /><path d="M18 13l-1.5-7.5L2 2l3.5 14.5L13 18l5-5z" /><path d="M2 2l7.586 7.586" /><circle cx="11" cy="11" r="2" />
    </svg>
  ),
  eraser: (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M7 21h10" /><path d="M5.5 13.5L1 18l5 3h4l9.5-9.5-7-7L5.5 13.5z" />
    </svg>
  ),
  line: (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
      <line x1="5" y1="19" x2="19" y2="5" />
    </svg>
  ),
  rect: (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <rect x="3" y="3" width="18" height="18" rx="2" />
    </svg>
  ),
  circle: (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
      <circle cx="12" cy="12" r="9" />
    </svg>
  ),
  text: (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <polyline points="4 7 4 4 20 4 20 7" /><line x1="9.5" y1="20" x2="14.5" y2="20" /><line x1="12" y1="4" x2="12" y2="20" />
    </svg>
  ),
  undo: (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <polyline points="1 4 1 10 7 10" /><path d="M3.51 15a9 9 0 1 0 2.13-9.36L1 10" />
    </svg>
  ),
  redo: (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <polyline points="23 4 23 10 17 10" /><path d="M20.49 15a9 9 0 1 1-2.13-9.36L23 10" />
    </svg>
  ),
  trash: (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <polyline points="3 6 5 6 21 6" /><path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6" /><path d="M10 11v6" /><path d="M14 11v6" /><path d="M9 6V3h6v3" />
    </svg>
  ),
  download: (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" /><polyline points="7 10 12 15 17 10" /><line x1="12" y1="15" x2="12" y2="3" />
    </svg>
  ),
};

// ── Render a single stroke onto a canvas context ────────────
function renderStroke(ctx, stroke) {
  if (!stroke) return;
  ctx.save();

  if (stroke.tool === 'eraser') {
    ctx.globalCompositeOperation = 'destination-out';
  } else {
    ctx.globalCompositeOperation = 'source-over';
  }

  ctx.strokeStyle = stroke.color || '#fff';
  ctx.fillStyle = stroke.color || '#fff';
  ctx.lineWidth = stroke.size || 3;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.globalAlpha = stroke.opacity ?? 1;

  switch (stroke.tool) {
    case 'pen':
    case 'eraser': {
      if (!stroke.points || stroke.points.length === 0) break;
      ctx.beginPath();
      ctx.moveTo(stroke.points[0].x, stroke.points[0].y);
      for (let i = 1; i < stroke.points.length; i++) {
        const prev = stroke.points[i - 1];
        const curr = stroke.points[i];
        const midX = (prev.x + curr.x) / 2;
        const midY = (prev.y + curr.y) / 2;
        ctx.quadraticCurveTo(prev.x, prev.y, midX, midY);
      }
      ctx.stroke();
      break;
    }
    case 'line': {
      ctx.beginPath();
      ctx.moveTo(stroke.x1, stroke.y1);
      ctx.lineTo(stroke.x2, stroke.y2);
      ctx.stroke();
      break;
    }
    case 'rect': {
      ctx.beginPath();
      ctx.rect(stroke.x, stroke.y, stroke.w, stroke.h);
      ctx.stroke();
      break;
    }
    case 'circle': {
      const rx = Math.abs(stroke.w) / 2;
      const ry = Math.abs(stroke.h) / 2;
      const cx = stroke.x + stroke.w / 2;
      const cy = stroke.y + stroke.h / 2;
      ctx.beginPath();
      ctx.ellipse(cx, cy, rx, ry, 0, 0, Math.PI * 2);
      ctx.stroke();
      break;
    }
    case 'text': {
      ctx.font = `${stroke.size * 4 || 16}px 'Inter', system-ui, sans-serif`;
      ctx.fillText(stroke.text, stroke.x, stroke.y);
      break;
    }
    default:
      break;
  }

  ctx.restore();
}

// ═════════════════════════════════════════════════════════════
// Whiteboard Component
// ═════════════════════════════════════════════════════════════

// canClear: only the room creator may wipe the board (the server enforces this too).
export default function Whiteboard({ roomId, canClear = false, onlineUsers = [] }) {
  const { user } = useAuth();
  const canvasRef = useRef(null);
  const containerRef = useRef(null);

  // Drawing state
  const [tool, setTool] = useState('pen');
  const [color, setColor] = useState('#ffffff');
  const [brushSize, setBrushSize] = useState(3);
  const [showColorPicker, setShowColorPicker] = useState(false);
  const [showClearConfirm, setShowClearConfirm] = useState(false);
  const [toast, setToast] = useState(null);
  const [textInput, setTextInput] = useState(null); // { x, y }

  // Stroke history
  const strokesRef = useRef([]);
  const undoStackRef = useRef([]);
  const isDrawingRef = useRef(false);
  const currentPointsRef = useRef([]);
  const shapeStartRef = useRef(null);

  // Remote cursors
  const [remoteCursors, setRemoteCursors] = useState({});
  const [localCursor, setLocalCursor] = useState({ x: 0, y: 0 });

  // Canvas sizing
  const dprRef = useRef(window.devicePixelRatio || 1);

  // ── Helpers ─────────────────────────────────────────────
  const showToast = useCallback((msg, tone = 'info') => {
    setToast({ msg, tone });
    setTimeout(() => setToast(null), 2000);
  }, []);

  // Must match the id the server stamps on strokes (it rejects ids not prefixed with it).
  const getCurrentUserId = useCallback(() => user?._id || 'unknown', [user?._id]);

  // ── Redraw everything ─────────────────────────────────
  const redrawCanvas = useCallback(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    const dpr = dprRef.current;
    ctx.clearRect(0, 0, canvas.width / dpr, canvas.height / dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, canvas.width, canvas.height);

    for (const stroke of strokesRef.current) {
      renderStroke(ctx, stroke);
    }
  }, []);

  // ── Canvas resize ─────────────────────────────────────
  useEffect(() => {
    const container = containerRef.current;
    const canvas = canvasRef.current;
    if (!container || !canvas) return;

    const resize = () => {
      const dpr = window.devicePixelRatio || 1;
      dprRef.current = dpr;
      const rect = container.getBoundingClientRect();
      canvas.width = rect.width * dpr;
      canvas.height = rect.height * dpr;
      canvas.style.width = `${rect.width}px`;
      canvas.style.height = `${rect.height}px`;
      const ctx = canvas.getContext('2d');
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      redrawCanvas();
    };

    resize();
    const ro = new ResizeObserver(resize);
    ro.observe(container);
    return () => ro.disconnect();
  }, [redrawCanvas]);

  // ── Socket listeners ──────────────────────────────────
  useEffect(() => {
    const socket = getSocket();
    if (!socket || !roomId) return;

    // Request existing whiteboard state
    socket.emit('whiteboard_state_request', { roomId });

    const handleStateSync = ({ strokes }) => {
      strokesRef.current = strokes || [];
      undoStackRef.current = [];
      redrawCanvas();
    };

    const handleRemoteDraw = ({ stroke }) => {
      strokesRef.current.push(stroke);
      redrawCanvas();
    };

    const handleRemoteCursor = ({ cursor }) => {
      setRemoteCursors((prev) => ({
        ...prev,
        [cursor.userId]: cursor,
      }));
    };

    const handleRemoteClear = ({ username }) => {
      strokesRef.current = [];
      undoStackRef.current = [];
      redrawCanvas();
      showToast(`${username} cleared the board`);
    };

    const handleRemoteUndo = ({ odStrokeId }) => {
      strokesRef.current = strokesRef.current.filter((s) => s.id !== odStrokeId);
      redrawCanvas();
    };

    const handleRemoteRedo = ({ stroke }) => {
      strokesRef.current.push(stroke);
      redrawCanvas();
    };

    socket.on('whiteboard_state_sync', handleStateSync);
    socket.on('whiteboard_draw', handleRemoteDraw);
    socket.on('whiteboard_cursor', handleRemoteCursor);
    socket.on('whiteboard_clear', handleRemoteClear);
    socket.on('whiteboard_undo', handleRemoteUndo);
    socket.on('whiteboard_redo', handleRemoteRedo);

    return () => {
      socket.off('whiteboard_state_sync', handleStateSync);
      socket.off('whiteboard_draw', handleRemoteDraw);
      socket.off('whiteboard_cursor', handleRemoteCursor);
      socket.off('whiteboard_clear', handleRemoteClear);
      socket.off('whiteboard_undo', handleRemoteUndo);
      socket.off('whiteboard_redo', handleRemoteRedo);
    };
  }, [roomId, redrawCanvas, showToast]);

  // Clean up stale remote cursors
  useEffect(() => {
    const interval = setInterval(() => {
      setRemoteCursors((prev) => {
        const now = Date.now();
        const next = {};
        for (const [uid, cur] of Object.entries(prev)) {
          if (now - (cur.ts || 0) < 5000) next[uid] = cur;
        }
        return next;
      });
    }, 3000);
    return () => clearInterval(interval);
  }, []);

  // ── Pointer → canvas coordinates ─────────────────────
  const getCanvasPos = useCallback((e) => {
    const canvas = canvasRef.current;
    if (!canvas) return { x: 0, y: 0 };
    const rect = canvas.getBoundingClientRect();
    return {
      x: e.clientX - rect.left,
      y: e.clientY - rect.top,
    };
  }, []);

  // ── Emit cursor position ─────────────────────────────
  const emitCursor = useCallback((pos) => {
    const socket = getSocket();
    if (!socket || !roomId) return;
    socket.emit('whiteboard_cursor', {
      roomId,
      cursor: { x: pos.x, y: pos.y, ts: Date.now() },
    });
  }, [roomId]);

  // ── Pointer Events ───────────────────────────────────
  const handlePointerDown = useCallback((e) => {
    const pos = getCanvasPos(e);
    setLocalCursor(pos);

    if (tool === 'text') {
      setTextInput({ x: pos.x, y: pos.y });
      return;
    }

    isDrawingRef.current = true;
    e.target.setPointerCapture(e.pointerId);

    if (tool === 'pen' || tool === 'eraser') {
      currentPointsRef.current = [pos];
    } else {
      shapeStartRef.current = pos;
    }
  }, [tool, getCanvasPos]);

  const handlePointerMove = useCallback((e) => {
    const pos = getCanvasPos(e);
    setLocalCursor(pos);
    emitCursor(pos);

    if (!isDrawingRef.current) return;

    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    const dpr = dprRef.current;

    if (tool === 'pen' || tool === 'eraser') {
      currentPointsRef.current.push(pos);
      // Live preview of current stroke
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      redrawCanvas();
      renderStroke(ctx, {
        tool,
        color: tool === 'eraser' ? '#000' : color,
        size: brushSize,
        opacity: 1,
        points: currentPointsRef.current,
      });
    } else if (shapeStartRef.current) {
      // Live preview for shapes
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      redrawCanvas();
      const start = shapeStartRef.current;
      renderStroke(ctx, {
        tool,
        color,
        size: brushSize,
        opacity: 1,
        x: Math.min(start.x, pos.x),
        y: Math.min(start.y, pos.y),
        w: pos.x - start.x,
        h: pos.y - start.y,
        x1: start.x,
        y1: start.y,
        x2: pos.x,
        y2: pos.y,
      });
    }
  }, [tool, color, brushSize, getCanvasPos, emitCursor, redrawCanvas]);

  const handlePointerUp = useCallback(() => {
    if (!isDrawingRef.current) return;
    isDrawingRef.current = false;

    const socket = getSocket();
    const userId = getCurrentUserId();
    let stroke = null;

    if (tool === 'pen' || tool === 'eraser') {
      if (currentPointsRef.current.length < 2) {
        currentPointsRef.current = [];
        return;
      }
      stroke = {
        id: generateStrokeId(userId),
        tool,
        color: tool === 'eraser' ? '#000' : color,
        size: brushSize,
        opacity: 1,
        points: [...currentPointsRef.current],
        userId,
      };
      currentPointsRef.current = [];
    } else if (shapeStartRef.current) {
      const start = shapeStartRef.current;
      const end = { ...localCursor };
      stroke = {
        id: generateStrokeId(userId),
        tool,
        color,
        size: brushSize,
        opacity: 1,
        x: Math.min(start.x, end.x),
        y: Math.min(start.y, end.y),
        w: end.x - start.x,
        h: end.y - start.y,
        x1: start.x,
        y1: start.y,
        x2: end.x,
        y2: end.y,
        userId,
      };
      shapeStartRef.current = null;
    }

    if (stroke) {
      strokesRef.current.push(stroke);
      undoStackRef.current = []; // Clear redo stack on new draw
      redrawCanvas();
      if (socket && roomId) {
        socket.emit('whiteboard_draw', { roomId, stroke });
      }
    }
  }, [tool, color, brushSize, roomId, localCursor, getCurrentUserId, redrawCanvas]);

  // ── Text submit ───────────────────────────────────────
  const handleTextSubmit = useCallback((text) => {
    if (!text.trim()) {
      setTextInput(null);
      return;
    }

    const socket = getSocket();
    const userId = getCurrentUserId();
    const stroke = {
      id: generateStrokeId(userId),
      tool: 'text',
      color,
      size: brushSize,
      opacity: 1,
      text: text.trim(),
      x: textInput.x,
      y: textInput.y,
      userId,
    };

    strokesRef.current.push(stroke);
    undoStackRef.current = [];
    redrawCanvas();
    setTextInput(null);

    if (socket && roomId) {
      socket.emit('whiteboard_draw', { roomId, stroke });
    }
  }, [color, brushSize, textInput, roomId, getCurrentUserId, redrawCanvas]);

  // ── Undo / Redo ───────────────────────────────────────
  const handleUndo = useCallback(() => {
    const userId = getCurrentUserId();
    // Find last stroke by this user
    const idx = strokesRef.current.findLastIndex((s) => s.userId === userId);
    if (idx === -1) return;

    const removed = strokesRef.current.splice(idx, 1)[0];
    undoStackRef.current.push(removed);
    redrawCanvas();

    const socket = getSocket();
    if (socket && roomId) {
      socket.emit('whiteboard_undo', { roomId, odStrokeId: removed.id });
    }
  }, [roomId, getCurrentUserId, redrawCanvas]);

  const handleRedo = useCallback(() => {
    if (undoStackRef.current.length === 0) return;
    const stroke = undoStackRef.current.pop();
    strokesRef.current.push(stroke);
    redrawCanvas();

    const socket = getSocket();
    if (socket && roomId) {
      socket.emit('whiteboard_redo', { roomId, stroke });
    }
  }, [roomId, redrawCanvas]);

  // ── Clear all ─────────────────────────────────────────
  const handleClear = useCallback(() => {
    strokesRef.current = [];
    undoStackRef.current = [];
    redrawCanvas();
    setShowClearConfirm(false);

    const socket = getSocket();
    if (socket && roomId) {
      socket.emit('whiteboard_clear', { roomId });
    }
    showToast('Board cleared');
  }, [roomId, redrawCanvas, showToast]);

  // ── Export as PNG ─────────────────────────────────────
  const handleExport = useCallback(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;

    // Create a temporary canvas with white background
    const exportCanvas = document.createElement('canvas');
    exportCanvas.width = canvas.width;
    exportCanvas.height = canvas.height;
    const ctx = exportCanvas.getContext('2d');
    const dpr = dprRef.current;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.fillStyle = '#0a0e1a';
    ctx.fillRect(0, 0, exportCanvas.width, exportCanvas.height);

    for (const stroke of strokesRef.current) {
      renderStroke(ctx, stroke);
    }

    const link = document.createElement('a');
    link.download = `whiteboard-${roomId}-${Date.now()}.png`;
    link.href = exportCanvas.toDataURL('image/png');
    link.click();
    showToast('Exported as PNG', 'success');
  }, [roomId, showToast]);

  // ── Keyboard shortcuts ────────────────────────────────
  useEffect(() => {
    const handler = (e) => {
      if (e.target.tagName === 'INPUT' || e.target.tagName === 'TEXTAREA') return;

      if (e.ctrlKey && e.key === 'z') {
        e.preventDefault();
        handleUndo();
      } else if (e.ctrlKey && e.key === 'y') {
        e.preventDefault();
        handleRedo();
      } else if (e.key === 'p') {
        setTool('pen');
      } else if (e.key === 'e') {
        setTool('eraser');
      } else if (e.key === 'l') {
        setTool('line');
      } else if (e.key === 'r') {
        setTool('rect');
      } else if (e.key === 'c' && !e.ctrlKey) {
        setTool('circle');
      } else if (e.key === 't') {
        setTool('text');
      }
    };

    window.addEventListener('keydown', handler);
    return () => window.removeEventListener('keydown', handler);
  }, [handleUndo, handleRedo]);

  // ── Assign cursor colors to remote users ──────────────
  const getCursorColor = useCallback((userId) => {
    let hash = 0;
    for (let i = 0; i < userId.length; i++) {
      hash = userId.charCodeAt(i) + ((hash << 5) - hash);
    }
    return CURSOR_COLORS[Math.abs(hash) % CURSOR_COLORS.length];
  }, []);

  // ═════════════════════════════════════════════════════════
  // Render
  // ═════════════════════════════════════════════════════════

  const toolBtn = (active) =>
    `inline-flex items-center justify-center w-8 h-8 rounded transition-colors duration-state-change cursor-pointer ${
      active ? 'bg-primary text-on-primary' : 'text-slate-400 hover:text-white hover:bg-white/10'
    }`;
  const TOOL_LABELS = { pen: 'Pen', eraser: 'Eraser', line: 'Line', rect: 'Rectangle', circle: 'Circle', text: 'Text' };
  const drawing = onlineUsers.length || Object.keys(remoteCursors).length + 1;

  return (
    <div className="whiteboard-container" ref={containerRef}>
      <canvas
        ref={canvasRef}
        className={`whiteboard-canvas ${tool === 'eraser' ? 'eraser-cursor' : ''}`}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerLeave={handlePointerUp}
        aria-label="Collaborative whiteboard"
        role="img"
      />

      {/* Who is here */}
      <div className="absolute top-gutter-md right-gutter-lg z-20 flex items-center gap-gutter-sm px-gutter-sm py-1 rounded-full bg-slate-900/80 border border-slate-700/60 backdrop-blur-md">
        <div className="flex -space-x-2">
          {onlineUsers.slice(0, 4).map((u) => (
            <Avatar key={u.userId} user={u} size="sm" className="ring-2 ring-slate-900 rounded-full" />
          ))}
        </div>
        <span className="text-label-md text-slate-300 tabular-nums">{drawing} drawing</span>
      </div>

      {/* Remote cursors */}
      <div className="wb-cursors-overlay">
        {Object.entries(remoteCursors).map(([uid, cur]) => (
          <div key={uid} className="wb-remote-cursor" style={{ left: cur.x, top: cur.y, '--cursor-color': getCursorColor(uid) }}>
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="var(--cursor-color)" strokeWidth="2.5" strokeLinejoin="round" aria-hidden="true">
              <path d="M12 3 4 21l8-4 8 4-8-18z" />
            </svg>
            <span className="wb-remote-cursor-label">{cur.username}</span>
          </div>
        ))}
      </div>

      {tool === 'eraser' && (
        <div className="wb-eraser-cursor" style={{ left: localCursor.x, top: localCursor.y, width: brushSize * 4, height: brushSize * 4 }} />
      )}

      {/* Notices (board full, cleared, exported…) */}
      {toast && (
        <div
          role="status"
          className={`absolute top-gutter-xl left-1/2 -translate-x-1/2 z-30 flex items-center gap-gutter-sm px-gutter-md py-1.5 rounded-md border text-body-sm shadow-lg animate-surface-enter ${
            toast.tone === 'warning'
              ? 'bg-[#451a03]/95 border-warning/60 text-[#fde68a]'
              : 'bg-[#1e293b]/95 border-white/10 text-slate-100'
          }`}
        >
          <Icon
            name={toast.tone === 'warning' ? 'alert-triangle' : toast.tone === 'success' ? 'check-circle' : 'eraser'}
            className={`w-4 h-4 ${toast.tone === 'warning' ? 'text-warning' : toast.tone === 'success' ? 'text-online' : 'text-slate-400'}`}
          />
          {toast.msg}
        </div>
      )}

      {/* Floating toolbar */}
      <div
        role="toolbar"
        aria-label="Whiteboard tools"
        className="absolute bottom-gutter-lg left-1/2 -translate-x-1/2 z-20 max-w-[calc(100%-32px)] overflow-x-auto flex items-center gap-gutter-xs p-gutter-xs rounded-md bg-slate-900/85 border border-slate-700/60 backdrop-blur-md shadow-2xl"
      >
        {['pen', 'eraser', 'line', 'rect', 'circle', 'text'].map((t) => (
          <button
            key={t}
            type="button"
            className={toolBtn(tool === t)}
            onClick={() => {
              setTool(t);
              setShowColorPicker(false);
            }}
            title={`${TOOL_LABELS[t]} (${t[0]})`}
            aria-label={TOOL_LABELS[t]}
            aria-pressed={tool === t}
          >
            <span className="w-4 h-4 [&>svg]:w-4 [&>svg]:h-4">{Icons[t]}</span>
          </button>
        ))}

        <span className="w-px h-6 bg-slate-700 mx-gutter-xs shrink-0" aria-hidden="true" />

        <div className="flex items-center gap-1.5 px-1">
          {QUICK_COLORS.map((c) => (
            <button
              key={c}
              type="button"
              onClick={() => {
                setColor(c);
                setShowColorPicker(false);
              }}
              className={`w-6 h-6 rounded-full shrink-0 cursor-pointer transition-transform hover:scale-110 ${color === c ? 'ring-2 ring-white ring-offset-2 ring-offset-slate-900' : ''}`}
              style={{ backgroundColor: c }}
              title={`Colour ${c}`}
              aria-label={`Colour ${c}`}
              aria-pressed={color === c}
            />
          ))}
          <div className="relative">
            <button
              type="button"
              onClick={() => setShowColorPicker(!showColorPicker)}
              className={`w-6 h-6 rounded-full shrink-0 cursor-pointer border-2 border-dashed border-slate-500 flex items-center justify-center text-slate-300 hover:text-white ${
                !QUICK_COLORS.includes(color) ? 'ring-2 ring-white ring-offset-2 ring-offset-slate-900' : ''
              }`}
              style={!QUICK_COLORS.includes(color) ? { backgroundColor: color } : undefined}
              title="More colours"
              aria-label="More colours"
              aria-expanded={showColorPicker}
            >
              {QUICK_COLORS.includes(color) && <Icon name="plus" className="w-3 h-3" />}
            </button>
            {showColorPicker && (
              <div className="absolute bottom-full mb-gutter-sm left-1/2 -translate-x-1/2 p-gutter-sm rounded-md bg-slate-900 border border-slate-700 shadow-2xl grid grid-cols-6 gap-1.5 w-max animate-surface-enter">
                {COLORS.map((c) => (
                  <button
                    key={c}
                    type="button"
                    className={`w-6 h-6 rounded-full cursor-pointer hover:scale-110 transition-transform ${color === c ? 'ring-2 ring-white' : ''}`}
                    style={{ backgroundColor: c }}
                    onClick={() => {
                      setColor(c);
                      setShowColorPicker(false);
                    }}
                    aria-label={`Colour ${c}`}
                  />
                ))}
                <input
                  type="color"
                  value={color}
                  onChange={(e) => {
                    setColor(e.target.value);
                    setShowColorPicker(false);
                  }}
                  className="col-span-6 w-full h-7 rounded-sm cursor-pointer bg-transparent border-0"
                  title="Custom colour"
                  aria-label="Custom colour"
                />
              </div>
            )}
          </div>
        </div>

        <span className="w-px h-6 bg-slate-700 mx-gutter-xs shrink-0" aria-hidden="true" />

        <label className="flex items-center gap-gutter-sm px-1 text-label-md text-slate-400 shrink-0">
          Size
          <input
            type="range"
            className="wc-range w-20"
            min="1"
            max="30"
            value={brushSize}
            onChange={(e) => setBrushSize(Number(e.target.value))}
            style={{ '--wc-progress': `${((brushSize - 1) / 29) * 100}%` }}
            aria-valuetext={`${brushSize} pixels`}
          />
          <span className="w-5 text-mono-sm font-mono text-slate-300 tabular-nums">{brushSize}</span>
        </label>

        <span className="w-px h-6 bg-slate-700 mx-gutter-xs shrink-0" aria-hidden="true" />

        <button type="button" className={toolBtn(false)} onClick={handleUndo} title="Undo (Ctrl+Z)" aria-label="Undo">
          <Icon name="undo" className="w-4 h-4" />
        </button>
        <button type="button" className={toolBtn(false)} onClick={handleRedo} title="Redo (Ctrl+Y)" aria-label="Redo">
          <Icon name="redo" className="w-4 h-4" />
        </button>

        {canClear && (
          <button type="button" onClick={() => setShowClearConfirm(true)} title="Clear board" className="shrink-0 px-gutter-sm h-8 rounded text-label-md text-[#fecaca] hover:bg-red-500/15 cursor-pointer whitespace-nowrap">
            Clear board
          </button>
        )}
        <button type="button" onClick={handleExport} title="Export as PNG" className="shrink-0 inline-flex items-center gap-1.5 px-gutter-md h-8 rounded bg-primary text-on-primary hover:bg-brand-indigo text-label-md cursor-pointer whitespace-nowrap">
          <Icon name="download" className="w-4 h-4" />
          Export PNG
        </button>
      </div>

      {textInput && (
        <div className="wb-text-input-overlay" style={{ left: textInput.x, top: textInput.y }}>
          <textarea
            className="wb-text-input"
            style={{ color, fontSize: brushSize * 4 || 16 }}
            autoFocus
            rows={1}
            aria-label="Whiteboard text"
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey) {
                e.preventDefault();
                handleTextSubmit(e.target.value);
              } else if (e.key === 'Escape') {
                setTextInput(null);
              }
            }}
            onBlur={(e) => handleTextSubmit(e.target.value)}
            placeholder="Type here…"
          />
        </div>
      )}

      {showClearConfirm && (
        <Modal title="Clear whiteboard?" description="This erases everything for everyone in the room. It cannot be undone." icon="trash" iconTone="danger" onClose={() => setShowClearConfirm(false)}>
          <div className="flex justify-end gap-gutter-sm">
            <button type="button" onClick={() => setShowClearConfirm(false)} className={btn.ghost}>
              Cancel
            </button>
            <button type="button" onClick={handleClear} className={`${btn.danger} py-1.5 text-label-md`}>
              Clear all
            </button>
          </div>
        </Modal>
      )}
    </div>
  );
}
