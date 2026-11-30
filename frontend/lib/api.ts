const API_BASE = process.env.NEXT_PUBLIC_API_BASE ?? "http://localhost:8000/api/v1";
const splitImagesCache = new Map<string, SplitImagesResponse>();
const splitStatsCache = new Map<string, SplitStatsResponse>();

export function getApiBase(): string {
  return API_BASE;
}

function clearDatasetCaches() {
  splitImagesCache.clear();
  splitStatsCache.clear();
}

export function extractApiErrorMessage(rawBody: string, status: number): string {
  const fallback = rawBody.trim() || `Request failed: ${status}`;
  try {
    const parsed = JSON.parse(rawBody) as { detail?: unknown; message?: unknown };
    if (typeof parsed.message === "string" && parsed.message.trim()) {
      return parsed.message.trim();
    }
    if (typeof parsed.detail === "string" && parsed.detail.trim()) {
      return parsed.detail.trim();
    }
    if (parsed.detail && typeof parsed.detail === "object" && "message" in parsed.detail) {
      const detailMessage = (parsed.detail as { message?: unknown }).message;
      if (typeof detailMessage === "string" && detailMessage.trim()) {
        return detailMessage.trim();
      }
    }
    if (Array.isArray(parsed.detail) && parsed.detail.length > 0) {
      const first = parsed.detail[0] as { msg?: unknown };
      if (first && typeof first.msg === "string" && first.msg.trim()) {
        return first.msg.trim();
      }
    }
  } catch {
    // non-JSON error body, keep fallback
  }
  return fallback;
}

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const hasBody = init?.body !== undefined && init?.body !== null;
  const headers = new Headers(init?.headers ?? {});
  if (hasBody && !headers.has("Content-Type") && !(init?.body instanceof FormData)) {
    headers.set("Content-Type", "application/json");
  }
  let response: Response;
  try {
    response = await fetch(`${API_BASE}${path}`, { ...init, headers });
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    throw new Error(`Cannot reach API at ${API_BASE}. ${message}`);
  }
  if (!response.ok) {
    const text = await response.text();
    const message = extractApiErrorMessage(text, response.status);
    throw new Error(`${message} (HTTP ${response.status})`);
  }
  return response.json() as Promise<T>;
}

// ---- Dataset API (YOLO labeler) ----

export type DatasetClassesResponse = { classes: string[] };

export type DatasetRootResponse = { path: string | null };

export async function getDatasetClasses(): Promise<DatasetClassesResponse> {
  return request<DatasetClassesResponse>("/datasets/current/classes");
}

export async function getDatasetRoot(): Promise<DatasetRootResponse> {
  return request<DatasetRootResponse>("/datasets/current/root");
}

export async function setDatasetRoot(path: string): Promise<DatasetRootResponse> {
  const res = await request<DatasetRootResponse>("/datasets/current/root", {
    method: "PUT",
    body: JSON.stringify({ path })
  });
  clearDatasetCaches();
  return res;
}

export async function pickDatasetRoot(): Promise<DatasetRootResponse> {
  const res = await request<DatasetRootResponse>("/datasets/current/root/pick", {
    method: "POST"
  });
  clearDatasetCaches();
  return res;
}

export async function setDatasetClasses(classes: string[]): Promise<DatasetClassesResponse> {
  const res = await request<DatasetClassesResponse>("/datasets/current/classes", {
    method: "PUT",
    body: JSON.stringify({ classes })
  });
  splitStatsCache.clear();
  return res;
}

export type SplitImagesResponse = { filenames: string[] };

export async function getSplitImages(split: string, opts?: { force?: boolean }): Promise<SplitImagesResponse> {
  if (!opts?.force && splitImagesCache.has(split)) {
    return splitImagesCache.get(split)!;
  }
  const res = await request<SplitImagesResponse>(`/datasets/current/splits/${encodeURIComponent(split)}/images`);
  splitImagesCache.set(split, res);
  return res;
}

export type SplitStatsResponse = {
  split: string;
  class_counts: Record<string, number>;
  total_boxes: number;
  labeled_images: number;
};

export async function getSplitStats(split: string, opts?: { force?: boolean }): Promise<SplitStatsResponse> {
  if (!opts?.force && splitStatsCache.has(split)) {
    return splitStatsCache.get(split)!;
  }
  const res = await request<SplitStatsResponse>(`/datasets/current/splits/${encodeURIComponent(split)}/stats`);
  splitStatsCache.set(split, res);
  return res;
}

export function getImageUrl(split: string, filename: string): string {
  return `${API_BASE}/datasets/current/splits/${encodeURIComponent(split)}/images/${encodeURIComponent(filename)}`;
}

export async function getLabelFile(split: string, stem: string): Promise<string> {
  const url = `${API_BASE}/datasets/current/splits/${encodeURIComponent(split)}/labels/${encodeURIComponent(stem)}.txt`;
  const headers = new Headers();
  let response: Response;
  try {
    response = await fetch(url, { headers });
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    throw new Error(`Cannot reach API at ${API_BASE}. ${message}`);
  }
  if (response.status === 404) return "";
  if (!response.ok) {
    const text = await response.text();
    const message = extractApiErrorMessage(text, response.status);
    throw new Error(`${message} (HTTP ${response.status})`);
  }
  return response.text();
}

