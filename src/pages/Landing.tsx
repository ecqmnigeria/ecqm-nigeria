import { motion } from "framer-motion";
import { Zap } from "lucide-react";
import { Link } from "react-router";
import { useAuth } from "@/hooks/use-auth";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent } from "@/components/ui/card";
import { InstallBanner } from "@/components/pwa/InstallBanner";

const steps = [
  {
    icon: "📅",
    title: "Book Your Slot",
    body: "Log in with your Pro-Code Solutions credentials and select an available time slot that fits your schedule. Choose your preferred charging station and confirm your booking in seconds.",
  },
  {
    icon: "🔌",
    title: "Plug In & Charge",
    body: "Arrive at your booked time, plug in your EV, and let it charge. Our system monitors your charging progress so you don't have to sit and watch.",
  },
  {
    icon: "🔔",
    title: "Get Notified & Go",
    body: "Receive an instant push notification and email when your EV is fully charged. Move your vehicle promptly so the next colleague can charge theirs.",
  },
];

const features = [
  {
    icon: "🗓️",
    title: "Smart Slot Booking",
    body: "View real-time slot availability and book your charging window in advance. Never show up to find EV station occupied again.",
  },
  {
    icon: "📊",
    title: "Live Queue Management",
    body: "See exactly where you stand in the queue. Your position updates in real-time as people ahead of you complete their charging sessions.",
  },
  {
    icon: "📲",
    title: "Instant Notifications",
    body: "Get push notifications and emails the moment your EV is fully charged, and when it's your turn to plug in.",
  },
];

function Logo() {
  return (
    <span className="inline-flex items-center gap-2.5">
      <img src="/logo.svg" alt="Pro-Code Solutions" className="size-8 rounded-lg" />
      <span className="font-bold tracking-tight">
        <span className="text-foreground">Pro-Code Solutions</span>{" "}
        <span className="text-primary">EV Charging</span>
      </span>
    </span>
  );
}

