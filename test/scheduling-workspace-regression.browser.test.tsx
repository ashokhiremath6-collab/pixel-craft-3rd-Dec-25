// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClientProvider } from "@tanstack/react-query";
import { queryClient } from "@/lib/queryClient";

vi.mock("wouter", () => ({
  useSearch: () => "?projectId=p1",
  useLocation: () => ["/schedule", vi.fn()],
}));

import SchedulingWorkspace from "../client/src/components/scheduling/SchedulingWorkspace";

const task = (overrides: Record<string, unknown> = {}) => ({
  id: "t1", projectId: "p1", name: "Sample task", description: "", rowKind: "task", rowIndex: 0,
  category: "Joinery", subcategory: "", phase: "", room: "Kitchen", owner: "Designer", assignedTo: null,
  startDate: "2026-06-01", endDate: "2026-06-30", targetStartDate: null, targetEndDate: null,
  actualStartDate: null, actualCompletionDate: null, revisedExpectedDate: null, lastStatusAt: null,
  status: "not_started", progressPercentage: "0", remarks: "", included: true, revision: 0,
  ...overrides,
});

const workspace = (currentTask = task()) => ({
  tasks: [currentTask], schedules: [], today: "2026-05-20", canEdit: true,
  members: [{ id: "m1", name: "Designer" }], categories: ["Joinery"], rooms: ["Kitchen"],
  review: { due: false, periodStart: "2026-05-01", outstandingIds: [], remainingIds: [], nextDue: "2026-05-28" },
  reminderService: { active: false, message: "" },
});

const json = (value: unknown, status = 200) => ({
  ok: status >= 200 && status < 300,
  status,
  json: async () => value,
  text: async () => JSON.stringify(value),
});
let fetchMock: ReturnType<typeof vi.fn>;
let patchRequests: { body: any; resolve: (response: any) => void }[];

function renderWorkspace() {
  return render(<QueryClientProvider client={queryClient}><SchedulingWorkspace /></QueryClientProvider>);
}

beforeEach(() => {
  queryClient.clear();
  patchRequests = [];
  fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    if (url.endsWith("/api/scheduling/projects")) return json([{ id: "p1", projectName: "Studio" }]);
    if (url === "/api/scheduling/p1") return json(workspace());
    if (url === "/api/schedules/project/p1") return json([{ id: "checklist-schedule", sourceKind: "checklist", filePath: null, fileName: "Studio checklist.xlsx" }]);
    if (url === "/api/scheduling/p1/import") return json({ token: "preview-token", rows: 249, updates: 12, additions: 0 });
    if (url === "/api/scheduling/p1/tasks" && init?.method === "PATCH") {
      const body = JSON.parse(String(init.body));
      return await new Promise<any>(resolve => patchRequests.push({ body, resolve }));
    }
    return json({}, 404);
  });
  vi.stubGlobal("fetch", fetchMock);
});