export async function putLabelFile(split: string, stem: string, body: string): Promise<void> {
  const url = `${API_BASE}/datasets/current/splits/${encodeURIComponent(split)}/labels/${encodeURIComponent(stem)}.txt`;
  const headers = new Headers({ "Content-Type": "text/plain" });
  const response = await fetch(url, { method: "PUT", headers, body });
  if (!response.ok) {
    const text = await response.text();
    const message = extractApiErrorMessage(text, response.status);
    throw new Error(`${message} (HTTP ${response.status})`);
  }
  splitStatsCache.delete(split);
}

export async function deleteDatasetClass(index: number): Promise<{ classes: string[]; removed_boxes: number; changed_files: number }> {
  const res = await request<{ classes: string[]; removed_boxes: number; changed_files: number }>(
    `/datasets/current/classes/${index}`,
    { method: "DELETE" }
  );
  splitStatsCache.clear();
  return res;
}

export async function getLabelledStems(split: string): Promise<string[]> {
  const res = await request<{ stems: string[] }>(`/datasets/current/splits/${encodeURIComponent(split)}/labelled`);
  return res.stems;
}

// ---- Training API ----

export type SplitSummary = { images: number; labelled: number; boxes: number; per_class: number[] };

export type TrainingSummary = {
  classes: string[];
  splits: Record<"train" | "val" | "test", SplitSummary>;
  checks: { ok: boolean; label: string; detail: string }[];
  ready: boolean;
  busy: "train" | "autolabel" | null;
};

export type DeviceInfo = { available: boolean; name: string | null; installed: boolean };

export type EpochRow = {
  epoch: number;
  precision: number | null;
  recall: number | null;
  map50: number | null;
  map50_95: number | null;
  train_box_loss: number | null;
  train_cls_loss: number | null;
  val_box_loss: number | null;
  val_cls_loss: number | null;
  time: number | null;
};

export type RunState = "idle" | "running" | "done" | "failed" | "stopped" | "interrupted" | "unknown";

export type RunStatus = {
  state: RunState;
  run?: string;
  model_size?: "nano" | "small" | "medium";
  epochs?: number;
  imgsz?: number;
  classes?: string[];
  train_frames?: number;
  val_frames?: number;
  started_at?: number;
  finished_at?: number;
  elapsed?: number | null;
  eta?: number | null;
  progress?: number;
  epochs_done?: number;
  history?: EpochRow[];
  best?: EpochRow | null;
  weights?: string | null;
  files?: string[];
  log_tail?: string[];
  stopped_early?: boolean;
  recommended_conf?: number | null;
};

export type RunListItem = {
  run: string;
  state: RunState;
  model_size: string | null;
  epochs: number | null;
  started_at: number | null;
  map50: number | null;
};

export type AutolabelStatus = {
  state: "idle" | "running" | "done" | "failed" | "stopped";
  run?: string;
  done?: number;
  total?: number;
  report?: { frames_checked: number; frames_labelled: number; boxes: number; labelled: { split: string; stem: string; boxes: number }[] } | null;
  log_tail?: string[];
};

export const getTrainingSummary = () => request<TrainingSummary>("/training/summary");
export const getTrainingDevice = () => request<DeviceInfo>("/training/device");
export const getTrainingStatus = () => request<RunStatus>("/training/status");
export const getTrainingRun = (run: string) => request<RunStatus>(`/training/runs/${encodeURIComponent(run)}`);
export const listTrainingRuns = () => request<RunListItem[]>("/training/runs");
export const stopTraining = () => request<{ stopped: string }>("/training/stop", { method: "POST" });
export const getAutolabelStatus = () => request<AutolabelStatus>("/training/autolabel/status");

export function startTraining(body: { model_size: "nano" | "small" | "medium"; epochs: number; imgsz: number }) {
  return request<RunStatus>("/training/start", { method: "POST", body: JSON.stringify(body) });
}

export function startAutolabel(body: { run?: string; conf?: number }) {
  return request<{ state: string; run: string }>("/training/autolabel", { method: "POST", body: JSON.stringify(body) });
}

export function runFileUrl(run: string, filename: string): string {
  return `${API_BASE}/training/runs/${encodeURIComponent(run)}/files/${encodeURIComponent(filename)}`;
}

export function invalidateDatasetCaches() {
  clearDatasetCaches();
}

export type TestPredictions = {
  conf: number;
  frames: { file: string; boxes: { cls: number; conf: number; x: number; y: number; w: number; h: number }[] }[];
};

export const getTestPredictions = (run: string) => request<TestPredictions>(`/training/runs/${encodeURIComponent(run)}/test-predictions`);

/** True if the backend answers its health check (it lives next to the API, outside /api/v1). */
export async function isBackendUp(): Promise<boolean> {
  try {
    const res = await fetch(`${API_BASE.replace(/\/api\/v1\/?$/, "")}/healthz`, { cache: "no-store" });
    return res.ok;
  } catch {
    return false;
  }
}
