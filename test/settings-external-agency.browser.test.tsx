// @vitest-environment jsdom
import React from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";

vi.mock("@/hooks/useAuth", () => ({
  useAuth: () => ({ user: { id: "admin", role: "admin", orgId: "studio" }, isLoading: false }),
}));
vi.mock("wouter", () => ({ useLocation: () => ["/settings", vi.fn()] }));
vi.mock("@/lib/queryClient", () => ({
  apiRequest: vi.fn(),
  queryClient: { invalidateQueries: vi.fn() },
}));
vi.mock("@/hooks/use-toast", () => ({ useToast: () => ({ toast: vi.fn() }) }));
vi.mock("@tanstack/react-query", () => ({
  useMutation: (options: any) => ({
    mutate: vi.fn((value: any) => options.mutationFn(value)), isPending: false,
  }),
  useQuery: ({ queryKey }: any) => {
    const data: Record<string, any> = {
      "/api/users": [{ id: "agency", email: "agency@example.com", role: "external_agency" }],
      "/api/projects/all": [{ id: "project", projectName: "Shared project" }],
      "/api/user-project-assignments": [{
        userId: "agency", projectId: "project", features: ["working_drawings"], featuresExplicit: true,
      }],
      "/api/invitations": [],
      "/api/vendors": [],
      "/api/client-project-access": [],
      "/api/organisations": { id: "studio", name: "Test studio" },
      "/api/user/notification-preferences": {},
    };
    return { data: data[queryKey[0]], isLoading: false, isError: false };
  },
}));

import SettingsPage from "../client/src/pages/SettingsPage";
import { apiRequest } from "../client/src/lib/queryClient";

afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

describe("External agency project assignments", () => {
  it("lists the agency and opens the existing project feature editor", async () => {
    const fetch = vi.fn().mockResolvedValue({
      ok: true, json: async () => [{ userId: "agency", features: ["working_drawings"] }],
    });
    vi.stubGlobal("fetch", fetch);
    render(<SettingsPage />);
    const assignment = screen.getByTestId("project-assignment-agency-project");
    expect(within(assignment).getByText("Shared project")).toBeTruthy();
    fireEvent.click(within(assignment).getByRole("button", {
      name: "Edit features for agency@example.com on Shared project",
    }));
    await waitFor(() => expect(screen.getByRole("dialog")).toBeTruthy());
    const dialog = screen.getByRole("dialog");
    expect(within(dialog).getByRole("heading", { name: "Edit Feature Access" })).toBeTruthy();
    expect(fetch).toHaveBeenCalledWith("/api/projects/project/members");
    expect(within(dialog).getByLabelText("Working Drawings").getAttribute("aria-checked")).toBe("true");
    expect(within(dialog).queryByLabelText("Accounts")).toBeNull();
    fireEvent.click(within(dialog).getByLabelText("Permission drawings"));
    fireEvent.click(within(dialog).getByRole("button", { name: "Save access" }));
    await waitFor(() => expect(apiRequest).toHaveBeenCalledWith(
      "PATCH", "/api/projects/project/members/agency/features",
      { features: ["working_drawings", "permission_drawings"] },
    ));
  });
});
