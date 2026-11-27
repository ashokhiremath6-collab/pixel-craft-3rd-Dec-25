import { afterEach, describe, expect, it, vi } from "vitest";
const provider = vi.hoisted(() => ({ send: vi.fn() }));
vi.mock("resend", () => ({ Resend: class { emails = { send: provider.send }; } }));
import { sendPaymentRequestEmail, sendPaymentRequestClientEmail } from "../server/email";

afterEach(() => { vi.unstubAllEnvs(); vi.clearAllMocks(); });
describe("searchable payment emails", () => {
  it.each(["bank_transfer", "gpay"])("keeps the full purpose and separate remarks in both %s email copies", async paymentMethod => {
    vi.stubEnv("RESEND_API_KEY", "test-placeholder");
    provider.send.mockResolvedValue({ error: null });
    const common = {
      vendorName: "Example Vendor", amount: 22652,
      description: "WALK-IN WARDROBE WALLPAPER\nSupply & installation <Bedroom>",
      remarks: "60% Advance\nBalance after installation & inspection",
      paymentMethod, gpayNumber: "1234567890", bankName: "Test Bank",
      tokenLink: "https://example.com/pay/example-token",
    };
    await sendPaymentRequestEmail({ ...common, toEmails: ["staff@example.com"], recipientName: "Designer" });
    await sendPaymentRequestClientEmail({ ...common, toEmail: "client@example.com", clientName: "Client" });
    expect(provider.send).toHaveBeenCalledTimes(2);
    for (const [message] of provider.send.mock.calls) {
      expect(message.html).toContain("<strong>Purpose of payment</strong>");
      expect(message.html).toContain("WALK-IN WARDROBE WALLPAPER<br>Supply &amp; installation &lt;Bedroom&gt;");
      expect(message.html).toContain("<strong>Payment terms / remarks</strong>");
      expect(message.html).toContain("60% Advance<br>Balance after installation &amp; inspection");
      expect(message.html).not.toContain("<Bedroom>");
      expect(message.text).toContain(`Purpose of payment: ${common.description}`);
      expect(message.text).toContain(`Payment terms / remarks: ${common.remarks}`);
    }
  });

  it.each([undefined, null, "   "])("omits empty remarks without losing the purpose (%s)", async remarks => {
    vi.stubEnv("RESEND_API_KEY", "test-placeholder");
    provider.send.mockResolvedValue({ error: null });
    await sendPaymentRequestClientEmail({
      toEmail: "client@example.com", clientName: "Client", vendorName: "Vendor", amount: 500,
      description: "Wallpaper supply", remarks, tokenLink: "https://example.com/pay/example-token",
    });
    const message = provider.send.mock.calls[0][0];
    expect(message.html).toContain("Wallpaper supply");
    expect(message.html).not.toContain("Payment terms / remarks");
    expect(message.text).toContain("Purpose of payment: Wallpaper supply");
    expect(message.text).not.toContain("Payment terms / remarks");
  });

  it("tags staff and client copies consistently and includes search help in HTML and plain text", async () => {
    vi.stubEnv("RESEND_API_KEY", "test-placeholder");
    provider.send.mockResolvedValue({ error: null });
    const common = {
      vendorName: "Example Vendor", amount: 12500, description: "First instalment",
      projectName: "Example Project", requestId: "927647e6-7bd2",
      tokenLink: "https://example.com/pay/example-token",
    };
    await sendPaymentRequestEmail({ ...common, toEmails: ["staff@example.com"], recipientName: "Designer" });
    await sendPaymentRequestClientEmail({ ...common, toEmail: "client@example.com", clientName: "Client" });
    expect(provider.send).toHaveBeenCalledTimes(2);
    for (const [message] of provider.send.mock.calls) {
      expect(message.subject).toContain("[Pixelcraft Payment]");
      expect(message.subject).toContain("#927647e6");
      expect(message.html).toContain("Request reference: #927647e6");
      expect(message.text).toContain("Request reference: #927647e6");
      expect(message.text).toContain('search your inbox for "Pixelcraft Payment" or "927647e6"');
      expect(message.html).toContain(common.tokenLink);
      expect(message.subject).not.toContain("example-token");
    }
  });
});
