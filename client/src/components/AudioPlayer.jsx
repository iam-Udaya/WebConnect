import { useState, useRef, useEffect } from 'react';
import Icon from './Icon';

export default function AudioPlayer({ src, fileName, onError }) {
  const audioRef = useRef(null);
  const [isPlaying, setIsPlaying] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [playbackRate, setPlaybackRate] = useState(1);

  useEffect(() => {
    const audio = audioRef.current;
    if (!audio) return;

    const onTimeUpdate = () => setCurrentTime(audio.currentTime);
    const onLoadedMetadata = () => setDuration(audio.duration || 0);
    const onEnded = () => {
      setIsPlaying(false);
      setCurrentTime(0);
    };

    audio.addEventListener('timeupdate', onTimeUpdate);
    audio.addEventListener('loadedmetadata', onLoadedMetadata);
    audio.addEventListener('ended', onEnded);

    return () => {
      audio.removeEventListener('timeupdate', onTimeUpdate);
      audio.removeEventListener('loadedmetadata', onLoadedMetadata);
      audio.removeEventListener('ended', onEnded);
    };
  }, []);

  const togglePlay = () => {
    const audio = audioRef.current;
    if (!audio) return;

    if (isPlaying) {
      audio.pause();
      setIsPlaying(false);
    } else {
      audio.play().then(() => setIsPlaying(true)).catch(console.error);
    }
  };

  const handleSeek = (e) => {
    const audio = audioRef.current;
    if (!audio) return;
    const seekTime = Number(e.target.value);
    audio.currentTime = seekTime;
    setCurrentTime(seekTime);
  };

  const cyclePlaybackRate = () => {
    const audio = audioRef.current;
    if (!audio) return;
    const rates = [1, 1.5, 2];
    const nextRate = rates[(rates.indexOf(playbackRate) + 1) % rates.length];
    audio.playbackRate = nextRate;
    setPlaybackRate(nextRate);
  };

  const formatTime = (seconds) => {
    if (isNaN(seconds) || seconds < 0) return '0:00';
    const mins = Math.floor(seconds / 60);
    const secs = Math.floor(seconds % 60);
    return `${mins}:${secs < 10 ? '0' : ''}${secs}`;
  };

  const progressPercent = duration > 0 ? (currentTime / duration) * 100 : 0;

  return (
    <div className="inline-flex items-center gap-gutter-md p-gutter-sm pr-gutter-md rounded-md bg-surface-container border border-outline-variant/60 min-w-[260px] max-w-[384px]">
      <audio ref={audioRef} src={src} preload="metadata" onError={onError} />
      <button
        type="button"
        onClick={togglePlay}
        className="w-8 h-8 rounded-full bg-primary text-on-primary hover:bg-brand-indigo flex items-center justify-center shrink-0 transition-colors duration-state-change cursor-pointer"
        aria-label={`${isPlaying ? 'Pause' : 'Play'} ${fileName || 'voice message'}`}
      >
        <Icon name={isPlaying ? 'pause' : 'play'} className={`w-3.5 h-3.5 ${isPlaying ? '' : 'ml-0.5'}`} filled strokeWidth={0} />
      </button>
      <div className="flex-1 flex flex-col gap-1 min-w-0">
        <input
          type="range"
          min={0}
          max={duration || 100}
          step="0.1"
          value={currentTime}
          onChange={handleSeek}
          aria-label="Seek"
          className="wc-range w-full"
          style={{ '--wc-progress': `${progressPercent}%` }}
        />
        <span className="text-mono-sm font-mono text-on-surface-variant tabular-nums">
          {formatTime(currentTime)} / {formatTime(duration)}
        </span>
      </div>
      <button
        type="button"
        onClick={cyclePlaybackRate}
        className="px-1.5 py-0.5 rounded-sm bg-surface-high/70 text-on-surface text-mono-sm font-mono hover:bg-surface-high cursor-pointer"
        title="Change playback speed"
        aria-label={`Playback speed ${playbackRate}x`}
      >
        {playbackRate}x
      </button>
    </div>
  );
}
