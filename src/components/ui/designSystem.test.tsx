import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { AppProviders } from '../../app/providers';
import { AuthLayout } from '../../features/auth/components/AuthLayout';
import indexCss from '../../index.css?raw';
import { ThemeProvider } from '../../app/ThemeProvider';
import { useTheme } from '../../app/useTheme';
import { AnimatedBackground } from './AnimatedBackground';
import { Badge } from './Badge';
import { Button } from './Button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from './Card';
import { AlertBanner, FormError } from './FormError';
import { Input } from './Input';
import { LoadingIndicator } from './LoadingIndicator';
import { Modal } from './Modal';
import { ThemeToggle } from './ThemeToggle';
import { ToastProvider } from './Toast';
import { useToast } from './useToast';

function ThemeProbe() {
  const { theme, resolvedTheme, setTheme } = useTheme();
  return (
    <div>
      <span data-testid="theme-state">{`${theme}:${resolvedTheme}`}</span>
      <button type="button" onClick={() => setTheme('system')}>
        Use system
      </button>
    </div>
  );
}

function ToastTrigger() {
  const { showSuccess, showError } = useToast();
  return (
    <div>
      <button type="button" onClick={() => showSuccess('Saved', 'Settings updated')}>
        Trigger Success
      </button>
      <button type="button" onClick={() => showError('Failed', 'Invalid input')}>
        Trigger Error
      </button>
    </div>
  );
}

describe('Original WorkFlow Pro Design System & Reusable UI Components', () => {
  beforeEach(() => {
    window.localStorage.clear();
    document.documentElement.classList.remove('light', 'dark');
  });

  it('preserves exact light and dark theme CSS design tokens, typography, and soft neumorphism utilities', () => {
    const css = indexCss;

    // Light theme exact tokens
    expect(css).toContain('--background: #F4EFE5');
    expect(css).toContain('--card: #F8F5EE');
    expect(css).toContain('--primary: #176B6B');
    expect(css).toContain('--secondary: #EBE5D8');
    expect(css).toContain('--foreground: #292929');
    expect(css).toContain('--muted-foreground: #77736B');
    expect(css).toContain('--border: #DDD7CB');
    expect(css).toContain('--muted-teal: #438A87');
    expect(css).toContain('--success: #2E7D5E');
    expect(css).toContain('--warning: #C88A2E');
    expect(css).toContain('--error: #C25B4E');

    // Dark theme exact tokens
    expect(css).toContain('--background: #181D1D');
    expect(css).toContain('--card: #222928');
    expect(css).toContain('--primary: #2DA19E');
    expect(css).toContain('--secondary: #2C3534');
    expect(css).toContain('--foreground: #F4EFE5');
    expect(css).toContain('--border: #35403F');

    // Typography & soft neumorphism rules
    expect(css).toContain('Plus Jakarta Sans');
    expect(css).toContain("@font-face");
    expect(css).toContain("font-family: 'SRATOME'");
    expect(css).toContain('.neu-card');
    expect(css).toContain('.neu-inset');
    expect(css).toContain('.neu-raised');
  });

  it('toggles between light, dark, and system themes and persists non-sensitive UI preference', async () => {
    const user = userEvent.setup();
    render(
      <ThemeProvider defaultTheme="light">
        <ThemeToggle />
        <ThemeProbe />
      </ThemeProvider>
    );

    expect(document.documentElement.classList.contains('light')).toBe(true);
    expect(screen.getByTestId('theme-state')).toHaveTextContent('light:light');

    const toggle = screen.getByRole('button', { name: /toggle theme/i });
    await user.click(toggle);
    expect(document.documentElement.classList.contains('dark')).toBe(true);
    expect(window.localStorage.getItem('wf_theme')).toBe('dark');
    expect(screen.getByTestId('theme-state')).toHaveTextContent('dark:dark');

    await user.click(toggle);
    expect(document.documentElement.classList.contains('light')).toBe(true);
    expect(window.localStorage.getItem('wf_theme')).toBe('light');

    await user.click(screen.getByRole('button', { name: /use system/i }));
    expect(screen.getByTestId('theme-state')).toHaveTextContent('system:light');
  });

  it('renders Button, Input, Card, Badge, Modal, Toast, LoadingIndicator, FormError, and AnimatedBackground cleanly', async () => {
    const user = userEvent.setup();
    const onClose = vi.fn();

    render(
      <ToastProvider>
        <AnimatedBackground />
        <Card variant="raised">
          <CardHeader>
            <CardTitle>WorkFlow Panel</CardTitle>
            <CardDescription>Soft neumorphic surface</CardDescription>
          </CardHeader>
          <CardContent className="space-y-3">
            <Badge variant="brand">ADMIN</Badge>
            <Button variant="primary" isLoading>
              Saving
            </Button>
            <Input id="demo-input" label="Workspace" error="Required field" />
            <FormError message="Inline form feedback" />
            <AlertBanner variant="info" message="Information alert" />
            <LoadingIndicator label="Loading data..." />
            <ToastTrigger />
            <Modal isOpen title="Confirm Action" onClose={onClose}>
              <p>Modal content</p>
            </Modal>
          </CardContent>
        </Card>
      </ToastProvider>
    );

    expect(screen.getByText('WorkFlow Panel')).toBeInTheDocument();
    expect(screen.getByText('ADMIN')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /saving/i })).toBeDisabled();
    expect(screen.getByLabelText(/workspace/i)).toHaveAttribute('aria-invalid', 'true');
    expect(screen.getByText('Inline form feedback')).toBeInTheDocument();
    expect(screen.getByText('Loading data...')).toBeInTheDocument();
    expect(screen.getByRole('dialog')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: /close modal/i }));
    expect(onClose).toHaveBeenCalledTimes(1);

    await user.click(screen.getByRole('button', { name: /trigger success/i }));
    expect(await screen.findByText('Saved')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: /trigger error/i }));
    expect(await screen.findByText('Failed')).toBeInTheDocument();
  });

  it('preserves responsive AuthLayout sizing and mobile-friendly header classes', () => {
    const { container } = render(
      <AppProviders>
        <MemoryRouter>
          <AuthLayout viewKey="resp-check" title="Sign In" subtitle="Responsive check">
            <div>Form Body</div>
          </AuthLayout>
        </MemoryRouter>
      </AppProviders>
    );

    const cardContainer = container.querySelector('.max-w-\\[460px\\]');
    expect(cardContainer).not.toBeNull();
    const headerSubtitle = screen.getByText(/workforce activity & workflow management/i);
    expect(headerSubtitle.className).toContain('hidden sm:block');
  });
});
