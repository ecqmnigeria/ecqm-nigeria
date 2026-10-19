import { Email } from "@convex-dev/auth/providers/Email";
import axios from "axios";
import { RandomReader, generateRandomString } from "@oslojs/crypto/random";
import { ConvexError } from "convex/values";
import { emailShell } from "../emailTemplates";

export const emailOtp = Email({
  id: "email-otp",
  maxAge: 60 * 15, // 15 minutes
  // This function can be asynchronous
  async generateVerificationToken() {
    const random: RandomReader = {
      read(bytes: Uint8Array) {
        crypto.getRandomValues(bytes);
      },
    };
    const alphabet = "0123456789";
    return generateRandomString(random, alphabet, 6);
  },
  async sendVerificationRequest({ identifier: email, token }) {
    const sendStartedAt = Date.now();
    const channelStatus: string[] = [];

    // `auth:signIn` runs as a Convex ACTION; keep every outbound call tightly
    // bounded so the browser never tears the WebSocket down mid-action.
    // Known gateway behavior (measured 2026-10-19): the email endpoints allow
    // about FIVE sends per burst and reset within ~20s, so we stop at the
    // FIRST successful channel instead of double-sending (branded + platform
    // both share the same gateway quota — double-sending burned the burst
    // limit and regular senders hit HTTP 429, which production masked as a
    // generic "Server Error").

    const subject = `Your MTN EV Charging login code: ${token}`;
    const html = emailShell(
      "Your login code",
      `<p style="margin:0 0 16px;color:#374151;font-size:14px;line-height:1.6;">Use this code to sign in to MTN EV Charging. It expires in 15 minutes.</p>
           <div style="margin:0 0 16px;padding:16px;border-radius:10px;background:#ffcc00;color:#111111;font-size:30px;font-weight:800;letter-spacing:8px;text-align:center;">${token}</div>
           <p style="margin:0;color:#6b7280;font-size:13px;">If you didn't request this code, you can safely ignore this email.</p>`,
    );
    const text = `Your MTN EV Charging login code: ${token} (expires in 15 minutes).`;

    // Channel 1 — the "ECQM 11 · Login Code" n8n workflow (your own Railway
    // instance). Fired directly because auth OTPs are not notification logs.
    const base = process.env.N8N_WEBHOOK_BASE_URL;
    if (base) {
      try {
        await axios.post(
          `${base}/login-code`,
          {
            event_type: "login_code",
            otp: token,
            user_email: email,
            email,
            app_url: process.env.APP_URL ?? null,
            secret: process.env.N8N_WEBHOOK_SECRET,
            timestamp: new Date().toISOString(),
          },
          { timeout: 5000 },
        );
        console.log(
          `[ECQM] n8n login-code delivered to ${email} (${Date.now() - sendStartedAt}ms)`,
        );
        return;
      } catch (err) {
        // Only the status/message — the raw axios error carries request
        // headers and the webhook secret.
        const status = (err as { response?: { status?: number } })?.response
          ?.status;
        console.warn(
          `[ECQM] n8n login-code webhook failed: HTTP ${status ?? "no response"}`,
        );
      }
    } else {
      channelStatus.push("n8n: not configured");
    }

    // Channel 2 — Brevo transactional email (a real provider you control).
    // VLY's email gateway runs in testing mode (it accepts only whitelisted
    // test recipients), so real inboxes are only guaranteed through a
    // provider with a verified sender. Set BREVO_API_KEY plus
    // BREVO_SENDER_EMAIL (an address you verified under Brevo → Senders) and
    // this channel takes over automatically; without the keys it is skipped.
    const brevoKey = process.env.BREVO_API_KEY;
    const brevoSender = process.env.BREVO_SENDER_EMAIL;
    if (brevoKey && brevoSender) {
      try {
        const brevoRes = await fetch("https://api.brevo.com/v3/smtp/email", {
          method: "POST",
          headers: {
            "api-key": brevoKey,
            "Content-Type": "application/json",
            Accept: "application/json",
          },
          body: JSON.stringify({
            sender: {
              name: process.env.EVENT_FROM_NAME || "MTN EV Charging",
              email: brevoSender,
            },
            to: [{ email }],
            subject,
            htmlContent: html,
            textContent: text,
          }),
          signal: AbortSignal.timeout(8_000),
        });
        if (brevoRes.ok) {
          console.log(
            `[ECQM] Brevo OTP delivered to ${email} (${Date.now() - sendStartedAt}ms)`,
          );
          return;
        }
        const detail = ((await brevoRes.json().catch(() => ({}))) as {
          message?: string;
        }).message;
        channelStatus.push(
          `brevo: HTTP ${brevoRes.status}${detail ? " — " + detail : ""}`,
        );
        console.warn(`[ECQM] Brevo OTP send failed: ${channelStatus[channelStatus.length - 1]}`);
      } catch (err) {
        const why =
          err instanceof Error && /timeout|abort/i.test(err.message)
            ? "timeout"
            : (err as { message?: string })?.message ?? "unknown error";
        channelStatus.push(`brevo: ${why}`);
        console.warn(`[ECQM] Brevo OTP send failed: ${why}`);
      }
    } else {
      channelStatus.push("brevo: not configured");
    }

    // Channel 3 — platform OTP mailer on the VLY gateway. This endpoint
    // accepts ordinary real inbox domains; it is rate-limited to roughly five
    // sends per burst with a ~20s reset, so a user tapping "Send code" in
    // quick succession can exhaust it. The channel it previously dropped to
    // had its rejection masked by production as "Server Error" — this time we
    // stop at the FIRST success and translate 429 into a clear message.
    try {
      await axios.post(
        freebuffEmailOtpUrl(),
        {
          to: email,
          otp: token,
          appName: process.env.VLY_APP_NAME || "MTN EV Charging (ECQM)",
        },
        {
          headers: {
            ...freebuffEmailOtpHeaders(),
          },
          timeout: 10_000,
        },
      );
      console.log(
        `[ECQM] platform OTP delivered to ${email} (${Date.now() - sendStartedAt}ms)`,
      );
      return;
    } catch (error) {
      const response = (
        error as { response?: { status?: number; data?: { error?: unknown } } }
      )?.response;
      if (response?.status === 429) {
        // Rate window resets within ~20s. Say exactly that to the user —
        // the previously sent code (if any) stays valid for 15 minutes.
        throw new ConvexError(
          "Too many code requests just now. Wait about a minute and tap Send code again — any code you already received is still valid for 15 minutes.",
        );
      }
      channelStatus.push(
        `platform OTP: HTTP ${response?.status ?? "no response"}${
          typeof response?.data?.error === "string"
            ? ` — ${response.data.error}`
            : ""
        }`,
      );
      console.warn(`[ECQM] platform OTP send failed: ${channelStatus[channelStatus.length - 1]}`);
    }

    // Channel 4 — branded gateway email (same template as every other ECQM
    // notification). Only reached when everything above failed.
    try {
      const sender = `${process.env.EVENT_FROM_NAME ?? "MTN EV Charging"} <${process.env.EVENT_FROM ?? "noreply@mtnnigeriaevqueuemanager.freebuff.app"}>`;
      const res = await fetch(`${gatewayBaseUrl()}/v1/email/send`, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${process.env.VLY_INTEGRATION_KEY}`,
          "Content-Type": "application/json",
          "X-Vly-Version": "0.1.0",
        },
        body: JSON.stringify({
          to: [email],
          from: sender,
          subject,
          html,
          text,
        }),
        signal: AbortSignal.timeout(8_000),
      });
      const body = (await res.json().catch(() => ({}))) as Record<
        string,
        unknown
      >;
      if (!res.ok || body.status === "failed") {
        const why =
          typeof body.error === "string"
            ? body.error
            : body.status === "failed"
              ? String(body.error ?? "unknown gateway failure")
              : `HTTP ${res.status}`;
        console.warn(`[ECQM] branded OTP email rejected: ${why}`);
        channelStatus.push(`branded gateway: ${why}`);
      } else {
        console.log(
          `[ECQM] branded OTP delivered to ${email} (${Date.now() - sendStartedAt}ms)`,
        );
        // fall through to the summary; at least one channel said yes
      }
    } catch (err) {
      const why =
        err instanceof Error && /timeout|abort/i.test(err.message)
          ? "timeout"
          : (err as { message?: string })?.message ?? "unknown error";
      console.warn(`[ECQM] branded OTP email channel failed: ${why}`);
      channelStatus.push(`branded gateway: ${why}`);
    }

    // No channel delivered. Make EVERY failure visible: ConvexError data is
    // sent to the client even for unauthenticated production calls.
    console.warn(
      `[ECQM] OTP send finished with NO delivered mail (${Date.now() - sendStartedAt}ms) for ${email}: ${channelStatus.join("; ")}`,
    );
    throw new ConvexError(
      `Could not email your sign-in code (${Date.now() - sendStartedAt}ms). Delivery summary: ${channelStatus.join("; ")}. Admin fix set: activate the n8n “login-code” workflow, or set BREVO_API_KEY + BREVO_SENDER_EMAIL (a verified Brevo sender) in the Keys tab — the Freebuff gateway's email endpoints only deliver to test addresses in their current mode. You can continue as a guest meanwhile.`,
    );
  },
});

// Sign-in codes are sent by the Freebuff integrations gateway, which knows
// this project by its own key: VLY_INTEGRATION_KEY, a Convex environment
// variable set when the project was created.
function gatewayBaseUrl(): string {
  return (
    process.env.VLY_INTEGRATION_BASE_URL || "https://integrations.vly.ai"
  ).replace(/\/+$/, "");
}

const freebuffEmailOtpUrl = (): string =>
  `${gatewayBaseUrl()}/v1/email/otp`;

function freebuffEmailOtpHeaders(): Record<string, string> {
  const key = process.env.VLY_INTEGRATION_KEY;
  if (!key) {
    throw new ConvexError(
      "VLY_INTEGRATION_KEY is not set on this Convex deployment, so email sign-in cannot send codes.",
    );
  }
  return { Authorization: `Bearer ${key}` };
}
