import { getClassColor } from "../../../lib/classColors";
import type { Box } from "../types";
import { Icon } from "./Icon";

type ImageRect = { x1: number; y1: number; x2: number; y2: number };

type Props = {
  boxes: Box[];
  classes: string[];
  selectedBoxIndex: number | null;
  onSelectBox: (index: number) => void;
  onHoverBox: (index: number | null) => void;
  yoloToImageRect: (box: Box) => ImageRect;
  undo: () => void;
  redo: () => void;
  onDuplicate: () => void;
  onDelete: () => void;
  onClear: () => void;
};

export function FramePanel({
  boxes,
  classes,
  selectedBoxIndex,
  onSelectBox,
  onHoverBox,
  yoloToImageRect,
  undo,
  redo,
  onDuplicate,
  onDelete,
  onClear
}: Props) {
  const hasSelected = selectedBoxIndex !== null;
  return (
    <aside className="panel">
      <div className="panel__section panel__section--grow">
        <div className="panel__head">
          <span className="eyebrow">This frame</span>
          <span className="faint num" style={{ fontSize: 12 }}>
            {boxes.length} box{boxes.length === 1 ? "" : "es"}
          </span>
        </div>
        {boxes.length === 0 ? (
          <p className="empty-note">
            No boxes yet.
            <br />
            Drag on the image to draw one.
          </p>
        ) : (
          <div className="box-list">
            {boxes.map((b, i) => {
              const r = yoloToImageRect(b);
              return (
                <button
                  key={i}
                  type="button"
                  className={`box-item${selectedBoxIndex === i ? " box-item--active" : ""}`}
                  onClick={() => onSelectBox(i)}
                  onMouseEnter={() => onHoverBox(i)}
                  onMouseLeave={() => onHoverBox(null)}
                >
                  <span className="swatch" style={{ background: getClassColor(b.class_id) }} />
                  <span className="box-item__name">{classes[b.class_id] ?? `class ${b.class_id}`}</span>
                  <span className="box-item__size">
                    {Math.round(r.x2 - r.x1)}×{Math.round(r.y2 - r.y1)}
                  </span>
                </button>
              );
            })}
          </div>
        )}
      </div>

      <div className="panel__section">
        <div className="panel__head">
          <span className="eyebrow">Edit</span>
        </div>
        <div className="action-grid">
          <button type="button" className="btn btn--sm" onClick={undo} title="Undo (Ctrl+Z)">
            <Icon name="undo" size={14} /> Undo
          </button>
          <button type="button" className="btn btn--sm" onClick={redo} title="Redo (Ctrl+Shift+Z)">
            <Icon name="redo" size={14} /> Redo
          </button>
          <button type="button" className="btn btn--sm" onClick={onDuplicate} disabled={!hasSelected} title="Duplicate box (Ctrl+D)">
            <Icon name="copy" size={14} /> Duplicate
          </button>
          <button type="button" className="btn btn--sm btn--danger" onClick={onDelete} disabled={!hasSelected} title="Delete box (Del)">
            <Icon name="trash" size={14} /> Delete
          </button>
        </div>
        <button
          type="button"
          className="btn btn--sm btn--ghost btn--block"
          style={{ marginTop: 6 }}
          onClick={onClear}
          disabled={boxes.length === 0}
        >
          <Icon name="eraser" size={14} /> Clear all boxes on this frame
        </button>
      </div>

      <div className="panel__section">
        <details className="disclosure">
          <summary>
            <span className="eyebrow">Keyboard shortcuts</span>
            <span className="chev">
              <Icon name="chevronRight" size={14} />
            </span>
          </summary>
          <div className="shortcuts">
            <span><kbd>A</kbd><kbd>D</kbd></span><span>Previous / next frame</span>
            <span><kbd>N</kbd></span><span>Next unlabelled frame</span>
            <span><kbd>0</kbd>–<kbd>9</kbd></span><span>Pick class / relabel selected</span>
            <span><kbd>Del</kbd></span><span>Delete selected box</span>
            <span><kbd>Esc</kbd></span><span>Deselect</span>
            <span><kbd>Ctrl</kbd><kbd>Z</kbd></span><span>Undo (add Shift to redo)</span>
            <span><kbd>Ctrl</kbd><kbd>C</kbd>/<kbd>V</kbd></span><span>Copy / paste box</span>
            <span><kbd>Ctrl</kbd><kbd>D</kbd></span><span>Duplicate box</span>
          </div>
        </details>
      </div>
    </aside>
  );
}
