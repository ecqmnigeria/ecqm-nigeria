import { motion } from "framer-motion";
import {
  BatteryCharging,
  BellRing,
  CalendarClock,
  ChevronRight,
  ListOrdered,
  Zap,
} from "lucide-react";
import { Link } from "react-router";
import { useAuth } from "@/hooks/use-auth";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent } from "@/components/ui/card";

const features = [
  {
    icon: CalendarClock,
    title: "Book a bay, not a hope",
    body: "Pick a time window during operating hours. Live availability, no double-booking, ever.",
  },
  {
    icon: ListOrdered,
    title: "Smart FIFO queue",
    body: "Bays full? Join the queue and watch your position move in real time. We promote the next driver automatically.",
  },
  {
    icon: BellRing,
    title: "Notifications that free the bay",
    body: "Fully charged? You get pinged to move within the grace period — and the next driver rolls in.",
  },
];

const steps = [
  {
    step: "01",
    title: "Reserve or queue",
    body: "Choose an open slot for today or up to two weeks out — or join the queue with one tap when everything's taken.",
  },
  {
    step: "02",
    title: "Plug in and relax",
    body: "A 15-minute reminder keeps you on schedule. Charging status is tracked from the moment you plug in.",
  },
  {
    step: "03",
    title: "Get pinged, move on",
    body: "The moment your EV is full you're notified — move your vehicle inside the 10-minute grace window and the queue flows.",
  },
];

