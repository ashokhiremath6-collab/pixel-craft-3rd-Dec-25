import type { QueryClient } from "@tanstack/react-query";
import type { Moodboard } from "@shared/schema";

export function assetDisplayName(asset: {
  name?: string | null; description?: string | null; fileName?: string | null;
}) {
  if (asset.name?.trim()) return asset.name.trim();
  if (asset.description?.startsWith("__CAD_META__:")) {
    try {
      const metadata = JSON.parse(asset.description.slice(13));
      return typeof metadata.name === "string" && metadata.name.trim()
        ? metadata.name.trim() : asset.fileName || "";
    } catch { return asset.fileName || ""; }
  }
  return asset.description?.trim() || asset.fileName || "";
}

export function updateSavedAssetCache(client: QueryClient, saved: Moodboard) {
  // Both pages and project filters share this resource. Use the actual saved
  // response, not the form values, so the visible title updates before refetch.
  client.setQueriesData<Moodboard[]>({
    predicate: query => ["/api/moodboards/by-type", "/api/moodboards"].includes(String(query.queryKey[0])),
  }, previous => Array.isArray(previous)
    ? previous.map(asset => asset.id === saved.id ? { ...asset, ...saved } : asset)
    : previous);
}
