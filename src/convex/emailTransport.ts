"use node";

/**
 * Transactional email transport for Pro-Code Solutions EV Charging.
 *
 * Used by every notification dispatch (notify.ts), the sign-in code path
 * (auth/emailOtp.ts reaches it through the emailSend action, because the auth
 * runtime cannot import a Node module) and the admin "send test email" action
 * (emailTest.ts), so there is exactly ONE definition of who sends our mail and
 * in what order:
 *
 *   SendByte  →  Brevo  →  shared VLY gateway
 *
 * SendByte is primary: it owns the verified sending domain and is the only
 * channel that carries the branded From address. Brevo is the alternate. The
 * VLY gateway is the last resort only: it runs in testing mode and delivers to
 * whitelisted test addresses, so it must never be the only path notification
 * email takes.
 *
 * Failures are returned, never thrown, together with the provider's own error
 * code/message and request id — an "email didn't arrive" report must be
 * answerable from the admin delivery panel alone.
 */

import {
  brandedSender,
  brevoSender,
  sendbyteApiKey,
  sendbyteReplyTo,
  sendbyteSender,
} from "./emailConfig";

export type EmailSendResult = {
  status: "sent" | "failed";
  /** Transport that delivered (or last tried): sendbyte | brevo | vly-gateway. */
  channel?: string;
  error?: string;
  to?: string;
  messageId?: string;
};

function transportError(err: unknown): string {
  if (err instanceof Error) {
    return /timeout|abort/i.test(err.message) ? "timeout" : err.message;
  }
  return "unknown email error";
}

type SendByteBody = {
  id?: string;
  status?: string;
  sandbox?: boolean;
  error?:
    | string
    | { code?: string; message?: string; docs_url?: string };
};

/** What each SendByte error code means for the operator, in plain language. */
const SENDBYTE_HINTS: Record<string, string> = {
  authentication_error:
    "the SendByte API key is missing, revoked or malformed — regenerate it and update SENDBYTE_API_KEY",
  authorization_error: "the SendByte key lacks the email-send scope",
  domain_not_verified:
    "the sending domain is not verified in SendByte — verify it in the dashboard (a live sk_live_ key cannot send from an unverified domain, and free mailboxes such as gmail.com cannot be verified)",
  quota_exceeded:
    "the SendByte plan quota is used up and no overage path is active — top up or upgrade in the SendByte dashboard",
  payment_required:
    "SendByte paused live sending after two unpaid overage invoices — settle one on the Billing page",
  suppressed_recipient:
    "this recipient is on the SendByte suppression list (earlier bounce/complaint) — remove them there",
  rate_limit_exceeded:
    "SendByte rate limit hit (120/min per key) — retry shortly",
  validation_error: "SendByte rejected a field in the request",
};

function describeSendByteFailure(
  status: number,
  body: SendByteBody,
  requestId: string | null,
): string {
  const err = body.error;
  const code = typeof err === "object" && err !== null ? err.code : undefined;
  const message = typeof err === "string" ? err : err?.message;
  const parts = [`SendByte HTTP ${status}`];
  if (code) parts.push(code);
  if (message) parts.push(message);
  const hint = code ? SENDBYTE_HINTS[code] : undefined;
  if (hint) parts.push(hint);
  if (requestId) parts.push(`request ${requestId}`);
  return parts.join(" — ");
}

/**
 * SendByte — POST /v1/emails.
 *
 * 201 → `{ id, status: "queued", sandbox }`. `sandbox: true` means an sk_test_
 * key was used: the full pipeline runs but NOTHING reaches a real inbox, so it
 * is reported as a failure (never as delivered).
 * Errors → `{ error: { code, message, docs_url } }` plus `x-request-id`; both
 * are folded into the returned error so the operator can act on it.
 */
export async function sendViaSendByte(
  to: string,
  subject: string,
  html: string,
  text: string,
): Promise<EmailSendResult> {
  const apiKey = sendbyteApiKey();
  const from = sendbyteSender();
  if (!apiKey || !from) {
    return {
      status: "failed",
      channel: "sendbyte",
      to,
      error:
        "SendByte is not configured — set SENDBYTE_API_KEY and SENDBYTE_SENDER_EMAIL (an address on the domain verified in SendByte) on this Convex deployment",
    };
  }

  const sender = brandedSender();
  try {
    const res = await fetch("https://api.sendbyte.africa/v1/emails", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${apiKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        from: `${sender.name} <${from}>`,
        to: [to],
        subject,
        html,
        text,
        // A reply goes to the support inbox when SENDBYTE_REPLY_TO is set;
        // otherwise the From address receives it, as before.
        ...(sendbyteReplyTo() ? { reply_to: sendbyteReplyTo() } : {}),
      }),
      signal: AbortSignal.timeout(10_000),
    });
    const body = (await res.json().catch(() => ({}))) as SendByteBody;
    const requestId = res.headers.get("x-request-id");
    if (res.ok && body.sandbox !== true) {
      return {
        status: "sent",
        channel: "sendbyte",
        to,
        ...(body.id ? { messageId: String(body.id) } : {}),
      };
    }
    if (res.ok) {
      return {
        status: "failed",
        channel: "sendbyte",
        to,
        error:
          "SendByte sandbox key (sk_test_) — the pipeline simulated the send, nothing was delivered to a real inbox",
      };
    }
    return {
      status: "failed",
      channel: "sendbyte",
      to,
      error: describeSendByteFailure(res.status, body, requestId),
    };
  } catch (err) {
    return {
      status: "failed",
      channel: "sendbyte",
      to,
      error: `SendByte ${transportError(err)}`,
    };
  }
}

