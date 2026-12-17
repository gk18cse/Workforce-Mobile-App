import type { ReactNode } from 'react';
import { Link, Navigate, Outlet, useLocation } from 'react-router-dom';
import { LoadingIndicator } from '../components/ui/LoadingIndicator';
import { useAuth } from '../features/auth/useAuth';
import type { UserRole } from '../types/auth';

interface GuardProps {
  allowedRoles?: UserRole[];
  unauthorizedRedirectTo?: string;
  children?: ReactNode;
}

export function ProtectedRoute({
  allowedRoles,
  unauthorizedRedirectTo,
  children,
}: GuardProps) {
  const { status, user } = useAuth();
  const location = useLocation();

  if (status === 'loading') {
    return <LoadingIndicator fullScreen label="Authenticating session..." />;
  }

  if (status !== 'authenticated' || !user) {
    return <Navigate to="/login" state={{ from: location }} replace />;
  }

  if (allowedRoles && !allowedRoles.includes(user.role)) {
    if (unauthorizedRedirectTo) {
      return <Navigate to={unauthorizedRedirectTo} state={{ deniedFrom: location.pathname }} replace />;
    }

    return (
      <main className="min-h-screen bg-background text-foreground flex flex-col items-center justify-center p-6 text-center">
        <div className="w-16 h-16 rounded-full bg-secondary text-muted-foreground flex items-center justify-center mb-4 border border-border text-2xl font-bold font-sratome">
          !
        </div>
        <h2 className="text-xl font-bold font-sratome uppercase tracking-wider mb-2">
          Access Restricted
        </h2>
        <p className="text-muted-foreground max-w-md mb-6 text-xs font-sans">
          Your current role (<span className="text-foreground font-semibold">{user.role}</span>)
          does not have permission to view this section.
        </p>
        <Link
          to="/dashboard"
          className="px-4 py-2 rounded-xl bg-primary text-white text-xs font-semibold hover:bg-[#125656] transition-colors"
        >
          Return to Dashboard
        </Link>
      </main>
    );
  }

  return children ? <>{children}</> : <Outlet />;
}

export function GuestOnlyRoute({ children }: { children: ReactNode }) {
  const { status } = useAuth();

  if (status === 'loading') {
    return <LoadingIndicator fullScreen label="Checking session..." />;
  }

  if (status === 'authenticated') {
    return <Navigate to="/dashboard" replace />;
  }

  return <>{children}</>;
}
