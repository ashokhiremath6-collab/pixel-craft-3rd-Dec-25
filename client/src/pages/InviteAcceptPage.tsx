import { useState, useEffect } from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Form, FormControl, FormField, FormItem, FormLabel, FormMessage } from "@/components/ui/form";
import { Input } from "@/components/ui/input";
import { useToast } from "@/hooks/use-toast";
import { useLocation } from "wouter";
import { queryClient } from "@/lib/queryClient";
import { Eye, EyeOff, UserCheck, AlertTriangle, Loader2, LogIn, Mail, CheckCircle2 } from "lucide-react";

const newAccountSchema = z.object({
  firstName: z.string().trim().min(1, "Please enter your name"),
  lastName: z.string().trim().optional(),
  password: z.string().optional(),
}).refine((d) => !d.password || d.password.length >= 8, {
  message: "Password must be at least 8 characters (or leave blank to sign in without a password)",
  path: ["password"],
});

const loginSchema = z.object({
  email: z.string().trim().email("Invalid email"),
  password: z.string().min(1, "Password is required"),
});

type NewAccountValues = z.infer<typeof newAccountSchema>;
type LoginValues = z.infer<typeof loginSchema>;

interface InviteDetails {
  email: string;
  role: string;
  orgName: string;
  invitedBy: string;
  accountExists: boolean;
}

interface AlreadyAcceptedState {
  email: string;
}

