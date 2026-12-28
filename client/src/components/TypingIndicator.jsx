/** "Alice and Bob are typing…" with three pulsing dots. Keeps its height so the feed doesn't jump. */
export default function TypingIndicator({ users = [] }) {
  const names = users.map((u) => u.username);
  let text = '';
  if (names.length === 1) text = `${names[0]} is typing…`;
  else if (names.length === 2) text = `${names[0]} and ${names[1]} are typing…`;
  else if (names.length > 2) text = `${names[0]}, ${names[1]} and ${names.length - 2} more are typing…`;

  return (
    <div className="h-5 flex items-center gap-gutter-sm text-label-md text-on-surface-variant" aria-live="polite">
      {text && (
        <>
          <span className="flex items-center gap-1" aria-hidden="true">
            {[0, 150, 300].map((d) => (
              <span key={d} className="w-1.5 h-1.5 rounded-full bg-brand-indigo animate-bounce" style={{ animationDelay: `${d}ms` }} />
            ))}
          </span>
          <span>{text}</span>
        </>
      )}
    </div>
  );
}
