import { Email } from "@convex-dev/auth/providers/Email";
import axios from "axios";
import { RandomReader, generateRandomString } from "@oslojs/crypto/random";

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

    // Fallback: platform OTP mail (keeps sign-in working when n8n is down or
    // the workflow hasn't been imported/activated yet).
    try {
      await axios.post(
        "https://auth.freebuff.app/send_otp",
        {
          to: email,
          otp: token,
          appName: process.env.VLY_APP_NAME || "MTN EV Charging (ECQM)",
        },
        {
          headers: {
            "x-api-key": "fb_email_2crN1hqIArZP2bEfvjp5Qik4",
          },
        },
      );
    } catch (error) {
      throw new Error(JSON.stringify(error));
    }
  },
});
