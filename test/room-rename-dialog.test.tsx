// @vitest-environment jsdom
import React from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { RoomRenameDialog } from "../client/src/components/RoomRenameDialog";

afterEach(cleanup);

describe("RoomRenameDialog", () => {
  it("trims the heading and only saves a name within the 1–100 character limit", async () => {
    const onSave = vi.fn().mockResolvedValue(undefined);
    render(<RoomRenameDialog open roomName="Sky Lounge" onOpenChange={vi.fn()} onSave={onSave} />);
    const input = screen.getByRole("textbox", { name: "Room name" });
    const save = screen.getByRole("button", { name: "Save" });

    fireEvent.change(input, { target: { value: "  Evening terrace  " } });
    fireEvent.click(save);
    await waitFor(() => expect(onSave).toHaveBeenCalledWith("Evening terrace"));

    fireEvent.change(input, { target: { value: "   " } });
    expect((save as HTMLButtonElement).disabled).toBe(true);
    fireEvent.change(input, { target: { value: "x".repeat(101) } });
    expect((save as HTMLButtonElement).disabled).toBe(true);
  });

  it("keeps the dialog open and reports a failed save without replacing the current heading", async () => {
    const onSave = vi.fn().mockRejectedValue(new Error("Save failed"));
    render(<RoomRenameDialog open roomName="Sky Lounge" onOpenChange={vi.fn()} onSave={onSave} />);
    const input = screen.getByRole("textbox", { name: "Room name" });
    fireEvent.change(input, { target: { value: "New Lounge" } });
    fireEvent.click(screen.getByRole("button", { name: "Save" }));

    expect((await screen.findByRole("alert")).textContent).toContain("Save failed");
    expect((input as HTMLInputElement).value).toBe("New Lounge");
    expect(screen.getByRole("dialog")).toBeTruthy();
    expect(onSave).toHaveBeenCalledWith("New Lounge");
  });
});
