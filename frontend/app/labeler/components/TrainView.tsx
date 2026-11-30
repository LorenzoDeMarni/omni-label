"use client";

import { useEffect, useState } from "react";
import { getImageUrl, getLabelFile, getTestPredictions, runFileUrl, type TestPredictions, type AutolabelStatus, type RunListItem, type RunStatus, type TrainingSummary, type DeviceInfo } from "../../../lib/api";
import { CLASS_COLORS, getClassColor } from "../../../lib/classColors";
import type { TrainSettings } from "../hooks/useTraining";
import { Icon } from "./Icon";
import { MetricChart } from "./MetricChart";

type Props = {
  summary: TrainingSummary | null;
  shown: RunStatus | null;
  latest: RunStatus | null;
  runs: RunListItem[];
  viewedRun: string | null;
  setViewedRun: (run: string | null) => void;
  device: DeviceInfo | null;
  autolabel: AutolabelStatus | null;
  actionError: string | null;
  starting: boolean;
  start: (s: TrainSettings) => void;
  stop: () => void;
  runAutolabel: (run: string | undefined, conf: number) => void;
  onReview: (stems: string[]) => void;
  onGoLabel: () => void;
};

const SIZES: { key: TrainSettings["model_size"]; title: string; sub: string; tag?: string }[] = [
  { key: "nano", title: "Nano", sub: "Quickest to train. Great for a first try." },
  { key: "small", title: "Small", sub: "Good balance of speed and accuracy.", tag: "Recommended" },
  { key: "medium", title: "Medium", sub: "Most accurate. Takes longer and needs more GPU memory." }
];

const pct = (v: number | null | undefined) => (v === null || v === undefined ? "–" : `${Math.round(v * 100)}%`);