/** Brevo transactional email (sender must be verified in Brevo). */
export async function sendViaBrevo(
  to: string,
  subject: string,
  html: string,
  text: string,
): Promise<EmailSendResult> {
  const sender = brandedSender();
  const from = brevoSender();
  if (!process.env.BREVO_API_KEY || !from) {
    return {
      status: "failed",
      channel: "brevo",
      to,
      error:
        "Brevo is not configured — set BREVO_API_KEY and BREVO_SENDER_EMAIL on this Convex deployment",
    };
  }
  try {
    const res = await fetch("https://api.brevo.com/v3/smtp/email", {
      method: "POST",
      headers: {
        "api-key": process.env.BREVO_API_KEY,
        "Content-Type": "application/json",
        Accept: "application/json",
      },
      body: JSON.stringify({
        sender: { name: sender.name, email: from },
        to: [{ email: to }],
        subject,
        htmlContent: html,
        textContent: text,
      }),
      signal: AbortSignal.timeout(10_000),
    });
    const body = (await res.json().catch(() => ({}))) as {
      messageId?: string;
      message?: string;
    };
    if (res.ok) {
      return {
        status: "sent",
        channel: "brevo",
        to,
        ...(body.messageId ? { messageId: String(body.messageId) } : {}),
      };
    }
    return {
      status: "failed",
      channel: "brevo",
      to,
      error: `Brevo HTTP ${res.status}${body.message ? ` — ${body.message}` : ""}`,
    };
  } catch (err) {
    return {
      status: "failed",
      channel: "brevo",
      to,
      error: `Brevo ${transportError(err)}`,
    };
  }
}

/**
 * Send one transactional email (best-effort — never throws).
 *
 * Order: SendByte → Brevo → VLY gateway. Every attempt's failure is collected,
 * so a total failure names each provider and its reason instead of a generic
 * "provider rejected the message".
 */
export async function sendEmail(
  to: string,
  subject: string,
  html: string,
  text: string,
): Promise<EmailSendResult> {
  const attempts: string[] = [];

  // Every configured direct provider is tried, in order — not just the first
  // one on paper. A revoked SendByte key or an unverified sending domain must
  // not cost a driver their sign-in code while a working Brevo key sits
  // unused.
  if (sendbyteApiKey() || sendbyteSender()) {
    const result = await sendViaSendByte(to, subject, html, text);
    if (result.status === "sent") return result;
    attempts.push(result.error ?? "sendbyte failed");
  }

  if (process.env.BREVO_API_KEY && brevoSender()) {
    const result = await sendViaBrevo(to, subject, html, text);
    if (result.status === "sent") return result;
    attempts.push(result.error ?? "brevo failed");
  }

  const vlyKey =
    process.env.VLY_INTEGRATION_KEY ??
    process.env.VLY_EMAIL_API_KEY ??
    process.env.VLY_API_KEY;
  if (!vlyKey) {
    attempts.push(
      attempts.length > 0
        ? "no fallback gateway key configured"
        : "no email provider configured — set SENDBYTE_API_KEY + SENDBYTE_SENDER_EMAIL (or BREVO_API_KEY + BREVO_SENDER_EMAIL, or VLY_INTEGRATION_KEY)",
    );
    return { status: "failed", error: attempts.join("; "), to };
  }

  try {
    const { vly } = await import("../lib/vly-integrations");
    const sender = brandedSender();
    const result = await vly.email.send({
      to,
      subject,
      html,
      text,
      from: `${sender.name} <${sender.address}>`,
    });
    // The gateway reports sent/queued/failed. Accepted-and-in-flight
    // (sent/queued) counts as sent from our side; only a provider rejection
    // is a failure, surfaced verbatim (e.g. unverified sender domain).
    if (result.success && result.data?.status !== "failed") {
      return {
        status: "sent",
        channel: "vly-gateway",
        to,
        ...(result.data?.id ? { messageId: result.data.id } : {}),
      };
    }
    attempts.push(
      `vly-gateway: ${result.data?.error ?? result.error ?? "provider rejected the message"}`,
    );
  } catch (err) {
    attempts.push(`vly-gateway: ${transportError(err)}`);
  }

  return { status: "failed", error: attempts.join("; "), to };
}