export default function Landing() {
  const { isAuthenticated, isLoading } = useAuth();

  return (
    <div className="min-h-screen bg-background text-foreground">
      {/* Nav */}
      <header className="sticky top-0 z-40 border-b border-border/60 bg-background/80 backdrop-blur-md">
        <div className="mx-auto flex h-16 w-full max-w-6xl items-center justify-between px-4 sm:px-6">
          <Logo />
          <nav className="hidden items-center gap-8 text-sm text-muted-foreground md:flex">
            <a href="#features" className="transition-colors hover:text-foreground">
              Features
            </a>
            <a href="#how" className="transition-colors hover:text-foreground">
              How it works
            </a>
            <a href="#contact" className="transition-colors hover:text-foreground">
              Contact
            </a>
          </nav>
          <div className="flex items-center gap-2">
            {!isLoading && isAuthenticated ? (
              <Button asChild className="gap-1.5 font-semibold">
                <Link to="/dashboard">
                  Open dashboard
                </Link>
              </Button>
            ) : (
              <>
                <Button asChild variant="ghost" className="hidden sm:inline-flex">
                  <Link to="/auth">Sign in</Link>
                </Button>
                <Button asChild className="gap-1.5 font-semibold">
                  <Link to="/auth">
                    Book a Charging Slot
                  </Link>
                </Button>
              </>
            )}
          </div>
        </div>
      </header>

      {/* Hero */}
      <section className="grid-bg relative overflow-hidden">
        <div
          aria-hidden
          className="pointer-events-none absolute -top-40 left-1/2 h-[480px] w-[720px] -translate-x-1/2 rounded-full bg-primary/15 blur-[120px]"
        />
        <div className="relative mx-auto flex w-full max-w-6xl flex-col items-center px-4 pb-24 pt-20 text-center sm:px-6 sm:pt-28">
          <motion.div
            initial={{ opacity: 0, y: 12 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.5 }}
          >
            <Badge
              variant="outline"
              className="mb-6 gap-2 border-primary/40 bg-primary/10 px-3 py-1 text-primary"
            >
              <span className="pulse-dot inline-block size-1.5 rounded-full bg-primary" />
              Pro-Code Solutions — EV Charging Queue Manager
            </Badge>
          </motion.div>

          <motion.h1
            initial={{ opacity: 0, y: 16 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.55, delay: 0.08 }}
            className="max-w-3xl text-balance text-4xl font-extrabold leading-[1.05] tracking-tight sm:text-6xl"
          >
            Charge Smarter. Wait Less.
            <span className="block text-primary text-glow">Drive More.</span>
          </motion.h1>

          <motion.p
            initial={{ opacity: 0, y: 16 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.55, delay: 0.16 }}
            className="mt-6 max-w-2xl text-pretty text-base leading-relaxed text-muted-foreground sm:text-lg"
          >
            Pro-Code Solutions' EV Charging Station Booking System ensures every employee gets fair,
            organized access to on-premises EV charging — no more guessing, no more waiting
            in the dark.
          </motion.p>

          <motion.div
            initial={{ opacity: 0, y: 16 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.55, delay: 0.24 }}
            className="mt-10 flex flex-col items-center gap-3 sm:flex-row"
          >
            <Button asChild size="lg" className="glow-lime gap-2 px-8 text-base font-semibold">
              <Link to="/auth">
                <Zap className="size-5" />
                Book a Charging Slot
              </Link>
            </Button>
            <Button asChild size="lg" variant="outline" className="px-8 text-base">
              <Link to="/dashboard">View Live Queue</Link>
            </Button>
          </motion.div>

          <motion.p
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            transition={{ duration: 0.6, delay: 0.34 }}
            className="mt-8 text-sm font-medium text-muted-foreground"
          >
            Available Monday – Friday | 8:00 AM – 4:00 PM
            <span className="mx-2 text-primary">•</span>
            6 Stations · 12 Charging Guns
            <span className="mx-2 text-primary">•</span>
            Real-time Notifications
          </motion.p>

          {/* PWA install awareness — inline in the hero flow so it never
              overlaps or covers any content. Sits right under the CTAs where
              "one tap to install" reads naturally. Hidden when already
              installed or dismissed. */}
          <motion.div
            initial={{ opacity: 0, y: 12 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.5, delay: 0.45 }}
            className="mt-10 w-full max-w-2xl"
          >
            <InstallBanner compact />
          </motion.div>
        </div>
      </section>

      {/* How it works */}
      <section id="how" className="border-t border-border/60 py-24">
        <div className="mx-auto w-full max-w-6xl px-4 sm:px-6">
          <div className="mx-auto max-w-2xl text-center">
            <h2 className="text-3xl font-bold tracking-tight sm:text-4xl">How It Works</h2>
            <p className="mt-4 text-muted-foreground">
              Three simple steps to get your EV charged at work
            </p>
          </div>
          <div className="mt-14 grid gap-6 md:grid-cols-3">
            {steps.map((s, i) => (
              <motion.div
                key={s.title}
                initial={{ opacity: 0, y: 20 }}
                whileInView={{ opacity: 1, y: 0 }}
                viewport={{ once: true, margin: "-80px" }}
                transition={{ duration: 0.5, delay: i * 0.1 }}
                className="relative rounded-xl border border-border/70 bg-card/60 p-6 transition-colors hover:border-primary/40"
              >
                <div className="mb-4 text-3xl" aria-hidden>
                  {s.icon}
                </div>
                <span className="text-sm font-bold text-primary">
                  Step {i + 1}
                </span>
                <h3 className="mt-1 text-lg font-semibold">{s.title}</h3>
                <p className="mt-2 text-sm leading-relaxed text-muted-foreground">{s.body}</p>
              </motion.div>
            ))}
          </div>
        </div>
      </section>

      {/* Features */}
      <section id="features" className="border-t border-border/60 bg-secondary/20 py-24">
        <div className="mx-auto w-full max-w-6xl px-4 sm:px-6">
          <div className="mx-auto max-w-2xl text-center">
            <h2 className="text-3xl font-bold tracking-tight sm:text-4xl">
              Everything You Need for Stress-Free EV Charging
            </h2>
          </div>
          <div className="mt-14 grid gap-6 md:grid-cols-3">
            {features.map((f, i) => (
              <motion.div
                key={f.title}
                initial={{ opacity: 0, y: 20 }}
                whileInView={{ opacity: 1, y: 0 }}
                viewport={{ once: true, margin: "-80px" }}
                transition={{ duration: 0.5, delay: i * 0.1 }}
              >
                <Card className="group h-full border-border/70 bg-card/60 transition-colors hover:border-primary/40">
                  <CardContent className="p-6">
                    <div className="mb-5 flex size-11 items-center justify-center rounded-xl bg-primary/10 text-2xl transition-all group-hover:glow-lime-sm">
                      <span aria-hidden>{f.icon}</span>
                    </div>
                    <h3 className="text-lg font-semibold">{f.title}</h3>
                    <p className="mt-2 text-sm leading-relaxed text-muted-foreground">{f.body}</p>
                  </CardContent>
                </Card>
              </motion.div>
            ))}
          </div>
        </div>
      </section>

      {/* Tagline CTA */}
      <section className="grid-bg border-t border-border/60 py-24">
        <div className="mx-auto w-full max-w-3xl px-4 text-center sm:px-6">
          <h2 className="text-3xl font-bold tracking-tight sm:text-4xl">
            Powering Pro-Code Solutions' Electric Future,{" "}
            <span className="text-primary text-glow">One Charge at a Time.</span>
          </h2>
          <Button asChild size="lg" className="glow-lime mt-8 gap-2 px-8 text-base font-semibold">
            <Link to="/auth">
              <Zap className="size-5" />
              Book a Charging Slot
            </Link>
          </Button>
        </div>
      </section>

      {/* Contact */}
      <section id="contact" className="border-t border-border/60 py-16">
        <div className="mx-auto w-full max-w-6xl px-4 sm:px-6">
          <div className="mx-auto grid max-w-3xl gap-4 sm:grid-cols-3">
            {[
              { label: "Email", value: "support@evcharging.pro-codesolutions.com" },
              { label: "Visit", value: "Pro-Code Solutions Head Office" },
              { label: "Internal", value: "Ext: —" },
            ].map((c) => (
              <div
                key={c.label}
                className="rounded-lg border border-border/60 bg-card/50 p-4 text-center"
              >
                <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                  {c.label}
                </p>
                <p className="mt-1 text-sm font-medium">{c.value}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      <footer className="border-t border-border/60 py-8">
        <div className="mx-auto flex w-full max-w-6xl flex-col items-center justify-between gap-4 px-4 text-sm text-muted-foreground sm:flex-row sm:px-6">
          <Logo />
          <div className="flex flex-col items-center gap-2 sm:flex-row sm:gap-4">
            <div className="flex items-center gap-4">
              <Link to="/privacy" className="transition-colors hover:text-foreground">
                Privacy Policy
              </Link>
              <Link to="/terms" className="transition-colors hover:text-foreground">
                Terms of Service
              </Link>
              <Link to="/help" className="transition-colors hover:text-foreground">
                Help Center
              </Link>
            </div>
            <p>
              © 2026 Pro-Code Solutions. All rights reserved. | EV Charging Management System v1.0
            </p>
        </div>
        </div>
      </footer>
    </div>
  );
}
