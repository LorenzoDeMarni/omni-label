import type React from "react";
import { Split, SPLITS } from "../types";
import { Icon } from "./Icon";

type Props = {
  split: Split;
  setSplit: (split: Split) => void;
  splitProgress: Record<Split, { labelled: number; images: number }>;
  imageIndex: number;
  total: number;
  currentFilename: string | null;
  boxCount: number;
  goPrev: () => void;
  goNext: () => void;
  goNextUnlabelled: () => void;
  allLabelled: boolean;
  reviewBar: React.ReactNode;
  drawClass: { name: string; color: string; index: number };
  hasSelectedBox: boolean;
  canvasRef: React.RefObject<HTMLCanvasElement | null>;
  containerRef: React.RefObject<HTMLDivElement | null>;
  canvasSize: { w: number; h: number };
  handleMouseDown: React.MouseEventHandler<HTMLCanvasElement>;
  handleMouseMove: React.MouseEventHandler<HTMLCanvasElement>;
  handleMouseUp: React.MouseEventHandler<HTMLCanvasElement>;
  handleWheel: React.WheelEventHandler<HTMLCanvasElement>;
  handleMouseLeave: React.MouseEventHandler<HTMLCanvasElement>;
  datasetError: string | null;
  saveError: string | null;
};

const SPLIT_NAMES: Record<Split, string> = { train: "Train", val: "Val", test: "Test" };

export function LabelerStage({
  split,
  setSplit,
  splitProgress,
  imageIndex,
  total,
  currentFilename,
  boxCount,
  goPrev,
  goNext,
  goNextUnlabelled,
  allLabelled,
  reviewBar,
  drawClass,
  hasSelectedBox,
  canvasRef,
  containerRef,
  canvasSize,
  handleMouseDown,
  handleMouseMove,
  handleMouseUp,
  handleWheel,
  handleMouseLeave,
  datasetError,
  saveError
}: Props) {
  const labelled = boxCount > 0;
  return (
    <section className="stage">
      <div className="stage__bar">
        <div className="segmented" role="tablist" aria-label="Dataset split">
          {SPLITS.map((s) => (
            <button
              key={s}
              type="button"
              role="tab"
              aria-selected={split === s}
              className={`segmented__btn${split === s ? " segmented__btn--active" : ""}`}
              onClick={() => setSplit(s)}
              title={`${splitProgress[s].labelled} of ${splitProgress[s].images} frames labelled`}
            >
              {SPLIT_NAMES[s]}
              <span className="segmented__count">
                {splitProgress[s].labelled}/{splitProgress[s].images}
              </span>
            </button>
          ))}
        </div>

        <div className="frame-nav">
          <button type="button" className="btn btn--icon" onClick={goPrev} disabled={total === 0} aria-label="Previous frame (A)" title="Previous frame (A)">
            <Icon name="chevronLeft" />
          </button>
          <div className="frame-nav__info">
            <span className="frame-nav__title">
              {total === 0 ? "No frames" : <>Frame <span className="num">{imageIndex + 1}</span> of <span className="num">{total}</span></>}
            </span>
            <span className="frame-nav__file" title={currentFilename ?? ""}>
              {currentFilename ?? "Extract frames from a video to start"}
            </span>
          </div>
          <button type="button" className="btn btn--icon" onClick={goNext} disabled={total === 0} aria-label="Next frame (D)" title="Next frame (D)">
            <Icon name="chevronRight" />
          </button>
          {total > 0 && (
            <span className={`status-dot ${labelled ? "status-dot--done" : "status-dot--todo"}`}>
              {labelled ? `${boxCount} box${boxCount === 1 ? "" : "es"}` : "Not labelled"}
            </span>
          )}
        </div>

        <button
          type="button"
          className="btn"
          onClick={goNextUnlabelled}
          disabled={total === 0 || allLabelled}
          title={allLabelled ? "Every frame in this split is labelled" : "Jump to the next frame without boxes (N)"}
        >
          <Icon name="skip" /> Next unlabelled <kbd>N</kbd>
        </button>
      </div>

      {reviewBar}

      <div className="stage__canvas">
        <div className="stage__canvas-inner" ref={containerRef}>
          <canvas
            ref={canvasRef}
            width={canvasSize.w}
            height={canvasSize.h}
            onMouseDown={handleMouseDown}
            onMouseMove={handleMouseMove}
            onMouseUp={handleMouseUp}
            onWheel={handleWheel}
            onMouseLeave={handleMouseLeave}
            style={{ cursor: "none", maxWidth: "100%", maxHeight: "100%", display: "block", touchAction: "none" }}
          />
        </div>
      </div>

      {(datasetError || saveError) && (
        <div className="banner-error">{saveError ? `Couldn't save labels: ${saveError}` : datasetError}</div>
      )}

      <div className="hint-bar">
        <span className="hint-bar__current">
          <span className="swatch" style={{ background: drawClass.color }} />
          Drawing <strong>{drawClass.name}</strong>
        </span>
        {hasSelectedBox ? (
          <>
            <span className="hint">Drag handles to resize</span>
            <span className="hint">Drag outline to move</span>
            <span className="hint"><kbd>0</kbd>–<kbd>9</kbd> change class</span>
            <span className="hint"><kbd>Del</kbd> delete</span>
            <span className="hint"><kbd>Esc</kbd> deselect</span>
          </>
        ) : (
          <>
            <span className="hint">Drag to draw a box</span>
            <span className="hint">Click a box to select it</span>
            <span className="hint"><kbd>0</kbd>–<kbd>9</kbd> pick class</span>
            <span className="hint"><kbd>A</kbd><kbd>D</kbd> prev / next</span>
            <span className="hint">Scroll to zoom</span>
          </>
        )}
      </div>
    </section>
  );
}
