// @vitest-environment jsdom
import React from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { QueryClientProvider } from "@tanstack/react-query";
import { queryClient } from "../client/src/lib/queryClient";

const fixture = vi.hoisted(() => ({ route: "/renders" }));
vi.mock("wouter", () => ({
  useLocation: () => [fixture.route, vi.fn()],
  useSearch: () => "?projectId=project",
}));
vi.mock("@/hooks/useAuth", () => ({ useAuth: () => ({ user: { id: "staff", role: "admin" } }) }));
vi.mock("@/hooks/use-toast", () => ({ useToast: () => ({ toast: vi.fn() }) }));
vi.mock("@/components/FileViewerModal", () => ({ FileViewerModal: () => null }));
vi.mock("@/components/DeleteConfirmDialog", () => ({ DeleteConfirmDialog: () => null }));

import RendersPage from "../client/src/pages/RendersPage";

const baseRows = [
  {
    id: "render-a", name: "North view", description: "first file", fileName: "north.png",
    projectId: "project", assetType: "render", roomType: "Sky Lounge", tags: [],
    uploadedAt: "2026-12-07T10:00:00Z",
  },
  {
    id: "render-b", name: "South view", description: "second file", fileName: "south.png",
    projectId: "project", assetType: "render", roomType: "Sky Lounge", tags: [],
    uploadedAt: "2026-12-08T10:00:00Z",
  },
];

afterEach(() => {
  cleanup();
  queryClient.clear();
  vi.unstubAllGlobals();
});

describe("render room heading rename", () => {
  it("renames the full room group, preserves filenames, and keeps the heading after reopening", async () => {
    let rows = baseRows.map((row) => ({ ...row }));
    let submittedBody: any;
    const fetchMock = vi.fn(async (input: any, init?: RequestInit) => {
      const url = String(input);
      if (url === "/api/moodboards/rename-room" && init?.method === "POST") {
        submittedBody = JSON.parse(String(init.body));
        rows = rows.map((row) => submittedBody.ids.includes(row.id)
          ? { ...row, roomType: submittedBody.name } : row);
        return new Response(JSON.stringify(rows.filter((row) => submittedBody.ids.includes(row.id))), { status: 200 });
      }
      const payload = url.startsWith("/api/projects")
        ? [{ id: "project", projectName: "Test project" }]
        : url.startsWith("/api/moodboards/by-type/render") ? rows : [];
      return new Response(JSON.stringify(payload), { status: 200 });
    });
    vi.stubGlobal("fetch", fetchMock);
    const mount = () => render(<QueryClientProvider client={queryClient}><RendersPage /></QueryClientProvider>);

    let mounted = mount();
    await screen.findByText("Sky Lounge");
    fireEvent.click(screen.getAllByRole("button", { name: /Sky Lounge/ })[0]);
    fireEvent.change(screen.getByPlaceholderText("Search renders…"), { target: { value: "North" } });
    expect(await screen.findByText("North view")).toBeTruthy();
    expect(screen.queryByText("South view")).toBeNull();

    fireEvent.click(screen.getByRole("button", { name: "Rename room Sky Lounge" }));
    const dialog = screen.getByRole("dialog");
    const input = within(dialog).getByRole("textbox", { name: "Room name" });
    fireEvent.change(input, { target: { value: "  Evening Lounge  " } });
    fireEvent.click(within(dialog).getByRole("button", { name: "Save" }));

    await waitFor(() => expect(submittedBody).toEqual({
      projectId: "project", assetType: "render", ids: ["render-a", "render-b"], name: "Evening Lounge",
    }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(rows.map((row) => row.name)).toEqual(["North view", "South view"]);
    expect(rows.map((row) => row.fileName)).toEqual(["north.png", "south.png"]);
    expect(await screen.findByText("Evening Lounge")).toBeTruthy();

    mounted.unmount();
    queryClient.clear();
    mounted = mount();
    expect(await screen.findByText("Evening Lounge")).toBeTruthy();
    expect(screen.queryByText("Sky Lounge")).toBeNull();
    mounted.unmount();
  });

  it("keeps the current heading when the server rejects a rename", async () => {
    const fetchMock = vi.fn(async (input: any) => {
      const url = String(input);
      if (url === "/api/moodboards/rename-room") {
        return new Response(JSON.stringify({ error: "Room rename unavailable" }), { status: 500 });
      }
      const payload = url.startsWith("/api/projects")
        ? [{ id: "project", projectName: "Test project" }]
        : url.startsWith("/api/moodboards/by-type/render") ? baseRows : [];
      return new Response(JSON.stringify(payload), { status: 200 });
    });
    vi.stubGlobal("fetch", fetchMock);
    render(<QueryClientProvider client={queryClient}><RendersPage /></QueryClientProvider>);

    await screen.findByText("Sky Lounge");
    fireEvent.click(screen.getByRole("button", { name: "Rename room Sky Lounge" }));
    const dialog = screen.getByRole("dialog");
    fireEvent.change(within(dialog).getByRole("textbox", { name: "Room name" }), {
      target: { value: "Evening Lounge" },
    });
    fireEvent.click(within(dialog).getByRole("button", { name: "Save" }));

    expect((await screen.findByRole("alert")).textContent).toContain("Room rename unavailable");
    expect(screen.getByRole("dialog")).toBeTruthy();
    fireEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Cancel" }));
    expect(screen.getByRole("button", { name: "Rename room Sky Lounge" })).toBeTruthy();
  });
});
