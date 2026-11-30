import { useState } from "react";
import { getClassColor } from "../../../lib/classColors";
import { SPLITS, type Split } from "../types";
import { Icon } from "./Icon";

type Props = {
  classes: string[];
  selectedClassIndex: number;
  onSelectClass: (index: number) => void;
  classTotals: number[] | null;
  onAddClass: (name: string) => void;
  onRenameClass: (index: number, name: string) => void;
  onDeleteClass: (index: number) => void;
  splitProgress: Record<Split, { labelled: number; images: number }>;
  ready: boolean;
  readyHint: string;
  onGoTrain: () => void;
};

const SPLIT_NAMES: Record<Split, string> = { train: "Train", val: "Validation", test: "Test" };

export function ClassPanel({
  classes,
  selectedClassIndex,
  onSelectClass,
  classTotals,
  onAddClass,
  onRenameClass,
  onDeleteClass,
  splitProgress,
  ready,
  readyHint,
  onGoTrain
}: Props) {
  const [adding, setAdding] = useState(false);
  const [newName, setNewName] = useState("");
  const [editing, setEditing] = useState<number | null>(null);
  const [editName, setEditName] = useState("");

  const commitAdd = () => {
    const name = newName.trim();
    if (name) onAddClass(name);
    setNewName("");
    setAdding(false);
  };
  const commitRename = () => {
    if (editing !== null && editName.trim()) onRenameClass(editing, editName);
    setEditing(null);
  };

  return (
    <aside className="panel">
      <div className="panel__section panel__section--grow">
        <div className="panel__head">
          <span className="eyebrow">Classes</span>
          <button type="button" className="btn btn--ghost btn--icon btn--sm" onClick={() => setAdding(true)} aria-label="Add class" title="Add class">
            <Icon name="plus" />
          </button>
        </div>
        <div className="class-list">
          {classes.map((name, i) =>
            editing === i ? (
              <div key={i} className="class-add" style={{ marginTop: 0 }}>
                <input
                  className="input"
                  autoFocus
                  value={editName}
                  onChange={(e) => setEditName(e.target.value)}
                  onBlur={commitRename}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") commitRename();
                    if (e.key === "Escape") setEditing(null);
                  }}
                />
              </div>
            ) : (
              <div
                key={i}
                role="button"
                tabIndex={0}
                className={`class-item${i === selectedClassIndex ? " class-item--active" : ""}`}
                onClick={() => onSelectClass(i)}
                onKeyDown={(e) => (e.key === "Enter" || e.key === " ") && onSelectClass(i)}
                onDoubleClick={() => {
                  setEditing(i);
                  setEditName(name);
                }}
                title="Click to draw this class · double-click to rename"
              >
                <span className="class-item__swatch" style={{ background: getClassColor(i) }} />
                <span className="class-item__name">{name}</span>
                <span className="class-item__count">{classTotals ? classTotals[i] ?? 0 : ""}</span>
                {i < 10 ? <kbd className="class-item__key">{i}</kbd> : <span />}
                {classes.length > 1 && (
                  <button
                    type="button"
                    className="btn btn--ghost btn--icon btn--sm class-item__del"
                    aria-label={`Delete class ${name}`}
                    title="Delete class"
                    onClick={(e) => {
                      e.stopPropagation();
                      onDeleteClass(i);
                    }}
                  >
                    <Icon name="x" size={14} />
                  </button>
                )}
              </div>
            )
          )}
        </div>
        {adding && (
          <div className="class-add">
            <input
              className="input"
              autoFocus
              placeholder="New class name"
              value={newName}
              onChange={(e) => setNewName(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") commitAdd();
                if (e.key === "Escape") setAdding(false);
              }}
            />
            <button type="button" className="btn btn--primary" onClick={commitAdd}>
              Add
            </button>
          </div>
        )}
        {!adding && (
          <p className="faint" style={{ fontSize: 12, marginTop: 10 }}>
            Numbers are boxes per class. Double-click a class to rename it.
          </p>
        )}
      </div>

      <div className="panel__section">
        <div className="panel__head">
          <span className="eyebrow">Labelling progress</span>
        </div>
        <div className="progress-list">
          {SPLITS.map((s) => {
            const p = splitProgress[s];
            const pct = p.images ? (p.labelled / p.images) * 100 : 0;
            return (
              <div key={s}>
                <div className="progress-row__top">
                  <span>{SPLIT_NAMES[s]}</span>
                  <span className="num muted">
                    {p.labelled}/{p.images}
                  </span>
                </div>
                <div className="bar">
                  <div className="bar__fill" style={{ width: `${pct}%` }} />
                </div>
              </div>
            );
          })}
        </div>
        <div style={{ marginTop: 14 }}>
          {ready ? (
            <button type="button" className="btn btn--primary btn--block" onClick={onGoTrain}>
              Train a model <Icon name="chevronRight" />
            </button>
          ) : (
            <div className="callout">
              <Icon name="info" />
              <span>{readyHint}</span>
            </div>
          )}
        </div>
      </div>
    </aside>
  );
}
