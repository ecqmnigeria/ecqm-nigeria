import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import {
  InputOTP,
  InputOTPGroup,
  InputOTPSlot,
} from "@/components/ui/input-otp";

import { useAuth } from "@/hooks/use-auth";
import { ConvexHttpClient } from "convex/browser";
import { api } from "@/convex/_generated/api";
import logo from "@/assets/logo.svg";
import { ArrowRight, Loader2, Mail, UserX, Zap } from "lucide-react";
import { Suspense, useEffect, useRef, useState } from "react";
import { useNavigate, useSearchParams } from "react-router";

interface AuthProps {
  redirectAfterAuth?: string;
}

// Convex masks plain thrown-Error details for unauthenticated production
// calls (users would only see "Server Error"). The auth send path now raises
// a ConvexError whose `data` carries the human-readable per-channel summary —
// prefer that over error.message when present.
function authSurfaceMessage(error: unknown): string {
  if (typeof error === "object" && error !== null && "data" in error) {
    const data = (error as { data?: unknown }).data;
    if (typeof data === "string" && data.trim().length > 0) return data;
  }
  return error instanceof Error ? error.message : String(error);
}

function resolveRedirectAfterAuth(
  returnTo: string | null,
  fallback = "/dashboard",
) {
  if (returnTo?.startsWith("/") && !returnTo.startsWith("//")) {
    return returnTo;
  }
  return fallback;
}

// Convex masks plain thrown-Error details for unauthenticated production
// calls (users would only see "Server Error") — and even ConvexError details
// are stripped on that path. The auth send path therefore RECORDS its true
// outcome (sent / rate_limited / failed + reason) in the otpSendStatus
// table; read that record so the form can say exactly what happened.
async function checkOtpSendStatus(email: string) {
  try {
    const client = new ConvexHttpClient(
      import.meta.env.VITE_CONVEX_URL as string,
    );
    return await client.query(api.otpSendStatus.latest, { email });
  } catch (error) {
    console.warn("[ECQM] otpSendStatus lookup failed:", error);
    return null;
  }
}

