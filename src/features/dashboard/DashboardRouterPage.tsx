import { LoadingIndicator } from '../../components/ui/LoadingIndicator';
import { useAuth } from '../auth/useAuth';
import { AdminDashboard } from './AdminDashboard';
import { EmployeeDashboard } from './EmployeeDashboard';
import { ManagerDashboard } from './ManagerDashboard';

export function DashboardRouterPage() {
  const { user, status } = useAuth();

  if (status === 'loading' || !user) {
    return <LoadingIndicator label="Loading role dashboard..." />;
  }

  switch (user.role) {
    case 'ADMIN':
      return <AdminDashboard />;
    case 'MANAGER':
      return <ManagerDashboard />;
    case 'EMPLOYEE':
    default:
      return <EmployeeDashboard />;
  }
}

export default DashboardRouterPage;
