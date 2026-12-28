import { describe, it, expect } from 'vitest';
import { formatRelativeTime } from './time';

describe('formatRelativeTime', () => {
  const now = new Date('2026-03-10T12:00:00').getTime();
  it('uses short relative labels for recent times', () => {
    expect(formatRelativeTime(now - 10_000, now)).toBe('Just now');
    expect(formatRelativeTime(now - 5 * 60_000, now)).toBe('5m ago');
    expect(formatRelativeTime(now - 3 * 3600_000, now)).toBe('3h ago');
  });
  it('labels yesterday and older dates', () => {
    expect(formatRelativeTime(new Date('2026-03-09T14:02:00'), now)).toMatch(/^Yesterday, /);
    expect(formatRelativeTime(new Date('2026-03-01T09:30:00'), now)).toMatch(/Mar/);
  });
  it('returns an empty string for bad input', () => {
    expect(formatRelativeTime('not a date', now)).toBe('');
  });
});
