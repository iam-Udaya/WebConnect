import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import MessageInput from './MessageInput';

describe('MessageInput', () => {
  it('submits message on Enter key press', () => {
    const onSend = vi.fn();
    render(<MessageInput onSend={onSend} />);

    const textarea = screen.getByPlaceholderText(/type a message/i);
    fireEvent.change(textarea, { target: { value: 'Hello team!', selectionStart: 11 } });
    fireEvent.keyDown(textarea, { key: 'Enter', shiftKey: false });

    expect(onSend).toHaveBeenCalledWith('Hello team!', '', '', '');
  });

  it('shows @mention autocomplete popup and inserts selected username', () => {
    const onSend = vi.fn();
    const mentionUsers = [
      { _id: 'u2', username: 'bob', isOnline: true },
      { _id: 'u3', username: 'charlie', isOnline: false },
    ];

    render(<MessageInput onSend={onSend} mentionUsers={mentionUsers} />);
    const textarea = screen.getByPlaceholderText(/type a message/i);

    fireEvent.change(textarea, { target: { value: 'Hi @bo', selectionStart: 6 } });
    expect(screen.getByRole('listbox', { name: /mention a user/i })).toBeInTheDocument();

    fireEvent.keyDown(textarea, { key: 'Enter' });
    expect(textarea.value).toBe('Hi @bob ');
    expect(onSend).not.toHaveBeenCalled();
  });
});
