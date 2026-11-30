import { useCallback, useEffect, useRef, useState } from "react";

import {
  deleteDatasetClass,
  getApiBase,
  getDatasetClasses,
  getDatasetRoot,
  getLabelFile,
  getLabelledStems,
  getSplitImages,
  invalidateDatasetCaches,
  pickDatasetRoot,
  putLabelFile,
  setDatasetClasses,
  setDatasetRoot
} from "../../../lib/api";
import { Box, boxesSnapshot, imageIndexStorageKey, Split, SPLITS, stemFromFilename, STORAGE_SELECTED_CLASS_KEY } from "../types";

type Params = {
  split: Split;
};

export function useLabelerData({ split }: Params) {
  const [classes, setClasses] = useState<string[]>([]);
  const [splitCounts, setSplitCounts] = useState<Record<Split, number>>({ train: 0, val: 0, test: 0 });
  // Stems of frames with at least one box, per split (drives progress and "next unlabelled").
  const [labelledStems, setLabelledStems] = useState<Record<Split, Set<string>>>({
    train: new Set(),
    val: new Set(),
    test: new Set()
  });
  // Bumped whenever labels change on disk, so summaries elsewhere can refresh.
  const [dataVersion, setDataVersion] = useState(0);
  // Bumped to force everything to reload from disk (e.g. after auto-labelling).
  const [reloadKey, setReloadKey] = useState(0);
  const [filenames, setFilenames] = useState<string[]>([]);
  const [imageIndex, setImageIndex] = useState(0);
  const [boxes, setBoxes] = useState<Box[]>([]);
  const [selectedClassIndex, setSelectedClassIndex] = useState(0);
  const [selectedBoxIndex, setSelectedBoxIndex] = useState<number | null>(null);
  const [newClassName, setNewClassName] = useState("");
  const [datasetError, setDatasetError] = useState<string | null>(null);
  const [currentDatasetRoot, setCurrentDatasetRoot] = useState<string | null>(null);
  const [datasetRootInput, setDatasetRootInput] = useState("");
  const [datasetRootError, setDatasetRootError] = useState<string | null>(null);
  const [isDatasetRootSaving, setIsDatasetRootSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [isLabelsLoading, setIsLabelsLoading] = useState(false);

  const boxesRef = useRef<Box[]>([]);
  const labelLoadSeqRef = useRef(0);
  const lastStemRef = useRef<string | null>(null);
  const autosaveTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const lastSavedSnapshotRef = useRef("");
  const boxesStemRef = useRef<string | null>(null);
  const selectedClassHydratedRef = useRef(false);
  const imageIndexHydratedRef = useRef<Record<Split, boolean>>({ train: false, val: false, test: false });

  const currentFilename = filenames[imageIndex] ?? null;
  const currentStem = currentFilename ? stemFromFilename(currentFilename) : null;

  const formatApiError = useCallback((error: unknown) => {
    const raw = error instanceof Error ? error.message : String(error);
    if (/failed to fetch|cannot reach api|networkerror|load failed/i.test(raw)) {
      return `Cannot reach backend API at ${getApiBase()}. Start backend server, or set NEXT_PUBLIC_API_BASE to the correct URL.`;
    }
    return raw;
  }, []);

  const chooseDatasetRoot = useCallback(async () => {
    setDatasetRootError(null);
    setIsDatasetRootSaving(true);
    try {
      const res = await pickDatasetRoot();
      setCurrentDatasetRoot(res.path);
      setDatasetRootInput(res.path ?? "");
      if (res.path) window.location.reload();
    } catch (e) {
      setDatasetRootError(
        `${formatApiError(e)} If picker is unavailable on this machine, paste a dataset path and click "Set dataset path".`
      );
    } finally {
      setIsDatasetRootSaving(false);
    }
  }, [formatApiError]);

  const saveDatasetRootPath = useCallback(async () => {
    const trimmed = datasetRootInput.trim();
    if (!trimmed) {
      setDatasetRootError("Enter a dataset folder path first.");
      return;
    }
    setDatasetRootError(null);
    setIsDatasetRootSaving(true);
    try {
      const res = await setDatasetRoot(trimmed);
      setCurrentDatasetRoot(res.path);
      setDatasetRootInput(res.path ?? "");
      if (res.path) window.location.reload();
    } catch (e) {
      setDatasetRootError(formatApiError(e));
    } finally {
      setIsDatasetRootSaving(false);
    }
  }, [datasetRootInput, formatApiError]);

  const loadClasses = useCallback(async () => {
    try {
      setDatasetError(null);
      const res = await getDatasetClasses();
      const nextClasses = res.classes.length ? res.classes : ["object"];
      setClasses(nextClasses);
      let restored = 0;
      if (typeof window !== "undefined") {
        const raw = window.localStorage.getItem(STORAGE_SELECTED_CLASS_KEY);
        const parsed = raw === null ? Number.NaN : parseInt(raw, 10);
        if (!Number.isNaN(parsed)) restored = parsed;
      }
      setSelectedClassIndex(Math.max(0, Math.min(nextClasses.length - 1, restored)));
      selectedClassHydratedRef.current = true;
    } catch (e) {
      setDatasetError(formatApiError(e));
      setClasses(["object"]);
      setSelectedClassIndex(0);
      selectedClassHydratedRef.current = true;
    }
  }, [formatApiError]);

  const loadCurrentDatasetRoot = useCallback(async () => {
    try {
      const res = await getDatasetRoot();
      setCurrentDatasetRoot(res.path);
      setDatasetRootInput(res.path ?? "");
    } catch {
      // informational only
    }
  }, []);

  const loadImages = useCallback(async () => {
    try {
      setDatasetError(null);
      const res = await getSplitImages(split);
      setFilenames(res.filenames);
      let restored = 0;
      if (typeof window !== "undefined") {
        const raw = window.localStorage.getItem(imageIndexStorageKey(split));
        const parsed = raw === null ? Number.NaN : parseInt(raw, 10);
        if (!Number.isNaN(parsed)) restored = parsed;
      }
      const maxIndex = Math.max(0, res.filenames.length - 1);
      setImageIndex(Math.max(0, Math.min(maxIndex, restored)));
      imageIndexHydratedRef.current[split] = true;
    } catch (e) {
      setDatasetError(formatApiError(e));
      setFilenames([]);
      setImageIndex(0);
      imageIndexHydratedRef.current[split] = true;
    }
  }, [split, formatApiError]);

  const saveLabels = useCallback(async (targetSplit: Split, targetStem: string, targetBoxes: Box[]) => {
    setSaveError(null);
    const body = boxesSnapshot(targetBoxes);
    try {
      await putLabelFile(targetSplit, targetStem, body);
      lastSavedSnapshotRef.current = body;
      setLabelledStems((prev) => {
        const has = prev[targetSplit].has(targetStem);
        const should = body.trim().length > 0;
        if (has === should) return prev;
        const nextSet = new Set(prev[targetSplit]);
        if (should) nextSet.add(targetStem);
        else nextSet.delete(targetStem);
        return { ...prev, [targetSplit]: nextSet };
      });
      setDataVersion((v) => v + 1);
    } catch (e) {
      setSaveError((e as Error).message);
    }
  }, []);

  const saveCurrentLabels = useCallback(async () => {
    if (!currentStem || isLabelsLoading) return;
    if (boxesStemRef.current !== currentStem) return;
    await saveLabels(split, currentStem, boxesRef.current);
  }, [currentStem, isLabelsLoading, saveLabels, split]);

  const goPrev = useCallback(() => {
    if (filenames.length === 0) return;
    void saveCurrentLabels();
    setImageIndex((i) => (i - 1 + filenames.length) % filenames.length);
  }, [filenames.length, saveCurrentLabels]);

  const goNext = useCallback(() => {
    if (filenames.length === 0) return;
    void saveCurrentLabels();
    setImageIndex((i) => (i + 1) % filenames.length);
  }, [filenames.length, saveCurrentLabels]);

  const goToIndex = useCallback(
    (index: number) => {
      if (index < 0 || index >= filenames.length) return;
      void saveCurrentLabels();
      setImageIndex(index);
    },
    [filenames.length, saveCurrentLabels]
  );

  /** Jump to the next frame (wrapping around) with no boxes. Returns false if every frame is labelled. */
  const goToNextUnlabelled = useCallback(() => {
    const done = labelledStems[split];
    for (let step = 1; step <= filenames.length; step += 1) {
      const idx = (imageIndex + step) % filenames.length;
      const stem = stemFromFilename(filenames[idx]);
      if (!done.has(stem) && !(stem === currentStem && boxesRef.current.length > 0)) {
        goToIndex(idx);
        return true;
      }
    }
    return false;
  }, [labelledStems, split, filenames, imageIndex, currentStem, goToIndex]);

  /** Reload frames, labels and classes from disk (after something outside the labeler changed them). */
  const reloadFromDisk = useCallback(() => {
    invalidateDatasetCaches();
    setReloadKey((k) => k + 1);
    setDataVersion((v) => v + 1);
  }, []);

  const clearBoxes = useCallback(() => {
    boxesStemRef.current = currentStem;
    setBoxes([]);
    setSelectedBoxIndex(null);
  }, [currentStem]);

  const deleteSelectedBox = useCallback(() => {
    if (selectedBoxIndex === null) return;
    boxesStemRef.current = currentStem;
    setBoxes((prev) => prev.filter((_, i) => i !== selectedBoxIndex));
    setSelectedBoxIndex(null);
  }, [currentStem, selectedBoxIndex]);

  const addClass = useCallback((nameArg?: string) => {
    const name = (nameArg ?? newClassName).trim();
    if (!name || classes.includes(name)) return;
    const next = [...classes, name];
    setClasses(next);
    setSelectedClassIndex(next.length - 1);
    setNewClassName("");
    setDatasetClasses(next).catch(() => {});
  }, [classes, newClassName]);

  // Deleting a class rewrites the label files on disk (its boxes go, later ids shift down),
  // so reload everything afterwards.
  const removeClass = useCallback(
    async (idx: number) => {
      if (classes.length <= 1) return;
      await saveCurrentLabels();
      const res = await deleteDatasetClass(idx);
      setClasses(res.classes);
      setSelectedClassIndex((i) => (i > idx ? i - 1 : Math.min(i, res.classes.length - 1)));
      reloadFromDisk();
    },
    [classes, saveCurrentLabels, reloadFromDisk]
  );

  const renameClass = useCallback(
    (idx: number, name: string) => {
      const trimmed = name.trim();
      if (!trimmed || classes.includes(trimmed) || idx < 0 || idx >= classes.length) return;
      const next = classes.map((c, i) => (i === idx ? trimmed : c));
      setClasses(next);
      setDatasetClasses(next).catch(() => {});
    },
    [classes]
  );

  useEffect(() => { void loadClasses(); }, [loadClasses, reloadKey]);
  useEffect(() => { void loadCurrentDatasetRoot(); }, [loadCurrentDatasetRoot]);
  useEffect(() => { void loadImages(); }, [loadImages, reloadKey]);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const results = await Promise.all(SPLITS.map(async (s) => [s, new Set(await getLabelledStems(s))] as const));
        if (cancelled) return;
        const next = { train: new Set<string>(), val: new Set<string>(), test: new Set<string>() };
        for (const [s, stems] of results) next[s] = stems;
        setLabelledStems(next);
      } catch { /* informational */ }
    })();
    return () => { cancelled = true; };
  }, [reloadKey]);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const results = await Promise.all(SPLITS.map(async (s) => [s, (await getSplitImages(s)).filenames.length] as const));
        if (cancelled) return;
        const next: Record<Split, number> = { train: 0, val: 0, test: 0 };
        for (const [s, count] of results) next[s] = count;
        setSplitCounts(next);
      } catch { /* informational */ }
    })();
    return () => { cancelled = true; };
  }, [reloadKey]);

  useEffect(() => {
    if (typeof window === "undefined" || !selectedClassHydratedRef.current) return;
    window.localStorage.setItem(STORAGE_SELECTED_CLASS_KEY, String(selectedClassIndex));
  }, [selectedClassIndex]);

  useEffect(() => {
    if (typeof window === "undefined" || !imageIndexHydratedRef.current[split]) return;
    window.localStorage.setItem(imageIndexStorageKey(split), String(imageIndex));
  }, [split, imageIndex]);

  useEffect(() => { boxesRef.current = boxes; }, [boxes]);

  useEffect(() => {
    if (!currentStem || isLabelsLoading) return;
    if (boxesStemRef.current !== currentStem) return;
    const currentSnapshot = boxesSnapshot(boxes);
    if (currentSnapshot === lastSavedSnapshotRef.current) return;
    if (autosaveTimerRef.current) clearTimeout(autosaveTimerRef.current);
    autosaveTimerRef.current = setTimeout(() => {
      void saveLabels(split, currentStem, boxesRef.current);
    }, 450);
    return () => {
      if (autosaveTimerRef.current) clearTimeout(autosaveTimerRef.current);
    };
  }, [boxes, currentStem, isLabelsLoading, saveLabels, split]);

  useEffect(() => {
    if (!currentStem) {
      boxesStemRef.current = null;
      setBoxes([]);
      setSelectedBoxIndex(null);
      setIsLabelsLoading(false);
      lastSavedSnapshotRef.current = "";
      return;
    }
    const seq = ++labelLoadSeqRef.current;
    boxesStemRef.current = null;
    setIsLabelsLoading(true);
    setBoxes([]);
    setSelectedBoxIndex(null);
    (async () => {
      try {
        const text = await getLabelFile(split, currentStem);
        if (seq !== labelLoadSeqRef.current) return;
        const newBoxes: Box[] = [];
        text.split("\n").forEach((line) => {
          const parts = line.trim().split(/\s+/);
          if (parts.length !== 5) return;
          const class_id = parseInt(parts[0], 10);
          const x_center = parseFloat(parts[1]);
          const y_center = parseFloat(parts[2]);
          const width = parseFloat(parts[3]);
          const height = parseFloat(parts[4]);
          if (!Number.isNaN(class_id + x_center + y_center + width + height)) {
            newBoxes.push({ class_id, x_center, y_center, width, height });
          }
        });
        boxesStemRef.current = currentStem;
        setBoxes(newBoxes);
        setSelectedBoxIndex(null);
        setIsLabelsLoading(false);
        lastSavedSnapshotRef.current = boxesSnapshot(newBoxes);
      } catch {
        if (seq !== labelLoadSeqRef.current) return;
        boxesStemRef.current = currentStem;
        setBoxes([]);
        setSelectedBoxIndex(null);
        setIsLabelsLoading(false);
        lastSavedSnapshotRef.current = "";
      }
    })();
  }, [currentStem, split, reloadKey]);

  useEffect(() => { lastStemRef.current = currentStem; }, [currentStem]);

  const selectedClassName = classes[selectedClassIndex] ?? "N/A";

  return {
    classes,
    setClasses,
    splitCounts,
    labelledStems,
    dataVersion,
    filenames,
    setFilenames,
    imageIndex,
    setImageIndex,
    boxes,
    setBoxes,
    boxesRef,
    boxesStemRef,
    selectedClassIndex,
    setSelectedClassIndex,
    selectedBoxIndex,
    setSelectedBoxIndex,
    newClassName,
    setNewClassName,
    datasetError,
    setDatasetError,
    currentDatasetRoot,
    datasetRootInput,
    setDatasetRootInput,
    datasetRootError,
    isDatasetRootSaving,
    saveError,
    setSaveError,
    isLabelsLoading,
    currentFilename,
    currentStem,
    selectedClassName,
    chooseDatasetRoot,
    saveDatasetRootPath,
    saveLabels,
    saveCurrentLabels,
    goPrev,
    goNext,
    goToIndex,
    goToNextUnlabelled,
    reloadFromDisk,
    clearBoxes,
    deleteSelectedBox,
    addClass,
    removeClass,
    renameClass,
    formatApiError
  };
}
