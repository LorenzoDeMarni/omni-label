import { Icon } from "./Icon";

type Props = {
  isDatasetRootSaving: boolean;
  chooseDatasetRoot: () => void;
  datasetRootInput: string;
  setDatasetRootInput: (value: string) => void;
  saveDatasetRootPath: () => void;
  datasetRootError: string | null;
};

export function DatasetEmptyState({
  isDatasetRootSaving,
  chooseDatasetRoot,
  datasetRootInput,
  setDatasetRootInput,
  saveDatasetRootPath,
  datasetRootError
}: Props) {
  return (
    <main className="setup">
      <div className="setup__card">
        <div className="brand">
          <span className="brand__mark">
            <Icon name="frame" size={17} strokeWidth={2.2} />
          </span>
          Omni-Label <span className="brand__sub">Local</span>
        </div>
        <h1>Open a dataset to start labelling</h1>
        <p>
          Pick the folder that holds <code>images/</code> and <code>labels/</code> (each with <code>train</code>,{" "}
          <code>val</code> and <code>test</code>). The installer creates one at <code>dataset/</code> in this repo:
          drop a video in <code>dataset/videos/</code>, run the extract and split scripts, and it&apos;s ready.
        </p>
        <div className="setup__actions">
          <input
            className="input"
            value={datasetRootInput}
            onChange={(e) => setDatasetRootInput(e.target.value)}
            onKeyDown={(e) => e.key === "Enter" && saveDatasetRootPath()}
            placeholder="/path/to/dataset"
            aria-label="Dataset folder"
          />
          <button type="button" className="btn" disabled={isDatasetRootSaving} onClick={chooseDatasetRoot}>
            Browse…
          </button>
          <button type="button" className="btn btn--primary" disabled={isDatasetRootSaving} onClick={saveDatasetRootPath}>
            Open
          </button>
        </div>
        {datasetRootError && (
          <div className="banner-error" style={{ marginTop: 12 }}>
            {datasetRootError}
          </div>
        )}
      </div>
    </main>
  );
}
