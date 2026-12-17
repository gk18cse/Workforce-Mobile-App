import {
  AlertTriangle,
  Bell,
  Building2,
  CheckCheck,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  HelpCircle,
  LogOut,
  Menu,
  Settings,
  Shield,
} from 'lucide-react';
import { useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { useAuth } from '../../features/auth/useAuth';
import { useNotifications } from '../../features/notifications/useNotifications';
import { Badge } from '../ui/Badge';
import { Button } from '../ui/Button';
import { LoadingIndicator } from '../ui/LoadingIndicator';
import { Modal } from '../ui/Modal';
import { ThemeToggle } from '../ui/ThemeToggle';
import { getPageMeta } from './navigationConfig';

interface NavbarProps {
  onToggleMobile?: () => void;
}

function formatRelativeTime(isoString: string): string {
  const date = new Date(isoString);
  if (Number.isNaN(date.getTime())) {
    return '';
  }
  const diffMs = Date.now() - date.getTime();
  const minutes = Math.floor(diffMs / 60_000);
  if (minutes < 1) return 'Just now';
  if (minutes < 60) return `${minutes}m ago`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours}h ago`;
  return date.toLocaleDateString();
}

export function Navbar({ onToggleMobile }: NavbarProps) {
  const { user, signOut } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const {
    data: notificationsData,
    isLoading: notificationsLoading,
    isError: notificationsError,
    refetch: refetchNotifications,
    markRead,
    markAllRead,
    isMarkingRead,
  } = useNotifications(6);

  const [showNotifications, setShowNotifications] = useState(false);
  const [showAccountMenu, setShowAccountMenu] = useState(false);
  const [showHelpModal, setShowHelpModal] = useState(false);

  const meta = getPageMeta(location.pathname, user?.role);
  const unreadCount = notificationsData?.unreadCount ?? 0;
  const notifications = notificationsData?.items ?? [];

  const formattedRole = user?.role
    ? user.role.charAt(0).toUpperCase() + user.role.slice(1).toLowerCase()
    : 'Member';

  const handleLogout = async () => {
    setShowAccountMenu(false);
    await signOut();
    navigate('/login', { replace: true });
  };

  return (
    <>
      <header className="h-16 bg-card/90 backdrop-blur-md border-b border-border/80 px-4 sm:px-6 flex items-center justify-between sticky top-0 shrink-0 z-20 shadow-neu-sm transition-colors">
        {/* Left: Mobile Drawer Toggle & Breadcrumb Navigation */}
        <div className="flex items-center space-x-3 min-w-0">
          <button
            type="button"
            onClick={onToggleMobile}
            className="lg:hidden min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl text-muted-foreground hover:text-foreground hover:bg-secondary transition-colors cursor-pointer"
            aria-label="Open Navigation"
          >
            <Menu className="w-5 h-5" />
          </button>

          <div className="min-w-0 flex flex-col">
            <div className="hidden sm:flex items-center text-[11px] font-medium text-muted-foreground space-x-1.5">
              <span>Home</span>
              <ChevronRight className="w-3 h-3 text-muted-foreground/60" aria-hidden="true" />
              <span>{meta.section}</span>
            </div>
            <h2 className="font-sans text-sm sm:text-base font-bold text-foreground tracking-tight truncate">
              {meta.title}
            </h2>
          </div>
        </div>

        {/* Right Controls */}
        <div className="flex items-center space-x-2 sm:space-x-3 shrink-0">
          {/* Organization Badge */}
          {user?.organization && (
            <div className="hidden md:flex items-center space-x-1.5 px-3 py-1.5 bg-background border border-border/80 rounded-xl shadow-neu-sm text-xs max-w-[200px]">
              <Building2 className="w-3.5 h-3.5 text-primary shrink-0" aria-hidden="true" />
              <span className="font-semibold text-foreground truncate">
                {user.organization.name}
              </span>
            </div>
          )}

          {/* Notification Bell & Real API Popover */}
          <div className="relative">
            <button
              type="button"
              onClick={() => {
                setShowAccountMenu(false);
                setShowNotifications((prev) => !prev);
              }}
              className="relative min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl bg-card border border-border/80 text-foreground hover:bg-secondary shadow-neu-sm transition-all cursor-pointer"
              aria-label={`Notifications (${unreadCount} unread)`}
              aria-expanded={showNotifications}
            >
              <Bell className="w-4 h-4 text-muted-foreground" />
              {unreadCount > 0 && (
                <span className="absolute -top-1 -right-1 min-w-[18px] h-[18px] px-1 bg-primary text-white text-[10px] font-bold rounded-full flex items-center justify-center shadow-xs">
                  {unreadCount > 99 ? '99+' : unreadCount}
                </span>
              )}
            </button>

            {showNotifications && (
              <div
                role="region"
                aria-label="Recent Notifications"
                className="fixed sm:absolute right-3 sm:right-0 left-3 sm:left-auto top-16 sm:top-auto sm:mt-2 sm:w-96 bg-card border border-border rounded-2xl shadow-neu-raised p-4 z-40"
              >
                <div className="flex items-center justify-between pb-3 border-b border-border/60">
                  <div className="flex items-center space-x-2">
                    <h4 className="font-bold text-sm text-foreground">Notifications</h4>
                    {unreadCount > 0 && (
                      <Badge variant="brand">{unreadCount} unread</Badge>
                    )}
                  </div>
                  {unreadCount > 0 && (
                    <button
                      type="button"
                      disabled={isMarkingRead}
                      onClick={() => void markAllRead()}
                      className="text-xs text-primary font-semibold hover:underline inline-flex items-center gap-1 disabled:opacity-50 cursor-pointer"
                    >
                      <CheckCheck className="w-3.5 h-3.5" aria-hidden="true" />
                      Mark all read
                    </button>
                  )}
                </div>

                <div className="max-h-72 overflow-y-auto my-2 space-y-1.5">
                  {notificationsLoading ? (
                    <div className="py-6">
                      <LoadingIndicator label="Loading notifications..." />
                    </div>
                  ) : notificationsError ? (
                    <div className="py-4 text-center space-y-2">
                      <p className="text-xs text-[#C25B4E]">
                        Unable to load notifications from server.
                      </p>
                      <Button
                        variant="outline"
                        size="sm"
                        onClick={() => void refetchNotifications()}
                      >
                        Retry
                      </Button>
                    </div>
                  ) : notifications.length === 0 ? (
                    <p className="py-6 text-center text-xs text-muted-foreground">
                      No notifications in your inbox yet.
                    </p>
                  ) : (
                    notifications.map((n) => (
                      <button
                        key={n.id}
                        type="button"
                        onClick={() => {
                          if (!n.isRead) {
                            void markRead(n.id);
                          }
                        }}
                        className={`w-full text-left py-2.5 px-2.5 rounded-xl transition-colors cursor-pointer ${
                          n.isRead ? 'hover:bg-secondary/40' : 'bg-primary/5 border border-primary/15'
                        }`}
                      >
                        <div className="flex items-start justify-between gap-2">
                          <p className="text-xs font-bold text-foreground flex items-center gap-1.5">
                            {n.type.includes('ISSUE') ? (
                              <AlertTriangle className="w-3.5 h-3.5 text-[#C88A2E] shrink-0" />
                            ) : (
                              <CheckCircle2 className="w-3.5 h-3.5 text-[#2E7D5E] shrink-0" />
                            )}
                            <span>{n.title}</span>
                          </p>
                          <span className="text-[10px] text-muted-foreground shrink-0">
                            {formatRelativeTime(n.createdAt)}
                          </span>
                        </div>
                        <p className="text-[11px] text-muted-foreground mt-0.5 line-clamp-2">
                          {n.message}
                        </p>
                      </button>
                    ))
                  )}
                </div>

                <button
                  type="button"
                  onClick={() => {
                    setShowNotifications(false);
                    navigate('/notifications');
                  }}
                  className="w-full mt-2 py-2 text-center text-xs font-semibold text-primary hover:bg-secondary rounded-xl transition-colors cursor-pointer"
                >
                  Open Notifications Center
                </button>
              </div>
            )}
          </div>

          {/* Help Guide Button */}
          <button
            type="button"
            onClick={() => setShowHelpModal(true)}
            className="hidden sm:flex min-h-[44px] min-w-[44px] items-center justify-center rounded-xl bg-card border border-border/80 text-foreground hover:bg-secondary shadow-neu-sm transition-all cursor-pointer"
            aria-label="Help and Security Overview"
          >
            <HelpCircle className="w-4 h-4 text-muted-foreground" />
          </button>

          {/* Theme Toggle */}
          <ThemeToggle />

          {/* Account Menu */}
          {user && (
            <div className="relative">
              <button
                type="button"
                onClick={() => {
                  setShowNotifications(false);
                  setShowAccountMenu((prev) => !prev);
                }}
                aria-label="Account menu"
                aria-expanded={showAccountMenu}
                className="flex items-center space-x-2 px-2.5 sm:px-3 min-h-[44px] bg-background border border-border/80 rounded-xl shadow-neu-sm text-xs hover:bg-secondary/60 transition-colors cursor-pointer"
              >
                <Shield className="w-3.5 h-3.5 text-primary shrink-0" aria-hidden="true" />
                <span className="hidden sm:inline font-semibold text-foreground max-w-[130px] truncate">
                  {user.firstName} {user.lastName}
                </span>
                <span className="hidden lg:inline text-muted-foreground font-medium">
                  ({formattedRole})
                </span>
                <ChevronDown className="w-3.5 h-3.5 text-muted-foreground" aria-hidden="true" />
              </button>

              {showAccountMenu && (
                <div
                  role="menu"
                  aria-label="Account Actions"
                  className="absolute right-0 mt-2 w-64 bg-card border border-border rounded-2xl shadow-neu-raised p-3 z-40 space-y-2"
                >
                  <div className="px-2 py-1.5 border-b border-border/60">
                    <p className="text-xs font-bold text-foreground truncate">
                      {user.firstName} {user.lastName}
                    </p>
                    <p className="text-[11px] text-muted-foreground truncate">{user.email}</p>
                    <div className="flex items-center gap-2 mt-1.5">
                      <Badge variant="brand">{user.role}</Badge>
                      <span className="text-[10px] text-muted-foreground truncate">
                        {user.timezone}
                      </span>
                    </div>
                  </div>
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      setShowAccountMenu(false);
                      navigate('/settings');
                    }}
                    className="w-full flex items-center gap-2.5 px-3 py-2 text-xs font-semibold text-foreground hover:bg-secondary rounded-xl transition-colors cursor-pointer"
                  >
                    <Settings className="w-4 h-4 text-primary" aria-hidden="true" />
                    <span>Profile & Organization Settings</span>
                  </button>
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => void handleLogout()}
                    className="w-full flex items-center gap-2.5 px-3 py-2 text-xs font-semibold text-[#C25B4E] hover:bg-[#C25B4E]/10 rounded-xl transition-colors cursor-pointer"
                  >
                    <LogOut className="w-4 h-4" aria-hidden="true" />
                    <span>Sign Out</span>
                  </button>
                </div>
              )}
            </div>
          )}
        </div>
      </header>

      <Modal
        isOpen={showHelpModal}
        onClose={() => setShowHelpModal(false)}
        title="WorkFlow Pro Security & Navigation Guide"
        subtitle="Role permissions and multi-tenant data isolation are enforced on the server."
      >
        <div className="space-y-3 text-xs text-muted-foreground">
          <p>
            Every dashboard metric, task, approval, and notification shown in this workspace is
            loaded from authenticated <code className="font-mono text-foreground">/api/v1</code>{' '}
            endpoints scoped strictly to your organization.
          </p>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 bg-background p-3 rounded-2xl border border-border/60">
            <div>
              <span className="font-semibold text-foreground block mb-0.5">
                Role Access Controls
              </span>
              <p>
                Admin and Manager modules remain gated by server-side RBAC policies regardless of
                navigation route.
              </p>
            </div>
            <div>
              <span className="font-semibold text-foreground block mb-0.5">
                Session Security
              </span>
              <p>
                Access tokens remain in memory and refresh tokens rotate automatically per session.
              </p>
            </div>
          </div>
          <div className="pt-2 flex justify-end">
            <Button variant="primary" size="sm" onClick={() => setShowHelpModal(false)}>
              Close Guide
            </Button>
          </div>
        </div>
      </Modal>
    </>
  );
}
