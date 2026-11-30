import { useEffect, useRef } from "react";
import { Icon } from "./Icon";

type Props = {
  open: boolean;
  onClose: () => void;
  currentDatasetRoot: string | null;
  datasetRootInput: string;
  setDatasetRootInput: (value: string) => void;
  saveDatasetRootPath: () => void;
  chooseDatasetRoot: () => void;
  isDatasetRootSaving: boolean;
  datasetRootError: string | null;
  drawColor: string;
  setDrawColor: (value: string) => void;
  crosshairColor: string;
  setCrosshairColor: (value: string) => void;
  zoomLock: boolean;
  toggleZoomLock: () => void;
};

export function SettingsDialog(props: Props) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (props.open && !d.open) d.showModal();
    if (!props.open && d.open) d.close();
  }, [props.open]);

  return (
    <dialog ref={ref} className="dialog" onClose={props.onClose} onClick={(e) => e.target === ref.current && props.onClose()}>
      <div className="dialog__head">
        <h2>Settings</h2>
        <button type="button" className="btn btn--ghost btn--icon btn--sm" onClick={props.onClose} aria-label="Close">
          <Icon name="x" />
        </button>
      </div>
      <div className="dialog__body">
        <div className="field">
          <span className="field__label">Dataset folder</span>
          <span className="field__help">
            The folder with <span className="mono">images/</span>, <span className="mono">labels/</span> and{" "}
            <span className="mono">classes.txt</span>. Currently: <span className="mono">{props.currentDatasetRoot ?? "not set"}</span>
          </span>
          <div className="row">
            <input
              className="input"
              value={props.datasetRootInput}
              onChange={(e) => props.setDatasetRootInput(e.target.value)}
              onKeyDown={(e) => e.key === "Enter" && props.saveDatasetRootPath()}
              placeholder="/path/to/dataset"
            />
            <button type="button" className="btn" onClick={props.chooseDatasetRoot} disabled={props.isDatasetRootSaving}>
              Browse…
            </button>
            <button type="button" className="btn btn--primary" onClick={props.saveDatasetRootPath} disabled={props.isDatasetRootSaving}>
              Open
            </button>
          </div>
          {props.datasetRootError && <div className="banner-error">{props.datasetRootError}</div>}
        </div>

        <div className="field">
          <span className="field__label">Canvas</span>
          <div className="color-row">
            <span className="muted">Box being drawn</span>
            <input className="color-input" type="color" value={props.drawColor} onChange={(e) => props.setDrawColor(e.target.value)} />
          </div>
          <div className="color-row">
            <span className="muted">Crosshair</span>
            <input className="color-input" type="color" value={props.crosshairColor} onChange={(e) => props.setCrosshairColor(e.target.value)} />
          </div>
          <div className="color-row">
            <span className="muted">Keep zoom when changing frames</span>
            <button type="button" role="switch" aria-checked={props.zoomLock} className="switch" onClick={props.toggleZoomLock} aria-label="Keep zoom when changing frames" />
          </div>
        </div>
      </div>
    </dialog>
  );
}
