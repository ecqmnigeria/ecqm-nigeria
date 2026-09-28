import { useEffect, useState } from "react";
import { Link } from "react-router";
import { toast } from "sonner";
import { ArrowLeft, Check, Copy, Download, Loader2, Workflow } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";

type WorkflowSpec = {
  file: string;
  title: string;
  desc: string;
  path: string;
};

const WORKFLOWS: WorkflowSpec[] = [
  { file: "ECQM_01_welcome.json", title: "01 · Welcome", desc: "Onboarding email for new drivers", path: "/welcome" },
  { file: "ECQM_02_booking-confirmed.json", title: "02 · Booking Confirmed", desc: "Slot booked or queue joined", path: "/booking-confirmed" },
  { file: "ECQM_03_your-turn.json", title: "03 · Your Turn", desc: "Bay freed — plug in now", path: "/your-turn" },
  { file: "ECQM_04_charging-started.json", title: "04 · Charging Started", desc: "Session timer begins", path: "/charging-started" },
  { file: "ECQM_05_ten-minute-warning.json", title: "05 · 10-Minute Warning", desc: "Session ending soon", path: "/ten-minute-warning" },
  { file: "ECQM_06_ev-fully-charged.json", title: "06 · Charging Time Up", desc: "Grace window starts (reminder 1)", path: "/ev-fully-charged" },
  { file: "ECQM_07_driver-escalation.json", title: "07 · Final Reminder to Driver", desc: "Grace expired (reminder 2)", path: "/driver-escalation" },
  { file: "ECQM_08_queue-update.json", title: "08 · Queue Update", desc: "Queue position changed", path: "/queue-update" },
  { file: "ECQM_09_booking-cancelled.json", title: "09 · Booking Cancelled", desc: "Cancellation confirmation", path: "/booking-cancelled" },
  { file: "ECQM_10_admin-escalation.json", title: "10 · Admin Escalation (Ops)", desc: "Ops alert after 2 reminders", path: "/admin-escalation" },
];

const VERIFY_SECRET_SNIPPET = `// Verify the webhook secret sent by MTN ECQM.
// 1) Set N8N_WEBHOOK_SECRET in the app's Keys tab.
// 2) Paste the SAME value below. Leave '' to skip verification.
const EXPECTED_SECRET = '';

const raw = $input.first().json;
// Webhook node wraps JSON payloads under 'body'
const body = raw.body ?? raw;

if (EXPECTED_SECRET && body.secret !== EXPECTED_SECRET) {
  // Spoofed or misconfigured request — drop silently.
  return [];
}

return [{ json: body }];`;

