import { describe, expect, it } from "vitest";
import {
  isEligibleMemberPreviewRole,
  shouldBlockMemberPreviewMutation,
} from "../server/localAuth";

describe("team member preview access", () => {
  it("only allows accepted project staff roles to be selected", () => {
    expect(isEligibleMemberPreviewRole("designer")).toBe(true);
    expect(isEligibleMemberPreviewRole("project_manager")).toBe(true);
    expect(isEligibleMemberPreviewRole("PROJECT_MANAGER")).toBe(true);
    expect(isEligibleMemberPreviewRole("admin")).toBe(false);
    expect(isEligibleMemberPreviewRole("client")).toBe(false);
    expect(isEligibleMemberPreviewRole("vendor")).toBe(false);
    expect(isEligibleMemberPreviewRole(undefined)).toBe(false);
  });

  it("allows reads and the exit action but blocks every other mutation", () => {
    const previewUserId = "member-1";

    expect(shouldBlockMemberPreviewMutation(previewUserId, "GET", "/api/projects")).toBe(false);
    expect(shouldBlockMemberPreviewMutation(previewUserId, "HEAD", "/api/projects")).toBe(false);
    expect(shouldBlockMemberPreviewMutation(previewUserId, "OPTIONS", "/api/projects")).toBe(false);
    expect(shouldBlockMemberPreviewMutation(previewUserId, "POST", "/api/member-preview/exit")).toBe(false);

    expect(shouldBlockMemberPreviewMutation(previewUserId, "POST", "/api/projects")).toBe(true);
    expect(shouldBlockMemberPreviewMutation(previewUserId, "PUT", "/api/projects/1")).toBe(true);
    expect(shouldBlockMemberPreviewMutation(previewUserId, "PATCH", "/api/projects/1")).toBe(true);
    expect(shouldBlockMemberPreviewMutation(previewUserId, "DELETE", "/api/projects/1")).toBe(true);
  });

  it("does not restrict normal sessions", () => {
    expect(shouldBlockMemberPreviewMutation(undefined, "POST", "/api/projects")).toBe(false);
  });
});