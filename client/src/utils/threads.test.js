import { describe, it, expect } from 'vitest';
import { replyTarget } from './threads';

const ME = 'a'.repeat(24);
const THEM = 'b'.repeat(24);
const ROOM = 'c'.repeat(24);

describe('replyTarget (B4)', () => {
  it('replies in a room go to that room', () => {
    expect(replyTarget({ room: ROOM, sender: { _id: THEM } }, ME)).toEqual({ roomId: ROOM });
    expect(replyTarget({ room: { _id: ROOM, name: 'x' }, sender: { _id: ME } }, ME)).toEqual({ roomId: ROOM });
  });

  it('replying to a DM I sent goes to its recipient', () => {
    expect(replyTarget({ sender: { _id: ME }, recipient: THEM }, ME)).toEqual({ recipientId: THEM });
  });

  it('replying to a DM someone sent me goes back to them, not to myself', () => {
    expect(replyTarget({ sender: { _id: THEM }, recipient: ME }, ME)).toEqual({ recipientId: THEM });
  });

  it('works with live payloads that only carry recipientId', () => {
    expect(replyTarget({ sender: { _id: ME }, recipientId: THEM }, ME)).toEqual({ recipientId: THEM });
    expect(replyTarget({ sender: { _id: THEM }, recipientId: ME }, ME)).toEqual({ recipientId: THEM });
  });

  it('never targets myself or nothing', () => {
    expect(replyTarget({ sender: { _id: ME }, recipient: ME }, ME)).toBeNull();
    expect(replyTarget(null, ME)).toBeNull();
  });
});
