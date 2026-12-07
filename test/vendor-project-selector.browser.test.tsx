// @vitest-environment jsdom
import React, { useState } from "react";
import { afterEach, describe, expect, it } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { VendorProjectSelector } from "../client/src/components/VendorProjectSelector";

afterEach(cleanup);
function Selector() {
  const [selected, onChange] = useState<string[]>([]);
  return <VendorProjectSelector
    projects={[
      { id: "first", projectName: "Existing project" },
      { id: "second", projectName: "Second project" },
      { id: "third", projectName: "Third project" },
    ]}
    existing={["first"]} selected={selected} onChange={onChange}
    loading={false} error={false}
  />;
}
describe("vendor project selection", () => {
  it("allows several projects while protecting existing associations", () => {
    render(<Selector />);
    const existing = screen.getByRole("checkbox", { name: /Existing project/ });
    expect(existing.getAttribute("aria-checked")).toBe("true");
    expect((existing as HTMLButtonElement).disabled).toBe(true);
    const second = screen.getByRole("checkbox", { name: "Second project" });
    const third = screen.getByRole("checkbox", { name: "Third project" });
    fireEvent.click(second);
    fireEvent.click(third);
    expect(second.getAttribute("aria-checked")).toBe("true");
    expect(third.getAttribute("aria-checked")).toBe("true");
    fireEvent.click(second);
    expect(second.getAttribute("aria-checked")).toBe("false");
    expect(third.getAttribute("aria-checked")).toBe("true");
  });
});
