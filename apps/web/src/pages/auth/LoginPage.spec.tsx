import { describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { LoginPage } from './LoginPage';

const mockLogin = vi.fn();

vi.mock('@/features/auth/AuthContext', () => ({
  useAuth: () => ({
    isAuthenticated: false,
    login: mockLogin,
  }),
}));

describe('LoginPage', () => {
  it('validates email and submits credentials', async () => {
    const user = userEvent.setup();
    mockLogin.mockResolvedValue(undefined);

    render(
      <MemoryRouter>
        <LoginPage />
      </MemoryRouter>,
    );

    await user.type(screen.getByLabelText(/email/i), 'owner@demo-shop.test');
    await user.type(screen.getByLabelText(/password/i), 'TestPassword123!');
    await user.type(screen.getByLabelText(/shop slug/i), 'demo-shop');
    await user.click(screen.getByRole('button', { name: /sign in/i }));

    await waitFor(() => {
      expect(mockLogin).toHaveBeenCalledWith({
        email: 'owner@demo-shop.test',
        password: 'TestPassword123!',
        tenantSlug: 'demo-shop',
      });
    });
  });
});
