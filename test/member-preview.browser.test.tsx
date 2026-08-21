// @vitest-environment jsdom

import React from "react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";
import { cleanup, render, screen } from "@testing-library/react";

vi.mock("@/hooks/useAuth", () => ({
  useAuth: () => ({
    user: {
      id: "member-1",
      email: "member@example.com",
      firstName: "Project",
      lastName: "Manager",
      profileImageUrl: null,
      role: "project_manager",
      orgId: "org-1",
      onboardingCompletedAt: null,
      isSuperAdmin: false,
      _memberPreview: true,
    },
    isLoading: false,
    isAuthenticated: true,
    login: vi.fn(),
    logout: vi.fn(),
  }),
}));

vi.mock("@/hooks/use-toast", () => ({
  useToast: () => ({ toast: vi.fn() }),
}));

vi.mock("@/hooks/use-mobile", () => ({
  useIsMobile: () => false,
}));

vi.mock("@/components/AppSidebar", async () => {
  const ReactModule = await import("react");
  return {
    AppSidebar: ({ readOnlyPreview }: { readOnlyPreview?: boolean }) =>
      ReactModule.createElement("nav", {
        "data-testid": "preview-sidebar",
        "data-read-only": String(!!readOnlyPreview),
      }),
  };
});

vi.mock("@/components/Logo", async () => {
  const ReactModule = await import("react");
  return {
    Logo: () => ReactModule.createElement("div", { "aria-label": "App logo" }),
  };
});

vi.mock("@/components/ThemeToggle", async () => {
  const ReactModule = await import("react");
  return {
    default: () =>
      ReactModule.createElement("button", { type: "button" }, "Theme"),
  };
});

vi.mock("@/components/FeatureAccessGate", async () => {
  const ReactModule = await import("react");
  return {
    FeatureAccessGate: ({ children }: { children: React.ReactNode }) =>
      ReactModule.createElement(ReactModule.Fragment, null, children),
  };
});

vi.mock("@/pages/DashboardPage", async () => {
  const ReactModule = await import("react");
  return {
    default: () =>
      ReactModule.createElement("div", { "data-testid": "dashboard-page" }),
  };
});

vi.mock("@/pages/SettingsPage", async () => {
  const ReactModule = await import("react");
  return {
    default: () =>
      ReactModule.createElement("div", { "data-testid": "settings-page" }),
  };
});

vi.mock("@/pages/ClientAccessPage", async () => {
  const ReactModule = await import("react");
  return {
    default: () =>
      ReactModule.createElement("div", { "data-testid": "client-access-page" }),
  };
});

vi.mock("@/pages/SuperAdminPage", async () => {
  const ReactModule = await import("react");
  return {
    default: () =>
      ReactModule.createElement("div", { "data-testid": "superadmin-page" }),
  };
});

import { AuthenticatedApp, Router } from "../client/src/App";

function renderAt(path: string, element: React.ReactElement) {
  window.history.replaceState({}, "", path);
  return render(element);
}

beforeEach(() => {
  window.history.replaceState({}, "", "/");
});

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe("team member preview browser access", () => {
  it.each([
    {
      path: "/settings",
      hiddenTestId: "settings-page",
      message: "Workspace Settings are not available during a team member preview.",
    },
    {
      path: "/client-access",
      hiddenTestId: "client-access-page",
      message: "Administration pages are not available during a team member preview.",
    },
    {
      path: "/superadmin",
      hiddenTestId: "superadmin-page",
      message: "Administration pages are not available during a team member preview.",
    },
  ])("keeps $path unavailable", ({ path, hiddenTestId, message }) => {
    renderAt(path, <Router readOnlyPreview />);

    expect(
      screen.getByRole("heading", { name: "Access Denied" }),
    ).toBeTruthy();
    expect(screen.getByText(message)).toBeTruthy();
    expect(screen.queryByTestId(hiddenTestId)).toBeNull();
  });

  it("keeps the exit control visible throughout the preview", () => {
    const queryClient = new QueryClient({
      defaultOptions: {
        queries: { retry: false },
      },
    });

    renderAt(
      "/",
      <QueryClientProvider client={queryClient}>
        <AuthenticatedApp
          onPreviewClientPortal={vi.fn()}
          onExitMemberPreview={vi.fn()}
        />
      </QueryClientProvider>,
    );

    expect(screen.getByTestId("button-exit-member-preview")).toBeTruthy();
    expect(screen.getByText("Project Manager", { selector: "strong" })).toBeTruthy();
    expect(screen.getByText(/read-only/i)).toBeTruthy();
    expect(screen.getByTestId("preview-sidebar").getAttribute("data-read-only")).toBe(
      "true",
    );
  });
});