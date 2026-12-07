// @vitest-environment jsdom
import React from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { QueryClientProvider } from "@tanstack/react-query";
import { queryClient } from "../client/src/lib/queryClient";
import { assetDisplayName, updateSavedAssetCache } from "../client/src/lib/assetMetadata";

const fixture = vi.hoisted(() => ({ route: "/moodboards" }));
vi.mock("wouter", () => ({
  useLocation: () => [fixture.route, vi.fn()],
  useSearch: () => "?projectId=project",
}));
vi.mock("@/hooks/useAuth", () => ({ useAuth: () => ({ user: { id: "staff", role: "admin" } }) }));
vi.mock("@/hooks/use-toast", () => ({ useToast: () => ({ toast: vi.fn() }) }));
vi.mock("@/components/FileViewerModal", () => ({ FileViewerModal: () => null }));
vi.mock("@/components/AIReviewPanel", () => ({ AIReviewButton: () => null }));
vi.mock("@/components/DeleteConfirmDialog", () => ({ DeleteConfirmDialog: () => null }));
import MoodboardsPage from "../client/src/pages/MoodboardsPage";
import RendersPage from "../client/src/pages/RendersPage";

afterEach(() => { cleanup(); queryClient.clear(); localStorage.clear(); vi.unstubAllGlobals(); });

describe("saved asset titles", () => {
  it("prefers the saved name over descriptions, file names and CAD metadata", () => {
    expect(assetDisplayName({ name: "Sky lounge", description: "Old title", fileName: "old.png" })).toBe("Sky lounge");
    expect(assetDisplayName({ name: "Renamed survey", description: '__CAD_META__:{"name":"Old survey"}' })).toBe("Renamed survey");
    expect(assetDisplayName({ description: '__CAD_META__:{"name":"Legacy survey"}' })).toBe("Legacy survey");
    expect(assetDisplayName({ description: "Legacy description", fileName: "old.png" })).toBe("Legacy description");
  });
  it("updates all cached asset lists without changing other records or descriptions", () => {
    const old = { id: "asset", name: "Old", description: "Keep these notes" };
    const other = { id: "other", name: "Other record" };
    queryClient.setQueryData(["/api/moodboards/by-type", "moodboard", "project"], [old, other]);
    queryClient.setQueryData(["/api/moodboards"], [old]);
    queryClient.setQueryData(["/api/projects"], [other]);
    updateSavedAssetCache(queryClient, { ...old, name: "New name" } as any);
    expect(queryClient.getQueryData(["/api/moodboards/by-type", "moodboard", "project"])).toEqual([
      { ...old, name: "New name" }, other,
    ]);
    expect(queryClient.getQueryData(["/api/moodboards"])).toEqual([{ ...old, name: "New name" }]);
    expect(queryClient.getQueryData(["/api/projects"])).toEqual([other]);
  });
  it.each([
    { kind: "moodboard", Page: MoodboardsPage, route: "/moodboards" },
    { kind: "render", Page: RendersPage, route: "/renders" },
  ])("saves and retains the renamed $kind after reopening the page", async ({ kind, Page, route }) => {
    fixture.route = route;
    let stored = {
      id: "asset", name: "Old saved name", description: "Old description", fileName: "old.png",
      projectId: "project", assetType: kind, tags: [], roomType: "Bedroom",
      canvaLink: "https://example.invalid/design", uploadedAt: "2026-12-07T10:00:00Z",
    };
    const defaults = queryClient.getDefaultOptions();
    queryClient.setDefaultOptions({ ...defaults, queries: { ...defaults.queries, retry: false },
      mutations: { ...defaults.mutations, retry: false } });
    const fetch = vi.fn(async (input: any, init?: RequestInit) => {
      const url = String(input);
      if (init?.method === "PUT") {
        const body = JSON.parse(String(init.body));
        stored = { ...stored, ...body };
        return new Response(JSON.stringify(stored), { status: 200 });
      }
      const rows = url.startsWith("/api/projects") ? [{ id: "project", projectName: "Test project" }]
        : url.startsWith("/api/moodboards") ? [stored] : [];
      return new Response(JSON.stringify(rows), { status: 200 });
    });
    vi.stubGlobal("fetch", fetch);
    const mount = () => render(<QueryClientProvider client={queryClient}><Page /></QueryClientProvider>);
    const openProject = async () => {
      await waitFor(() => expect(screen.getAllByText("Test project").length).toBeGreaterThan(0));
      if (kind === "moodboard") {
        const section = screen.getAllByText("Test project").map(element => element.closest(".cursor-pointer")).find(Boolean);
        if (section) fireEvent.click(section);
      } else {
        fireEvent.click(await screen.findByRole("button", { name: /^Bedroom/ }));
      }
    };
    let mounted = mount();
    await openProject();
    await screen.findByText("Old saved name");
    fireEvent.click(kind === "moodboard" ? screen.getByTestId("button-edit-asset") : screen.getByTitle("Edit"));
    const dialog = screen.getByRole("dialog");
    fireEvent.change(within(dialog).getAllByRole("textbox")[0], { target: { value: "Sky lounge presentation" } });
    fireEvent.click(within(dialog).getByRole("button", { name: "Save" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(await screen.findByText("Sky lounge presentation")).toBeTruthy();
    expect(stored.name).toBe("Sky lounge presentation");
    expect(stored.description).toBe("Old description");
    mounted.unmount(); queryClient.clear();
    mounted = mount();
    await openProject();
    expect(await screen.findByText("Sky lounge presentation")).toBeTruthy();
    expect(screen.queryByText("Old saved name")).toBeNull();
    mounted.unmount();
  });
});