afterEach(() => {
  cleanup();
  queryClient.clear();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("scheduling workspace browser regressions", () => {
  it("resets the layout and filters without discarding an unsaved edit", async () => {
    renderWorkspace();
    fireEvent.change(await screen.findByLabelText("Sample task Remarks"), { target: { value: "Keep my edit" } });
    fireEvent.click(screen.getByRole("button", { name: "Detailed", exact: true }));
    fireEvent.change(screen.getByLabelText("Search schedule"), { target: { value: "unmatched search" } });
    fireEvent.change(screen.getByLabelText("Filter by status"), { target: { value: "completed" } });
    fireEvent.click(screen.getByRole("button", { name: "Quick Update", exact: true }));
    fireEvent.click(screen.getByRole("button", { name: "Reset view" }));
    expect(document.querySelectorAll(".sched-grid thead th")).toHaveLength(7);
    expect((screen.getByLabelText("Search schedule") as HTMLInputElement).value).toBe("");
    expect((screen.getByLabelText("Filter by status") as HTMLSelectElement).value).toBe("");
    expect((screen.getByLabelText("Sample task Remarks") as HTMLInputElement).value).toBe("Keep my edit");
  });
  it("exports the selected Simple or Detailed layout", async () => {
    const original = fetchMock.getMockImplementation()!;
    const click = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {});
    vi.stubGlobal("URL", class extends URL { static createObjectURL() { return "blob:export"; } static revokeObjectURL() {} });
    fetchMock.mockImplementation(async (input: RequestInfo | URL, init?: RequestInit) =>
      String(input).includes("/export?") ? { ...json({}), blob: async () => new Blob(["workbook"]) } : original(input, init));
    renderWorkspace();
    await screen.findByText("Sample task");
    fireEvent.click(screen.getByRole("button", { name: "Export" }));
    fireEvent.click(screen.getAllByRole("button", { name: "XLSX", exact: true })[0]);
    expect(screen.queryByRole("menu")).toBeNull();
    await waitFor(() => expect(click).toHaveBeenCalledTimes(1));
    expect(fetchMock.mock.calls.some(([url]) => String(url).includes("report=complete&view=simple"))).toBe(true);
    fireEvent.click(screen.getByRole("button", { name: "Detailed", exact: true }));
    fireEvent.click(screen.getByRole("button", { name: "Export" }));
    fireEvent.click(screen.getAllByRole("button", { name: "XLSX", exact: true })[0]);
    expect(screen.queryByRole("menu")).toBeNull();
    await waitFor(() => expect(click).toHaveBeenCalledTimes(2));
    expect(fetchMock.mock.calls.some(([url]) => String(url).includes("report=complete&view=detailed"))).toBe(true);
  });
  it("closes the Export and More dropdowns on outside click, Escape, or selecting an option", async () => {
    renderWorkspace();
    await screen.findByText("Sample task");

    fireEvent.click(screen.getByRole("button", { name: "Export" }));
    expect(screen.getByRole("menu")).toBeTruthy();

    fireEvent.mouseDown(document.body);
    expect(screen.queryByRole("menu")).toBeNull();

    fireEvent.click(screen.getByRole("button", { name: "Export" }));
    expect(screen.getByRole("menu")).toBeTruthy();
    fireEvent.keyDown(document, { key: "Escape" });
    expect(screen.queryByRole("menu")).toBeNull();

    fireEvent.click(screen.getByRole("button", { name: "More" }));
    expect(screen.getByRole("menu")).toBeTruthy();
    fireEvent.mouseDown(document.body);
    expect(screen.queryByRole("menu")).toBeNull();
  });
  it("shows Lock dates in the top bar and switches to Dates locked once signed off", async () => {
    const original = fetchMock.getMockImplementation()!;
    let locked = false;
    vi.spyOn(window, "confirm").mockReturnValue(true);
    fetchMock.mockImplementation(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url === "/api/scheduling/p1/baseline" && init?.method === "POST") {
        locked = true;
        return json({ locked: true });
      }
      if (url === "/api/scheduling/p1") {
        return json({
          ...workspace(),
          schedules: [{ id: "s1", status: "active", baselineLockedAt: locked ? "2026-12-08T10:00:00.000Z" : null }],
        });
      }
      return original(input, init);
    });
    renderWorkspace();
    fireEvent.click(await screen.findByRole("button", { name: "Lock dates" }));
    expect(await screen.findByText("Dates locked")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Lock dates" })).toBeNull();
  });
  it("offers a downloadable blank copy and a working file picker before a checklist is loaded", async () => {
    const anchorClick = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {});
    vi.stubGlobal("URL", class extends URL {
      static createObjectURL() { return "blob:blank-schedule"; }
      static revokeObjectURL() {}
    });
    fetchMock.mockImplementation(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.endsWith("/api/scheduling/projects")) return json([{ id: "p1", projectName: "Studio" }]);
      if (url === "/api/scheduling/p1") return json({ ...workspace(), tasks: [] });
      if (url === "/api/scheduling/p1/template") return { ...json({}), blob: async () => new Blob(["test workbook"]) };
      return json([]);
    });
    renderWorkspace();
    fireEvent.click(await screen.findByRole("button", { name: "Download blank template" }));
    await screen.findByText(/Blank template downloaded/);
    expect(anchorClick).toHaveBeenCalledOnce();
    const fileInput = document.querySelector<HTMLInputElement>('input[type="file"]')!;
    const picker = vi.spyOn(fileInput, "click");
    fireEvent.click(screen.getByRole("button", { name: "Import filled template" }));
    expect(picker).toHaveBeenCalledOnce();
  });
  it("retains an unsaved draft when switching between Simple and Detailed views", async () => {
    renderWorkspace();
    const remarks = await screen.findByLabelText("Sample task Remarks");
    fireEvent.change(remarks, { target: { value: "Keep this draft" } });
    fireEvent.click(screen.getByRole("button", { name: "Detailed" }));
    expect((screen.getByLabelText("Sample task Remarks") as HTMLInputElement).value).toBe("Keep this draft");
    expect(patchRequests).toHaveLength(0);
  });
  it("edits the project task description directly in Simple View", async () => {
    renderWorkspace();
    const description = await screen.findByLabelText("Sample task Task description");
    fireEvent.change(description, { target: { value: "Project-specific task description" } });
    expect((description as HTMLInputElement).value).toBe("Project-specific task description");
    expect(document.querySelectorAll(".sched-grid thead th")).toHaveLength(7);
  });
  it("never displays task dates, status or percentages on heading and LINK rows", async () => {
    fetchMock.mockImplementation(async (input: RequestInfo | URL) => {
      if (String(input) === "/api/scheduling/p1") return json({ ...workspace(), tasks: [
        task({ id: "heading", name: "PHASE • Planning", rowKind: "heading" }),
        task({ id: "reference", name: "LINK • optional dependency", rowKind: "reference" }),
        task(),
      ] });
      if (String(input).endsWith("/api/scheduling/projects")) return json([{ id: "p1", projectName: "Studio" }]);
      return json([]);
    });
    renderWorkspace();
    await screen.findByText("PHASE • Planning");
    for (const id of ["heading", "reference"]) {
      expect(document.querySelectorAll(`#schedule-row-${id} input, #schedule-row-${id} select`)).toHaveLength(0);
    }
  });
  it("updates a review forecast without overwriting the original completion date", async () => {
    renderWorkspace();
    await screen.findByText("Sample task");
    fireEvent.click(screen.getByRole("button", { name: "Quick Update" }));
    fireEvent.change(screen.getByLabelText("Sample task expected completion"), { target: { value: "2026-07-02" } });
    await waitFor(() => expect(patchRequests).toHaveLength(1), { timeout: 4000 });
    expect(patchRequests[0].body.changes[0].changes).toEqual({ revisedExpectedDate: "2026-07-02" });
    await act(async () => patchRequests[0].resolve(json(workspace(task({ revision: 1, revisedExpectedDate: "2026-07-02" })))));
  });

  it("renders the numeric import preview row count without treating it as a row array", async () => {
    renderWorkspace();
    await screen.findByText("Sample task");
    fireEvent.click(screen.getByText("More"));
    expect(screen.queryByRole("button", { name: "Original scheduling tools" })).toBeNull();
    expect(screen.queryByRole("link", { name: /Download original/ })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Import file" }));
    const fileInput = document.querySelector<HTMLInputElement>('input[type="file"]')!;
    fireEvent.change(fileInput, { target: { files: [new File(["a,b"], "studio.csv", { type: "text/csv" })] } });
    expect(await screen.findByText("Rows reviewed")).toBeTruthy();
    expect(screen.getByText("249")).toBeTruthy();
    expect(screen.getByText("Matched updates")).toBeTruthy();
  });

  it("rejects a paste that crosses a readonly Duration column instead of compressing fields", async () => {
    renderWorkspace();
    await screen.findByText("Sample task");
    fireEvent.click(screen.getByRole("button", { name: "Detailed" }));
    const endDate = await screen.findByLabelText("Sample task Planned completion");
    fireEvent.paste(endDate, { clipboardData: { getData: () => "2026-06-10\tIn Progress" } });
    expect(await screen.findByText(/this column is read-only/i)).toBeTruthy();
    expect(patchRequests).toHaveLength(0);
  });

  it("flags a missing reminder recipient when owner is free text but assignedTo is empty", async () => {
    renderWorkspace();
    await screen.findByText("Sample task");
    fireEvent.click(screen.getByRole("button", { name: "Alerts" }));
    expect(await screen.findByText("Responsible person needed")).toBeTruthy();
    expect(screen.getByText(/No broadcast notification was sent/)).toBeTruthy();
  });

  it("serializes autosaves and uses the latest returned revision for edits made in flight", async () => {
    renderWorkspace();
    await screen.findByText("Sample task");
    fireEvent.click(screen.getByRole("button", { name: "Detailed" }));
    fireEvent.change(screen.getByLabelText("Sample task Category"), { target: { value: "Cabinetry" } });
    await waitFor(() => expect(patchRequests).toHaveLength(1), { timeout: 4000 });
    expect(patchRequests[0].body.changes[0].revision).toBe(0);
    fireEvent.change(screen.getByLabelText("Sample task Remarks"), { target: { value: "Updated while saving" } });

    await act(async () => patchRequests[0].resolve(json(workspace(task({ revision: 1, category: "Cabinetry" })))));
    await waitFor(() => expect(patchRequests).toHaveLength(2), { timeout: 4000 });
    expect(patchRequests[1].body.changes[0].revision).toBe(1);
    expect(patchRequests[1].body.changes[0].changes).toMatchObject({ remarks: "Updated while saving" });
    await act(async () => patchRequests[1].resolve(json(workspace(task({ revision: 2, category: "Cabinetry", remarks: "Updated while saving" })))));
  });

  it("groups timeline tasks into collapsible phase and category summary rows with expand/collapse all", async () => {
    const multiPhaseWorkspace = {
      ...workspace(),
      tasks: [
        task({ id: "t1", rowIndex: 1, name: "Brief & Concept", phase: "Design & Approvals", category: "Design", startDate: "2026-06-01", endDate: "2026-06-10", progressPercentage: "100" }),
        task({ id: "t2", rowIndex: 2, name: "Demolition Work", phase: "Site Execution", category: "Civil", startDate: "2026-06-12", endDate: "2026-06-22", progressPercentage: "40" }),
      ],
      categories: ["Design", "Civil"],
    };
    fetchMock.mockImplementation(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.endsWith("/api/scheduling/projects")) return json([{ id: "p1", projectName: "Studio" }]);
      if (url === "/api/scheduling/p1") return json(multiPhaseWorkspace);
      if (url === "/api/schedules/project/p1") return json([]);
      return json({}, 404);
    });
    renderWorkspace();
    await screen.findByText("Brief & Concept");
    fireEvent.click(screen.getByRole("button", { name: "Timeline" }));

    // Defaults to Group by phase, collapsed when multiple phases exist
    const designGroup = await screen.findByRole("button", { name: /Design & Approvals/i });
    const siteGroup = screen.getByRole("button", { name: /Site Execution/i });
    expect(designGroup.getAttribute("aria-expanded")).toBe("false");
    expect(siteGroup.getAttribute("aria-expanded")).toBe("false");
    expect(screen.queryByText("Brief & Concept")).toBeNull();
    expect(screen.queryByText("Demolition Work")).toBeNull();

    // Expanding a single phase reveals only its tasks
    fireEvent.click(designGroup);
    expect(designGroup.getAttribute("aria-expanded")).toBe("true");
    expect(screen.getByText("Brief & Concept")).toBeTruthy();
    expect(screen.queryByText("Demolition Work")).toBeNull();

    // Expand all reveals remaining groups, then Collapse all folds them back
    fireEvent.click(screen.getByRole("button", { name: "Expand all" }));
    expect(screen.getByText("Demolition Work")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Collapse all" }));
    expect(screen.queryByText("Brief & Concept")).toBeNull();
    expect(screen.queryByText("Demolition Work")).toBeNull();

    // Group by category shows category summary rows
    fireEvent.change(screen.getByLabelText("Group timeline"), { target: { value: "category" } });
    expect(await screen.findByRole("button", { name: /Design/i })).toBeTruthy();
    expect(screen.getByRole("button", { name: /Civil/i })).toBeTruthy();

    // Flat list shows all tasks directly
    fireEvent.change(screen.getByLabelText("Group timeline"), { target: { value: "source" } });
    expect(await screen.findByText("Brief & Concept")).toBeTruthy();
    expect(screen.getByText("Demolition Work")).toBeTruthy();
  });
});
