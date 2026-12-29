import { createTransport } from 'nodemailer';
import { env } from '../../config/env.js';
import { withTimeout } from '../../shared/utils/withTimeout.js';

// Mailpit from docker-compose. Production must set SMTP_URL (config/env.js).
const LOCAL_SMTP_URL = 'smtp://localhost:1025';

// The limits below are per step; this is for one whole email.
export const SEND_TIMEOUT_MS = env.SMTP_TIMEOUT_MS * 2;

const transport = createTransport({
  url: env.SMTP_URL ?? LOCAL_SMTP_URL,
  connectionTimeout: env.SMTP_TIMEOUT_MS,
  greetingTimeout: env.SMTP_TIMEOUT_MS,
  socketTimeout: env.SMTP_TIMEOUT_MS,
  disableFileAccess: true,
  disableUrlAccess: true,
});

/** The mail server did not take the email. The message has codes only: no address, no reply text. */
export class MailError extends Error {
  constructor(cause) {
    super(['SMTP', cause?.code ?? 'TIMEOUT', cause?.responseCode].filter(Boolean).join(' '));
    this.name = 'MailError';
    // No reply, or our login was refused: every other email would fail the same way now.
    this.serverUnavailable = !cause?.responseCode || cause.code === 'EAUTH';
  }
}

/**
 * Sends one plain-text email (R13).
 * @param {{ id: string, to: string, subject: string, text: string }} mail id: stays the same on a
 *   retry and becomes the Message-ID, so mail programs can recognise a repeated email
 */
export async function sendMail({ id, to, subject, text }) {
  try {
    await withTimeout(
      transport.sendMail({
        from: env.MAIL_FROM,
        to: { name: '', address: to },
        subject,
        text,
        messageId: `<${id}@flickbook>`,
      }),
      SEND_TIMEOUT_MS,
      'email',
    );
  } catch (error) {
    throw new MailError(error);
  }
}
