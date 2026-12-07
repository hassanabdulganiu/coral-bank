/**
 * Sends a 6-digit verification email using Resend.
 * Falls back to console logging when RESEND_API_KEY is not configured.
 */
export async function sendVerificationEmail(
  to: string,
  code: string
): Promise<void> {
  const apiKey = process.env.RESEND_API_KEY;
  if (!apiKey) {
    console.log(`[Email Verification] Code for ${to}: ${code}`);
    return;
  }

  const from = process.env.EMAIL_FROM || 'CoralBank <onboarding@resend.dev>';
  const res = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${apiKey}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      from,
      to: [to],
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
    }),
  });

  if (!res.ok) {
    const body = await res.text().catch(() => '');
    throw new Error(`Failed to send verification email: ${res.status} ${body}`);
  }
}
