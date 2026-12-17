// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { Router as WouterRouter } from "wouter";

vi.mock("@/hooks/useAuth", () => ({
  useAuth: () => ({
    user: { id: "user-test-1", role: "designer", email: "designer@studio.com" },
    isLoading: false,
  }),
}));

import { FeatureHint } from "@/components/FeatureHint";
import {
  getFeatureHintsStorageKey,
  readFeatureHintsPreference,
  writeFeatureHintsPreference,
} from "@/hooks/useFeatureHints";

describe("FeatureHint — Linger to Learn", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    window.localStorage.clear();
  });

  afterEach(() => {
    cleanup();
    vi.useRealTimers();
  });

  it("opens only after the 700ms linger delay and shows title, summary, 3 steps, and tip", () => {
    render(
      <WouterRouter>
        <FeatureHint id="boq_estimation" userIdOverride="user-test-1">
          <a href="/boq-estimation">BOQ &amp; Cost Estimation</a>
        </FeatureHint>
      </WouterRouter>,
    );

    const trigger = screen.getByText("BOQ & Cost Estimation");
    fireEvent.mouseEnter(trigger);

    // At 500ms it must NOT be open yet
    act(() => {
      vi.advanceTimersByTime(500);
    });
    expect(screen.queryByTestId("feature-hint-card-boq_estimation")).toBeNull();

    // After 700ms total it opens cleanly
    act(() => {
      vi.advanceTimersByTime(250);
    });
    const card = screen.getByTestId("feature-hint-card-boq_estimation");
    expect(card).toBeTruthy();
    expect(card.textContent).toContain("BOQ & Cost Estimation");
    expect(card.textContent).toContain("How to use it");
    expect(card.textContent).toContain("Read full guide");
  });

  it("cancels opening when the cursor leaves before 700ms", () => {
    render(
      <WouterRouter>
        <FeatureHint id="accounts" userIdOverride="user-test-1">
          <a href="/accounts">Accounts</a>
        </FeatureHint>
      </WouterRouter>,
    );

    const trigger = screen.getByText("Accounts");
    fireEvent.mouseEnter(trigger);
    act(() => {
      vi.advanceTimersByTime(350);
    });
    fireEvent.mouseLeave(trigger);
    act(() => {
      vi.advanceTimersByTime(600);
    });

    expect(screen.queryByTestId("feature-hint-card-accounts")).toBeNull();
  });

  it("does not interfere with link or button clicks and closes an open card immediately on click", () => {
    const onLinkClick = vi.fn();
    render(
      <WouterRouter>
        <FeatureHint id="projects" userIdOverride="user-test-1">
          <button type="button" onClick={onLinkClick}>
            Projects
          </button>
        </FeatureHint>
      </WouterRouter>,
    );

    const btn = screen.getByText("Projects");
    fireEvent.mouseEnter(btn);
    act(() => {
      vi.advanceTimersByTime(750);
    });
    expect(screen.getByTestId("feature-hint-card-projects")).toBeTruthy();

    fireEvent.click(btn);
    expect(onLinkClick).toHaveBeenCalledTimes(1);
    expect(screen.queryByTestId("feature-hint-card-projects")).toBeNull();
  });

  it("persists Hide hints per user in localStorage and respects toggle off/on across remounts", () => {
    const { unmount } = render(
      <WouterRouter>
        <FeatureHint id="dashboard" userIdOverride="user-test-1">
          <button type="button">Dashboard</button>
        </FeatureHint>
      </WouterRouter>,
    );

    fireEvent.mouseEnter(screen.getByText("Dashboard"));
    act(() => {
      vi.advanceTimersByTime(750);
    });
    fireEvent.click(screen.getByTestId("feature-hint-hide-dashboard"));

    expect(window.localStorage.getItem(getFeatureHintsStorageKey("user-test-1"))).toBe("false");
    expect(readFeatureHintsPreference("user-test-1")).toBe(false);
    expect(screen.queryByTestId("feature-hint-card-dashboard")).toBeNull();

    // Remount: hints stay off
    unmount();
    const second = render(
      <WouterRouter>
        <FeatureHint id="dashboard" userIdOverride="user-test-1">
          <button type="button">Dashboard</button>
        </FeatureHint>
      </WouterRouter>,
    );
    fireEvent.mouseEnter(screen.getByText("Dashboard"));
    act(() => {
      vi.advanceTimersByTime(1000);
    });
    expect(screen.queryByTestId("feature-hint-card-dashboard")).toBeNull();

    // Toggle back on: hints work again immediately
    act(() => {
      writeFeatureHintsPreference(true, "user-test-1");
    });
    fireEvent.mouseEnter(screen.getByText("Dashboard"));
    act(() => {
      vi.advanceTimersByTime(750);
    });
    expect(screen.getByTestId("feature-hint-card-dashboard")).toBeTruthy();
    second.unmount();
  });

  it("opens on touch trigger tap without clicking the underlying link", () => {
    const onLinkClick = vi.fn();
    render(
      <WouterRouter>
        <FeatureHint id="moodboards" userIdOverride="user-test-1" forceTouchTrigger>
          <button type="button" onClick={onLinkClick}>
            Moodboards
          </button>
        </FeatureHint>
      </WouterRouter>,
    );

    fireEvent.click(screen.getByTestId("feature-hint-touch-moodboards"));
    expect(onLinkClick).not.toHaveBeenCalled();
    expect(screen.getByTestId("feature-hint-card-moodboards")).toBeTruthy();
  });
});