export default function InviteAcceptPage() {
  const [location, navigate] = useLocation();
  const rawTokenSegment = location.startsWith("/invite/") ? location.slice("/invite/".length) : "";
  const token = rawTokenSegment.split("?")[0].split("#")[0].replace(/\/+$/, "") || undefined;
  const { toast } = useToast();
  const [showPassword, setShowPassword] = useState(false);
  const [wantPassword, setWantPassword] = useState(false);
  const [isLoading, setIsLoading] = useState(false);
  const [sendingMagicLink, setSendingMagicLink] = useState(false);
  const [magicLinkSentTo, setMagicLinkSentTo] = useState<string | null>(null);
  const [inviteDetails, setInviteDetails] = useState<InviteDetails | null>(null);
  const [inviteError, setInviteError] = useState<string | null>(null);
  const [alreadyAccepted, setAlreadyAccepted] = useState<AlreadyAcceptedState | null>(null);
  const [fetchingInvite, setFetchingInvite] = useState(true);

  const form = useForm<NewAccountValues>({
    resolver: zodResolver(newAccountSchema),
    defaultValues: { firstName: "", lastName: "", password: "" },
  });

  const loginForm = useForm<LoginValues>({
    resolver: zodResolver(loginSchema),
    defaultValues: { email: "", password: "" },
  });

  useEffect(() => {
    if (!token) return;
    fetch(`/api/invitations/token/${token}`)
      .then(async (res) => {
        const data = await res.json();
        if (res.status === 410 && data.alreadyAccepted) {
          // If the invited user is already signed in, take them straight to their workspace.
          try {
            const meRes = await fetch("/api/auth/user", { credentials: "include" });
            if (meRes.ok) {
              const me = await meRes.json();
              if (me?.email && (!data.email || me.email.toLowerCase() === String(data.email).toLowerCase())) {
                navigate("/");
                return;
              }
            }
          } catch {
            // Fall through to pre-filled sign-in card
          }
          setAlreadyAccepted({ email: data.email || "" });
          loginForm.setValue("email", data.email || "");
          return;
        }
        if (!res.ok) throw new Error(data.error || "Invalid invitation");
        setInviteDetails(data);
      })
      .catch((err) => setInviteError(err.message))
      .finally(() => setFetchingInvite(false));
  }, [token]);

  async function acceptAsExistingUser() {
    setIsLoading(true);
    try {
      const res = await fetch(`/api/invitations/token/${token}/accept`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({}),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Failed to join workspace");
      await queryClient.invalidateQueries({ queryKey: ["/api/auth/user"] });
      toast({ title: "Welcome!", description: `You've joined ${inviteDetails?.orgName}.` });
      navigate("/");
    } catch (err: any) {
      toast({ title: "Failed to join workspace", description: err.message, variant: "destructive" });
    } finally {
      setIsLoading(false);
    }
  }

  async function handleNewAccountSubmit(values: NewAccountValues) {
    setIsLoading(true);
    try {
      const res = await fetch(`/api/invitations/token/${token}/accept`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({
          firstName: values.firstName.trim(),
          lastName: values.lastName?.trim() || undefined,
          password: wantPassword && values.password ? values.password : undefined,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Failed to accept invitation");
      await queryClient.invalidateQueries({ queryKey: ["/api/auth/user"] });
      toast({ title: "Welcome!", description: "You're signed in and ready to go." });
      navigate("/");
    } catch (err: any) {
      toast({ title: "Failed to accept invitation", description: err.message, variant: "destructive" });
    } finally {
      setIsLoading(false);
    }
  }

  async function handleSendMagicLink() {
    const email = (loginForm.getValues("email") || alreadyAccepted?.email || "").trim();
    if (!email || !email.includes("@")) {
      loginForm.setError("email", { message: "Enter your email address first" });
      return;
    }
    setSendingMagicLink(true);
    try {
      const res = await fetch("/api/auth/request-magic-link", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Could not send sign-in link");
      setMagicLinkSentTo(email);
      toast({ title: "Check your email", description: "We sent you a 1-click sign-in link." });
    } catch (err: any) {
      toast({ title: "Could not send link", description: err.message, variant: "destructive" });
    } finally {
      setSendingMagicLink(false);
    }
  }

  async function handleLoginSubmit(values: LoginValues) {
    setIsLoading(true);
    try {
      const res = await fetch("/api/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({ email: values.email, password: values.password }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Invalid email or password");
      await queryClient.invalidateQueries({ queryKey: ["/api/auth/user"] });
      navigate("/");
    } catch (err: any) {
      toast({ title: "Sign in failed", description: err.message, variant: "destructive" });
    } finally {
      setIsLoading(false);
    }
  }

  if (fetchingInvite) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-background">
        <Loader2 className="h-8 w-8 animate-spin text-muted-foreground" />
      </div>
    );
  }

  if (alreadyAccepted) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-background p-4">
        <Card className="w-full max-w-md">
          <CardHeader className="text-center space-y-3 pb-4">
            <div className="flex justify-center">
              <div className="h-14 w-14 rounded-full bg-primary/10 flex items-center justify-center">
                <LogIn className="h-7 w-7 text-primary" />
              </div>
            </div>
            <CardTitle className="text-2xl">Sign in to your workspace</CardTitle>
            <CardDescription>
              Your account is already set up. Sign in below to continue.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <Form {...loginForm}>
              <form onSubmit={loginForm.handleSubmit(handleLoginSubmit)} className="space-y-4">
                <FormField
                  control={loginForm.control}
                  name="email"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>Email</FormLabel>
                      <FormControl>
                        <Input type="email" autoComplete="email" {...field} />
                      </FormControl>
                      <FormMessage />
                    </FormItem>
                  )}
                />
                <FormField
                  control={loginForm.control}
                  name="password"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>Password</FormLabel>
                      <FormControl>
                        <div className="relative">
                          <Input
                            type={showPassword ? "text" : "password"}
                            placeholder="Your password"
                            autoComplete="current-password"
                            {...field}
                          />
                          <button
                            type="button"
                            tabIndex={-1}
                            onClick={() => setShowPassword(v => !v)}
                            className="absolute right-3 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground"
                          >
                            {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                          </button>
                        </div>
                      </FormControl>
                      <FormMessage />
                    </FormItem>
                  )}
                />
                <Button type="submit" className="w-full" disabled={isLoading}>
                  {isLoading ? (
                    <><Loader2 className="h-4 w-4 mr-2 animate-spin" />Signing in…</>
                  ) : (
                    <><LogIn className="h-4 w-4 mr-2" />Sign in</>
                  )}
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  className="w-full"
                  disabled={sendingMagicLink}
                  onClick={handleSendMagicLink}
                >
                  <Mail className="h-4 w-4 mr-2" />
                  {sendingMagicLink ? "Sending 1-click link…" : "Email me a 1-click sign-in link"}
                </Button>
                {magicLinkSentTo && (
                  <div className="flex items-start gap-2 rounded-md bg-green-50 border border-green-200 p-3 text-xs text-green-800">
                    <CheckCircle2 className="h-4 w-4 mt-0.5 shrink-0 text-green-600" />
                    <span>Sent a 1-click sign-in link to <strong>{magicLinkSentTo}</strong>. Check your inbox!</span>
                  </div>
                )}
                <div className="text-center pt-1">
                  <button
                    type="button"
                    onClick={() => navigate("/forgot-password")}
                    className="text-sm text-primary hover:underline"
                  >
                    Forgot password?
                  </button>
                </div>
              </form>
            </Form>
          </CardContent>
        </Card>
      </div>
    );
  }

  if (inviteError) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-background p-4">
        <Card className="w-full max-w-md text-center">
          <CardHeader className="space-y-3 pb-4">
            <div className="flex justify-center">
              <div className="h-14 w-14 rounded-full bg-destructive/10 flex items-center justify-center">
                <AlertTriangle className="h-7 w-7 text-destructive" />
              </div>
            </div>
            <CardTitle>Invalid invitation</CardTitle>
            <CardDescription>{inviteError}</CardDescription>
          </CardHeader>
          <CardContent>
            <Button variant="outline" className="w-full" onClick={() => navigate("/login")}>
              Go to sign in
            </Button>
          </CardContent>
        </Card>
      </div>
    );
  }

  return (
    <div className="min-h-screen flex items-center justify-center bg-background p-4">
      <Card className="w-full max-w-md">
        <CardHeader className="text-center space-y-3 pb-4">
          <div className="flex justify-center">
            <div className="h-14 w-14 rounded-full bg-primary/10 flex items-center justify-center">
              <UserCheck className="h-7 w-7 text-primary" />
            </div>
          </div>
          <CardTitle className="text-2xl">
            {inviteDetails?.accountExists ? "Join workspace" : "Accept invitation"}
          </CardTitle>
          <CardDescription>
            You've been invited to join <strong>{inviteDetails?.orgName}</strong> as a {inviteDetails?.role}.
          </CardDescription>
          {inviteDetails && (
            <p className="text-sm text-muted-foreground">
              Joining as <strong>{inviteDetails.email}</strong>
            </p>
          )}
        </CardHeader>

        <CardContent>
          {inviteDetails?.accountExists ? (
            <div className="space-y-4">
              <p className="text-sm text-center text-muted-foreground">
                You already have a Pixelcraft Designs account. Click below to join{" "}
                <strong>{inviteDetails.orgName}</strong> using your existing account.
              </p>
              <Button className="w-full" onClick={acceptAsExistingUser} disabled={isLoading}>
                {isLoading ? (
                  <><Loader2 className="h-4 w-4 mr-2 animate-spin" />Joining…</>
                ) : (
                  <><LogIn className="h-4 w-4 mr-2" />Join {inviteDetails.orgName}</>
                )}
              </Button>
              <p className="text-xs text-center text-muted-foreground">
                Not you?{" "}
                <button
                  type="button"
                  onClick={() => navigate("/login")}
                  className="underline hover:text-foreground"
                >
                  Sign in with a different account
                </button>
              </p>
            </div>
          ) : (
            <Form {...form}>
              <form onSubmit={form.handleSubmit(handleNewAccountSubmit)} className="space-y-4">
                <div className="grid grid-cols-2 gap-3">
                  <FormField
                    control={form.control}
                    name="firstName"
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel>First name</FormLabel>
                        <FormControl>
                          <Input placeholder="Jane" autoComplete="given-name" {...field} />
                        </FormControl>
                        <FormMessage />
                      </FormItem>
                    )}
                  />
                  <FormField
                    control={form.control}
                    name="lastName"
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel>Last name <span className="text-muted-foreground font-normal">(optional)</span></FormLabel>
                        <FormControl>
                          <Input placeholder="Optional" autoComplete="family-name" {...field} />
                        </FormControl>
                        <FormMessage />
                      </FormItem>
                    )}
                  />
                </div>

                {wantPassword ? (
                  <FormField
                    control={form.control}
                    name="password"
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel>Password <span className="text-muted-foreground font-normal">(optional)</span></FormLabel>
                        <FormControl>
                          <div className="relative">
                            <Input
                              type={showPassword ? "text" : "password"}
                              placeholder="At least 8 characters"
                              autoComplete="new-password"
                              {...field}
                            />
                            <button
                              type="button"
                              tabIndex={-1}
                              onClick={() => setShowPassword(v => !v)}
                              className="absolute right-3 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground"
                            >
                              {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                            </button>
                          </div>
                        </FormControl>
                        <FormMessage />
                      </FormItem>
                    )}
                  />
                ) : (
                  <p className="text-xs text-muted-foreground">
                    No password needed — you can sign in anytime with a 1-click email link.{" "}
                    <button
                      type="button"
                      onClick={() => setWantPassword(true)}
                      className="underline hover:text-foreground font-medium"
                    >
                      Set a password instead
                    </button>
                  </p>
                )}

                <Button type="submit" className="w-full" disabled={isLoading}>
                  {isLoading ? (
                    <><Loader2 className="h-4 w-4 mr-2 animate-spin" />Opening workspace…</>
                  ) : "Enter Workspace"}
                </Button>
              </form>
            </Form>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
