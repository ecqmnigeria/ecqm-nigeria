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
      `[ECQM] otpSendStatus.record failed: ${err instanceof Error ? err.message : String(err)}`,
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

  const subject = `Your ECQM EV Charging login code: ${token}`;
  const html = emailShell(
    "Your login code",
    `<p style="margin:0 0 16px;color:#374151;font-size:14px;line-height:1.6;">Use this code to sign in to ECQM EV Charging. It expires in 15 minutes.</p>
           <div style="margin:0 0 16px;padding:16px;border-radius:10px;background:#ffcc00;color:#111111;font-size:30px;font-weight:800;letter-spacing:8px;text-align:center;">${token}</div>
           <p style="margin:0;color:#6b7280;font-size:13px;">If you didn't request this code, you can safely ignore this email.</p>`,
  );
  const text = `Your ECQM EV Charging login code: ${token} (expires in 15 minutes).`;

  const reportSent = async (channel: string) => {
    console.log(
      `[ECQM] ${channel} delivered to ${email} (${Date.now() - sendStartedAt}ms)`,
    );
    await recordSendStatus(ctx, email, "sent", channel, undefined);
  };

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
      await reportSent("n8n login-code");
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

  // Channel 2 — SendByte transactional email (a real provider you control,
  // billed in Naira for African products). Set SENDBYTE_API_KEY and
  // SENDBYTE_SENDER_EMAIL (an address on a domain VERIFIED in SendByte) and
  // this channel takes over automatically.
  // Sandbox keys (sk_test_) simulate the full pipeline but deliver nothing,
  // so they are reported as not-delivered instead of a false success.
  const sendbyteKey = process.env.SENDBYTE_API_KEY;
  const sendbyteSender = process.env.SENDBYTE_SENDER_EMAIL;
  if (sendbyteKey && sendbyteSender) {
    try {
      const sendbyteRes = await fetch("https://api.sendbyte.africa/v1/emails", {
        method: "POST",
        headers: {
          Authorization: `Bearer ${sendbyteKey}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          from: `${process.env.EVENT_FROM_NAME || "ECQM EV Charging"} <${sendbyteSender}>`,
          to: [email],
          subject,
          html,
          text,
          ...(process.env.SENDBYTE_REPLY_TO?.trim()
            ? { reply_to: process.env.SENDBYTE_REPLY_TO.split(",").map((a) => a.trim()).filter(Boolean) }
            : {}),
        }),
        signal: AbortSignal.timeout(8_000),
      });
      const sendbyteBody = (await sendbyteRes.json().catch(() => ({}))) as {
        sandbox?: boolean;
        error?: { message?: string; code?: string } | string;
      };
      if (sendbyteRes.ok && sendbyteBody.sandbox !== true) {
        await reportSent("sendbyte");
        return;
      }
      if (sendbyteRes.ok) {
        channelStatus.push(
          "sendbyte: sandbox key (sk_test_) — simulated, nothing delivered",
        );
        console.warn(
          "[ECQM] SendByte sandbox key used; email was not delivered to a real inbox.",
        );
      } else {
        const detail =
          typeof sendbyteBody.error === "string"
            ? sendbyteBody.error
            : sendbyteBody.error?.message;
        // Keep the provider's machine-readable code and request id: quota,
        // payment and domain problems are only actionable when named.
        const errCode =
          typeof sendbyteBody.error === "object" && sendbyteBody.error !== null
            ? sendbyteBody.error.code
            : undefined;
        const requestId = sendbyteRes.headers.get("x-request-id");
        channelStatus.push(
          `sendbyte: HTTP ${sendbyteRes.status}${errCode ? ` ${errCode}` : ""}${
            detail ? " — " + detail : ""
          }${requestId ? ` (request ${requestId})` : ""}`,
        );
        console.warn(
          `[ECQM] SendByte OTP send failed: ${channelStatus[channelStatus.length - 1]}`,
        );
      }
    } catch (err) {
      const why =
        err instanceof Error && /timeout|abort/i.test(err.message)
          ? "timeout"
          : (err as { message?: string })?.message ?? "unknown error";
      channelStatus.push(`sendbyte: ${why}`);
      console.warn(`[ECQM] SendByte OTP send failed: ${why}`);
    }
  } else {
    channelStatus.push("sendbyte: not configured");
  }

  // Channel 3 — Brevo transactional email (a real provider you control).
  // VLY's email gateway runs in testing mode (it accepts only whitelisted
  // test recipients), so real inboxes are only guaranteed through a provider
  // with a verified sender. Set BREVO_API_KEY plus BREVO_SENDER_EMAIL (an
  // address you verified under Brevo → Senders) and this channel takes over
  // automatically; without the keys it is skipped.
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
            name: process.env.EVENT_FROM_NAME || "ECQM EV Charging",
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
        await reportSent("brevo");
        return;
      }
      const detail = ((await brevoRes.json().catch(() => ({}))) as {
        message?: string;
      }).message;
      channelStatus.push(
        `brevo: HTTP ${brevoRes.status}${detail ? " — " + detail : ""}`,
      );
      console.warn(
        `[ECQM] Brevo OTP send failed: ${channelStatus[channelStatus.length - 1]}`,
      );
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

  // Channel 4 — branded gateway email (same From as every other ECQM
  // notification: EVENT_FROM_NAME <EVENT_FROM>, e.g.
  // "ECQM Nigeria ECQM <ev.charge.ecqmnigeria@gmail.com>"). This endpoint
  // HONOURS the sender we pass, so it runs BEFORE the platform OTP mailer:
  // that mailer stamps the gateway's own project sender (the unbranded
  // "empty-meals-remain"-style name) and ignores anything we brand.
  // Also reached on rate-limit 429s from earlier channels — the branded
  // endpoint may still have budget.
  let platformRateLimited = false;
  try {
    const sender = `${process.env.EVENT_FROM_NAME ?? "ECQM EV Charging"} <${process.env.EVENT_FROM ?? "noreply@ecqmevqueuemanager.freebuff.app"}>`;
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
    const body = (await res.json().catch(() => ({}))) as Record<string, unknown>;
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
      await reportSent("branded gateway");
      return;
    }
  } catch (err) {
    const why =
      err instanceof Error && /timeout|abort/i.test(err.message)
        ? "timeout"
        : (err as { message?: string })?.message ?? "unknown error";
    console.warn(`[ECQM] branded OTP email channel failed: ${why}`);
    channelStatus.push(`branded gateway: ${why}`);
  }

  // Channel 5 — platform OTP mailer on the VLY gateway: LAST RESORT ONLY.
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
        appName: process.env.VLY_APP_NAME || "ECQM EV Charging (ECQM)",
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
        `[ECQM] platform OTP send failed: ${channelStatus[channelStatus.length - 1]}`,
      );
    }
  }

  const summary = channelStatus.join("; ");
  console.warn(
    `[ECQM] OTP send finished with NO delivered mail (${Date.now() - sendStartedAt}ms) for ${email}: ${summary}`,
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
  const FIX_NOTE =
    "Admin fix set: activate the n8n “login-code” workflow, or set SENDBYTE_API_KEY + SENDBYTE_SENDER_EMAIL (a domain verified in SendByte) or BREVO_API_KEY + BREVO_SENDER_EMAIL (a verified Brevo sender) in the Keys tab — the Freebuff gateway's email endpoints only deliver to test addresses in their current mode. You can continue as a guest meanwhile.";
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
