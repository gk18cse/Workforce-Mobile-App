import { UserRole } from '@prisma/client';

export interface AuthenticatedUser {
  id: string;
  organizationId: string;
  departmentId: string | null;
  email: string;
  firstName: string;
  lastName: string;
  role: UserRole;
  timezone: string;
  tokenVersion: number;
}

declare global {
  namespace Express {
    interface Request {
      user?: AuthenticatedUser;
    }
  }
}
