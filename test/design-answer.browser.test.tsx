// @vitest-environment jsdom
import React from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import DesignAnswer, { sanitizeSketch, splitDesignAnswer } from "../client/src/components/DesignAnswer";

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

const labelledSketch = (content = '<path d="M1 2h30" stroke="currentColor"/>') =>
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 60"><title>Kitchen work triangle</title><desc>Conceptual counter and appliance positions.</desc>${content}</svg>`;

describe("assistant labelled SVG sketches", () => {
  it("keeps prose-only answers on the existing markdown renderer", () => {
    const markdown = vi.fn((text: string) => <p>{text}</p>);
    render(<DesignAnswer text="**Keep** this in markdown." renderMarkdown={markdown} />);
    expect(screen.getByText("**Keep** this in markdown.")).toBeTruthy();
    expect(markdown).toHaveBeenCalledWith("**Keep** this in markdown.");
    expect(screen.queryByRole("button", { name: "Download sketch" })).toBeNull();
  });

  it("renders multiple labelled sketches between prose sections", () => {
    const answer = `Before the plan.\n\n\`\`\`svg\n${labelledSketch()}\n\`\`\`\n\nAfter the plan.\n\n\`\`\`svg\n${labelledSketch('<rect x="4" y="5" width="20" height="12"/>')}\n\`\`\``;
    const markdown = vi.fn((text: string) => <p>{text}</p>);
    render(<DesignAnswer text={answer} renderMarkdown={markdown} />);
    expect(screen.getAllByRole("img")).toHaveLength(2);
    expect(screen.getAllByRole("img")[0].getAttribute("alt")).toBe("Kitchen work triangle");
    expect(screen.getAllByRole("button", { name: "Download sketch" })).toHaveLength(2);
    expect(markdown).toHaveBeenCalledTimes(2);
  });

  it("renders multiline model output without mistaking a line ending for a truncated sketch", () => {
    const svg = labelledSketch('<rect x="4" y="5" width="20" height="12"/>').replace(/></g, ">\n<");
    render(<DesignAnswer text={`Advice.\n\n\`\`\`svg\n${svg}\n\`\`\`\n\nCheck dimensions on site.`} renderMarkdown={(text) => <p>{text}</p>} />);
    expect(screen.getByRole("img").getAttribute("alt")).toBe("Kitchen work triangle");
    expect(screen.queryByText("Sketch could not be displayed")).toBeNull();
    expect(screen.getByText("Check dimensions on site.")).toBeTruthy();
  });

  it("toggles each sketch into a scrollable enlarged view", () => {
    render(<DesignAnswer text={`\`\`\`svg\n${labelledSketch()}\n\`\`\``} renderMarkdown={(text) => <p>{text}</p>} />);
    const toggle = screen.getByRole("button", { name: "Enlarge sketch" });
    expect(toggle.getAttribute("aria-expanded")).toBe("false");
    fireEvent.click(toggle);
    expect(screen.getByRole("button", { name: "Fit sketch" }).getAttribute("aria-expanded")).toBe("true");
    const drawing = screen.getByRole("region", { name: "Kitchen work triangle drawing surface" });
    expect(drawing.className).toContain("overflow-auto");
    expect(screen.getByRole("img").className).toContain("min-w-[900px]");
  });

  it("shows a clear retry fallback for malformed or truncated SVG", () => {
    render(<DesignAnswer text={'```svg\n<svg viewBox="0 0 20 20"><title>Cut off'} renderMarkdown={(text) => <p>{text}</p>} />);
    expect(screen.getByText("Sketch could not be displayed")).toBeTruthy();
    expect(screen.getByText(/Please ask the assistant to retry/)).toBeTruthy();
  });

  it("rejects an otherwise valid SVG inside an unclosed code fence", () => {
    render(<DesignAnswer text={`\`\`\`svg\n${labelledSketch()}`} renderMarkdown={(text) => <p>{text}</p>} />);
    expect(screen.getByText(/fenced SVG block is incomplete/)).toBeTruthy();
    expect(screen.queryByRole("img")).toBeNull();
  });

  it("strips executable tags, event handlers, foreign content, and external references", () => {
    const unsafe = labelledSketch(
      '<script>alert(1)</script><foreignObject><iframe src="https://bad.test"></iframe></foreignObject>' +
      '<path d="M0 0" onclick="alert(1)" fill="url(https://bad.test/x)" onload="run()"/>' +
      '<use href="https://bad.test/icon.svg#x"/><path id="safe" d="M2 3" fill="url(#safe)"/>',
    );
    const result = sanitizeSketch(unsafe);
    expect(result.ok).toBe(true);
    expect(result.svg).not.toMatch(/script|foreignObject|onclick|onload|https:\/\/bad\.test/i);
    expect(result.svg).toContain('fill="url(#safe)"');
    expect(result.svg).toContain('id="safe"');
  });

  it("downloads only the sanitized SVG payload", () => {
    const createObjectURL = vi.fn(() => "blob:sketch");
    const revokeObjectURL = vi.fn();
    vi.stubGlobal("URL", { createObjectURL, revokeObjectURL });
    const click = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {});
    render(<DesignAnswer text={`\`\`\`svg\n${labelledSketch('<script>bad()</script><path d="M1 1" onload="bad()"/>')}\n\`\`\``} renderMarkdown={(text) => <p>{text}</p>} />);
    fireEvent.click(screen.getByRole("button", { name: "Download sketch" }));
    const blob = createObjectURL.mock.calls[0][0] as Blob;
    expect(blob.type).toBe("image/svg+xml;charset=utf-8");
    return new Promise<void>((resolve, reject) => {
      const reader = new FileReader();
      reader.onerror = () => reject(reader.error);
      reader.onload = () => {
        const payload = String(reader.result);
      expect(payload).not.toMatch(/script|onload/i);
      expect(payload).toContain('<path d="M1 1"/>');
      expect(click).toHaveBeenCalledOnce();
      expect(revokeObjectURL).toHaveBeenCalledWith("blob:sketch");
      expect(splitDesignAnswer("plain prose")).toEqual([{ type: "prose", text: "plain prose" }]);
        resolve();
      };
      reader.readAsText(blob);
    });
  });
});
