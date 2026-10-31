import { afterEach, describe, expect, it, vi } from "vitest";
const provider = vi.hoisted(() => ({ send: vi.fn() }));
vi.mock("resend", () => ({ Resend: class { emails = { send: provider.send }; } }));
import { sendPaymentRequestEmail, sendPaymentRequestClientEmail } from "../server/email";

afterEach(() => { vi.unstubAllEnvs(); vi.clearAllMocks(); });
describe("searchable payment emails", () => {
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
