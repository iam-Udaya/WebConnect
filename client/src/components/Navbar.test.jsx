import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { ThemeProvider } from '../context/ThemeContext';
import Navbar from './Navbar';

vi.mock('../context/AuthContext', () => ({
  useAuth: () => ({
    user: { _id: 'u1', username: 'alice', avatar: '' },
    logout: vi.fn(),
  }),
}));

describe('Navbar', () => {
  it('renders room name, user, theme switcher, and sound toggle', () => {
    render(
      <ThemeProvider>
        <MemoryRouter>
          <Navbar roomName="general" />
        </MemoryRouter>
      </ThemeProvider>
    );

    expect(screen.getByText(/# general/i)).toBeInTheDocument();
    expect(screen.getByText('alice')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /change theme/i }));
    const lightBtn = screen.getByTitle('Theme: Light');
    fireEvent.click(lightBtn);
    expect(document.documentElement.dataset.theme).toBe('light');

    const soundBtn = screen.getByTitle(/chat sound effects/i);
    fireEvent.click(soundBtn);
    expect(soundBtn).toHaveAttribute('aria-pressed', 'false');
  });
});
