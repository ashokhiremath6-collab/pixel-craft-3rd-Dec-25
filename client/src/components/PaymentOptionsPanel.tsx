import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Building2, Smartphone, Briefcase, Copy, Check, ExternalLink, Download, Info } from "lucide-react";
import { GpayQrImage } from "@/components/GpayQrImage";

export interface PaymentOptionsProps {
  vendorName: string;
  amount: string | number;
  description: string;
  bankName?: string | null;
  accountHolderName?: string | null;
  accountNumber?: string | null;
  ifscCode?: string | null;
  branch?: string | null;
  paymentMethod?: string | null;
  gpayNumber?: string | null;
  gpayQrUrl: string;
}

const INDIAN_BANKS: Array<{ id: string; label: string; url: string }> = [
  { id: "hdfc-personal", label: "HDFC Bank (Personal)", url: "https://netbanking.hdfcbank.com/netbanking/" },
  { id: "hdfc-corp", label: "HDFC Bank (Corporate / ENet)", url: "https://enet.hdfcbank.com/corp/AuthenticationController?FORMSGROUP_ID__=AuthenticationFG&__START_TRAN_FLAG__=Y&FG_BUTTONS__=LOAD&ACTION.LOAD=Y&AuthenticationFG.LOGIN_FLAG=1&BANK_ID=08" },
  { id: "icici-personal", label: "ICICI Bank (Personal)", url: "https://infinity.icicibank.com/corp/AuthenticationController?FORMSGROUP_ID__=AuthenticationFG&__START_TRAN_FLAG__=Y&FG_BUTTONS__=LOAD&ACTION.LOAD=Y&AuthenticationFG.LOGIN_FLAG=1&BANK_ID=ICI" },
  { id: "icici-corp", label: "ICICI Bank (Corporate / CIB)", url: "https://cibnext.icicibank.com/corp/AuthenticationController?FORMSGROUP_ID__=AuthenticationFG&__START_TRAN_FLAG__=Y&FG_BUTTONS__=LOAD&ACTION.LOAD=Y&AuthenticationFG.LOGIN_FLAG=1&BANK_ID=ICI" },
  { id: "kotak-personal", label: "Kotak Mahindra Bank (Personal)", url: "https://netbanking.kotak.com/knb2/" },
  { id: "kotak-corp", label: "Kotak Mahindra Bank (Business)", url: "https://fyn.kotak.com/" },
  { id: "axis-personal", label: "Axis Bank (Personal)", url: "https://omni.axisbank.co.in/axisretailbanking/" },
  { id: "axis-corp", label: "Axis Bank (Corporate)", url: "https://corporate.axisbank.co.in/" },
  { id: "sbi-personal", label: "State Bank of India (Personal)", url: "https://retail.onlinesbi.sbi/retail/login.htm" },
  { id: "sbi-corp", label: "State Bank of India (Corporate)", url: "https://corp.onlinesbi.sbi/corporate/sbi/sbi_home.html" },
  { id: "idfc", label: "IDFC FIRST Bank", url: "https://my.idfcfirstbank.com/login" },
  { id: "indusind", label: "IndusInd Bank", url: "https://indusnet.indusind.com/corp/BANKAWAY?Action.RetUser.Init.001=Y&AppSignonBankId=234&AppType=corporate&CorporateSignonLangId=001" },
  { id: "yes", label: "Yes Bank", url: "https://iris.yesbank.in/" },
  { id: "hsbc", label: "HSBC India", url: "https://www.hsbc.co.in/ways-to-bank/online-banking/" },
  { id: "sc", label: "Standard Chartered India", url: "https://ibank.standardchartered.co.in/nfs/login.htm" },
];

const SAVED_BANK_KEY = "pixelcraft_preferred_bank";
const UPI_LIMIT_INR = 100_000;
const RTGS_THRESHOLD_INR = 200_000;

