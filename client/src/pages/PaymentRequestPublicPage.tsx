import { useState } from "react";
import { useRoute } from "wouter";
import { useQuery, useMutation } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { CheckCircle2, AlertCircle, Building2, Smartphone } from "lucide-react";
import { GpayQrImage } from "@/components/GpayQrImage";

interface PublicPaymentRequest {
  id: string;
  invoiceValue: string | null;
  amount: string;
  description: string;
  remarks: string | null;
  status: string;
  requestedAt: string;
  clientPaidAt: string | null;
  clientUtr: string | null;
  vendorName: string;
  projectName: string | null;
  bankName: string | null;
  accountNumber: string | null;
  ifscCode: string | null;
  branch: string | null;
  paymentMethod: string | null;
  gpayNumber: string | null;
  orgName: string;
}

export default function PaymentRequestPublicPage() {
  const [, params] = useRoute("/pay/:token");
  const token = params?.token ?? "";
  const [utr, setUtr] = useState("");
  const [confirmed, setConfirmed] = useState(false);

  const { data: pr, isLoading, error } = useQuery<PublicPaymentRequest>({
    queryKey: ["/api/payment-requests/public", token],
    queryFn: () =>
      fetch(`/api/payment-requests/public/${token}`).then(async r => {
        if (!r.ok) throw new Error(await r.text());
        return r.json();
      }),
    enabled: !!token,
    retry: false,
  });

  const confirmMutation = useMutation({
    mutationFn: () =>
      fetch(`/api/payment-requests/public/${token}/confirm`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ clientUtr: utr }),
      }).then(async r => {
        if (!r.ok) throw new Error(await r.text());
        return r.json();
      }),
    onSuccess: () => setConfirmed(true),
  });

  const amount = pr
    ? `₹${Number(pr.amount).toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
    : "";

  const alreadyPaid = pr?.status === "client_paid" || pr?.status === "confirmed";
  const isGpay = pr?.paymentMethod === "gpay";

  return (
    <div className="min-h-screen bg-[#f5f5f7] flex items-center justify-center p-4">
      <div className="w-full max-w-md">
        <div className="text-center mb-6">
          {pr?.orgName ? (
            <h1 className="font-bold text-[#1d1d1f]" style={{ fontSize: "clamp(1.1rem,3vw,1.5rem)", letterSpacing: "-0.3px" }}>
              {pr.orgName}
            </h1>
          ) : (
            <h1 className="text-xl font-bold text-[#1d1d1f]">Your Designer</h1>
          )}
          <p className="text-sm text-[#6e6e73] mt-1">Payment Request</p>
        </div>

        <div className="bg-white rounded-2xl shadow-sm border border-[#e5e5ea] overflow-hidden">
          {isLoading && (
            <div className="p-10 text-center text-[#6e6e73]">Loading payment details…</div>
          )}

          {error && (
            <div className="p-8 text-center">
              <AlertCircle className="h-10 w-10 text-red-400 mx-auto mb-3" />
              <p className="font-semibold text-[#1d1d1f]">Link not found or expired</p>
              <p className="text-sm text-[#6e6e73] mt-1">Please contact your designer for a fresh link.</p>
            </div>
          )}

          {pr && !confirmed && (
            <>
              <div className="bg-[#0071e3] px-6 py-5">
                {pr.invoiceValue && (
                  <p className="text-xs font-semibold text-blue-200 uppercase tracking-wide mb-0.5">
                    Invoice value: ₹{Number(pr.invoiceValue).toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                  </p>
                )}
                <p className="text-xs font-semibold text-blue-200 uppercase tracking-wide mb-1">Amount to be paid</p>
                <p className="text-3xl font-bold text-white">{amount}</p>
                {pr.projectName && (
                  <p className="text-sm text-blue-200 mt-1">{pr.projectName}</p>
                )}
              </div>

              <div className="p-6 space-y-5">
                <div className="space-y-1">
                  <p className="text-xs font-semibold text-[#6e6e73] uppercase tracking-wide">For</p>
                  <p className="text-[#1d1d1f] font-medium">{pr.vendorName}</p>
                  <p className="text-sm text-[#6e6e73]">{pr.description}</p>
                  {pr.remarks && (
                    <p className="text-sm text-[#6e6e73] italic">{pr.remarks}</p>
                  )}
                </div>

                {/* GPay payment details */}
                {pr.paymentMethod === "gpay" && (
                  <div className="rounded-xl bg-[#f5f5f7] p-4 space-y-3">
                    <div className="flex items-center gap-2 mb-1">
                      <Smartphone className="h-4 w-4 text-[#6e6e73]" />
                      <p className="text-xs font-semibold text-[#6e6e73] uppercase tracking-wide">Pay via GPay / UPI</p>
                    </div>
                    {pr.gpayNumber && <div className="flex justify-between items-center text-sm">
                      <span className="text-[#6e6e73]">GPay number</span>
                      <span className="font-mono font-bold text-[#1d1d1f] text-base tracking-wide">{pr.gpayNumber}</span>
                    </div>}
                    <GpayQrImage src={`/api/payment-requests/public/${encodeURIComponent(token)}/gpay-qr`} />
                    <div className="rounded-lg bg-white border border-[#e5e5ea] px-3 py-2.5 text-xs text-[#3d3d3d] space-y-1.5">
                      <p className="font-semibold text-[#1d1d1f]">How to pay:</p>
                      <p>1. Open <strong>Google Pay</strong> on your phone</p>
                      <p>2. Scan the QR code if shown above{pr.gpayNumber ? " or pay the GPay number shown above" : ""}.</p>
                      <p>3. Verify the vendor name and pay <strong>₹{Number(pr.amount).toLocaleString("en-IN", { minimumFractionDigits: 2 })}</strong>.</p>
                      <p>4. After payment, take a <strong>screenshot</strong> of the success screen and send it to your designer (WhatsApp works great)</p>
                      <p>5. Then tap <strong>I've Made the Payment</strong> below</p>
                    </div>
                  </div>
                )}

                {/* Bank transfer payment details */}
                {pr.paymentMethod !== "gpay" && (pr.bankName || pr.accountNumber || pr.ifscCode) && (
                  <div className="rounded-xl bg-[#f5f5f7] p-4 space-y-2">
                    <div className="flex items-center gap-2 mb-1">
                      <Building2 className="h-4 w-4 text-[#6e6e73]" />
                      <p className="text-xs font-semibold text-[#6e6e73] uppercase tracking-wide">Transfer to (RTGS / NEFT)</p>
                    </div>
                    {pr.bankName && (
                      <div className="flex justify-between text-sm">
                        <span className="text-[#6e6e73]">Bank</span>
                        <span className="font-medium text-[#1d1d1f]">{pr.bankName}{pr.branch ? ` — ${pr.branch}` : ""}</span>
                      </div>
                    )}
                    {pr.accountNumber && (
                      <div className="flex justify-between text-sm">
                        <span className="text-[#6e6e73]">Account No</span>
                        <span className="font-mono font-medium text-[#1d1d1f]">{pr.accountNumber}</span>
                      </div>
                    )}
                    {pr.ifscCode && (
                      <div className="flex justify-between text-sm">
                        <span className="text-[#6e6e73]">IFSC</span>
                        <span className="font-mono font-medium text-[#1d1d1f]">{pr.ifscCode}</span>
                      </div>
                    )}
                  </div>
                )}

                {alreadyPaid ? (
                  <div className="rounded-xl bg-green-50 border border-green-200 p-4 flex items-center gap-3">
                    <CheckCircle2 className="h-5 w-5 text-green-600 shrink-0" />
                    <div>
                      <p className="font-semibold text-green-800 text-sm">Payment already confirmed</p>
                      {pr.clientUtr && (
                        <p className="text-xs text-green-700 mt-0.5">UTR: {pr.clientUtr}</p>
                      )}
                    </div>
                  </div>
                ) : (
                  <div className="space-y-3 pt-2 border-t border-[#e5e5ea]">
                    {isGpay ? (
                      <p className="text-sm text-[#3d3d3d]">
                        After paying, send a screenshot of the payment to your designer, then tap the button below. The transaction ID is optional.
                      </p>
                    ) : (
                      <p className="text-sm text-[#3d3d3d]">
                        After transferring the amount, enter your UTR / transaction reference below so your designer can verify the payment.
                      </p>
                    )}
                    <div className="space-y-1.5">
                      <Label htmlFor="utr" className="text-sm font-medium">
                        {isGpay ? "UPI Transaction ID (optional)" : "UTR / Transaction Reference"}
                      </Label>
                      <Input
                        id="utr"
                        value={utr}
                        onChange={e => setUtr(e.target.value)}
                        placeholder={isGpay ? "Optional — skip if you've sent a screenshot" : "e.g. HDFC0123456789"}
                      />
                    </div>
                    {confirmMutation.error && (
                      <p className="text-sm text-red-600">{String(confirmMutation.error)}</p>
                    )}
                    <Button
                      className="w-full"
                      disabled={(!isGpay && !utr.trim()) || confirmMutation.isPending}
                      onClick={() => confirmMutation.mutate()}
                    >
                      {confirmMutation.isPending ? "Confirming…" : "I've Made the Payment"}
                    </Button>
                  </div>
                )}
              </div>
            </>
          )}

          {confirmed && (
            <div className="p-10 text-center space-y-3">
              <CheckCircle2 className="h-12 w-12 text-green-500 mx-auto" />
              <p className="text-xl font-semibold text-[#1d1d1f]">Payment confirmed!</p>
              <p className="text-sm text-[#6e6e73]">
                {utr.trim()
                  ? <>Your designer has been notified. UTR <strong>{utr}</strong> has been recorded.</>
                  : <>Your designer has been notified. Please make sure you've sent them the payment screenshot.</>}
              </p>
            </div>
          )}
        </div>

        <p className="text-center text-xs text-[#a1a1a6] mt-5">
          {pr?.orgName ? `Powered by ${pr.orgName}` : "Powered by Pixelcraft Designs"}
        </p>
      </div>
    </div>
  );
}
