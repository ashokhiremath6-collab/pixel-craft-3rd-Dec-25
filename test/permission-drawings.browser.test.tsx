// @vitest-environment jsdom
import React from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";

const queryOptions = vi.hoisted(() => [] as any[]);
vi.mock("@/hooks/useAuth", () => ({ useAuth: () => ({ user: { id: "staff", role: "designer" } }) }));
vi.mock("wouter", () => ({ useLocation: () => ["/permission-drawings", vi.fn()], useSearch: () => "" }));
vi.mock("@/lib/queryClient", () => ({ apiRequest: vi.fn(async () => ({ ok: true, json: async () => [] })) }));
vi.mock("@tanstack/react-query", () => ({
  useQueryClient: () => ({ invalidateQueries: vi.fn() }),
  useMutation: () => ({ mutate: vi.fn(), mutateAsync: vi.fn(), isPending: false }),
  useQuery: (options: any) => {
    queryOptions.push(options);
    return {
      data: options.queryKey[0] === "/api/projects"
        ? [{ id: "project", projectName: "Test project" }] : [],
      isLoading: false, isError: false,
    };
  },
}));
import PermissionDrawingsPage from "../client/src/pages/PermissionDrawingsPage";
import WorkingDrawingsPage from "../client/src/pages/WorkingDrawingsPage";
import { apiRequest } from "../client/src/lib/queryClient";
afterEach(() => { cleanup(); queryOptions.length = 0; vi.clearAllMocks(); });

describe("Permission drawings reused page", () => {
  it.each([
    ["permission", ["Permit plan.dwg", "Permit plan.pdf"]],
    ["working", ["Permit plan", "Permit plan"]],
  ] as const)("uses appropriate default upload titles for %s drawings", (drawingType, expectedTitles) => {
    render(<WorkingDrawingsPage drawingType={drawingType} />);
    fireEvent.click(screen.getByRole("button", { name: /Upload/i }));
    const fileInput = document.querySelector('input[type="file"][multiple]')!;
    fireEvent.change(fileInput, { target: { files: [
      new File(["CAD fixture"], "Permit plan.dwg"),
      new File(["%PDF-1.4"], "Permit plan.pdf", { type: "application/pdf" }),
    ] } });
    const titles = screen.getAllByPlaceholderText("Drawing title") as HTMLInputElement[];
    expect(titles.map(input => input.value)).toEqual(expectedTitles);
  });

  it("renders the separate section and requests only permission drawing data", async () => {
    render(<PermissionDrawingsPage />);
    expect(screen.getByRole("heading", { name: "Permission drawings" })).toBeTruthy();
    expect(screen.queryByRole("heading", { name: "Working Drawings" })).toBeNull();
    const selector = queryOptions.find(options => options.queryKey[0] === "/api/projects");
    await selector.queryFn();
    expect(apiRequest).toHaveBeenCalledWith("GET", "/api/projects?feature=permission_drawings");
    const drawings = queryOptions.find(options =>
      options.queryKey[0] === "/api/working-drawings" && options.queryKey.includes("permission"));
    expect(drawings).toBeTruthy();
    expect(screen.getByRole("button", { name: /Upload/i })).toBeTruthy();
  });
});