function csvCell(value: string | number | null | undefined): string {
  const text = String(value ?? "").replace(/"/g, '""');
  return `"${text}"`;
}

export function PaymentOptionsPanel(props: PaymentOptionsProps) {
  const numericAmount = Number(props.amount) || 0;
  const formattedAmount = `₹${numericAmount.toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
  const rawAmount = numericAmount.toFixed(2);
  const hasBankDetails = Boolean(props.bankName || props.accountNumber || props.ifscCode);
  const isVendorGpay = props.paymentMethod === "gpay" || props.paymentMethod === "upi";
  const overUpiLimit = numericAmount > UPI_LIMIT_INR;
  const beneficiaryName = props.accountHolderName?.trim() || props.vendorName;
  const upiId = props.gpayNumber?.trim() || "";
  const isValidUpiVpa = upiId.includes("@") && !/\s/.test(upiId);

  const defaultTab: "netbanking" | "upi" | "business" =
    isVendorGpay && !overUpiLimit ? "upi" : "netbanking";

  const [activeTab, setActiveTab] = useState<"netbanking" | "upi" | "business">(defaultTab);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [selectedBankId, setSelectedBankId] = useState<string>(() => {
    try {
      const saved = window.localStorage.getItem(SAVED_BANK_KEY);
      if (saved && INDIAN_BANKS.some((b) => b.id === saved)) return saved;
    } catch {
      // Ignore storage errors in private browsing
    }
    return INDIAN_BANKS[0].id;
  });

  const selectedBank = INDIAN_BANKS.find((b) => b.id === selectedBankId) || INDIAN_BANKS[0];

  const handleCopy = async (key: string, value: string) => {
    try {
      await navigator.clipboard.writeText(value);
      setCopiedKey(key);
      window.setTimeout(() => setCopiedKey((curr) => (curr === key ? null : curr)), 2000);
    } catch {
      // Clipboard blocked on non-HTTPS or restricted browser
    }
  };

  const handleBankChange = (bankId: string) => {
    setSelectedBankId(bankId);
    try {
      window.localStorage.setItem(SAVED_BANK_KEY, bankId);
    } catch {
      // Ignore storage errors
    }
  };

  const handleCopyAllBankDetails = () => {
    const lines = [
      `Beneficiary: ${beneficiaryName}`,
      props.bankName ? `Bank: ${props.bankName}${props.branch ? ` (${props.branch})` : ""}` : null,
      props.accountNumber ? `Account No: ${props.accountNumber}` : null,
      props.ifscCode ? `IFSC: ${props.ifscCode}` : null,
      `Amount: ${formattedAmount}`,
      `Transfer Mode: ${numericAmount >= RTGS_THRESHOLD_INR ? "RTGS" : "NEFT / IMPS"}`,
      props.description ? `Remarks: ${props.description.slice(0, 80)}` : null,
    ].filter(Boolean);
    void handleCopy("all-bank", lines.join("\n"));
  };

  const handleDownloadBulkCsv = () => {
    const mode = numericAmount >= RTGS_THRESHOLD_INR ? "RTGS" : "NEFT";
    const headers = [
      "Beneficiary Name",
      "Account Number",
      "IFSC Code",
      "Bank Name",
      "Branch",
      "Amount (INR)",
      "Transfer Mode",
      "Remarks",
    ];
    const row = [
      beneficiaryName,
      props.accountNumber || "",
      props.ifscCode || "",
      props.bankName || "",
      props.branch || "",
      rawAmount,
      mode,
      (props.description || props.vendorName).replace(/[\r\n]+/g, " ").slice(0, 100),
    ];
    const csv = `${headers.map(csvCell).join(",")}\n${row.map(csvCell).join(",")}\n`;
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const slug = props.vendorName.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "vendor";
    const a = document.createElement("a");
    a.href = url;
    a.download = `payment-${slug}-${Math.round(numericAmount)}.csv`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  };

  const upiDeepLink = isValidUpiVpa
    ? `upi://pay?pa=${encodeURIComponent(upiId)}&pn=${encodeURIComponent(beneficiaryName)}&am=${encodeURIComponent(rawAmount)}&cu=INR&tn=${encodeURIComponent((props.description || `Payment to ${props.vendorName}`).slice(0, 60))}`
    : null;

  const CopyRow = ({ label, value, copyId, mono = false }: { label: string; value: string; copyId: string; mono?: boolean }) => (
    <div className="flex items-center justify-between gap-2 text-sm py-1">
      <span className="text-muted-foreground shrink-0">{label}</span>
      <div className="flex items-center gap-1.5 min-w-0">
        <span className={`${mono ? "font-mono" : ""} font-medium text-foreground truncate text-right`}>{value}</span>
        <button
          type="button"
          onClick={() => handleCopy(copyId, value)}
          title={`Copy ${label}`}
          className="inline-flex items-center justify-center rounded border bg-background px-1.5 py-1 text-xs text-muted-foreground hover:text-foreground hover:bg-muted shrink-0"
        >
          {copiedKey === copyId ? <Check className="h-3.5 w-3.5 text-green-600" /> : <Copy className="h-3.5 w-3.5" />}
        </button>
      </div>
    </div>
  );

  return (
    <div className="space-y-3">
      <p className="text-xs font-semibold text-muted-foreground uppercase tracking-wide">
        Choose how you want to pay
      </p>

      {/* 3-option payment method selector */}
      <div className="grid grid-cols-3 gap-1.5 rounded-xl bg-muted p-1">
        <button
          type="button"
          onClick={() => setActiveTab("netbanking")}
          data-testid="tab-pay-netbanking"
          className={`flex flex-col items-center justify-center gap-1 rounded-lg px-2 py-2 text-xs font-medium transition-colors ${
            activeTab === "netbanking"
              ? "bg-background text-foreground shadow-sm"
              : "text-muted-foreground hover:text-foreground"
          }`}
        >
          <Building2 className="h-4 w-4" />
          <span>Net Banking</span>
        </button>
        <button
          type="button"
          onClick={() => setActiveTab("upi")}
          data-testid="tab-pay-upi"
          className={`flex flex-col items-center justify-center gap-1 rounded-lg px-2 py-2 text-xs font-medium transition-colors ${
            activeTab === "upi"
              ? "bg-background text-foreground shadow-sm"
              : "text-muted-foreground hover:text-foreground"
          }`}
        >
          <Smartphone className="h-4 w-4" />
          <span>UPI / GPay</span>
        </button>
        <button
          type="button"
          onClick={() => setActiveTab("business")}
          data-testid="tab-pay-business"
          className={`flex flex-col items-center justify-center gap-1 rounded-lg px-2 py-2 text-xs font-medium transition-colors ${
            activeTab === "business"
              ? "bg-background text-foreground shadow-sm"
              : "text-muted-foreground hover:text-foreground"
          }`}
        >
          <Briefcase className="h-4 w-4" />
          <span>Business / Bulk</span>
        </button>
      </div>

      {/* TAB 1: Net Banking (Personal or Business, Zero Fees, Any Amount) */}
      {activeTab === "netbanking" && (
        <div className="rounded-xl border bg-muted/30 p-4 space-y-3">
          {hasBankDetails ? (
            <>
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-semibold text-muted-foreground uppercase tracking-wide">
                  {numericAmount >= RTGS_THRESHOLD_INR ? "RTGS / NEFT Details" : "NEFT / IMPS Details"} (Zero Fees)
                </span>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  className="h-7 text-xs px-2.5"
                  onClick={handleCopyAllBankDetails}
                >
                  {copiedKey === "all-bank" ? (
                    <><Check className="h-3.5 w-3.5 mr-1 text-green-600" />Copied All</>
                  ) : (
                    <><Copy className="h-3.5 w-3.5 mr-1" />Copy All</>
                  )}
                </Button>
              </div>

              <div className="divide-y divide-border/60 rounded-lg bg-background border px-3 py-1">
                <CopyRow label="Account Holder" value={beneficiaryName} copyId="holder" />
                {props.bankName && (
                  <CopyRow
                    label="Bank"
                    value={`${props.bankName}${props.branch ? ` — ${props.branch}` : ""}`}
                    copyId="bank"
                  />
                )}
                {props.accountNumber && (
                  <CopyRow label="Account No" value={props.accountNumber} copyId="acct" mono />
                )}
                {props.ifscCode && (
                  <CopyRow label="IFSC" value={props.ifscCode} copyId="ifsc" mono />
                )}
                <CopyRow label="Exact Amount" value={rawAmount} copyId="amt" mono />
              </div>

              {/* Quick launch to your bank's official Net Banking page */}
              <div className="space-y-2 pt-1">
                <p className="text-xs font-medium text-foreground">Open your bank directly:</p>
                <div className="flex items-center gap-2">
                  <Select value={selectedBankId} onValueChange={handleBankChange}>
                    <SelectTrigger className="flex-1 bg-background text-xs h-9">
                      <SelectValue placeholder="Choose your bank" />
                    </SelectTrigger>
                    <SelectContent>
                      {INDIAN_BANKS.map((bank) => (
                        <SelectItem key={bank.id} value={bank.id} className="text-xs">
                          {bank.label}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                  <Button
                    type="button"
                    size="sm"
                    className="h-9 shrink-0"
                    onClick={() => window.open(selectedBank.url, "_blank", "noopener,noreferrer")}
                    data-testid="button-open-netbanking"
                  >
                    <ExternalLink className="h-3.5 w-3.5 mr-1.5" />
                    Open Bank
                  </Button>
                </div>
                <p className="text-[11px] text-muted-foreground">
                  Tap the copy icons above to paste details into your bank's transfer form, then paste the UTR number below.
                </p>
              </div>
            </>
          ) : (
            <div className="text-sm text-muted-foreground space-y-1">
              <p className="font-medium text-foreground">No bank account details on file for this vendor.</p>
              <p className="text-xs">Switch to the <strong>UPI / GPay</strong> tab or ask your designer to add the vendor's bank details.</p>
            </div>
          )}
        </div>
      )}

      {/* TAB 2: UPI / GPay (Zero Fees, Instant UTR — up to ₹1,00,000) */}
      {activeTab === "upi" && (
        <div className="rounded-xl border bg-muted/30 p-4 space-y-3">
          {overUpiLimit && (
            <div className="flex items-start gap-2 rounded-lg bg-amber-50 border border-amber-200 p-2.5 text-xs text-amber-900">
              <Info className="h-4 w-4 shrink-0 mt-0.5 text-amber-600" />
              <span>
                UPI transfers are capped at <strong>₹1,00,000</strong> per transaction. For <strong>{formattedAmount}</strong>, use <strong>Net Banking (RTGS/NEFT)</strong> or split into smaller UPI transfers.
              </span>
            </div>
          )}

          {upiId || isVendorGpay ? (
            <>
              {upiId && (
                <div className="rounded-lg bg-background border px-3 py-1">
                  <CopyRow label={isValidUpiVpa ? "UPI ID" : "GPay Number"} value={upiId} copyId="upi" mono />
                  <CopyRow label="Exact Amount" value={rawAmount} copyId="upi-amt" mono />
                </div>
              )}

              {upiDeepLink && !overUpiLimit && (
                <a
                  href={upiDeepLink}
                  className="inline-flex w-full items-center justify-center rounded-md bg-primary px-4 py-2.5 text-sm font-medium text-primary-foreground hover:bg-primary/90 transition-colors"
                  data-testid="button-open-upi-app"
                >
                  <Smartphone className="h-4 w-4 mr-2" />
                  Pay {formattedAmount} with UPI App
                </a>
              )}

              <GpayQrImage src={props.gpayQrUrl} />

              <div className="rounded-lg bg-background border px-3 py-2.5 text-xs text-muted-foreground space-y-1">
                <p className="font-semibold text-foreground">Quick steps:</p>
                <p>1. {upiDeepLink && !overUpiLimit ? "Tap Pay with UPI App above, scan the QR code, or copy the UPI ID." : "Open Google Pay / PhonePe / Paytm and scan the QR code or pay the GPay number above."}</p>
                <p>2. Verify the vendor name (<strong>{props.vendorName}</strong>) and pay <strong>{formattedAmount}</strong>.</p>
                <p>3. Copy the UPI Transaction ID / UTR from the payment receipt and enter it below.</p>
              </div>
            </>
          ) : (
            <div className="text-sm text-muted-foreground space-y-1">
              <p className="font-medium text-foreground">No UPI ID or GPay QR saved for this vendor.</p>
              <p className="text-xs">Use the <strong>Net Banking</strong> tab above (zero fees, works for any amount), or ask your designer to add this vendor's UPI ID / GPay QR code.</p>
            </div>
          )}
        </div>
      )}

      {/* TAB 3: Business Account / Bulk Payout (Corporate Banking CSV & RazorpayX) */}
      {activeTab === "business" && (
        <div className="rounded-xl border bg-muted/30 p-4 space-y-3">
          <div className="space-y-1">
            <p className="text-xs font-semibold text-muted-foreground uppercase tracking-wide">
              Business Current Account &amp; Payout Tools
            </p>
            <p className="text-xs text-muted-foreground">
              For business accounts using Corporate Net Banking (HDFC ENet, ICICI CIB, Kotak CMS, Axis Corporate) or <strong>RazorpayX</strong> bulk payouts.
            </p>
          </div>

          {hasBankDetails ? (
            <div className="space-y-2.5">
              <Button
                type="button"
                variant="outline"
                className="w-full bg-background"
                onClick={handleDownloadBulkCsv}
                data-testid="button-download-neft-csv"
              >
                <Download className="h-4 w-4 mr-2" />
                Download NEFT / RTGS Upload File (.CSV)
              </Button>
              <div className="rounded-lg bg-background border px-3 py-2.5 text-xs text-muted-foreground space-y-1.5">
                <p className="font-semibold text-foreground">Ways business users pay:</p>
                <p><strong>1. Corporate Net Banking / RazorpayX Bulk Upload:</strong> Upload the CSV above directly into your corporate banking portal or RazorpayX Payouts to pay without retyping details.</p>
                <p><strong>2. RazorpayX 1-Click NEFT/RTGS (flat ₹5–₹25/transfer):</strong> Links to a business current account — no beneficiary waiting period and instant UTR.</p>
                <p><strong>3. Business Credit Card:</strong> Pay via Razorpay/PayMate/EnKash if you want 30–45 days credit (note: card gateways charge ~1.5%–2.5% + GST).</p>
              </div>
            </div>
          ) : (
            <p className="text-xs text-muted-foreground">
              Add this vendor's bank account number and IFSC code first to download a corporate NEFT/RTGS upload file.
            </p>
          )}
        </div>
      )}
    </div>
  );
}
