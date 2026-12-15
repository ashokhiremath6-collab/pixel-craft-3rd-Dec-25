/**
 * @vitest-environment jsdom
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import { useState } from "react";
import { Router as WouterRouter } from "wouter";

// Track how many times the AccountsPage component mounts across Router re-renders
let accountsMountCount = 0;

vi.mock("@/hooks/useAuth", () => ({
  useAuth: () => ({
    user: { id: "u1", role: "designer", orgId: "org1", email: "d@example.com" },
    isAuthenticated: true,
    isLoading: false,
    login: vi.fn(),
    logout: vi.fn(),
  }),
}));

vi.mock("@/components/FeatureAccessGate", () => ({
  FeatureAccessGate: ({ children }: { children: React.ReactNode }) => <>{children}</>,
}));

vi.mock("@/pages/AccountsPage", () => ({
  default: function MockAccountsPage() {
    const [project, setProject] = useState(() => {
      accountsMountCount += 1;
      return "Maker Tower";
    });
    return (
      <div>
        <span data-testid="active-project">{project}</span>
        <button onClick={() => setProject("Little Gibbs")}>Switch to Little Gibbs</button>
      </div>
    );
  },
}));

import { Router } from "@/App";

describe("App Router state persistence across parent re-renders", () => {
  beforeEach(() => {
    accountsMountCount = 0;
    window.history.pushState({}, "", "/accounts");
  });

  it("keeps the active page mounted and preserves the selected project when Router re-renders", async () => {
    const { rerender } = render(
      <WouterRouter>
        <Router previewRole={undefined} readOnlyPreview={false} />
      </WouterRouter>,
    );

    const projectLabel = await screen.findByTestId("active-project");
    expect(projectLabel.textContent).toBe("Maker Tower");

    // Designer switches to Little Gibbs
    fireEvent.click(screen.getByText("Switch to Little Gibbs"));
    expect(screen.getByTestId("active-project").textContent).toBe("Little Gibbs");

    // Simulate parent AuthenticatedApp re-rendering after a background query refresh on save
    rerender(
      <WouterRouter>
        <Router previewRole={undefined} readOnlyPreview={false} />
      </WouterRouter>,
    );
    rerender(
      <WouterRouter>
        <Router previewRole={undefined} readOnlyPreview={false} />
      </WouterRouter>,
    );

    // Must still be Little Gibbs and mounted only once (never unmounted/remounted)
    expect(screen.getByTestId("active-project").textContent).toBe("Little Gibbs");
    expect(accountsMountCount).toBe(1);
  });
});
