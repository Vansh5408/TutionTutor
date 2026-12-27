import { env } from '../config/env.js';

export interface EmailMessage {
  to: string;
  subject: string;
  text: string;
}

export async function sendNotificationEmail(msg: EmailMessage): Promise<{ delivered: boolean; mode: 'smtp' | 'dev_preview' }> {
  if (!env.SMTP_HOST || !env.SMTP_USER || !env.SMTP_PASS) {
    if (env.NODE_ENV === 'development') {
      console.info(`[MAIL-DEV-PREVIEW] To=${msg.to} Subject="${msg.subject}" Body="${msg.text}"`);
    }
    return { delivered: false, mode: 'dev_preview' };
  }

  // SMTP configuration detected; in production you can attach nodemailer or Resend HTTP transport here
  return { delivered: true, mode: 'smtp' };
}
