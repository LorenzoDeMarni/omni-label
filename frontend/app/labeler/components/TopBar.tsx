import { Icon } from "./Icon";

export type View = "label" | "train";

type Props = {
  view: View;
  setView: (view: View) => void;
  labelBadge: string;
  trainBadge: { text: string; live: boolean };
  datasetName: string | null;
  deviceName: string | null;
  onOpenSettings: () => void;
};

export function TopBar({ view, setView, labelBadge, trainBadge, datasetName, deviceName, onOpenSettings }: Props) {
  return (
    <header className="topbar">
      <div className="brand">
        <span className="brand__mark">
          <Icon name="frame" size={17} strokeWidth={2.2} />
        </span>
        Omni-Label <span className="brand__sub">Local</span>
      </div>

      <nav className="steps" aria-label="Workflow">
        <button type="button" className={`step${view === "label" ? " step--active" : ""}`} onClick={() => setView("label")}>
          <span className="step__num">1</span>
          Label
          <span className="step__badge">{labelBadge}</span>
        </button>
        <span className="step__sep" aria-hidden="true" />
        <button type="button" className={`step${view === "train" ? " step--active" : ""}`} onClick={() => setView("train")}>
          <span className="step__num">2</span>
          Train &amp; auto-label
          <span className={`step__badge${trainBadge.live ? " step__badge--live" : ""}`}>{trainBadge.text}</span>
        </button>
      </nav>

      <div className="topbar__right">
        {deviceName && (
          <span className="chip chip--good" title="Training runs on this GPU">
            <Icon name="cpu" size={14} />
            <span>{deviceName}</span>
          </span>
        )}
        <button type="button" className="chip" onClick={onOpenSettings} title="Dataset folder and display settings">
          <Icon name="folder" size={14} />
          <span>{datasetName ?? "No dataset"}</span>
        </button>
        <button type="button" className="btn btn--ghost btn--icon" onClick={onOpenSettings} aria-label="Settings">
          <Icon name="sliders" />
        </button>
      </div>
    </header>
  );
}
