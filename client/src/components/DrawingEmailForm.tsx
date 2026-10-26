import { useState } from "react";
import { Mail, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Label } from "@/components/ui/label";

export function DrawingEmailForm({ endpoint, fileName }: { endpoint: string; fileName: string }) {
  const [open, setOpen] = useState(false);
  const [to, setTo] = useState("");
  const [message, setMessage] = useState("");
  const [sending, setSending] = useState(false);
  const [error, setError] = useState("");
  const [sent, setSent] = useState("");

  async function send(event: React.FormEvent) {
    event.preventDefault();
    if (sending) return;
    setSending(true);
    setError("");
    setSent("");
    try {
      const response = await fetch(endpoint, {
        method: "POST", credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ to: to.trim(), message: message.trim() }),
      });
      const result = await response.json().catch(() => null);
      if (!response.ok) throw new Error(result?.error || `Could not send email (HTTP ${response.status}).`);
      setSent(`Email sent to ${to.trim()}.`);
      setOpen(false);
      setMessage("");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not send email. Please retry.");
    } finally { setSending(false); }
  }

  return (
    <div className="text-left space-y-2">
      <Button size="sm" variant="outline" onClick={() => { setOpen(value => !value); setSent(""); }} aria-expanded={open}>
        <Mail className="mr-2 h-4 w-4" />Send by email
      </Button>
      {sent && <p role="status" className="text-xs text-green-700 dark:text-green-400">{sent}</p>}
      {open && (
        <form onSubmit={send} className="space-y-2 rounded-md border bg-muted/20 p-3">
          <p className="text-xs text-muted-foreground break-words">PDF attachment: {fileName} · Up to 15 MB</p>
          <div>
            <Label htmlFor="drawing-email-recipient">Recipient email</Label>
            <Input id="drawing-email-recipient" type="email" autoComplete="email" placeholder="name@example.com"
              required maxLength={254} value={to} onChange={event => setTo(event.target.value)} disabled={sending} />
          </div>
          <div>
            <Label htmlFor="drawing-email-message">Message (optional)</Label>
            <Textarea id="drawing-email-message" rows={2} maxLength={2000} value={message}
              onChange={event => setMessage(event.target.value)} disabled={sending} placeholder="Please find the drawing attached." />
          </div>
          {error && <p role="alert" className="text-xs text-destructive">{error}</p>}
          <div className="flex items-center gap-2">
            <Button size="sm" type="submit" disabled={sending}>
              {sending ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Mail className="mr-2 h-4 w-4" />}
              {sending ? "Sending…" : "Send PDF"}
            </Button>
            <Button size="sm" type="button" variant="ghost" disabled={sending} onClick={() => setOpen(false)}>Cancel</Button>
          </div>
          <p className="text-xs text-muted-foreground">Sent through Pixelcraft. The recipient does not need an app account.</p>
        </form>
      )}
    </div>
  );
}
