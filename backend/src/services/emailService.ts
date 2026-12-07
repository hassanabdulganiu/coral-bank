import nodemailer from 'nodemailer';

/**
 * Sends a 6-digit verification email using SMTP (Gmail by default).
 * Falls back to console logging when SMTP_USER / SMTP_PASS are not configured.
 */
export async function sendVerificationEmail(
  to: string,
  code: string
): Promise<void> {
  const user = process.env.SMTP_USER;
  const pass = process.env.SMTP_PASS;

  if (!user || !pass) {
    console.log(`[Email Verification] Code for ${to}: ${code}`);
    return;
  }

  const host = process.env.SMTP_HOST || 'smtp.gmail.com';
  const port = Number(process.env.SMTP_PORT || 465);
  const from = process.env.EMAIL_FROM || `CoralBank <${user}>`;

  const transporter = nodemailer.createTransport({
    host,
    port,
    secure: port === 465,
    auth: { user, pass },
  });

  await transporter.sendMail({
    from,
    to,
    subject: 'Your CoralBank Verification Code',
    html: `
      <div style="font-family: sans-serif; max-width: 480px; margin: 0 auto; padding: 24px;">
        <h2 style="margin-bottom: 8px;">Verify your email address</h2>
        <p style="color: #475569;">Use the 6-digit code below to complete your CoralBank registration. This code expires in 10 minutes.</p>
        <div style="font-size: 32px; font-weight: 700; letter-spacing: 6px; padding: 16px; background: #f1f5f9; border-radius: 8px; text-align: center; margin: 20px 0;">
          ${code}
        </div>
        <p style="color: #64748b; font-size: 12px;">If you did not request this code, you can safely ignore this email.</p>
      </div>
    `,
  });
}
