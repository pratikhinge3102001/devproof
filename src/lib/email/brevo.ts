export interface BrevoEmailInput {
  toEmail: string;
  toName?: string;
  subject: string;
  htmlContent: string;
}

export interface BrevoSendResult {
  delivered: boolean;
  messageId?: string;
}

/**
 * Sends transactional email via Brevo v3 REST API (300 free emails/day).
 * Requires BREVO_API_KEY and BREVO_SENDER_EMAIL in .env.local.
 */
export async function sendBrevoEmail(
  input: BrevoEmailInput
): Promise<BrevoSendResult> {
  const apiKey = process.env.BREVO_API_KEY;
  const senderEmail = process.env.BREVO_SENDER_EMAIL;
  const senderName = process.env.BREVO_SENDER_NAME ?? "DevProof";

  if (!apiKey || !senderEmail) {
    return { delivered: false };
  }

  const res = await fetch("https://api.brevo.com/v3/smtp/email", {
    method: "POST",
    headers: {
      accept: "application/json",
      "content-type": "application/json",
      "api-key": apiKey,
    },
    body: JSON.stringify({
      sender: { name: senderName, email: senderEmail },
      to: [{ email: input.toEmail, name: input.toName || input.toEmail }],
      subject: input.subject,
      htmlContent: input.htmlContent,
    }),
  });

  if (!res.ok) {
    const errText = await res.text();
    throw new Error(`Brevo API error (${res.status}): ${errText.slice(0, 240)}`);
  }

  const data = (await res.json()) as { messageId?: string };
  return { delivered: true, messageId: data.messageId };
}
