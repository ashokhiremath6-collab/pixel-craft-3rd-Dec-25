import { beforeEach, describe, expect, it, vi } from "vitest";

const create = vi.hoisted(() => vi.fn());
vi.mock("@anthropic-ai/sdk", () => ({
  default: class {
    messages = { create };
  },
}));
import { chatWithDesignAssistant } from "../server/ai/claude";

beforeEach(() => create.mockReset());

describe("Design advice with explanatory sketches", () => {
  it("requests question-appropriate, dimensionally consistent sketches and preserves the full reply", async () => {
    const sketch = '```svg\n<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 900 500"><title>Shelf section</title><rect width="350" height="20"/></svg>\n```';
    create.mockResolvedValue({ content: [
      { type: "text", text: "Provide 350 mm usable depth." },
      { type: "text", text: sketch },
    ] });
    const reply = await chatWithDesignAssistant([{ role: "user", content: "Sketch a shelf for A4 ring binders." }]);
    expect(reply).toContain("350 mm");
    expect(reply).toContain(sketch);
    const request = create.mock.calls[0][0];
    expect(request.max_tokens).toBe(8192);
    expect(request.system).toContain("a section for shelf depth");
    expect(request.system).toContain("one uniform scale");
    expect(request.system).toContain('label inferred sizes "assumed"');
    expect(request.system).toContain("not for construction");
    expect(request.system).toContain("Respect requests for text only");
    expect(request.system).toContain("fenced code blocks with language svg");
  });

  it("keeps image references and prior sketches available for follow-up questions", async () => {
    create.mockResolvedValue({ content: [{ type: "text", text: "Revised section." }] });
    await chatWithDesignAssistant([
      { role: "assistant", content: "Earlier sketch: ```svg\n<svg/>\n```" },
      { role: "user", content: "Use this reference and increase the shelf depth.",
        attachments: [{ name: "reference.png", mimeType: "image/png", data: "aW1hZ2U=" }] },
    ]);
    const messages = create.mock.calls[0][0].messages;
    expect(messages[0].content).toContain("<svg/>");
    expect(messages[1].content).toContainEqual(expect.objectContaining({
      type: "image",
      source: expect.objectContaining({ media_type: "image/png", data: "aW1hZ2U=" }),
    }));
    expect(messages[1].content).toContainEqual({ type: "text", text: "Use this reference and increase the shelf depth." });
  });

  it("continues to return text-only answers and fails explicitly on empty responses", async () => {
    create.mockResolvedValueOnce({ content: [{ type: "text", text: "  Use a matte finish.  " }] });
    expect(await chatWithDesignAssistant([{ role: "user", content: "Text only: which finish?" }])).toBe("Use a matte finish.");
    create.mockResolvedValueOnce({ content: [] });
    await expect(chatWithDesignAssistant([{ role: "user", content: "Help" }])).rejects.toThrow("No text response");
  });
});