function Logo({ size = 32 }: { size?: number }) {
  return (
    <span className="inline-flex items-center gap-2">
      <span className="flex size-8 items-center justify-center rounded-lg bg-primary text-primary-foreground glow-lime-sm">
        <Zap className="size-4" strokeWidth={2.5} />
      </span>
      <span style={{ fontSize: size / 2 }} className="font-bold tracking-tight">
        Voltline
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
            <a href="#stats" className="transition-colors hover:text-foreground">
              For operators
            </a>
          </nav>
          <div className="flex items-center gap-2">
            {!isLoading && isAuthenticated ? (
              <Button asChild className="gap-1.5 font-semibold">
                <Link to="/dashboard">
                  Open dashboard
                  <ChevronRight className="size-4" />
                </Link>
              </Button>
            ) : (
              <>
                <Button asChild variant="ghost" className="hidden sm:inline-flex">
                  <Link to="/auth">Sign in</Link>
                </Button>
                <Button asChild className="gap-1.5 font-semibold">
                  <Link to="/auth">
                    Get started
                    <ChevronRight className="size-4" />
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
              Live queue · real-time bay status
            </Badge>
          </motion.div>

          <motion.h1
            initial={{ opacity: 0, y: 16 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.55, delay: 0.08 }}
            className="max-w-3xl text-balance text-4xl font-extrabold leading-[1.05] tracking-tight sm:text-6xl"
          >
            Stop circling the lot.
            <span className="block text-primary text-glow">Start charging on schedule.</span>
          </motion.h1>

          <motion.p
            initial={{ opacity: 0, y: 16 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.55, delay: 0.16 }}
            className="mt-6 max-w-2xl text-pretty text-base leading-relaxed text-muted-foreground sm:text-lg"
          >
            Voltline is the booking &amp; queue system for EV charging stations. Reserve a
            slot, hold your place in line, and get notified the second your battery is full —
            so bays never sit blocked by a finished car again.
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
                Book your charge
              </Link>
            </Button>
            <Button asChild size="lg" variant="outline" className="px-8 text-base">
              <Link to="/dashboard">View live queue</Link>
            </Button>
          </motion.div>

          {/* Hero status strip */}
          <motion.div
            initial={{ opacity: 0, y: 24 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.6, delay: 0.34 }}
            className="mt-16 w-full max-w-4xl"
          >
            <Card className="border-border/70 bg-card/70 backdrop-blur">
              <CardContent className="grid gap-4 p-5 sm:grid-cols-3">
                {[
                  { icon: BatteryCharging, label: "Bay 1", value: "Charging · 82%", tone: "text-primary" },
                  { icon: BatteryCharging, label: "Bay 2", value: "Queue next · 3 waiting", tone: "text-foreground" },
                  { icon: BellRing, label: "Bay 3", value: "Fully charged — grace 12:40", tone: "text-amber-400" },
                ].map((s) => (
                  <div
                    key={s.label}
                    className="flex items-center gap-3 rounded-lg border border-border/50 bg-background/50 px-4 py-3 text-left"
                  >
                    <s.icon className={`size-5 shrink-0 ${s.tone}`} />
                    <div className="min-w-0">
                      <p className="text-xs font-medium text-muted-foreground">{s.label}</p>
                      <p className="truncate text-sm font-semibold">{s.value}</p>
                    </div>
                  </div>
                ))}
              </CardContent>
            </Card>
          </motion.div>
        </div>
      </section>

      {/* Features */}
      <section id="features" className="border-t border-border/60 py-24">
        <div className="mx-auto w-full max-w-6xl px-4 sm:px-6">
          <div className="mx-auto max-w-2xl text-center">
            <h2 className="text-3xl font-bold tracking-tight sm:text-4xl">
              Everything a charging stop should be
            </h2>
            <p className="mt-4 text-muted-foreground">
              Built around the one problem every EV driver knows: chargers occupied by cars
              that finished charging an hour ago.
            </p>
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
                    <div className="mb-5 flex size-11 items-center justify-center rounded-xl bg-primary/10 text-primary transition-all group-hover:glow-lime-sm">
                      <f.icon className="size-5" />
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

      {/* How it works */}
      <section id="how" className="border-t border-border/60 bg-secondary/20 py-24">
        <div className="mx-auto w-full max-w-6xl px-4 sm:px-6">
          <div className="mx-auto max-w-2xl text-center">
            <h2 className="text-3xl font-bold tracking-tight sm:text-4xl">
              Three steps. Zero awkward hovering.
            </h2>
          </div>
          <div className="mt-14 grid gap-6 md:grid-cols-3">
            {steps.map((s, i) => (
              <motion.div
                key={s.step}
                initial={{ opacity: 0, y: 20 }}
                whileInView={{ opacity: 1, y: 0 }}
                viewport={{ once: true, margin: "-80px" }}
                transition={{ duration: 0.5, delay: i * 0.1 }}
                className="relative rounded-xl border border-border/70 bg-card/60 p-6"
              >
                <span className="text-sm font-bold text-primary">{s.step}</span>
                <h3 className="mt-3 text-lg font-semibold">{s.title}</h3>
                <p className="mt-2 text-sm leading-relaxed text-muted-foreground">{s.body}</p>
              </motion.div>
            ))}
          </div>
        </div>
      </section>

      {/* For operators */}
      <section id="stats" className="border-t border-border/60 py-24">
        <div className="mx-auto grid w-full max-w-6xl items-center gap-12 px-4 sm:px-6 lg:grid-cols-2">
          <motion.div
            initial={{ opacity: 0, x: -20 }}
            whileInView={{ opacity: 1, x: 0 }}
            viewport={{ once: true, margin: "-80px" }}
            transition={{ duration: 0.55 }}
          >
            <Badge variant="outline" className="mb-4 border-primary/40 text-primary">
              For station operators
            </Badge>
            <h2 className="text-3xl font-bold tracking-tight sm:text-4xl">
              Run your bays like a control room
            </h2>
            <p className="mt-4 leading-relaxed text-muted-foreground">
              A real-time admin view of every bay, the whole queue and today's bookings. Mark
              an EV fully charged with one click and the next driver is notified
              automatically.
            </p>
            <ul className="mt-6 space-y-3 text-sm">
              {[
                "Live bay occupancy with grace-period countdowns",
                "Queue controls — prioritize, force-start, advance manually",
                "Analytics: utilization, average session, peak hours, drivers served",
                "Configurable hours, slot length, queue size and notification channels",
              ].map((item) => (
                <li key={item} className="flex items-start gap-2.5">
                  <Zap className="mt-0.5 size-4 shrink-0 text-primary" />
                  <span className="text-muted-foreground">{item}</span>
                </li>
              ))}
            </ul>
          </motion.div>

          <motion.div
            initial={{ opacity: 0, x: 20 }}
            whileInView={{ opacity: 1, x: 0 }}
            viewport={{ once: true, margin: "-80px" }}
            transition={{ duration: 0.55 }}
          >
            <Card className="border-border/70 bg-card/70">
              <CardContent className="grid grid-cols-2 gap-4 p-6">
                {[
                  { k: "Bay utilization", v: "87%" },
                  { k: "Avg. session", v: "41 min" },
                  { k: "Drivers today", v: "23" },
                  { k: "Peak hour", v: "17:00" },
                ].map((m) => (
                  <div
                    key={m.k}
                    className="rounded-lg border border-border/50 bg-background/60 p-4"
                  >
                    <p className="text-2xl font-bold text-primary">{m.v}</p>
                    <p className="mt-1 text-xs text-muted-foreground">{m.k}</p>
                  </div>
                ))}
              </CardContent>
            </Card>
          </motion.div>
        </div>
      </section>

      {/* CTA */}
      <section className="grid-bg border-t border-border/60 py-24">
        <div className="mx-auto w-full max-w-3xl px-4 text-center sm:px-6">
          <h2 className="text-3xl font-bold tracking-tight sm:text-4xl">
            Your next charge, <span className="text-primary text-glow">scheduled to the minute</span>
          </h2>
          <p className="mt-4 text-muted-foreground">
            Sign in with your email, grab a slot, and never wait behind a full battery again.
          </p>
          <Button asChild size="lg" className="glow-lime mt-8 gap-2 px-8 text-base font-semibold">
            <Link to="/auth">
              <Zap className="size-5" />
              Get started free
            </Link>
          </Button>
        </div>
      </section>

      <footer className="border-t border-border/60 py-8">
        <div className="mx-auto flex w-full max-w-6xl flex-col items-center justify-between gap-4 px-4 text-sm text-muted-foreground sm:flex-row sm:px-6">
          <Logo size={24} />
          <p>© {new Date().getFullYear()} Voltline. Efficient charging for everyone.</p>
        </div>
      </footer>
    </div>
  );
}
