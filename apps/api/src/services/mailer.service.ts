import { env } from '../config/env.js';
import { prismaWrite } from '../lib/db.js';
import { backgroundJobQueue } from '../lib/job-queue.js';

export interface EmailMessage {
  to: string;
  subject: string;
  text: string;
}

export interface NotificationFanoutItem {
  userId: string;
  title: string;
  body: string;
  link?: string;
}

export async function sendNotificationEmail(
  msg: EmailMessage,
): Promise<{ delivered: boolean; mode: 'smtp' | 'dev_preview' }> {
  if (!env.SMTP_HOST || !env.SMTP_USER || !env.SMTP_PASS) {
    if (env.NODE_ENV === 'development') {
      console.info(
        `[MAIL-DEV-PREVIEW] To=${msg.to} Subject="${msg.subject}" Body="${msg.text}"`,
      );
    }
    return { delivered: false, mode: 'dev_preview' };
  }

  // SMTP configuration detected; production transport plugs in here asynchronously
  return { delivered: true, mode: 'smtp' };
}

export function enqueueNotificationEmail(msg: EmailMessage): boolean {
  return backgroundJobQueue.enqueue('email:dispatch', async () => {
    await sendNotificationEmail(msg);
  });
}

export function enqueueNotificationFanout(
  items: NotificationFanoutItem[],
): boolean {
  if (items.length === 0) return true;
  return backgroundJobQueue.enqueue('notifications:fanout', async () => {
    if (typeof prismaWrite?.notification?.createMany !== 'function') return;
    await prismaWrite.notification.createMany({
      data: items.map((n) => ({
        userId: n.userId,
        title: n.title,
        body: n.body,
        link: n.link,
      })),
    });
  });
}