export default function N8nWorkflows() {
  const [contents, setContents] = useState<Record<string, string>>({});
  const [copied, setCopied] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    Promise.all(
      WORKFLOWS.map((w) =>
        fetch(`/n8n-workflows/${w.file}`)
          .then((r) => (r.ok ? r.text() : Promise.reject(new Error(String(r.status)))))
          .then((text) => [w.file, text] as const)
          .catch(() => [w.file, ""] as const),
      ),
    ).then((pairs) => {
      if (!cancelled) setContents(Object.fromEntries(pairs));
    });
    return () => {
      cancelled = true;
    };
  }, []);

  const copyJson = async (w: WorkflowSpec) => {
    const raw = contents[w.file];
    if (!raw) {
      toast.error("Workflow file not loaded yet — try again in a moment.");
      return;
    }
    try {
      // Pretty-print so the n8n canvas paste stays clean.
      const pretty = JSON.stringify(JSON.parse(raw), null, 2);
      await navigator.clipboard.writeText(pretty);
      setCopied(w.file);
      toast.success(`${w.title} copied — paste onto the n8n canvas with Ctrl/Cmd+V.`);
      setTimeout(() => setCopied((c) => (c === w.file ? null : c)), 2000);
    } catch {
      toast.error("Clipboard unavailable — use the Download button instead.");
    }
  };

  const download = (w: WorkflowSpec) => {
    const raw = contents[w.file];
    if (!raw) {
      toast.error("Workflow file not loaded yet — try again in a moment.");
      return;
    }
    const blob = new Blob([raw], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = w.file;
    a.click();
    URL.revokeObjectURL(url);
  };

  const loadedCount = WORKFLOWS.filter((w) => contents[w.file]).length;

  return (
    <div className="min-h-screen bg-background text-foreground">
      {/* Header */}
      <header className="bg-foreground text-primary-foreground">
        <div className="mx-auto max-w-3xl px-4 py-10 sm:px-6">
          <Button
            asChild
            variant="ghost"
            size="sm"
            className="-ml-2 mb-4 text-primary-foreground/70 hover:bg-white/10 hover:text-primary-foreground"
          >
            <Link to="/">
              <ArrowLeft className="size-4" /> Back to ECQM
            </Link>
          </Button>
          <div className="flex items-center gap-3">
            <div className="flex size-12 items-center justify-center rounded-xl bg-primary text-primary-foreground">
              <Workflow className="size-6" />
            </div>
            <div>
              <h1 className="text-2xl font-bold tracking-tight">n8n Workflow Downloads</h1>
              <p className="text-sm text-primary-foreground/70">
                MTN ECQM email automation · 10 ready-to-import workflows
              </p>
            </div>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-3xl px-4 pb-16 sm:px-6">
        {/* Steps */}
        <section className="mt-8">
          <h2 className="text-lg font-bold">Import steps</h2>
          <ol className="mt-3 list-decimal space-y-1.5 pl-5 text-sm leading-relaxed text-muted-foreground">
            <li>
              <b className="text-foreground">Copy</b> each workflow below (or download the JSON).
            </li>
            <li>
              In n8n, open an empty canvas and press <b className="text-foreground">Ctrl/Cmd+V</b> — the workflow
              appears instantly (or use <b className="text-foreground">Workflows → ⋯ → Import from File</b>).
            </li>
            <li>
              Attach your SMTP credential ("MTN SMTP") to each <b className="text-foreground">Send Email</b> node.
            </li>
            <li>
              Paste your <code className="rounded bg-muted px-1.5 py-0.5 text-xs">N8N_WEBHOOK_SECRET</code> into each{" "}
              <b className="text-foreground">Verify Secret</b> node (the <code className="rounded bg-muted px-1.5 py-0.5 text-xs">EXPECTED_SECRET</code> line).
            </li>
            <li>
              Save and toggle each workflow <b className="text-foreground">Active</b> — inactive production webhooks
              return 404.
            </li>
          </ol>
        </section>

        {/* Workflow list */}
        <section className="mt-8">
          <div className="flex items-center justify-between">
            <h2 className="text-lg font-bold">Workflows</h2>
            <span className="text-xs text-muted-foreground">
              {loadedCount === 0 ? "Loading…" : `${loadedCount}/${WORKFLOWS.length} ready`}
            </span>
          </div>
          <div className="mt-3 space-y-3">
            {WORKFLOWS.map((w) => {
              const raw = contents[w.file];
              const loading = raw === undefined;
              const missing = raw === "";
              return (
                <div
                  key={w.file}
                  className="flex flex-col gap-3 rounded-xl border border-border/60 bg-card p-4 sm:flex-row sm:items-center sm:justify-between"
                >
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <p className="font-semibold">{w.title}</p>
                      <Badge variant="outline" className="font-mono text-[11px]">
                        {w.path}
                      </Badge>
                    </div>
                    <p className="mt-0.5 text-sm text-muted-foreground">{w.desc}</p>
                    {missing && (
                      <p className="mt-1 text-xs text-destructive">
                        File missing from /n8n-workflows/{w.file}
                      </p>
                    )}
                  </div>
                  <div className="flex shrink-0 items-center gap-2">
                    <Button
                      size="sm"
                      onClick={() => copyJson(w)}
                      disabled={loading || missing}
                      className="gap-1.5"
                    >
                      {loading ? (
                        <Loader2 className="size-4 animate-spin" />
                      ) : copied === w.file ? (
                        <Check className="size-4" />
                      ) : (
                        <Copy className="size-4" />
                      )}
                      {copied === w.file ? "Copied" : "Copy JSON"}
                    </Button>
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() => download(w)}
                      disabled={loading || missing}
                      className="gap-1.5"
                    >
                      <Download className="size-4" />
                      <span className="hidden sm:inline">Download</span>
                    </Button>
                  </div>
                </div>
              );
            })}
          </div>
        </section>

        {/* Env vars */}
        <section className="mt-8 rounded-xl border-l-4 border-primary bg-muted/50 p-4 text-sm">
          <h2 className="font-bold">Environment variables (Keys tab)</h2>
          <p className="mt-2 text-muted-foreground">
            <code className="rounded bg-background px-1.5 py-0.5 text-xs">N8N_WEBHOOK_BASE_URL</code> — your n8n base,
            no trailing slash, e.g. <code className="rounded bg-background px-1.5 py-0.5 text-xs">https://n8n.yourcompany.com/webhook</code>.
            The app appends the event paths above automatically.
          </p>
          <p className="mt-2 text-muted-foreground">
            <code className="rounded bg-background px-1.5 py-0.5 text-xs">N8N_WEBHOOK_SECRET</code> — any long random
            string; set the same value in each workflow's Verify Secret node.
          </p>
        </section>

        {/* Timeline */}
        <section className="mt-8">
          <h2 className="text-lg font-bold">Escalation timeline</h2>
          <ol className="mt-3 list-decimal space-y-1.5 pl-5 text-sm text-muted-foreground">
            <li>Session ends → <b className="text-foreground">Charging Time Up</b> (reminder 1)</li>
            <li>Grace expires → <b className="text-foreground">Final Reminder</b> to driver (reminder 2)</li>
            <li>Still not moved → <b className="text-foreground">Admin Alert</b> to ops team</li>
          </ol>
        </section>

        {/* Verify Secret reference */}
        <section className="mt-8">
          <h2 className="text-lg font-bold">Verify Secret node code (reference)</h2>
          <pre className="mt-3 overflow-x-auto rounded-xl bg-foreground p-4 text-xs leading-relaxed text-primary-foreground/90">
            {VERIFY_SECRET_SNIPPET}
          </pre>
          <p className="mt-2 text-xs text-muted-foreground">
            This exact code ships inside every workflow's Verify Secret node — shown here so you can confirm what it
            does before activating.
          </p>
        </section>

        <p className="mt-10 text-center text-xs text-muted-foreground">
          Raw files are also served at <code className="rounded bg-muted px-1.5 py-0.5">/n8n-workflows/&lt;file&gt;</code> ·
          Full guide in <code className="rounded bg-muted px-1.5 py-0.5">n8n/README.md</code>
        </p>
      </main>
    </div>
  );
}
