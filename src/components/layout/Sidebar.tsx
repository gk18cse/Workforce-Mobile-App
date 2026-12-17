import { LogOut, Workflow, X } from 'lucide-react';
import { NavLink, useNavigate } from 'react-router-dom';
import { useAuth } from '../../features/auth/useAuth';
import type { UserRole } from '../../types/auth';
import { Badge } from '../ui/Badge';
import { getVisibleNavSections } from './navigationConfig';

export interface SidebarProps {
  onCloseMobile?: () => void;
  unreadNotifications?: number;
  pendingApprovalsCount?: number;
  totalTasksCount?: number;
}

const ROLE_BADGE_VARIANTS: Record<UserRole, 'brand' | 'amber' | 'emerald'> = {
  ADMIN: 'brand',
  MANAGER: 'amber',
  EMPLOYEE: 'emerald',
};

export function Sidebar({
  onCloseMobile,
  unreadNotifications,
  pendingApprovalsCount,
  totalTasksCount,
}: SidebarProps) {
  const { user, signOut } = useAuth();
  const navigate = useNavigate();

  const currentRole: UserRole = user?.role ?? 'EMPLOYEE';
  const visibleSections = getVisibleNavSections(currentRole);

  const handleLogout = async () => {
    await signOut();
    onCloseMobile?.();
    navigate('/login', { replace: true });
  };

  const resolveBadgeCount = (key?: 'notifications' | 'approvals' | 'tasks'): number | null => {
    if (key === 'notifications' && typeof unreadNotifications === 'number' && unreadNotifications > 0) {
      return unreadNotifications;
    }
    if (key === 'approvals' && typeof pendingApprovalsCount === 'number' && pendingApprovalsCount > 0) {
      return pendingApprovalsCount;
    }
    if (key === 'tasks' && typeof totalTasksCount === 'number' && totalTasksCount > 0) {
      return totalTasksCount;
    }
    return null;
  };

  return (
    <aside
      aria-label="Primary Sidebar Navigation"
      className="w-64 bg-card border-r border-border flex flex-col justify-between h-screen sticky top-0 shrink-0 z-30 transition-colors shadow-neu-sm"
    >
      <div className="flex flex-col flex-1 overflow-y-auto">
        {/* Brand Header */}
        <div className="p-5 border-b border-border/80 flex items-center justify-between gap-2">
          <div className="flex items-center space-x-3 min-w-0">
            <div className="w-9 h-9 rounded-xl bg-primary flex items-center justify-center text-primary-foreground shadow-md shrink-0">
              <Workflow className="w-5 h-5 text-white" aria-hidden="true" />
            </div>
            <div className="min-w-0">
              <h1 className="font-sans font-bold text-base tracking-tight text-foreground flex items-center gap-1.5">
                WorkFlow{' '}
                <span className="text-primary font-extrabold text-xs px-1.5 py-0.5 rounded-md bg-primary/10 border border-primary/20">
                  PRO
                </span>
              </h1>
              <p className="text-[11px] text-muted-foreground font-medium truncate">
                {user?.organization?.name ?? 'Workforce & Operations'}
              </p>
            </div>
          </div>
          {onCloseMobile && (
            <button
              type="button"
              onClick={onCloseMobile}
              aria-label="Close Navigation Drawer"
              className="lg:hidden min-h-[40px] min-w-[40px] flex items-center justify-center text-muted-foreground hover:text-foreground rounded-lg hover:bg-secondary transition-colors cursor-pointer"
            >
              <X className="w-5 h-5" />
            </button>
          )}
        </div>

        {/* Navigation Items - Strictly Scoped by Authenticated Role */}
        <nav className="p-3 space-y-4 flex-1" aria-label="Workspace modules">
          {visibleSections.map((section, secIdx) => (
            <div key={section.title ?? `sec-${secIdx}`} className="space-y-1">
              {section.title && (
                <div className="px-3 py-1 text-[10px] font-bold uppercase tracking-wider text-muted-foreground/70">
                  {section.title}
                </div>
              )}
              {section.items.map((item) => {
                const Icon = item.icon;
                const badgeCount = resolveBadgeCount(item.badgeKey);
                return (
                  <NavLink
                    key={item.id}
                    to={item.path}
                    onClick={onCloseMobile}
                    className={({ isActive }) =>
                      `flex items-center justify-between px-3.5 py-2.5 min-h-[42px] rounded-xl font-sans text-xs font-semibold transition-all duration-150 ${
                        isActive
                          ? 'bg-primary text-white shadow-sm font-bold'
                          : 'text-muted-foreground hover:text-foreground hover:bg-secondary/70'
                      }`
                    }
                  >
                    <div className="flex items-center space-x-3 min-w-0">
                      <Icon className="w-4 h-4 shrink-0" aria-hidden="true" />
                      <span className="truncate">{item.label}</span>
                    </div>
                    {badgeCount !== null && (
                      <span className="text-[10px] font-bold px-1.5 py-0.5 rounded-full bg-secondary text-foreground shrink-0">
                        {badgeCount}
                      </span>
                    )}
                  </NavLink>
                );
              })}
            </div>
          ))}
        </nav>
      </div>

      {/* Footer Profile Summary */}
      <div className="p-4 border-t border-border/80 bg-background/50">
        <div className="flex items-center space-x-3 overflow-hidden">
          <div className="w-9 h-9 rounded-xl bg-secondary border border-border flex items-center justify-center font-sans font-bold text-primary text-xs shrink-0 shadow-neu-sm">
            {user?.firstName?.[0] ?? 'U'}
            {user?.lastName?.[0] ?? ''}
          </div>
          <div className="truncate flex-1">
            <p className="text-xs font-bold text-foreground truncate">
              {user ? `${user.firstName} ${user.lastName}` : 'Signed Out'}
            </p>
            <p className="text-[11px] text-muted-foreground truncate">{user?.email}</p>
          </div>
        </div>
        <div className="mt-3 pt-3 border-t border-border/60 flex items-center justify-between text-xs gap-2">
          <Badge variant={ROLE_BADGE_VARIANTS[currentRole]}>{currentRole}</Badge>
          <button
            type="button"
            onClick={() => void handleLogout()}
            title="Sign Out"
            className="flex items-center space-x-1.5 text-xs font-semibold text-muted-foreground hover:text-[#C25B4E] transition-colors px-2.5 py-1.5 rounded-lg hover:bg-[#C25B4E]/10 cursor-pointer"
          >
            <LogOut className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Sign Out</span>
          </button>
        </div>
      </div>
    </aside>
  );
}
