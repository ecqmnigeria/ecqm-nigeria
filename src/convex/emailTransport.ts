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
 *   OneSignal  →  Brevo  →  shared VLY gateway
 *
 * OneSignal is primary: it owns the verified evcharging.pro-codesolutions.com
 * sending domain, so it is the only channel that carries the branded From
 * address. Brevo is the alternate. The VLY gateway is the last resort only: it
 * runs in testing mode and delivers to whitelisted test addresses, so it must
 * never be the only path notification email takes.
 *
 * Failures are returned, never thrown, together with the provider's own error
 * code/message and message id — an "email didn't arrive" report must be
 * answerable from the admin delivery panel alone.
 */

import {
  brandedSender,
  brevoSender,
  oneSignalApiKey,
  oneSignalAppId,
  oneSignalAppIdProblem,
  oneSignalReplyTo,
  oneSignalSender,
} from "./emailConfig";

export type EmailSendResult = {
  status: "sent" | "failed";
  /** Transport that delivered (or last tried): onesignal | brevo | vly-gateway. */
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

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
}

type OneSignalBody = {
  id?: string;
  external_id?: string;
  recipients?: number;
  errors?: string[] | string | { code?: string; message?: string; title?: string };
};

/** Turn OneSignal's error payload into one actionable sentence. */
function describeOneSignalFailure(status: number, body: OneSignalBody): string {
  const parts = [`OneSignal HTTP ${status}`];
  const err = body.errors;
  if (Array.isArray(err)) {
    parts.push(err.join("; "));
  } else if (typeof err === "string") {
    parts.push(err);
  } else if (err && typeof err === "object") {
    if (err.code) parts.push(err.code);
    const detail = err.message ?? err.title;
    if (detail) parts.push(detail);
  }
  if (parts.length === 1) parts.push("the request was rejected");
  return parts.join(" — ");
}

/**
 * OneSignal email — POST /notifications?c=email.
 *
 * OneSignal has NO plain-text part: `email_body` is the whole message. A send
 * counts as delivered only when the response carries a message id — a 200
 * whose body has no id (or `recipients: 0`) means nothing was queued, so it is
 * reported as a failure rather than a false success.
 *
 * `include_unsubscribed` is always on: sign-in codes, overstay escalations and
 * wallet receipts are account-critical, not marketing, so a driver who once
 * unsubscribed must still receive them.
 */
export async function sendViaOneSignal(
  to: string,
  subject: string,
  html: string,
  text: string,
): Promise<EmailSendResult> {
  const appId = oneSignalAppId();
  const apiKey = oneSignalApiKey();
  // OneSignal answers "Failed to parse app_id from request" for a value that
  // isn't an app id at all; say which variable and what shape is expected
  // instead of forwarding a message that names nothing.
  const appIdProblem = oneSignalAppIdProblem();
  if (!appId || !apiKey) {
    return {
      status: "failed",
      channel: "onesignal",
      to,
      error:
        appIdProblem ??
        "OneSignal is not configured — set ONESIGNAL_APP_ID and ONESIGNAL_API_KEY on this Convex deployment",
    };
  }
  if (appIdProblem) {
    return { status: "failed", channel: "onesignal", to, error: appIdProblem };
  }

  const sender = brandedSender();
  try {
    const res = await fetch("https://api.onesignal.com/notifications?c=email", {
      method: "POST",
      headers: {
        Authorization: `Key ${apiKey}`,
        "Content-Type": "application/json",
        Accept: "application/json",
      },
      body: JSON.stringify({
        app_id: appId,
        email_to: [to],
        email_subject: subject,
        email_body: html || `<p>${escapeHtml(text)}</p>`,
        // The branded identity, sent with every message so the inbox shows
        // "Pro-Code Solutions EV Charging <support@evcharging.pro-codesolutions.com>".
        email_from_name: sender.name,
        email_from_address: oneSignalSender(),
        email_reply_to_address: oneSignalReplyTo(),
        include_unsubscribed: true,
      }),
      // OneSignal's own API can take longer than a plain provider; 20 s leaves
      // room without stalling the dispatch for minutes.
      signal: AbortSignal.timeout(20_000),
    });
    const body = (await res.json().catch(() => ({}))) as OneSignalBody;

    if (res.ok && typeof body.id === "string" && body.id.length > 0) {
      return {
        status: "sent",
        channel: "onesignal",
        to,
        messageId: body.id,
      };
    }
    if (res.ok) {
      return {
        status: "failed",
        channel: "onesignal",
        to,
        error:
          "OneSignal accepted the request but queued no message (no id returned" +
          `${typeof body.recipients === "number" ? `, recipients: ${body.recipients}` : ""}) — ` +
          "check the app's email configuration and the recipient address",
      };
    }
    return {
      status: "failed",
      channel: "onesignal",
      to,
      error: describeOneSignalFailure(res.status, body),
    };
  } catch (err) {
    return {
      status: "failed",
      channel: "onesignal",
      to,
      error: `OneSignal ${transportError(err)}`,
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
  try {
    const res = await fetch("https://api.brevo.com/v3/smtp/email", {
      method: "POST",
      headers: {
        "api-key": process.env.BREVO_API_KEY ?? "",
        "Content-Type": "application/json",
        Accept: "application/json",
      },
      body: JSON.stringify({
        sender: { name: sender.name, email: brevoSender() },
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
 * Order: OneSignal → Brevo → VLY gateway. Every attempt's failure is collected,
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
  // one on paper. A OneSignal app id or key that OneSignal refuses must not
  // cost the driver their sign-in code while a working Brevo key sits unused.
  if (oneSignalAppId() || oneSignalApiKey()) {
    const result = await sendViaOneSignal(to, subject, html, text);
    if (result.status === "sent") return result;
    attempts.push(result.error ?? "onesignal failed");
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
        : "no email provider configured — set ONESIGNAL_APP_ID + ONESIGNAL_API_KEY (or BREVO_API_KEY + BREVO_SENDER_EMAIL, or VLY_INTEGRATION_KEY)",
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