function Auth({ redirectAfterAuth }: AuthProps = {}) {
  const { isLoading: authLoading, isAuthenticated, signIn } = useAuth();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const redirect = resolveRedirectAfterAuth(
    searchParams.get("returnTo"),
    redirectAfterAuth,
  );
  const [step, setStep] = useState<"signIn" | { email: string }>("signIn");
  const [otp, setOtp] = useState("");
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // The ConvexAuthProvider persists the session tokens in localStorage BEFORE
  // signIn() resolves. This effect therefore fires during the very same
  // React commit in which signIn()'s promise settles — if we also navigate()
  // in the submit handler, both navigations happen in one commit and React
  // Router keeps whichever mounted last. With StrictMode double-invocation
  // the effect frequently wins, so the router never leaves /auth even though
  // the user is fully authenticated, and RequireAuth then loops back here.
  // Redirect ONLY here; submit handlers just flip step/settle loading.
  const redirectRef = useRef(redirect);
  useEffect(() => {
    redirectRef.current = redirect;
  }, [redirect]);
  useEffect(() => {
    if (!authLoading && isAuthenticated) {
      navigate(redirectRef.current, { replace: true });
    }
  }, [authLoading, isAuthenticated, navigate]);
  // `auth:signIn` runs as a Convex action, and one dropped WebSocket while it
  // is executing surfaces as "Connection lost while action was in flight".
  // The Convex client never retries actions, so retry the send once here —
  // each attempt emails a fresh code, which is fine (the newest code wins).
  // If the WebSocket keeps dying (phone networks / proxies that drop
  // long-lived sockets — common in the field for this app), the final
  // attempt replays the exact same server action over plain HTTPS so the
  // code still goes out even with a dead socket.
  const sendCodeWithRetry = async (formData: FormData) => {
    const email = String(formData.get("email") ?? "");
    try {
      await signIn("email-otp", formData);
      return;
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      if (!/connection lost|was in flight|network error|websocket/i.test(message)) {
        throw error;
      }
      await new Promise((resolve) => setTimeout(resolve, 1500));
    }
    try {
      await signIn("email-otp", formData);
      return;
    } catch {
      // WebSocket keeps failing — same auth:signIn action over HTTP fetch.
      const client = new ConvexHttpClient(
        import.meta.env.VITE_CONVEX_URL as string,
      );
      await client.action(api.auth.signIn, {
        provider: "email-otp",
        params: { email },
      });
    }
  };

  const handleEmailSubmit = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setIsLoading(true);
    setError(null);
    const formData = new FormData(event.currentTarget);
    const email = String(formData.get("email") ?? "");
    try {
      await sendCodeWithRetry(formData);
      // signIn() succeeding only means the action started — mask-proof truth
      // lives in the otpSendStatus record. A "sent" record advances; anything
      // else stays here with the exact reason.
      const record = await checkOtpSendStatus(email);
      if (record && record.status !== "sent") {
        setError(
          record.message ??
            "Your sign-in code could not be emailed. Please wait a minute and try again.",
        );
        setIsLoading(false);
        return;
      }
      setStep({ email });
      setIsLoading(false);
    } catch (error) {
      console.error("Email sign-in error:", error);
      const record = await checkOtpSendStatus(email);
      // A dropped socket can still leave the send completed server-side; a
      // recorded "sent" means the code IS on its way — go to the code screen.
      if (record?.status === "sent") {
        setStep({ email });
        setIsLoading(false);
        return;
      }
      setError(
        record?.message ||
          (/connection lost|was in flight/i.test(
            error instanceof Error ? error.message : "",
          )
            ? "Lost the connection while sending your code — please tap Send code again."
            : authSurfaceMessage(error)) ||
          "Failed to send verification code. Please try again.",
      );
      setIsLoading(false);
    }
  };

  const handleOtpSubmit = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setIsLoading(true);
    setError(null);
    try {
      const formData = new FormData(event.currentTarget);
      try {
        await signIn("email-otp", formData);
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        if (!/connection lost|was in flight/i.test(message)) throw error;
        // Verifying is idempotent — one retry on a dropped connection.
        await new Promise((resolve) => setTimeout(resolve, 1500));
        await signIn("email-otp", formData);
      }
      // Redirect is driven by the isAuthenticated effect above — navigating
      // here too races it and can strand the user on /auth mid-commit.
    } catch (error) {
      console.error("OTP verification error:", error);
      const message = error instanceof Error ? error.message : "";
      setError(
        /connection lost|was in flight/i.test(message)
          ? "Lost the connection while verifying — please tap Verify again."
          : "The verification code you entered is incorrect.",
      );
      setIsLoading(false);

      setOtp("");
    }
  };

  const handleGuestLogin = async () => {
    setIsLoading(true);
    setError(null);
    try {
      await signIn("anonymous");
      // Redirect is driven by the isAuthenticated effect above.
    } catch (error) {
      console.error("Guest login error:", error);
      setError(
        `Failed to sign in as guest: ${error instanceof Error ? error.message : "Unknown error"}`,
      );
      setIsLoading(false);
    }
  };

  return (
    <div className="min-h-screen flex flex-col">

      
      {/* Auth Content */}
      <div className="flex-1 flex items-center justify-center">
        <div className="flex items-center justify-center h-full flex-col">
        <Card className="min-w-[350px] pb-0 border shadow-md">
          {step === "signIn" ? (
            <>              <CardHeader className="text-center">              <div className="flex justify-center">                    <button                      type="button"                      onClick={() => navigate("/")}                      className="flex size-14 items-center justify-center rounded-xl bg-primary text-primary-foreground glow-lime-sm mb-4 mt-4 cursor-pointer"                      aria-label="Back to home"                    >                      <Zap className="size-7" strokeWidth={2.5} />                    </button>                  </div>                <CardTitle className="text-xl">Welcome to MTN EV Charging</CardTitle>                <CardDescription>                  Sign in with your email — book a slot or join the queue in seconds                </CardDescription>              </CardHeader>
              <form onSubmit={handleEmailSubmit}>
                <CardContent>
                  
                  <div className="relative flex items-center gap-2">
                    <div className="relative flex-1">
                      <Mail className="absolute left-3 top-3 h-4 w-4 text-muted-foreground" />
                      <Input
                        name="email"
                        placeholder="name@example.com"
                        type="email"
                        className="pl-9"
                        disabled={isLoading}
                        required
                      />
                    </div>
                    <Button
                      type="submit"
                      variant="outline"
                      size="icon"
                      disabled={isLoading}
                    >
                      {isLoading ? (
                        <Loader2 className="h-4 w-4 animate-spin" />
                      ) : (
                        <ArrowRight className="h-4 w-4" />
                      )}
                    </Button>
                  </div>
                  {error && (
                    <p className="mt-2 text-sm text-red-500">{error}</p>
                  )}
                  
                  <div className="mt-4">
                    <div className="relative">
                      <div className="absolute inset-0 flex items-center">
                        <span className="w-full border-t" />
                      </div>
                      <div className="relative flex justify-center text-xs uppercase">
                        <span className="bg-background px-2 text-muted-foreground">
                          Or
                        </span>
                      </div>
                    </div>
                    
                    <Button
                      type="button"
                      variant="outline"
                      className="w-full mt-4"
                      onClick={handleGuestLogin}
                      disabled={isLoading}
                    >
                      <UserX className="mr-2 h-4 w-4" />
                      Continue as Guest
                    </Button>
                  </div>
                </CardContent>
              </form>
            </>
          ) : (
            <>
              <CardHeader className="text-center mt-4">
                <CardTitle>Check your email</CardTitle>
                <CardDescription>
                  We've sent a code to {step.email}
                </CardDescription>
              </CardHeader>
              <form onSubmit={handleOtpSubmit}>
                <CardContent className="pb-4">
                  <input type="hidden" name="email" value={step.email} />
                  <input type="hidden" name="code" value={otp} />

                  <div className="flex justify-center">
                    <InputOTP
                      value={otp}
                      onChange={setOtp}
                      maxLength={6}
                      disabled={isLoading}
                      onKeyDown={(e) => {
                        if (e.key === "Enter" && otp.length === 6 && !isLoading) {
                          // Find the closest form and submit it
                          const form = (e.target as HTMLElement).closest("form");
                          if (form) {
                            form.requestSubmit();
                          }
                        }
                      }}
                    >
                      <InputOTPGroup>
                        {Array.from({ length: 6 }).map((_, index) => (
                          <InputOTPSlot key={index} index={index} />
                        ))}
                      </InputOTPGroup>
                    </InputOTP>
                  </div>
                  {error && (
                    <p className="mt-2 text-sm text-red-500 text-center">
                      {error}
                    </p>
                  )}
                  <p className="text-sm text-muted-foreground text-center mt-4">
                    Didn't receive a code?{" "}
                    <Button
                      variant="link"
                      className="p-0 h-auto"
                      onClick={() => setStep("signIn")}
                    >
                      Try again
                    </Button>
                  </p>
                </CardContent>
                <CardFooter className="flex-col gap-2">
                  <Button
                    type="submit"
                    className="w-full"
                    disabled={isLoading || otp.length !== 6}
                  >
                    {isLoading ? (
                      <>
                        <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                        Verifying...
                      </>
                    ) : (
                      <>
                        Verify code
                        <ArrowRight className="ml-2 h-4 w-4" />
                      </>
                    )}
                  </Button>
                  <Button
                    type="button"
                    variant="ghost"
                    onClick={() => setStep("signIn")}
                    disabled={isLoading}
                    className="w-full"
                  >
                    Use different email
                  </Button>
                </CardFooter>
              </form>
            </>
          )}

          <div className="py-4 px-6 text-xs text-center text-muted-foreground bg-muted border-t rounded-b-lg">
            MTN Nigeria · EV Charging Queue Manager
          </div>
        </Card>
        </div>
      </div>
    </div>
  );
}

export default function AuthPage(props: AuthProps) {
  return (
    <Suspense>
      <Auth {...props} />
    </Suspense>
  );
}
