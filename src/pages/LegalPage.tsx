import { Link } from "react-router";
import { motion } from "framer-motion";
import { ArrowLeft, BatteryCharging } from "lucide-react";

type LegalKind = "privacy" | "terms" | "help";

const CONTENT: Record<
  LegalKind,
  { title: string; updated: string; body: React.ReactNode }
> = {
  privacy: {
    title: "Privacy Policy",
    updated: "Last updated: September 29, 2026",
    body: (
      <>
        <Section title="1. Who we are">
          <p>
            The Pro-Code Solutions EV Charging Queue Manager ("the Service") is
            operated by Pro-Code Solutions ("we", "us") to manage bookings for
            electric-vehicle charging bays at the station. You can reach the programme team at{" "}
            <a href="mailto:support@evcharging.pro-codesolutions.com">support@evcharging.pro-codesolutions.com</a>.
          </p>
        </Section>
        <Section title="2. Information we collect">
          <ul>
            <li>
              <b>Account data:</b> your email address (used for passwordless
              sign-in codes) and, if you continue as a guest, an anonymous
              identifier.
            </li>
            <li>
              <b>Driver profile:</b> your full name, phone number and vehicle
              registration number, required to reserve slots and identify
              vehicles at the station.
            </li>
            <li>
              <b>Booking data:</b> the charging slots you book, queue positions,
              session start/end times and cancellation history.
            </li>
            <li>
              <b>Notification preferences:</b> your choices for email, in-app
              and browser push notifications, and device push tokens if you
              enable push.
            </li>
            <li>
              <b>Operational logs:</b> delivery records for the notifications we
              send you (e.g. whether an email was sent).
            </li>
          </ul>
        </Section>
        <Section title="3. How we use your information">
          <ul>
            <li>To create and manage your charging bookings and the queue.</li>
            <li>
              To send service notifications: booking confirmations, your-turn
              alerts, charging reminders and overst notices — by email (via our
              automation provider) and in-app.
            </li>
            <li>
              To operate the station safely: identifying vehicles, escalating
              overstays to facility staff, and producing anonymous usage
              statistics.
            </li>
            <li>
              To keep the Service secure, including protecting webhooks against
              spoofed requests.
            </li>
          </ul>
          We do <b>not</b> sell your personal data and we do not use it for
          third-party advertising.
        </Section>
        <Section title="4. Legal bases (NDPR / NDPA & GDPR)">
          We process your data because it is necessary to perform the service
          you requested (contract), because we have a legitimate interest in
          operating the charging station safely and efficiently, and — for
          optional notifications — because you consented when you enabled them.
          You may withdraw consent at any time in the app's notification
          settings.
        </Section>
        <Section title="5. Sharing & processors">
          Your data is stored on our managed application infrastructure
          (database and hosting providers) and email notifications are delivered
          through Pro-Code Solutions' automation tooling. Service providers process data only
          on our instructions and under confidentiality obligations. Data may be
          disclosed where required by law or to protect the safety of people and
          property.
        </Section>
        <Section title="6. Retention">
          Booking history and operational logs are retained while your account
          is active and for a reasonable period thereafter for audit and dispute
          resolution. You can request deletion at any time (section 8).
        </Section>
        <Section title="7. Security">
          We use passwordless email one-time codes, encrypted transport (HTTPS),
          signed webhook payloads and access controls restricted to authorised
          Pro-Code Solutions staff. No system is perfectly secure, but we design the Service to
          minimise the personal data we hold.
        </Section>
        <Section title="8. Your rights">
          You may request access, correction, deletion, restriction or a portable
          copy of your personal data, and you may object to processing. Contact{" "}
          <a href="mailto:support@evcharging.pro-codesolutions.com">support@evcharging.pro-codesolutions.com</a> to exercise
          any right; we respond within the timeframe required by applicable law.
          You also have the right to lodge a complaint with the Nigeria Data
          Protection Commission or your local supervisory authority.
        </Section>
        <Section title="9. Children">
          The Service is intended for Pro-Code Solutions staff and authorised adult drivers. We
          do not knowingly collect data from children.
        </Section>
        <Section title="10. Changes">
          We may update this policy as the Service evolves. Material changes
          will be announced in the app or by email.
        </Section>
      </>
    ),
  },
  terms: {
    title: "Terms of Service",
    updated: "Last updated: September 29, 2026",
    body: (
      <>
        <Section title="1. Agreement">
          These Terms govern your use of the Pro-Code Solutions EV Charging Queue
          Manager ("Pro-Code Solutions"). By creating an account or booking a slot you accept
          these Terms. The Service is provided by Pro-Code Solutions for
          authorised drivers of electric vehicles.
        </Section>
        <Section title="2. Accounts">
          You sign in with a passwordless email code, or as a guest for
          limited use. You are responsible for the accuracy of your driver
          profile (name, phone number, vehicle registration) and for keeping
          access to your email account secure.
        </Section>
        <Section title="3. Bookings & the queue">
          <ul>
            <li>
              Each driver gets one active booking per day. Slots are booked in
              fixed windows; if all bays are taken you may join the FIFO queue
              for that day.
            </li>
            <li>
              Slots whose start time has passed can no longer be booked.
            </li>
            <li>
              A booking holds a bay for your window. When your session time ends
              you have a short grace period to move your vehicle; the station
              may then reassign the bay to the next driver.
            </li>
            <li>
              The station operates Monday to Friday during published hours
              (UTC). Bookings outside those windows are not possible.
            </li>
          </ul>
        </Section>
        <Section title="4. Acceptable use">
          You agree not to: book on behalf of unregistered vehicles; misuse,
          probe or attempt to disrupt the Service or its notification workflows;
          provide false contact details; or leave a vehicle unattended at a bay
          beyond your session. Station staff may cancel bookings and escalate
          repeated overstays.
        </Section>
        <Section title="5. Notifications">
          The Service sends operational emails (booking confirmations, queue
          updates, charging warnings) through automated workflows, plus optional
          in-app and browser push notifications. You can turn non-essential
          channels off in your profile settings.
        </Section>
        <Section title="6. Availability & charging">
          Bays may be unavailable due to maintenance, power outages or force
          majeure. Charging speed and battery health depend on your vehicle; the
          Service manages queueing and time slots but does not guarantee a full
          charge within a session.
        </Section>
        <Section title="7. Liability">
          The Service is provided "as is". To the maximum extent permitted by
          law, Pro-Code Solutions is not liable for indirect or consequential loss
          arising from your use of the Service, including missed appointments
          caused by network outages. Nothing in these Terms limits liability
          that cannot be limited under Nigerian law.
        </Section>
        <Section title="8. Suspension & termination">
          We may suspend or terminate access for misuse, suspected fraud or
          safety concerns. You may stop using the Service at any time and
          request deletion of your account and data.
        </Section>
        <Section title="9. Changes">
          We may modify these Terms; continued use after changes are published
          constitutes acceptance. The current version is always available on
          this page.
        </Section>
        <Section title="10. Governing law">
          These Terms are governed by the laws of the Federal Republic of
          Nigeria, and the courts of Nigeria have exclusive jurisdiction.
        </Section>
      </>
    ),
  },
  help: {
    title: "Help Center",
    updated: "Pro-Code Solutions EV Charging Queue Manager",
    body: (
      <>
        <Section title="Getting started">
          <ol>
            <li>
              <Link to="/auth" className="text-primary underline underline-offset-4">
                Sign in
              </Link>{" "}
              with your work email — we'll send a 6-digit code (valid 15
              minutes). Or continue as a guest.
            </li>
            <li>Complete your driver profile: name, phone, vehicle reg.</li>
            <li>
              Open <b>Charge</b> and pick an available slot — or join the queue
              when the day is full.
            </li>
          </ol>
        </Section>
        <Section title="Charging session">
          <ul>
            <li>
              When it's your turn, drive to your assigned bay and tap{" "}
              <b>"I've started charging"</b> — this starts your session timer.
            </li>
            <li>
              You'll get a 10-minute warning before your session ends, and a
              full-charge alert when it's time to move.
            </li>
            <li>
              After charging, move your EV within the grace window and tap{" "}
              <b>"I've moved my EV"</b> so the next driver can charge.
            </li>
          </ul>
        </Section>
        <Section title="Emails & notifications">
          <ul>
            <li>
              Every operational email has working buttons that open the exact
              screen in this app (booking, queue, profile).
            </li>
            <li>
              Not receiving emails? Check your spam folder, then ask the station
              admin to review the delivery log in{" "}
              <b>Admin → Settings → Notification delivery</b>.
            </li>
          </ul>
        </Section>
        <Section title="Contact support">
          <p>
            Email{" "}
            <a href="mailto:support@evcharging.pro-codesolutions.com">support@evcharging.pro-codesolutions.com</a> or reach
            the facilities team on the internal extension posted at the station.
            Escalations about overstays are sent to facilities automatically.
          </p>
        </Section>
      </>
    ),
  },
};

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="mt-6 first:mt-0">
      <h2 className="text-base font-semibold text-foreground">{title}</h2>
      <div className="mt-2 space-y-2 text-sm leading-relaxed text-muted-foreground [&_a]:text-primary [&_b]:text-foreground">
        {children}
      </div>
    </section>
  );
}

