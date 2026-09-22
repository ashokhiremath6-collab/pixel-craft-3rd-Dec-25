export function drawingActivityDestination(
  projectId: string | null,
  metadata?: Record<string, unknown> | null,
) {
  const concept = metadata?.drawingType === "concept";
  const base = concept ? "/concept-drawings" : "/working-drawings";
  const drawingId = metadata?.drawingId || metadata?.moodboardId;
  const params = new URLSearchParams();
  if (projectId) params.set("projectId", projectId);
  if (projectId && typeof drawingId === "string") params.set("drawingId", drawingId);
  return {
    label: concept ? "Concept Drawing" : "Working Drawing",
    path: params.size ? `${base}?${params}` : base,
  };
}