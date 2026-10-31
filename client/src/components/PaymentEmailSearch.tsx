import { useState } from "react";
import { Mail, Copy } from "lucide-react";
import { Button } from "@/components/ui/button";
import { paymentEmailReference, paymentEmailSearch, paymentEmailGmailUrl } from "@shared/paymentEmailSearch";

export function PaymentEmailSearch({ requestId }: { requestId: string }) {
  const [message, setMessage] = useState("");
  const query = paymentEmailSearch(requestId);
  async function copySearch() {
    try {
      await navigator.clipboard.writeText(query);
      setMessage("Search copied. Paste it into Gmail's search bar.");
    } catch {
      setMessage(`Search your inbox for: ${paymentEmailReference(requestId)}`);
    }
  }
  return (
    <div className="space-y-1">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs">
        <span className="text-muted-foreground">Request <span className="font-mono">#{paymentEmailReference(requestId)}</span></span>
        <Button variant="link" size="sm" className="h-auto p-0 text-xs" asChild>
          <a href={paymentEmailGmailUrl(requestId)} target="_blank" rel="noopener noreferrer">
            <Mail className="mr-1 h-3 w-3" />Find email in Gmail
          </a>
        </Button>
        <Button variant="link" size="sm" className="h-auto p-0 text-xs" onClick={copySearch}>
          <Copy className="mr-1 h-3 w-3" />Copy email search
        </Button>
      </div>
      {message && <p role="status" className="text-xs text-muted-foreground">{message}</p>}
    </div>
  );
}