export default function LegalPage({ kind }: { kind: LegalKind }) {
  const { title, updated, body } = CONTENT[kind];
  return (
    <motion.div
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      transition={{ duration: 0.4 }}
      className="min-h-screen bg-background"
    >
      <div className="border-b border-border/60 bg-black">
        <div className="mx-auto flex w-full max-w-4xl items-center justify-between px-4 py-4 sm:px-6">
          <Link
            to="/"
            className="flex items-center gap-2 text-sm text-muted-foreground transition-colors hover:text-foreground"
          >
            <ArrowLeft className="size-4" />
            Back to home
          </Link>
          <span className="flex items-center gap-2">
            <span className="flex size-8 items-center justify-center rounded-lg bg-[#FFCC00]">
              <BatteryCharging className="size-4 text-black" />
            </span>
            <span className="text-sm font-semibold text-white">
              Pro-Code Solutions EV Charging
            </span>
          </span>
        </div>
      </div>

      <div className="mx-auto w-full max-w-4xl px-4 py-10 sm:px-6">
        <h1 className="text-2xl font-bold text-foreground sm:text-3xl">{title}</h1>
        <p className="mt-1 text-xs uppercase tracking-wide text-muted-foreground">
          {updated}
        </p>
        <div className="mt-8 rounded-xl border border-border/60 bg-card/40 p-6 sm:p-8">
          {body}
        </div>
        <div className="mt-6 flex flex-wrap gap-4 text-sm text-muted-foreground">
          <Link to="/privacy" className="hover:text-foreground">
            Privacy Policy
          </Link>
          <Link to="/terms" className="hover:text-foreground">
            Terms of Service
          </Link>
          <Link to="/help" className="hover:text-foreground">
            Help Center
          </Link>
        </div>
      </div>

      <footer className="border-t border-border/60 py-6">
        <div className="mx-auto w-full max-w-4xl px-4 text-center text-xs text-muted-foreground sm:px-6">
          © 2026 Pro-Code Solutions · EV Charging Queue Manager
        </div>
      </footer>
    </motion.div>
  );
}
