const SOUND_STORAGE_KEY = 'webconnect_sounds';

export function isSoundEnabled() {
  try {
    const val = localStorage.getItem(SOUND_STORAGE_KEY);
    return val === null ? true : val === 'true';
  } catch {
    return true;
  }
}

export function setSoundEnabled(enabled) {
  try {
    localStorage.setItem(SOUND_STORAGE_KEY, String(Boolean(enabled)));
  } catch {
    // Ignore storage errors
  }
}

function playTone(notes) {
  if (!isSoundEnabled()) return;
  try {
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const now = ctx.currentTime;

    notes.forEach(({ freq, delay = 0, duration = 0.16, gain = 0.06, type = 'sine' }) => {
      const osc = ctx.createOscillator();
      const g = ctx.createGain();
      osc.type = type;
      osc.frequency.setValueAtTime(freq, now + delay);
      g.gain.setValueAtTime(gain, now + delay);
      g.gain.exponentialRampToValueAtTime(0.001, now + delay + duration);
      osc.connect(g);
      g.connect(ctx.destination);
      osc.start(now + delay);
      osc.stop(now + delay + duration);
    });
  } catch {
    // Ignore browser autoplay restrictions
  }
}

export function playSentSound() {
  playTone([{ freq: 520, delay: 0, duration: 0.1, gain: 0.04 }]);
}

export function playReceivedSound() {
  playTone([{ freq: 660, delay: 0, duration: 0.16, gain: 0.05 }]);
}

export function playMentionSound() {
  playTone([
    { freq: 587.33, delay: 0, duration: 0.22, gain: 0.08 },
    { freq: 880, delay: 0.11, duration: 0.25, gain: 0.08 },
  ]);
}
