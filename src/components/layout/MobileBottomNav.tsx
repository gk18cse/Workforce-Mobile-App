import { Bell, CheckCircle2, CheckSquare, Clock, LayoutDashboard, Menu } from 'lucide-react';
import { NavLink } from 'react-router-dom';
import type { UserRole } from '../../types/auth';

interface MobileBottomNavProps {
  role: UserRole;
  unreadNotifications?: number;
  pendingApprovalsCount?: number;
  onOpenDrawer: () => void;
}

export function MobileBottomNav({
  role,
  unreadNotifications = 0,
  pendingApprovalsCount = 0,
  onOpenDrawer,
}: MobileBottomNavProps) {
  const isManagerOrAdmin = role === 'ADMIN' || role === 'MANAGER';

  return (
    <nav
      aria-label="Mobile Bottom Navigation"
      className="lg:hidden fixed bottom-0 inset-x-0 z-30 bg-card/95 backdrop-blur-md border-t border-border/80 shadow-neu-raised pb-[env(safe-area-inset-bottom)]"
    >
      <div className="grid grid-cols-5 h-16 px-1">
        <NavLink
          to="/dashboard"
          className={({ isActive }) =>
            `flex flex-col items-center justify-center gap-1 min-h-[48px] rounded-xl text-[10px] font-semibold transition-colors ${
              isActive ? 'text-primary font-bold' : 'text-muted-foreground hover:text-foreground'
            }`
          }
        >
          <LayoutDashboard className="w-5 h-5" aria-hidden="true" />
          <span>Dashboard</span>
        </NavLink>

        <NavLink
          to="/tasks"
          className={({ isActive }) =>
            `flex flex-col items-center justify-center gap-1 min-h-[48px] rounded-xl text-[10px] font-semibold transition-colors ${
              isActive ? 'text-primary font-bold' : 'text-muted-foreground hover:text-foreground'
            }`
          }
        >
          <CheckSquare className="w-5 h-5" aria-hidden="true" />
          <span>Tasks</span>
        </NavLink>

        {isManagerOrAdmin ? (
          <NavLink
            to="/approvals"
            className={({ isActive }) =>
              `relative flex flex-col items-center justify-center gap-1 min-h-[48px] rounded-xl text-[10px] font-semibold transition-colors ${
                isActive ? 'text-primary font-bold' : 'text-muted-foreground hover:text-foreground'
              }`
            }
          >
            <div className="relative">
              <CheckCircle2 className="w-5 h-5" aria-hidden="true" />
              {pendingApprovalsCount > 0 && (
                <span className="absolute -top-1 -right-2 min-w-[16px] h-4 px-1 bg-[#C88A2E] text-white text-[9px] font-bold rounded-full flex items-center justify-center">
                  {pendingApprovalsCount > 99 ? '99+' : pendingApprovalsCount}
                </span>
              )}
            </div>
            <span>Approvals</span>
          </NavLink>
        ) : (
          <NavLink
            to="/attendance"
            className={({ isActive }) =>
              `flex flex-col items-center justify-center gap-1 min-h-[48px] rounded-xl text-[10px] font-semibold transition-colors ${
                isActive ? 'text-primary font-bold' : 'text-muted-foreground hover:text-foreground'
              }`
            }
          >
            <Clock className="w-5 h-5" aria-hidden="true" />
            <span>Attendance</span>
          </NavLink>
        )}

        <NavLink
          to="/notifications"
          className={({ isActive }) =>
            `relative flex flex-col items-center justify-center gap-1 min-h-[48px] rounded-xl text-[10px] font-semibold transition-colors ${
              isActive ? 'text-primary font-bold' : 'text-muted-foreground hover:text-foreground'
            }`
          }
        >
          <div className="relative">
            <Bell className="w-5 h-5" aria-hidden="true" />
            {unreadNotifications > 0 && (
              <span className="absolute -top-1 -right-2 min-w-[16px] h-4 px-1 bg-primary text-white text-[9px] font-bold rounded-full flex items-center justify-center">
                {unreadNotifications > 99 ? '99+' : unreadNotifications}
              </span>
            )}
          </div>
          <span>Alerts</span>
        </NavLink>

        <button
          type="button"
          onClick={onOpenDrawer}
          aria-label="More navigation links"
          className="flex flex-col items-center justify-center gap-1 min-h-[48px] rounded-xl text-[10px] font-semibold text-muted-foreground hover:text-foreground transition-colors cursor-pointer"
        >
          <Menu className="w-5 h-5" aria-hidden="true" />
          <span>More</span>
        </button>
      </div>
    </nav>
  );
}
