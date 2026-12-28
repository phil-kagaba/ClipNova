/**
 * Transactional email.
 *   console -> DEV: prints the email (including reset links) to the server log instead of sending
 *   smtp    -> nodemailer over SMTP (SES, Postmark, Mailgun, SendGrid SMTP relays ...)
 */
import { env } from '../../config/env.js';
import { logger } from '../../utils/logger.js';

let transport;

export async function sendEmail({ to, subject, text, html }) {
  if (env.email.driver !== 'smtp') {
    logger.info({ to, subject }, `[DEV EMAIL — not sent]\n${text}`);
    return { delivered: false, dev: true };
  }
  if (!transport) {
    const nodemailer = (await import('nodemailer')).default;
    transport = nodemailer.createTransport({
      host: env.email.host, port: env.email.port, secure: env.email.port === 465,
      auth: env.email.user ? { user: env.email.user, pass: env.email.pass } : undefined,
    });
  }
  await transport.sendMail({ from: env.email.from, to, subject, text, html });
  return { delivered: true };
}

export const templates = {
  passwordReset: (link) => ({
    subject: `Reset your ${env.appName} password`,
    text: `Someone requested a password reset for your ${env.appName} account.\n\nReset it here (valid for 1 hour): ${link}\n\nIf this wasn't you, ignore this email.`,
  }),
  welcome: (name) => ({
    subject: `Welcome to ${env.appName}`,
    text: `Hi ${name || 'there'},\n\nYour account is ready. Paste a video link or upload a file to create your first clips: ${env.appUrl}/app/create`,
  }),
  projectReady: (name, url) => ({
    subject: `Your clips are ready: ${name}`,
    text: `Your clips for "${name}" are ready to review and export: ${url}`,
  }),
};
