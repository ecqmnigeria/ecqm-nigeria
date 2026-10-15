import { Email } from "@convex-dev/auth/providers/Email";
import axios from "axios";
import { RandomReader, generateRandomString } from "@oslojs/crypto/random";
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
    // Bound every outbound email channel tightly: `auth:signIn` runs as a
    // Convex ACTION, and the browser tears down the in-flight WebSocket call
    // when the action drags on, surfacing to users as
    // "Connection lost while action was in flight". Hard timeouts keep the
    // action short even when n8n or the gateways hang.
    // Primary channel: the "ECQM 11 · Login Code" n8n workflow — Gmail sender
    // name "MTN EV Charging" instead of the platform default. Fired directly
    // (not via notify.dispatch) because auth OTPs are not notification logs.
    const base = process.env.N8N_WEBHOOK_BASE_URL;
    let n8nSent = false;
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
        n8nSent = true;
      } catch (err) {
        // Workflow missing/inactive (404) or webhook error — fall back below.
        console.warn("[ECQM] n8n login-code webhook failed:", err);
      }
    }
    if (n8nSent) return;

    // Middle channel: the same built-in branded email as every other ECQM
    // notification (VLY gateway → SES), mirroring the ECQM 11 workflow's
    // "MTN EV Charging login code" mail. Called as a plain bounded fetch so
    // nothing heavy is bundled into the auth action — a 5.3 MB SDK import
    // here made every cold-started auth:signIn slow enough for the browser
    // to tear down the connection mid-action ("Connection lost while
    // action was in flight"). Plain fetch is all the gateway needs.
    try {
      const sender = `${process.env.EVENT_FROM_NAME ?? "MTN EV Charging"} <${process.env.EVENT_FROM ?? "noreply@mtnnigeriaevqueuemanager.freebuff.app"}>`;
      const controller = new AbortController();
      const abortTimer = setTimeout(() => controller.abort(), 8_000);
      let body: Record<string, unknown>;
      try {
        const res = await fetch(`${gatewayBaseUrl()}/v1/email/send`, {
          method: "POST",
          headers: {
            Authorization: `Bearer ${process.env.VLY_INTEGRATION_KEY}`, // same key the gateway provisioned
            "Content-Type": "application/json",
            "X-Vly-Version": "0.1.0",
          },
          body: JSON.stringify({
            to: [email],
            from: sender,
            subject: `Your MTN EV Charging login code: ${token}`,
            html: emailShell(
              "Your login code",
              `<p style="margin:0 0 16px;color:#374151;font-size:14px;line-height:1.6;">Use this code to sign in to MTN EV Charging. It expires in 15 minutes.</p>
           <div style="margin:0 0 16px;padding:16px;border-radius:10px;background:#ffcc00;color:#111111;font-size:30px;font-weight:800;letter-spacing:8px;text-align:center;">${token}</div>
           <p style="margin:0;color:#6b7280;font-size:13px;">If you didn't request this code, you can safely ignore this email.</p>`,
            ),
            text: `Your MTN EV Charging login code: ${token} (expires in 15 minutes).`,
          }),
          signal: controller.signal,
        });
        body = (await res.json().catch(() => ({}))) as Record<string, unknown>;
        if (!res.ok) {
          console.warn(
            "[ECQM] branded OTP email rejected by gateway:",
            typeof body.error === "string" ? body.error : `HTTP ${res.status}`,
          );
          // fall through to the platform mailer
        } else if (body.status === "failed") {
          console.warn("[ECQM] branded OTP email failed at gateway:", body.error);
          // fall through to the platform mailer
        } else {
          console.log("[ECQM] branded OTP accepted by gateway — also sending platform OTP as delivery backup (same code; the gateway has no verified sender domain yet, so a silently lost SES send would otherwise orphan the login).");
          // fall through to the platform mailer: same token, so if the branded
          // mail truly lands, the user simply sees the same code twice.
        }
      } finally {
        clearTimeout(abortTimer);
      }
    } catch (err) {
      // Never block sign-in on the branded channel; the platform mailer below
      // is the last-resort fallback. Treat an abort as a normal failure.
      console.warn("[ECQM] branded OTP email channel failed:", err);
    }

    // Last-resort fallback: platform OTP mail (keeps sign-in working when the
    // n8n workflow and the branded gateway are both unavailable).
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
    } catch (error) {
      throw freebuffEmailOtpError(error);
    }
    console.log(
      `[ECQM] OTP send total ${Date.now() - sendStartedAt}ms for ${email}`,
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
    throw new Error(
      "VLY_INTEGRATION_KEY is not set on this Convex deployment, so email sign-in cannot send codes.",
    );
  }
  return { Authorization: `Bearer ${key}` };
}

// Never stringify the whole request error: it carries the request headers.
function freebuffEmailOtpError(error: unknown): Error {
  const response = (
    error as { response?: { status?: number; data?: { error?: unknown } } }
  )?.response;
  if (response) {
    const detail =
      typeof response.data?.error === "string" ? `: ${response.data.error}` : "";
    return new Error(
      `Could not send the sign-in code (HTTP ${response.status})${detail}`,
    );
  }
  const message = error instanceof Error ? error.message : String(error);
  return new Error(`Could not send the sign-in code: ${message}`);
}
