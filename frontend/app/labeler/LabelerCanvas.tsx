"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { getClassColor } from "../../lib/classColors";
import { ClassPanel } from "./components/ClassPanel";
import { DatasetEmptyState } from "./components/DatasetEmptyState";
import { FramePanel } from "./components/FramePanel";
import { Icon } from "./components/Icon";
import { LabelerStage } from "./components/LabelerStage";
import { SettingsDialog } from "./components/SettingsDialog";
import { TopBar, type View } from "./components/TopBar";
import { TrainView } from "./components/TrainView";
import { useLabelerCanvas } from "./hooks/useLabelerCanvas";
import { useLabelerData } from "./hooks/useLabelerData";
import { useLabelerInteraction } from "./hooks/useLabelerInteraction";
import { useLabelerShortcuts } from "./hooks/useLabelerShortcuts";
import { useTraining } from "./hooks/useTraining";
import { Box, Split, SPLITS, stemFromFilename } from "./types";

const MIN_TRAIN = 10;
const MIN_VAL = 3;

export function LabelerCanvas() {
  const HISTORY_LIMIT = 300;
  const [view, setView] = useState<View>("label");
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [split, setSplit] = useState<Split>("train");
  const [review, setReview] = useState<{ stems: string[]; pos: number } | null>(null);
  const undoStackRef = useRef<Box[][]>([]);
  const redoStackRef = useRef<Box[][]>([]);

  const data = useLabelerData({ split });
  const {
    classes,
    splitCounts,
    labelledStems,
    dataVersion,
    filenames,
    imageIndex,
    boxes,
    setBoxes,
    boxesRef,
    boxesStemRef,
    selectedClassIndex,
    setSelectedClassIndex,
    selectedBoxIndex,
    setSelectedBoxIndex,
    datasetError,
    currentDatasetRoot,
    saveError,
    currentFilename,
    currentStem,
    goPrev,
    goNext,
    goToIndex,
    goToNextUnlabelled,
    reloadFromDisk,
    addClass,
    removeClass,
    renameClass
  } = data;

  const training = useTraining(dataVersion);

  const canvas = useLabelerCanvas({ split, currentFilename });
  const { imageSize, canvasSize, scale, offset, canvasRef, containerRef, imageRef, imageBufferRef, bufferBuildTimerRef, handleWheel } = canvas;

  useEffect(() => {
    undoStackRef.current = [];
    redoStackRef.current = [];
  }, [currentStem]);

  const pushUndoSnapshot = useCallback((snapshot: Box[]) => {
    undoStackRef.current.push(snapshot);
    if (undoStackRef.current.length > HISTORY_LIMIT) undoStackRef.current.shift();
  }, []);

  const undo = useCallback(() => {
    const prev = undoStackRef.current.pop();
    if (!prev) return;
    boxesStemRef.current = currentStem;
    setBoxes((current) => {
      redoStackRef.current.push(current);
      return prev;
    });
    setSelectedBoxIndex(null);
  }, [currentStem, boxesStemRef, setBoxes, setSelectedBoxIndex]);

  const redo = useCallback(() => {
    const next = redoStackRef.current.pop();
    if (!next) return;
    boxesStemRef.current = currentStem;
    setBoxes((current) => {
      pushUndoSnapshot(current);
      return next;
    });
    setSelectedBoxIndex(null);
  }, [currentStem, pushUndoSnapshot, boxesStemRef, setBoxes, setSelectedBoxIndex]);

  // Picking a class (number key or the class list) sets the class for new boxes,
  // and relabels the selected box if there is one.
  const chooseClass = useCallback(
    (idx: number) => {
      setSelectedClassIndex(idx);
      const sel = selectedBoxIndex;
      const current = boxesRef.current;
      if (sel === null || !current[sel] || current[sel].class_id === idx) return;
      boxesStemRef.current = currentStem;
      pushUndoSnapshot([...current]);
      redoStackRef.current = [];
      setBoxes((prev) => prev.map((b, i) => (i === sel ? { ...b, class_id: idx } : b)));
    },
    [selectedBoxIndex, boxesRef, boxesStemRef, currentStem, pushUndoSnapshot, setBoxes, setSelectedClassIndex]
  );

  const interaction = useLabelerInteraction({
    imageSize,
    canvasSize,
    scale,
    offset,
    classes,
    boxes,
    setBoxes,
    boxesRef,
    boxesStemRef,
    currentStem,
    selectedClassIndex,
    selectedBoxIndex,
    setSelectedBoxIndex,
    inProgressBoxColor: canvas.inProgressBoxColor,
    crosshairLineColor: canvas.crosshairLineColor,
    canvasRef,
    imageRef,
    imageBufferRef,
    bufferBuildTimerRef,
    pushUndoSnapshot,
    redoStackRef
  });

  const goNextUnlabelledSafe = useCallback(() => {
    goToNextUnlabelled();
  }, [goToNextUnlabelled]);

  const { handleDuplicateBox } = useLabelerShortcuts({
    boxesRef,
    boxesStemRef,
    currentStem,
    setBoxes,
    setSelectedBoxIndex,
    selectedBoxIndex,
    classesLength: classes.length,
    setSelectedClassIndex: chooseClass,
    pushUndoSnapshot,
    goPrev,
    goNext,
    deleteSelectedBox: interaction.deleteSelectedBoxWithHistory,
    undo,
    redo,
    goNextUnlabelled: goNextUnlabelledSafe,
    enabled: view === "label" && !settingsOpen
  });

  // ── Progress numbers ─────────────────────────────────────────────────────────
  const splitProgress = useMemo(() => {
    const out = {} as Record<Split, { labelled: number; images: number }>;
    for (const s of SPLITS) out[s] = { labelled: labelledStems[s].size, images: splitCounts[s] };
    return out;
  }, [labelledStems, splitCounts]);
  const totalImages = SPLITS.reduce((n, s) => n + splitCounts[s], 0);
  const totalLabelled = SPLITS.reduce((n, s) => n + labelledStems[s].size, 0);
  const trainShort = Math.max(0, MIN_TRAIN - splitProgress.train.labelled);
  const valShort = Math.max(0, MIN_VAL - splitProgress.val.labelled);
  const ready = training.summary?.ready ?? (trainShort === 0 && valShort === 0);
  const readyHint =
    trainShort || valShort
      ? `Label ${[trainShort && `${trainShort} more training`, valShort && `${valShort} more validation`].filter(Boolean).join(" and ")} frame${trainShort + valShort === 1 ? "" : "s"} to train a model.`
      : "Add boxes for at least one class to train a model.";

  const classTotals = useMemo(() => {
    const s = training.summary;
    if (!s) return null;
    return s.classes.map((_, i) => SPLITS.reduce((n, sp) => n + (s.splits[sp].per_class[i] ?? 0), 0));
  }, [training.summary]);

  const latest = training.latest;
  const trainBadge =
    latest?.state === "running"
      ? { text: `${Math.round((latest.progress ?? 0) * 100)}%`, live: true }
      : latest?.state === "done" && latest.best?.map50 != null
        ? { text: `mAP ${Math.round(latest.best.map50 * 100)}%`, live: false }
        : { text: latest?.state === "failed" ? "failed" : "not trained", live: false };

  // ── Class deletion (rewrites labels on disk) ─────────────────────────────────
  const deleteClass = useCallback(
    (idx: number) => {
      const name = classes[idx];
      const count = classTotals?.[idx] ?? 0;
      const msg =
        count > 0
          ? `Delete the class "${name}"?\n\nThis also deletes its ${count} box${count === 1 ? "" : "es"} from your label files. Boxes of other classes keep their class.`
          : `Delete the class "${name}"? No boxes use it.`;
      if (window.confirm(msg)) void removeClass(idx);
    },
    [classes, classTotals, removeClass]
  );

  // ── Auto-label review ────────────────────────────────────────────────────────
  const autolabelState = training.autolabel?.state;
  const prevAutolabelState = useRef(autolabelState);
  useEffect(() => {
    if (prevAutolabelState.current === "running" && autolabelState !== "running") reloadFromDisk();
    prevAutolabelState.current = autolabelState;
  }, [autolabelState, reloadFromDisk]);

  const startReview = useCallback((stems: string[]) => {
    if (stems.length === 0) return;
    setView("label");
    setSplit("train");
    setReview({ stems, pos: 0 });
  }, []);

  // Jump to the frame under review once the train split's frames are loaded.
  useEffect(() => {
    if (!review || split !== "train") return;
    const target = review.stems[review.pos];
    const idx = filenames.findIndex((f) => stemFromFilename(f) === target);
    if (idx >= 0 && idx !== imageIndex) goToIndex(idx);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [review, filenames, split]);

  const reviewBar = review ? (
    <div className="review-bar">
      <Icon name="sparkles" />
      <span>
        <strong>Reviewing auto-labels</strong> · frame <span className="num">{review.pos + 1}</span> of <span className="num">{review.stems.length}</span>. Fix any
        wrong boxes, then move on.
      </span>
      <div className="review-bar__actions">
        <button type="button" className="btn btn--sm" disabled={review.pos === 0} onClick={() => setReview({ ...review, pos: review.pos - 1 })}>
          <Icon name="chevronLeft" size={14} /> Previous
        </button>
        {review.pos < review.stems.length - 1 ? (
          <button type="button" className="btn btn--sm btn--primary" onClick={() => setReview({ ...review, pos: review.pos + 1 })}>
            Next <Icon name="chevronRight" size={14} />
          </button>
        ) : (
          <button type="button" className="btn btn--sm btn--primary" onClick={() => setReview(null)}>
            <Icon name="check" size={14} /> Done
          </button>
        )}
        <button type="button" className="btn btn--sm btn--ghost btn--icon" aria-label="Stop reviewing" onClick={() => setReview(null)}>
          <Icon name="x" size={14} />
        </button>
      </div>
    </div>
  ) : null;

  if (datasetError && (datasetError.includes("503") || datasetError.includes("not configured"))) {
    return (
      <DatasetEmptyState
        isDatasetRootSaving={data.isDatasetRootSaving}
        chooseDatasetRoot={() => void data.chooseDatasetRoot()}
        datasetRootInput={data.datasetRootInput}
        setDatasetRootInput={data.setDatasetRootInput}
        saveDatasetRootPath={() => void data.saveDatasetRootPath()}
        datasetRootError={data.datasetRootError}
      />
    );
  }

  const datasetName = currentDatasetRoot ? currentDatasetRoot.split(/[\\/]/).filter(Boolean).slice(-2).join("/") : null;
  const deviceName = training.device?.available ? (training.device.name ?? "").replace(/^NVIDIA\s+(GeForce\s+)?/i, "") : null;
  const drawClass = { name: classes[selectedClassIndex] ?? "object", color: getClassColor(selectedClassIndex), index: selectedClassIndex };

  return (
    <div className="app">
      <TopBar
        view={view}
        setView={setView}
        labelBadge={`${totalLabelled}/${totalImages}`}
        trainBadge={trainBadge}
        datasetName={datasetName}
        deviceName={deviceName}
        onOpenSettings={() => setSettingsOpen(true)}
      />

      {/* The label view stays mounted (only hidden) so the canvas keeps its size and state. */}
      <main className="label-view" style={view === "label" ? undefined : { display: "none" }}>
          <ClassPanel
            classes={classes}
            selectedClassIndex={selectedClassIndex}
            onSelectClass={chooseClass}
            classTotals={classTotals}
            onAddClass={(name) => addClass(name)}
            onRenameClass={renameClass}
            onDeleteClass={deleteClass}
            splitProgress={splitProgress}
            ready={ready}
            readyHint={readyHint}
            onGoTrain={() => setView("train")}
          />
          <LabelerStage
            split={split}
            setSplit={(s) => {
              setReview(null);
              setSplit(s);
            }}
            splitProgress={splitProgress}
            imageIndex={imageIndex}
            total={filenames.length}
            currentFilename={currentFilename}
            boxCount={boxes.length}
            goPrev={goPrev}
            goNext={goNext}
            goNextUnlabelled={goNextUnlabelledSafe}
            allLabelled={splitProgress[split].images > 0 && splitProgress[split].labelled >= splitProgress[split].images}
            reviewBar={reviewBar}
            drawClass={drawClass}
            hasSelectedBox={selectedBoxIndex !== null}
            canvasRef={canvasRef}
            containerRef={containerRef}
            canvasSize={canvasSize}
            handleMouseDown={interaction.handleMouseDown}
            handleMouseMove={interaction.handleMouseMove}
            handleMouseUp={interaction.handleMouseUp}
            handleWheel={handleWheel}
            handleMouseLeave={interaction.handleMouseLeave}
            datasetError={datasetError}
            saveError={saveError}
          />
          <FramePanel
            boxes={boxes}
            classes={classes}
            selectedBoxIndex={selectedBoxIndex}
            onSelectBox={setSelectedBoxIndex}
            onHoverBox={interaction.setHoveredBoxIndex}
            yoloToImageRect={interaction.yoloToImageRect}
            undo={undo}
            redo={redo}
            onDuplicate={handleDuplicateBox}
            onDelete={interaction.deleteSelectedBoxWithHistory}
            onClear={interaction.clearBoxesWithHistory}
          />
      </main>
      {view === "train" && (
        <TrainView
          summary={training.summary}
          shown={training.shown}
          latest={training.latest}
          runs={training.runs}
          viewedRun={training.viewedRun}
          setViewedRun={training.setViewedRun}
          device={training.device}
          autolabel={training.autolabel}
          actionError={training.actionError}
          starting={training.starting}
          start={training.start}
          stop={training.stop}
          runAutolabel={training.runAutolabel}
          onReview={startReview}
          onGoLabel={() => setView("label")}
        />
      )}

      <SettingsDialog
        open={settingsOpen}
        onClose={() => setSettingsOpen(false)}
        currentDatasetRoot={currentDatasetRoot}
        datasetRootInput={data.datasetRootInput}
        setDatasetRootInput={data.setDatasetRootInput}
        saveDatasetRootPath={() => void data.saveDatasetRootPath()}
        chooseDatasetRoot={() => void data.chooseDatasetRoot()}
        isDatasetRootSaving={data.isDatasetRootSaving}
        datasetRootError={data.datasetRootError}
        drawColor={canvas.inProgressBoxColor}
        setDrawColor={canvas.setInProgressBoxColor}
        crosshairColor={canvas.crosshairLineColor}
        setCrosshairColor={canvas.setCrosshairLineColor}
        zoomLock={canvas.zoomLockEnabled}
        toggleZoomLock={canvas.toggleZoomLock}
      />
    </div>
  );
}
