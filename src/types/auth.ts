export type UserRole = 'ADMIN' | 'MANAGER' | 'EMPLOYEE';

export interface OrganizationSummary {
  id: string;
  name: string;
  slug: string;
  timezone: string;
  logoUrl: string | null;
  createdAt?: string;
}

export interface DepartmentSummary {
  id: string;
  name: string;
  code: string | null;
}

export interface AuthUser {
  id: string;
  organizationId: string;
  departmentId: string | null;
  email: string;
  firstName: string;
  lastName: string;
  avatarUrl: string | null;
  role: UserRole;
  timezone: string;
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
  organization?: OrganizationSummary;
  department?: DepartmentSummary | null;
}

export interface LoginPayload {
  email: string;
  password: string;
  deviceInfo?: string;
}

export interface RegisterOrgPayload {
  organizationName: string;
  organizationSlug?: string;
  timezone?: string;
  firstName: string;
  lastName: string;
  email: string;
  password: string;
  deviceInfo?: string;
}

export interface AcceptInvitePayload {
  token: string;
  firstName: string;
  lastName: string;
  password: string;
  timezone?: string;
  deviceInfo?: string;
}

export interface ForgotPasswordPayload {
  email: string;
}

export interface ResetPasswordPayload {
  token: string;
  newPassword: string;
}

export interface AuthTokenResponse {
  user: AuthUser;
  accessToken: string;
  refreshToken: string;
}

export interface RegisterOrgResponse extends AuthTokenResponse {
  organization: OrganizationSummary;
}

export interface AcceptInviteResponse extends AuthTokenResponse {
  organization: OrganizationSummary;
}

export interface MeResponse {
  user: AuthUser;
}

export interface MessageResponse {
  message: string;
}

export interface ApiFieldError {
  path: string;
  message: string;
}

export interface ApiSuccessEnvelope<T> {
  status: 'success';
  data: T;
}

export interface ApiErrorEnvelope {
  status: 'error';
  statusCode: number;
  message: string;
  errors?: ApiFieldError[];
}
