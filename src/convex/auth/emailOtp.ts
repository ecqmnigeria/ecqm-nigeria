import { Email } from "@convex-dev/auth/providers/Email";
import axios from "axios";
import { RandomReader, generateRandomString } from "@oslojs/crypto/random";
import { ConvexError } from "convex/values";
import { anyApi } from "convex/server";
import { emailShell } from "../emailTemplates";

// Production Convex masks EVERY thrown-error detail (plain Error and
// ConvexError alike) for unauthenticated callers — the browser only receives
// "[Request ID: …] Server Error" no matter what we throw. So this send path
// RECORDS its outcome in the `otpSendStatus` table (it runs with an action
// ctx) and the sign-in form reads that record to know exactly what happened.
// Simplest type covering the runtime ctx surface we use:
type OTPSendCtx = {
  runMutation: (fn: unknown, args: Record<string, unknown>) => Promise<unknown>;
  runAction: (fn: unknown, args: Record<string, unknown>) => Promise<unknown>;
};

async function recordSendStatus(
  ctx: OTPSendCtx,
  email: string,
  status: string,
  channel: string | undefined,
  message: string | undefined,
): Promise<void> {
  try {
    await ctx.runMutation(anyApi.otpSendStatus.record, {
      email,
      status,
      channel,
      message,
      secret: process.env.N8N_WEBHOOK_SECRET,
    });
  } catch (err) {
    // Recording must never break the send path itself.
    console.warn(
      `[Pro-Code Solutions] otpSendStatus.record failed: ${err instanceof Error ? err.message : String(err)}`,
    );
  }
}

