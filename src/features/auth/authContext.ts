import { createContext } from 'react';
import type {
  AcceptInvitePayload,
  AuthUser,
  LoginPayload,
  RegisterOrgPayload,
} from '../../types/auth';

export type AuthStatus = 'loading' | 'authenticated' | 'unauthenticated';

export interface AuthContextValue {
  status: AuthStatus;
  user: AuthUser | null;
  sessionNotice: string | null;
  clearSessionNotice: () => void;
  signIn: (payload: LoginPayload) => Promise<AuthUser>;
  registerOrganization: (payload: RegisterOrgPayload) => Promise<AuthUser>;
  acceptInvitation: (payload: AcceptInvitePayload) => Promise<AuthUser>;
  reloadProfile: () => Promise<AuthUser>;
  signOut: () => Promise<void>;
}

export const AuthContext = createContext<AuthContextValue | null>(null);
