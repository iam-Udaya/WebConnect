import React from 'react';

export default function Logo({ size = 'md', showText = true, className = '' }) {
  // Size configuration for icon box and text
  const sizeMap = {
    sm: { box: 'w-8 h-8', iconSize: 32, text: 'text-lg', gap: 'gap-2' },
    md: { box: 'w-10 h-10', iconSize: 40, text: 'text-xl', gap: 'gap-2.5' },
    lg: { box: 'w-14 h-14', iconSize: 56, text: 'text-3xl', gap: 'gap-3.5' },
  };

  const currentSize = sizeMap[size] || sizeMap.md;

  return (
    <div className={`inline-flex items-center ${currentSize.gap} group select-none ${className}`}>
      {/* Icon Badge Container */}
      <div className={`relative flex-shrink-0 flex items-center justify-center ${currentSize.box}`}>
        {/* Subtle Ambient Glow */}
        <div className="absolute -inset-1 rounded-xl bg-gradient-to-r from-indigo-500 via-sky-400 to-emerald-400 opacity-40 blur-sm group-hover:opacity-80 group-hover:blur-md transition-all duration-300" />

        {/* SVG Badge Box */}
        <div className="relative w-full h-full rounded-xl bg-slate-950 border border-slate-700/80 p-1.5 flex items-center justify-center shadow-lg shadow-indigo-950/60 group-hover:border-emerald-500/60 transition-colors duration-300 overflow-hidden">
          <svg
            viewBox="0 0 100 100"
            fill="none"
            xmlns="http://www.w3.org/2000/svg"
            className="w-full h-full transform group-hover:scale-105 transition-transform duration-300"
            style={{ maxWidth: '100%', maxHeight: '100%' }}
          >
            <defs>
              <linearGradient id="wc-gradient-main" x1="0%" y1="0%" x2="100%" y2="100%">
                <stop offset="0%" stopColor="#6366f1" />
                <stop offset="50%" stopColor="#3b82f6" />
                <stop offset="100%" stopColor="#10b981" />
              </linearGradient>

              <linearGradient id="wc-gradient-accent" x1="100%" y1="0%" x2="0%" y2="100%">
                <stop offset="0%" stopColor="#34d399" />
                <stop offset="100%" stopColor="#818cf8" />
              </linearGradient>
            </defs>

            {/* Stylized 'W' Monogram */}
            <path
              d="M 18 28 L 32 72 L 48 40 L 60 72 L 72 40"
              stroke="url(#wc-gradient-main)"
              strokeWidth="11"
              strokeLinecap="round"
              strokeLinejoin="round"
            />

            {/* Stylized 'C' Arc */}
            <path
              d="M 82 32 C 68 16, 42 18, 42 42 C 42 66, 68 70, 82 56"
              stroke="url(#wc-gradient-accent)"
              strokeWidth="9"
              strokeLinecap="round"
              opacity="0.9"
            />

            {/* Network Connection Nodes */}
            <circle cx="18" cy="28" r="5" fill="#818cf8" />
            <circle cx="72" cy="40" r="5" fill="#34d399" />
            <circle cx="82" cy="32" r="4.5" fill="#10b981" />
            <circle cx="82" cy="56" r="4.5" fill="#6366f1" />
          </svg>
        </div>
      </div>

      {/* Brand Typography */}
      {showText && (
        <span className={`font-bold tracking-tight text-white leading-none ${currentSize.text} flex items-center`}>
          Web<span className="bg-gradient-to-r from-indigo-400 via-sky-400 to-emerald-400 bg-clip-text text-transparent ml-0.5">Connect</span>
        </span>
      )}
    </div>
  );
}