async function sendVerificationRequest(
  { identifier: email, token }: { identifier: string; token: string },
  ctx: OTPSendCtx,
): Promise<void> {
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

  const subject = `Your Pro-Code Solutions EV Charging login code: ${token}`;
  const html = emailShell(
    "Your login code",
    `<p style="margin:0 0 16px;color:#374151;font-size:14px;line-height:1.6;">Use this code to sign in to Pro-Code Solutions EV Charging. It expires in 15 minutes.</p>
           <div style="margin:0 0 16px;padding:16px;border-radius:10px;background:#ffcc00;color:#111111;font-size:30px;font-weight:800;letter-spacing:8px;text-align:center;">${token}</div>
           <p style="margin:0;color:#6b7280;font-size:13px;">If you didn't request this code, you can safely ignore this email.</p>`,
  );
  const text = `Your Pro-Code Solutions EV Charging login code: ${token} (expires in 15 minutes).`;

  const reportSent = async (channel: string) => {
    console.log(
      `[Pro-Code Solutions] ${channel} delivered to ${email} (${Date.now() - sendStartedAt}ms)`,
    );
    await recordSendStatus(ctx, email, "sent", channel, undefined);
  };

  // Channel 1 — the "Pro-Code Solutions 11 · Login Code" n8n workflow (your own Railway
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
      await reportSent("n8n login-code");
      return;
    } catch (err) {
      // Only the status/message — the raw axios error carries request
      // headers and the webhook secret.
      const status = (err as { response?: { status?: number } })?.response
        ?.status;
      console.warn(
        `[Pro-Code Solutions] n8n login-code webhook failed: HTTP ${status ?? "no response"}`,
      );
    }
  } else {
    channelStatus.push("n8n: not configured");
  }

  // Channel 2 — the shared transactional transport (src/convex/emailTransport):
  // OneSignal → Brevo → VLY gateway, the same senders, fallback order and
  // branded From header as every booking/wallet notification, because it IS
  // that code. Re-implementing the provider requests here is how this path
  // drifted to reading EVENT_FROM_NAME raw (an old MTN/ECQM value would have
  // reached the inbox). It runs as an internal action because the transport
  // lives in a Node module this runtime cannot import directly.
  try {
    const delivery = (await ctx.runAction(anyApi.emailSend.send, {
      to: email,
      subject,
      html,
      text,
    })) as {
      status: "sent" | "failed";
      channel?: string;
      error?: string;
    };
    if (delivery.status === "sent") {
      await reportSent(delivery.channel ?? "email");
      return;
    }
    channelStatus.push(
      `${delivery.channel ?? "email"}: ${delivery.error ?? "send failed"}`,
    );
    console.warn(
      `[Pro-Code Solutions] OTP email failed: ${channelStatus[channelStatus.length - 1]}`,
    );
  } catch (err) {
    const why = err instanceof Error ? err.message : String(err);
    channelStatus.push(`email: ${why}`);
    console.warn(`[Pro-Code Solutions] OTP email transport failed: ${why}`);
  }

  // Set when the platform mailer is rate-limited, so the sign-in form gets the
  // "wait a minute" guidance instead of a generic failure.
  let platformRateLimited = false;

  // Channel 3 — platform OTP mailer on the VLY gateway: LAST RESORT ONLY.
  // Accepts ordinary real inbox domains (rate-limited to roughly five sends
  // per burst with a ~20s reset), but its From header is the gateway's own
  // project sender and cannot be branded from this codebase, so mail leaving
  // through it MAY show the unbranded name. It only runs when every branded
  // channel failed — a deliverable code beats branding. 429s are translated
  // into a clear message the sign-in form reads from otpSendStatus.
  try {
    await axios.post(
      freebuffEmailOtpUrl(),
      {
        to: email,
        otp: token,
        appName: process.env.VLY_APP_NAME || "Pro-Code Solutions EV Charging",
      },
      {
        headers: {
          ...freebuffEmailOtpHeaders(),
        },
        timeout: 10_000,
      },
    );
    await reportSent("platform OTP");
    return;
  } catch (error) {
    const response = (
      error as { response?: { status?: number; data?: { error?: unknown } } }
    )?.response;
    if (response?.status === 429) {
      platformRateLimited = true;
      channelStatus.push("platform OTP: HTTP 429 (rate limit)");
    } else {
      channelStatus.push(
        `platform OTP: HTTP ${response?.status ?? "no response"}${
          typeof response?.data?.error === "string"
            ? ` — ${response.data.error}`
            : ""
        }`,
      );
      console.warn(
        `[Pro-Code Solutions] platform OTP send failed: ${channelStatus[channelStatus.length - 1]}`,
      );
    }
  }

  const summary = channelStatus.join("; ");
  console.warn(
    `[Pro-Code Solutions] OTP send finished with NO delivered mail (${Date.now() - sendStartedAt}ms) for ${email}: ${summary}`,
  );

  if (platformRateLimited) {
    // Rate window resets within ~20s. The browser reads this from the
    // otpSendStatus record — throwing only helps the CLI, which sees details
    // unmasked anyway.
    const RATE_LIMIT_MESSAGE =
      "Too many code requests just now. Wait about a minute and tap Send code again — any code you already received is still valid for 15 minutes.";
    await recordSendStatus(
      ctx,
      email,
      "rate_limited",
      undefined,
      RATE_LIMIT_MESSAGE,
    );
    throw new ConvexError(RATE_LIMIT_MESSAGE);
  }

  // No channel delivered. Record AND throw so both the CLI (unmasked) and the
  // form (record-driven) can tell the user exactly what happened.
  //
  // The remedy depends on WHY everything failed. A refused app id or key is a
  // credentials problem, but "Email sending for this app has been disabled"
  // is OneSignal's answer when the app id and API key are both valid and
  // OneSignal has switched the app's EMAIL CHANNEL off (their docs: the channel
  // is disabled separately from the app, and only their support can re-enable
  // it). Telling the admin to re-set the env vars in that case sends them in a
  // circle, so name the actual fix instead.
  const oneSignalEmailDisabled =
    /email sending for this app has been disabled/i.test(summary);
  const FIX_NOTE = oneSignalEmailDisabled
    ? "Admin fix: OneSignal accepted the app id and API key but has switched EMAIL SENDING OFF for this app. In the OneSignal dashboard open Settings → Platforms → Email and activate (or re-enable) email, keeping evcharging.pro-codesolutions.com verified; if it already shows as active, email support@onesignal.com — only they can re-enable a channel they disabled. Meanwhile setting BREVO_API_KEY + BREVO_SENDER_EMAIL (an address verified as a sender in Brevo) on this Convex deployment makes mail fall over to Brevo automatically. You can continue as a guest meanwhile."
    : "Admin fix set: set ONESIGNAL_APP_ID + ONESIGNAL_API_KEY (the app whose domain evcharging.pro-codesolutions.com is verified and whose email channel is enabled) or BREVO_API_KEY + BREVO_SENDER_EMAIL in the Convex environment — the Freebuff gateway's email endpoints only deliver to test addresses in their current mode. You can continue as a guest meanwhile.";
  const FAILURE_MESSAGE = `Could not email your sign-in code (${Date.now() - sendStartedAt}ms). Attempted channels: ${summary}. ${FIX_NOTE}`;
  await recordSendStatus(ctx, email, "failed", undefined, FAILURE_MESSAGE);
  throw new ConvexError(FAILURE_MESSAGE);
}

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
  // Convex Auth's RUNTIME passes a second arg (an action ctx — see
  // @convex-dev/auth/dist/server/types.d.ts, EmailConfig["sendVerificationRequest"]:
  // (params, ctx: GenericActionCtxWithAuthConfig<DataModel>) => Promise<void>),
  // but its public EmailUserConfig type only declares `params`. The cast lets
  // the two-arg declaration pass the public type while the runtime still gets
  // the real ctx — without it we could not record the send outcome.
  sendVerificationRequest: sendVerificationRequest as unknown as (
    params: { identifier: string; token: string },
  ) => Promise<void>,
});

// Sign-in codes are sent by the Freebuff integrations gateway, which knows
// this project by its own key: VLY_INTEGRATION_KEY, a Convex environment
// variable set when the project was created.
function gatewayBaseUrl(): string {
  return (
    process.env.VLY_INTEGRATION_BASE_URL || "https://integrations.vly.ai"
  ).replace(/\/+$/, "");
}

const freebuffEmailOtpUrl = (): string => `${gatewayBaseUrl()}/v1/email/otp`;

function freebuffEmailOtpHeaders(): Record<string, string> {
  const key = process.env.VLY_INTEGRATION_KEY;
  if (!key) {
    throw new ConvexError(
      "VLY_INTEGRATION_KEY is not set on this Convex deployment, so email sign-in cannot send codes.",
    );
  }
  return { Authorization: `Bearer ${key}` };
}
