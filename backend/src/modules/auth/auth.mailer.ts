export interface PasswordResetMailPayload {
  email: string;
  firstName: string;
  resetToken: string;
  expiresAt: Date;
}

export interface InvitationMailPayload {
  email: string;
  organizationName: string;
  role: string;
  inviteToken: string;
  expiresAt: Date;
}

export const authMailer = {
  async sendPasswordReset(payload: PasswordResetMailPayload): Promise<void> {
    // Email provider (SMTP/Resend/SES) will be wired in deployment phase.
    // Never log raw reset tokens or expose them in HTTP responses.
    if (process.env.NODE_ENV === 'development') {
      console.info(
        `[AuthMailer] Password reset queued for ${payload.email} (expires ${payload.expiresAt.toISOString()})`
      );
    }
  },

  async sendInvitation(payload: InvitationMailPayload): Promise<void> {
    // Email provider (SMTP/Resend/SES) will be wired in deployment phase.
    // Never log raw invitation tokens or expose them in HTTP responses.
    if (process.env.NODE_ENV === 'development') {
      console.info(
        `[AuthMailer] Invitation queued for ${payload.email} in ${payload.organizationName} (${payload.role}, expires ${payload.expiresAt.toISOString()})`
      );
    }
  },
};
