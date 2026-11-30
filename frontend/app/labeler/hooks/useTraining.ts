import { useCallback, useEffect, useRef, useState } from "react";
import {
  getAutolabelStatus,
  getTrainingDevice,
  getTrainingRun,
  getTrainingStatus,
  getTrainingSummary,
  listTrainingRuns,
  startAutolabel,
  startTraining,
  stopTraining,
  type AutolabelStatus,
  type DeviceInfo,
  type RunListItem,
  type RunStatus,
  type TrainingSummary
} from "../../../lib/api";

export type TrainSettings = { model_size: "nano" | "small" | "medium"; epochs: number; imgsz: number };

/**
 * Everything the Train screen and the top bar need: dataset readiness, the latest run
 * (polled while it trains), past runs, the GPU, and auto-labelling.
 * `dataVersion` changes whenever labels change on disk, so the readiness summary stays current.
 */
export function useTraining(dataVersion: number) {
  const [summary, setSummary] = useState<TrainingSummary | null>(null);
  const [latest, setLatest] = useState<RunStatus | null>(null);
  const [viewedRun, setViewedRun] = useState<string | null>(null);
  const [viewed, setViewed] = useState<RunStatus | null>(null);
  const [runs, setRuns] = useState<RunListItem[]>([]);
  const [device, setDevice] = useState<DeviceInfo | null>(null);
  const [autolabel, setAutolabel] = useState<AutolabelStatus | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [starting, setStarting] = useState(false);

  const refreshSummary = useCallback(async () => {
    try {
      setSummary(await getTrainingSummary());
    } catch {
      /* the label view shows dataset errors */
    }
  }, []);
  const refreshLatest = useCallback(async () => {
    try {
      setLatest(await getTrainingStatus());
    } catch {
      /* ignore transient errors while polling */
    }
  }, []);
  const refreshRuns = useCallback(async () => {
    try {
      setRuns(await listTrainingRuns());
    } catch {
      /* ignore */
    }
  }, []);
  const refreshAutolabel = useCallback(async () => {
    try {
      setAutolabel(await getAutolabelStatus());
    } catch {
      /* ignore */
    }
  }, []);

  // Initial load; the device check imports torch on the backend the first time, so it runs in the background.
  useEffect(() => {
    void refreshLatest();
    void refreshRuns();
    void refreshAutolabel();
    getTrainingDevice().then(setDevice).catch(() => setDevice(null));
  }, [refreshLatest, refreshRuns, refreshAutolabel]);

  // Keep the readiness summary in step with labelling (debounced).
  useEffect(() => {
    const t = setTimeout(() => void refreshSummary(), dataVersion === 0 ? 0 : 700);
    return () => clearTimeout(t);
  }, [dataVersion, refreshSummary]);

  // Poll while a job runs; refresh everything once when it finishes.
  const trainRunning = latest?.state === "running";
  const autoRunning = autolabel?.state === "running";
  const wasRunning = useRef(false);
  useEffect(() => {
    const running = trainRunning || autoRunning;
    if (!running) {
      if (wasRunning.current) {
        wasRunning.current = false;
        void refreshRuns();
        void refreshSummary();
        void refreshLatest();
        void refreshAutolabel();
      }
      return;
    }
    wasRunning.current = true;
    const id = setInterval(() => {
      if (trainRunning) void refreshLatest();
      if (autoRunning) void refreshAutolabel();
    }, 1200);
    return () => clearInterval(id);
  }, [trainRunning, autoRunning, refreshLatest, refreshAutolabel, refreshRuns, refreshSummary]);

  // A past run picked from the history list.
  useEffect(() => {
    if (!viewedRun || viewedRun === latest?.run) {
      setViewed(null);
      return;
    }
    getTrainingRun(viewedRun).then(setViewed).catch(() => setViewed(null));
  }, [viewedRun, latest?.run]);

  const start = useCallback(
    async (settings: TrainSettings) => {
      setActionError(null);
      setStarting(true);
      try {
        const status = await startTraining(settings);
        setLatest(status);
        setViewedRun(null);
      } catch (e) {
        setActionError((e as Error).message);
      } finally {
        setStarting(false);
      }
    },
    []
  );

  const stop = useCallback(async () => {
    try {
      await stopTraining();
    } catch (e) {
      setActionError((e as Error).message);
    }
    void refreshLatest();
    void refreshAutolabel();
  }, [refreshLatest, refreshAutolabel]);

  const runAutolabel = useCallback(
    async (run: string | undefined, conf: number) => {
      setActionError(null);
      try {
        await startAutolabel({ run, conf });
        await refreshAutolabel();
      } catch (e) {
        setActionError((e as Error).message);
      }
    },
    [refreshAutolabel]
  );

  return {
    summary,
    latest,
    shown: viewed ?? latest,
    viewedRun,
    setViewedRun,
    runs,
    device,
    autolabel,
    actionError,
    starting,
    start,
    stop,
    runAutolabel,
    refreshSummary
  };
}
