import { afterEach, describe, expect, it, vi } from "vitest";
const provider = vi.hoisted(() => ({ send: vi.fn() }));
vi.mock("resend", () => ({ Resend: class { emails = { send: provider.send }; } }));
import { sendDrawingPdfEmail } from "../server/email";

const fields = {
  to: "recipient@example.com", projectName: "Project North", drawingTitle: '<Plan & "section">',
  revision: "B", orgName: "Example Studio", senderName: "Designer", senderEmail: "sender@example.com",
  message: "<script>not HTML</script>", filename: "Project - Plan - Rev B.pdf", content: Buffer.from("%PDF-1.7\n"),
};
afterEach(() => { vi.unstubAllEnvs(); vi.clearAllMocks(); });
describe("drawing email delivery", () => {
  it("passes attachment bytes and reply-to to the configured provider and escapes HTML", async () => {
    vi.stubEnv("RESEND_API_KEY", "test-placeholder");
    provider.send.mockResolvedValue({ error: null });
    await sendDrawingPdfEmail(fields);
    const message = provider.send.mock.calls[0][0];
    expect(message.attachments).toEqual([{ filename: fields.filename, content: fields.content }]);
    expect(message.replyTo).toBe("sender@example.com");
    expect(message.html).toContain("&lt;script&gt;not HTML&lt;/script&gt;");
    expect(message.html).not.toContain("<script>");
    expect(message.subject).toContain("Project North");
    expect(message.subject).toContain("Rev B");
  });
  it("fails explicitly instead of claiming an email was sent without a configured service", async () => {
    for (const key of ["RESEND_API_KEY", "SMTP_HOST", "SMTP_USER", "SMTP_PASS"]) vi.stubEnv(key, "");
    await expect(sendDrawingPdfEmail(fields)).rejects.toThrow("not configured");
  });
});