export function TrainView(p: Props) {
  const [size, setSize] = useState<TrainSettings["model_size"]>("small");
  const [epochs, setEpochs] = useState(50);
  const [imgsz, setImgsz] = useState(640);

  const busy = p.latest?.state === "running" || p.autolabel?.state === "running";
  const training = p.latest?.state === "running";
  const s = p.summary;
  const unlabelledTrain = s ? s.splits.train.images - s.splits.train.labelled : 0;

  return (
    <div className="train-view">
      <div className="train-view__inner">
        <div className="train-hero">
          <div>
            <h1>Train a detector on your labels</h1>
            <p>
              Omni-Label fine-tunes a YOLOv11 model (pre-trained on everyday objects) to find <em>your</em> classes, using the
              frames you labelled. It runs on your own machine: nothing is uploaded. Then the model can label the rest of your
              frames for you.
            </p>
          </div>
          <DeviceNote device={p.device} />
        </div>

        <div className="train-grid">
          {/* ── Left: dataset, settings, history ─────────────────────────── */}
          <div className="stack">
            <section className="card">
              <div className="card__head">
                <h2>Your dataset</h2>
                {s && (
                  <span className={`state-pill ${s.ready ? "state-pill--done" : "state-pill--stopped"}`}>
                    {s.ready ? <><Icon name="check" size={13} /> Ready</> : "Not ready yet"}
                  </span>
                )}
              </div>
              <div className="card__body">
                {!s ? (
                  <p className="faint">Loading…</p>
                ) : (
                  <>
                    <div className="checklist">
                      {s.checks.map((c) => (
                        <div key={c.label} className="check">
                          <span className={`check__icon ${c.ok ? "check__icon--ok" : "check__icon--no"}`}>
                            <Icon name={c.ok ? "check" : "x"} size={12} strokeWidth={2.6} />
                          </span>
                          <div>
                            <div>{c.label}</div>
                            <div className="check__detail">{c.detail}</div>
                          </div>
                        </div>
                      ))}
                    </div>
                    <ClassBars summary={s} />
                    {!s.ready && (
                      <button type="button" className="btn btn--block" onClick={p.onGoLabel}>
                        <Icon name="chevronLeft" /> Back to labelling
                      </button>
                    )}
                  </>
                )}
              </div>
            </section>

            <section className="card">
              <div className="card__head">
                <h2>Training settings</h2>
              </div>
              <div className="card__body">
                <div className="field">
                  <span className="field__label">Model size</span>
                  <div className="option-cards">
                    {SIZES.map((o) => (
                      <button
                        key={o.key}
                        type="button"
                        className={`option-card${size === o.key ? " option-card--active" : ""}`}
                        onClick={() => setSize(o.key)}
                        disabled={busy}
                      >
                        <span className="option-card__title">{o.title}</span>
                        <span className="option-card__sub">{o.sub}</span>
                        {o.tag && <span className="option-card__tag">{o.tag}</span>}
                      </button>
                    ))}
                  </div>
                </div>
                <div className="field">
                  <span className="field__label">Epochs</span>
                  <span className="field__help">One epoch is one pass over all your training frames. More epochs can learn more, and training stops early once it stops improving.</span>
                  <div className="range-row">
                    <input type="range" min={10} max={200} step={5} value={epochs} onChange={(e) => setEpochs(Number(e.target.value))} disabled={busy} aria-label="Epochs" />
                    <span className="range-row__value">{epochs}</span>
                  </div>
                  <div className="presets">
                    {[25, 50, 100].map((n) => (
                      <button key={n} type="button" className="btn btn--sm" onClick={() => setEpochs(n)} disabled={busy}>
                        {n}
                      </button>
                    ))}
                  </div>
                </div>
                <details className="disclosure">
                  <summary>
                    <span className="field__label">Advanced</span>
                    <span className="chev"><Icon name="chevronRight" size={14} /></span>
                  </summary>
                  <div className="field">
                    <span className="field__label" style={{ fontWeight: 500 }}>Image size</span>
                    <span className="field__help">Frames are resized to this many pixels for training. Bigger helps with small objects but is slower.</span>
                    <div className="segmented">
                      {[480, 640, 960].map((n) => (
                        <button key={n} type="button" className={`segmented__btn${imgsz === n ? " segmented__btn--active" : ""}`} onClick={() => setImgsz(n)} disabled={busy}>
                          {n}px
                        </button>
                      ))}
                    </div>
                  </div>
                </details>

                {training ? (
                  <button type="button" className="btn btn--danger btn--lg btn--block" onClick={p.stop}>
                    <Icon name="stop" /> Stop training
                  </button>
                ) : (
                  <button
                    type="button"
                    className="btn btn--primary btn--lg btn--block"
                    onClick={() => p.start({ model_size: size, epochs, imgsz })}
                    disabled={!s?.ready || busy || p.starting}
                  >
                    <Icon name="play" /> {p.starting ? "Starting…" : "Train model"}
                  </button>
                )}
                {p.actionError && <div className="banner-error">{p.actionError}</div>}
              </div>
            </section>

            {p.runs.length > 0 && (
              <section className="card">
                <div className="card__head">
                  <h2>Past runs</h2>
                  <span className="faint" style={{ fontSize: 12 }}>Click to view</span>
                </div>
                <div className="card__body" style={{ padding: "10px 8px" }}>
                  <table className="runs-table">
                    <thead>
                      <tr>
                        <th>Started</th>
                        <th>Model</th>
                        <th>Epochs</th>
                        <th>Score</th>
                      </tr>
                    </thead>
                    <tbody>
                      {p.runs.map((r) => (
                        <tr
                          key={r.run}
                          className={(p.shown?.run ?? "") === r.run ? "is-current" : ""}
                          onClick={() => p.setViewedRun(r.run === p.latest?.run ? null : r.run)}
                        >
                          <td>{r.started_at ? fmtDate(r.started_at) : r.run}</td>
                          <td style={{ textTransform: "capitalize" }}>{r.model_size ?? "–"}</td>
                          <td className="num">{r.epochs ?? "–"}</td>
                          <td className="num">{r.state === "running" ? "training…" : pct(r.map50)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </section>
            )}
          </div>

          {/* ── Right: the run ───────────────────────────────────────────── */}
          <div className="stack">
            {!p.shown || p.shown.state === "idle" ? (
              <HowItWorks />
            ) : (
              <RunPanel
                run={p.shown}
                isLatest={!p.viewedRun || p.viewedRun === p.latest?.run}
                onStop={p.stop}
                onBackToLatest={() => p.setViewedRun(null)}
              />
            )}
            {p.shown?.state === "done" && p.shown.weights && (!p.viewedRun || p.viewedRun === p.latest?.run) && (
              <AutolabelCard
                run={p.shown}
                unlabelled={unlabelledTrain}
                autolabel={p.autolabel}
                busy={busy}
                runAutolabel={p.runAutolabel}
                onReview={p.onReview}
              />
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

function DeviceNote({ device }: { device: DeviceInfo | null }) {
  if (!device) return <span className="device faint"><Icon name="cpu" /> Checking for a GPU…</span>;
  if (!device.installed)
    return (
      <span className="device" style={{ color: "#fcd06b" }}>
        <Icon name="alert" /> Training environment not installed. Run install.sh first.
      </span>
    );
  return device.available ? (
    <span className="device"><Icon name="cpu" /> Training on <strong style={{ color: "var(--text)" }}>{device.name}</strong></span>
  ) : (
    <span className="device" style={{ color: "#fcd06b" }}>
      <Icon name="alert" /> No GPU found: training will use the CPU and be slow.
    </span>
  );
}

function ClassBars({ summary }: { summary: TrainingSummary }) {
  const counts = summary.splits.train.per_class;
  const max = Math.max(1, ...counts);
  const missing = summary.classes.filter((_, i) => (counts[i] ?? 0) === 0);
  return (
    <div>
      <div className="eyebrow" style={{ marginBottom: 10 }}>Boxes per class (train)</div>
      <div className="class-bars">
        {summary.classes.map((name, i) => (
          <div key={name} className="class-bar" title={`${counts[i] ?? 0} ${name} boxes in training frames`}>
            <span className="class-bar__name">
              <span className="swatch" style={{ background: getClassColor(i) }} />
              {name}
            </span>
            <span className="class-bar__track">
              <span className="class-bar__fill" style={{ display: "block", width: `${((counts[i] ?? 0) / max) * 100}%`, background: CLASS_COLORS[i % CLASS_COLORS.length] }} />
            </span>
            <span className="class-bar__value">{counts[i] ?? 0}</span>
          </div>
        ))}
      </div>
      {missing.length > 0 && (
        <div className="callout callout--warning" style={{ marginTop: 12 }}>
          <Icon name="alert" />
          <span>
            <strong>{missing.join(", ")}</strong> {missing.length === 1 ? "has" : "have"} no boxes yet, so the model can&apos;t learn{" "}
            {missing.length === 1 ? "it" : "them"}. Label a few, or train without {missing.length === 1 ? "it" : "them"}.
          </span>
        </div>
      )}
    </div>
  );
}

function HowItWorks() {
  return (
    <section className="card">
      <div className="card__head">
        <h2>How it works</h2>
      </div>
      <div className="card__body">
        <div className="how-steps">
          <div className="how-step">
            <div className="how-step__num">1</div>
            <h3>Label a few frames</h3>
            <p>Draw boxes on at least 10 training and 3 validation frames. More, and more varied, frames make a better model.</p>
          </div>
          <div className="how-step">
            <div className="how-step__num">2</div>
            <h3>Train</h3>
            <p>Watch the score climb epoch by epoch. Validation frames are never trained on, so the score is honest.</p>
          </div>
          <div className="how-step">
            <div className="how-step__num">3</div>
            <h3>Auto-label the rest</h3>
            <p>Your model draws boxes on the frames you haven&apos;t labelled. Review and fix them, then train again.</p>
          </div>
        </div>
      </div>
    </section>
  );
}

function RunPanel({ run, isLatest, onStop, onBackToLatest }: { run: RunStatus; isLatest: boolean; onStop: () => void; onBackToLatest: () => void }) {
  const history = run.history ?? [];
  const epochs = history.map((r) => r.epoch);
  const total = run.epochs ?? 0;
  const best = run.best;
  const latestRow = history[history.length - 1];
  const shownRow = run.state === "running" ? latestRow : best ?? latestRow;
  const preparing = run.state === "running" && (run.progress ?? 0) === 0;
  const hasExamples = run.files?.includes("val_batch0_pred.jpg") && run.files?.includes("val_batch0_labels.jpg");
  const prFile = run.files?.find((f) => f === "BoxPR_curve.png" || f === "PR_curve.png");
  const [showTable, setShowTable] = useState(false);

  return (
    <section className="card">
      <div className="card__head">
        <div className="run-head">
          <StatePill state={run.state} />
          <div>
            <h2>{run.state === "running" ? "Training your model" : run.state === "done" ? "Your model is ready" : "Training run"}</h2>
            <div className="run-meta">
              {run.run} · {cap(run.model_size)} · {run.train_frames ?? "?"} train / {run.val_frames ?? "?"} val frames
            </div>
          </div>
        </div>
        {!isLatest ? (
          <button type="button" className="btn btn--sm" onClick={onBackToLatest}>Back to latest</button>
        ) : run.state === "running" ? (
          <button type="button" className="btn btn--sm btn--danger" onClick={onStop}><Icon name="stop" size={13} /> Stop</button>
        ) : null}
      </div>
      <div className="card__body">
        {run.state === "running" && (
          <div className="progress-block">
            <div className="progress-block__row">
              <span>
                {preparing ? (
                  <strong>Getting ready: loading the starting model and caching frames…</strong>
                ) : (
                  <>
                    Epoch <strong className="num">{Math.min(total, (run.epochs_done ?? 0) + 1)}</strong> of <span className="num">{total}</span>
                  </>
                )}
              </span>
              <span className="num">{run.eta ? `about ${fmtDuration(run.eta)} left` : `${fmtDuration(run.elapsed ?? 0)} elapsed`}</span>
            </div>
            <div className="bar bar--lg">
              <div className="bar__fill" style={{ width: `${Math.max(1.5, (run.progress ?? 0) * 100)}%` }} />
            </div>
          </div>
        )}

        {run.state === "done" && best && (
          <div className="callout callout--good">
            <Icon name="check" />
            <span>
              Best epoch <span className="num">{best.epoch}</span>: detection score <strong className="num">{pct(best.map50)}</strong> on{" "}
              {run.val_frames ?? "your"} validation frames the model never trained on.
              {run.stopped_early && " Training stopped early because the score had stopped improving."} Trained in {fmtDuration(run.elapsed ?? 0)}.
            </span>
          </div>
        )}
        {run.state === "failed" && (
          <>
            <div className="callout callout--critical">
              <Icon name="alert" />
              <span>Training stopped with an error. The last lines of the log are below. Running out of GPU memory is common: try a smaller model or image size.</span>
            </div>
            <pre className="code">{(run.log_tail ?? []).join("\n")}</pre>
          </>
        )}
        {(run.state === "stopped" || run.state === "interrupted") && (
          <div className="callout callout--warning">
            <Icon name="alert" />
            <span>{run.state === "stopped" ? "You stopped this run." : "This run was cut short (the app was restarted while it trained)."} {run.weights ? "The best model so far was still saved." : ""}</span>
          </div>
        )}

        {history.length > 0 && (
          <>
            <div className="metric-grid">
              <Metric hero label="Detection score" sub="mAP50" value={pct(shownRow?.map50)} help="Finds objects and boxes them at least half right. 100% is perfect." />
              <Metric label="Strict score" sub="mAP50-95" value={pct(shownRow?.map50_95)} help="Same, but rewards tight, precise boxes." />
              <Metric label="Precision" value={pct(shownRow?.precision)} help="When it draws a box, how often it's right." />
              <Metric label="Recall" value={pct(shownRow?.recall)} help="Of all your labelled objects, how many it finds." />
            </div>
            <div className="charts">
              <MetricChart
                title="Scores"
                epochs={epochs}
                totalEpochs={total}
                yMax={1}
                format={(v) => `${Math.round(v * 100)}%`}
                series={[
                  { key: "map50", label: "Detection (mAP50)", color: CLASS_COLORS[0], values: history.map((r) => r.map50) },
                  { key: "map50_95", label: "Strict (mAP50-95)", color: CLASS_COLORS[1], values: history.map((r) => r.map50_95) }
                ]}
              />
              <MetricChart
                title="Box loss (lower is better)"
                epochs={epochs}
                totalEpochs={total}
                format={(v) => v.toFixed(2)}
                series={[
                  { key: "train", label: "Training", color: CLASS_COLORS[2], values: history.map((r) => r.train_box_loss) },
                  { key: "val", label: "Validation", color: CLASS_COLORS[3], values: history.map((r) => r.val_box_loss) }
                ]}
              />
            </div>
            <details className="disclosure" open={showTable} onToggle={(e) => setShowTable((e.target as HTMLDetailsElement).open)}>
              <summary>
                <span className="field__label">Every epoch as a table</span>
                <span className="chev"><Icon name="chevronRight" size={14} /></span>
              </summary>
              {showTable && (
                <div className="table-scroll">
                  <table className="data-table">
                    <thead>
                      <tr><th>Epoch</th><th>mAP50</th><th>mAP50-95</th><th>Precision</th><th>Recall</th><th>Train loss</th><th>Val loss</th></tr>
                    </thead>
                    <tbody>
                      {history.map((r) => (
                        <tr key={r.epoch}>
                          <td>{r.epoch}</td><td>{pct(r.map50)}</td><td>{pct(r.map50_95)}</td><td>{pct(r.precision)}</td><td>{pct(r.recall)}</td>
                          <td>{r.train_box_loss?.toFixed(3) ?? "–"}</td><td>{r.val_box_loss?.toFixed(3) ?? "–"}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </details>
          </>
        )}

        {run.run && run.files?.includes("test_predictions.json") && run.state !== "running" ? (
          <TestPreview run={run.run} runClasses={run.classes ?? []} minConf={run.recommended_conf ?? 0.25} />
        ) : hasExamples && run.run && (
          <div>
            <div className="eyebrow" style={{ marginBottom: 10 }}>Validation frames: your labels vs. the model</div>
            <div className="examples">
              <figure className="example">
                <img src={runFileUrl(run.run, "val_batch0_labels.jpg")} alt="Validation frames with your labels" />
                <figcaption>Your labels</figcaption>
              </figure>
              <figure className="example">
                <img src={runFileUrl(run.run, "val_batch0_pred.jpg")} alt="The same validation frames with the model's predicted boxes" />
                <figcaption>The model&apos;s predictions (with confidence)</figcaption>
              </figure>
            </div>
          </div>
        )}

        {run.weights && run.state !== "running" && (
          <div>
            <div className="eyebrow" style={{ marginBottom: 8 }}>Saved model</div>
            <div className="path-row">
              <code title={run.weights}>{run.weights}</code>
              <button type="button" className="btn btn--sm" onClick={() => void navigator.clipboard?.writeText(run.weights ?? "")}>
                <Icon name="copy" size={13} /> Copy path
              </button>
            </div>
          </div>
        )}

        {run.state === "done" && run.run && (run.files?.includes("confusion_matrix_normalized.png") || prFile) && (
          <details className="disclosure">
            <summary>
              <span className="field__label">More plots</span>
              <span className="chev"><Icon name="chevronRight" size={14} /></span>
            </summary>
            <div className="examples">
              {run.files?.includes("confusion_matrix_normalized.png") && (
                <figure className="example">
                  <img src={runFileUrl(run.run, "confusion_matrix_normalized.png")} alt="Normalized confusion matrix" />
                  <figcaption>Confusion matrix: which classes get mixed up</figcaption>
                </figure>
              )}
              {prFile && (
                <figure className="example">
                  <img src={runFileUrl(run.run, prFile)} alt="Precision-recall curve" />
                  <figcaption>Precision–recall curve per class</figcaption>
                </figure>
              )}
            </div>
          </details>
        )}
      </div>
    </section>
  );
}

function TestPreview({ run, runClasses, minConf }: { run: string; runClasses: string[]; minConf: number }) {
  const [data, setData] = useState<TestPredictions | null>(null);
  const [i, setI] = useState(0);
  const [mode, setMode] = useState<"both" | "model" | "labels">("both");
  const [truth, setTruth] = useState<{ cls: number; x: number; y: number; w: number; h: number }[]>([]);

  useEffect(() => {
    setI(0);
    getTestPredictions(run).then(setData).catch(() => setData(null));
  }, [run]);

  const frame = data?.frames[i];
  useEffect(() => {
    if (!frame) return;
    const stem = frame.file.replace(/\.[^.]+$/, "");
    getLabelFile("test", stem)
      .then((text) =>
        setTruth(
          text
            .split("\n")
            .map((l) => l.trim().split(/\s+/).map(Number))
            .filter((p) => p.length === 5 && p.every((n) => !Number.isNaN(n)))
            .map(([cls, x, y, w, h]) => ({ cls, x, y, w, h }))
        )
      )
      .catch(() => setTruth([]));
  }, [frame]);

  if (!data || !frame) return null;
  const n = data.frames.length;
  const modelBoxes = frame.boxes.filter((b) => b.conf >= minConf);
  const showModel = mode !== "labels";
  const showTruth = mode !== "model";
  const place = (b: { x: number; y: number; w: number; h: number }) => ({
    left: `${(b.x - b.w / 2) * 100}%`,
    top: `${(b.y - b.h / 2) * 100}%`,
    width: `${b.w * 100}%`,
    height: `${b.h * 100}%`
  });

  return (
    <div>
      <div className="preview__head">
        <div>
          <div className="eyebrow">Test frames</div>
          <div className="faint" style={{ fontSize: 12, marginTop: 2 }}>Never used for training or validation: the honest check.</div>
        </div>
        <div className="preview__nav">
          <div className="segmented">
            {(["both", "model", "labels"] as const).map((m) => (
              <button key={m} type="button" className={`segmented__btn${mode === m ? " segmented__btn--active" : ""}`} onClick={() => setMode(m)}>
                {m === "both" ? "Both" : m === "model" ? "Model" : "Your labels"}
              </button>
            ))}
          </div>
          <button type="button" className="btn btn--icon btn--sm" onClick={() => setI((i - 1 + n) % n)} aria-label="Previous test frame">
            <Icon name="chevronLeft" size={14} />
          </button>
          <span className="num faint" style={{ fontSize: 12, minWidth: 40, textAlign: "center" }}>{i + 1}/{n}</span>
          <button type="button" className="btn btn--icon btn--sm" onClick={() => setI((i + 1) % n)} aria-label="Next test frame">
            <Icon name="chevronRight" size={14} />
          </button>
        </div>
      </div>
      <div className="preview__stage">
        <img src={getImageUrl("test", frame.file)} alt={`Test frame ${frame.file}`} />
        {showTruth &&
          truth.map((b, k) => (
            <div key={`t${k}`} className="pbox pbox--truth" style={{ ...place(b), borderColor: "rgba(255,255,255,0.85)" }}>
              {mode === "labels" && <span className="pbox__tag">{runClasses[b.cls] ?? `class ${b.cls}`}</span>}
            </div>
          ))}
        {showModel &&
          modelBoxes.map((b, k) => (
            <div key={`m${k}`} className="pbox" style={{ ...place(b), borderColor: getClassColor(b.cls) }}>
              <span className="pbox__tag" style={{ background: getClassColor(b.cls) }}>
                {runClasses[b.cls] ?? `class ${b.cls}`} {Math.round(b.conf * 100)}%
              </span>
            </div>
          ))}
      </div>
      <div className="preview__foot">
        <span><span className="key-solid" />Model: {modelBoxes.length} box{modelBoxes.length === 1 ? "" : "es"} above {Math.round(minConf * 100)}% confidence</span>
        <span><span className="key-dashed" />Your labels: {truth.length} box{truth.length === 1 ? "" : "es"}</span>
      </div>
    </div>
  );
}

function AutolabelCard({
  run,
  unlabelled,
  autolabel,
  busy,
  runAutolabel,
  onReview
}: {
  run: RunStatus;
  unlabelled: number;
  autolabel: AutolabelStatus | null;
  busy: boolean;
  runAutolabel: (run: string | undefined, conf: number) => void;
  onReview: (stems: string[]) => void;
}) {
  const recommended = run.recommended_conf ?? 0.25;
  const [conf, setConf] = useState(recommended);
  useEffect(() => setConf(recommended), [run.run, recommended]);
  const mine = autolabel && autolabel.run === run.run ? autolabel : null;
  const running = mine?.state === "running";
  const report = mine?.state === "done" ? mine.report : null;
  return (
    <section className="card">
      <div className="card__head">
        <h2>
          <span style={{ display: "inline-flex", alignItems: "center", gap: 8 }}>
            <Icon name="sparkles" /> Let your model label the rest
          </span>
        </h2>
      </div>
      <div className="card__body">
        <p className="muted" style={{ fontSize: 13 }}>
          The model draws boxes on training frames that have no labels yet. Your own labels are never changed, and validation and test
          frames stay hand-labelled so the score stays honest. Review the new boxes, fix any mistakes, then train again.
        </p>
        {running ? (
          <div className="progress-block">
            <div className="progress-block__row">
              <span>Labelling frame <strong className="num">{mine?.done ?? 0}</strong> of <span className="num">{mine?.total ?? "…"}</span></span>
            </div>
            <div className="bar bar--lg">
              <div className="bar__fill" style={{ width: `${mine?.total ? ((mine.done ?? 0) / mine.total) * 100 : 2}%` }} />
            </div>
          </div>
        ) : report ? (
          <div className="callout callout--accent">
            <Icon name="check" />
            <span style={{ flex: 1 }}>
              Labelled <strong className="num">{report.frames_labelled}</strong> of <span className="num">{report.frames_checked}</span> frames with{" "}
              <strong className="num">{report.boxes}</strong> boxes.
              {report.frames_labelled < report.frames_checked && " Frames where it found nothing confident were left empty."}
            </span>
            {report.labelled.length > 0 && (
              <button type="button" className="btn btn--primary btn--sm" onClick={() => onReview(report.labelled.map((l) => l.stem))}>
                Review them <Icon name="chevronRight" size={14} />
              </button>
            )}
          </div>
        ) : null}
        {mine?.state === "failed" && <pre className="code">{(mine.log_tail ?? []).join("\n")}</pre>}

        {!running && (
          <>
            <div className="field">
              <span className="field__label">Minimum confidence</span>
              <span className="field__help">
                Only boxes the model is at least this sure about are kept. Higher means fewer, safer boxes.
                {run.recommended_conf != null && (
                  <>
                    {" "}Recommended for this model: <strong className="num" style={{ color: "var(--text)" }}>{Math.round(run.recommended_conf * 100)}%</strong>, the
                    cut-off that balanced precision and recall best on your validation frames. (Newly trained models are often under-confident, so a high fixed cut-off would hide most of their correct boxes.)
                  </>
                )}
              </span>
              <div className="range-row">
                <input type="range" min={0.05} max={0.9} step={0.01} value={conf} onChange={(e) => setConf(Number(e.target.value))} aria-label="Minimum confidence" />
                <span className="range-row__value">{Math.round(conf * 100)}%</span>
                {Math.abs(conf - recommended) > 0.005 && (
                  <button type="button" className="btn btn--sm btn--ghost" onClick={() => setConf(recommended)}>Reset</button>
                )}
              </div>
            </div>
            <button
              type="button"
              className="btn btn--primary btn--block"
              disabled={busy || unlabelled === 0}
              onClick={() => runAutolabel(run.run, conf)}
            >
              <Icon name="sparkles" />
              {unlabelled === 0 ? "Every training frame already has labels" : `Auto-label ${unlabelled} unlabelled frame${unlabelled === 1 ? "" : "s"}`}
            </button>
          </>
        )}
      </div>
    </section>
  );
}

function Metric({ label, sub, value, help, hero }: { label: string; sub?: string; value: string; help: string; hero?: boolean }) {
  return (
    <div className={`metric${hero ? " metric--hero" : ""}`}>
      <div className="metric__label">
        {label} {sub && <span className="faint mono" style={{ fontSize: 11 }}>{sub}</span>}
      </div>
      <div className="metric__value">{value}</div>
      <div className="metric__help">{help}</div>
    </div>
  );
}

function StatePill({ state }: { state: RunStatus["state"] }) {
  const text = { running: "Training", done: "Finished", failed: "Failed", stopped: "Stopped", interrupted: "Interrupted", idle: "Idle", unknown: "Unknown" }[state];
  return (
    <span className={`state-pill state-pill--${state}`}>
      {state === "running" && <span className="pulse" />}
      {text}
    </span>
  );
}

function cap(s: string | undefined | null) {
  return s ? s.charAt(0).toUpperCase() + s.slice(1) : "–";
}

function fmtDuration(seconds: number): string {
  const s = Math.max(0, Math.round(seconds));
  if (s < 60) return `${s}s`;
  const m = Math.floor(s / 60);
  if (m < 60) return `${m}m ${s % 60}s`;
  return `${Math.floor(m / 60)}h ${m % 60}m`;
}

function fmtDate(ts: number): string {
  return new Date(ts * 1000).toLocaleString(undefined, { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" });
}
