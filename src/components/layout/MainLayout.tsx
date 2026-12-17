import { useState, type ReactNode } from 'react';
import { Outlet } from 'react-router-dom';
import { useAuth } from '../../features/auth/useAuth';
import { useNotifications } from '../../features/notifications/useNotifications';
import { AnimatedBackground } from '../ui/AnimatedBackground';
import { MobileBottomNav } from './MobileBottomNav';
import { Navbar } from './Navbar';
import { Sidebar } from './Sidebar';

interface MainLayoutProps {
  children?: ReactNode;
}

export function MainLayout({ children }: MainLayoutProps) {
  const [mobileSidebarOpen, setMobileSidebarOpen] = useState(false);
  const { user } = useAuth();
  const { data: notificationsData } = useNotifications(6);
  const role = user?.role ?? 'EMPLOYEE';
  const unreadNotifications = notificationsData?.unreadCount;

  return (
    <div className="relative min-h-screen flex bg-background text-foreground font-sans antialiased selection:bg-primary selection:text-white transition-colors duration-200 overflow-x-hidden pt-[env(safe-area-inset-top)]">
      {/* Subtle animated silk-wave backdrop */}
      <AnimatedBackground />

      {/* Desktop Sidebar (lg+) */}
      <div className="hidden lg:block shrink-0">
        <Sidebar unreadNotifications={unreadNotifications} />
      </div>

      {/* Mobile Navigation Drawer (< lg) */}
      {mobileSidebarOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Mobile Navigation Menu"
          className="fixed inset-0 z-50 lg:hidden"
        >
          <div
            className="fixed inset-0 bg-black/40 backdrop-blur-xs transition-opacity"
            onClick={() => setMobileSidebarOpen(false)}
          />
          <div className="fixed inset-y-0 left-0 w-72 max-w-[85vw] bg-card shadow-2xl z-50">
            <Sidebar
              unreadNotifications={unreadNotifications}
              onCloseMobile={() => setMobileSidebarOpen(false)}
            />
          </div>
        </div>
      )}

      {/* Main Content Area */}
      <div className="flex-1 flex flex-col min-w-0 bg-transparent relative z-10">
        <Navbar onToggleMobile={() => setMobileSidebarOpen(true)} />
        <main className="flex-1 p-4 sm:p-6 md:p-8 pb-24 lg:pb-8 max-w-7xl w-full mx-auto space-y-6 sm:space-y-8 overflow-y-auto">
          {children ?? <Outlet />}
        </main>
      </div>

      {/* Mobile & Capacitor Android Bottom Navigation Bar */}
      <MobileBottomNav
        role={role}
        unreadNotifications={unreadNotifications}
        onOpenDrawer={() => setMobileSidebarOpen(true)}
      />
    </div>
  );
}
