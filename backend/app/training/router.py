"""
Training API: train a YOLOv11 model on the open dataset and auto-label frames with it.

The heavy lifting happens in scripts/3_train.py and scripts/4_autolabel.py, run in the
training venv (.venv-train) as background processes, one job at a time. Progress is read
from what those scripts leave behind:

- results.csv, which Ultralytics appends after every epoch (metrics history)
- the job's log file (progress within the current epoch, and errors)
- omni_job.json, our own small record of each job (settings, state, timings)

so the status survives a page reload, and finished runs can be browsed later.
"""
from __future__ import annotations

import csv
import json
import os
import re
import subprocess
import sys
import threading
import time
from datetime import datetime
from pathlib import Path
from typing import Literal

from fastapi import APIRouter, HTTPException, status
from fastapi.responses import FileResponse
from pydantic import BaseModel, Field

from app.dataset.root import get_effective_dataset_root

REPO_ROOT = Path(__file__).resolve().parents[3]
RUNS_DIR = REPO_ROOT / "runs"
TRAIN_SCRIPT = REPO_ROOT / "scripts" / "3_train.py"
AUTOLABEL_SCRIPT = REPO_ROOT / "scripts" / "4_autolabel.py"
JOB_FILE = "omni_job.json"

IMAGE_EXTENSIONS = frozenset({".jpg", ".jpeg", ".png", ".bmp", ".tif", ".tiff"})
SPLITS = ("train", "val", "test")

# Plain-language model sizes shown in the UI.
MODEL_SIZES = {
    "nano": "yolo11n.pt",
    "small": "yolo11s.pt",
    "medium": "yolo11m.pt",
}

# Minimum labelled frames before training is allowed. YOLO needs some validation
# frames to score itself, and very few training frames gives a meaningless model.
MIN_TRAIN_FRAMES = 10
MIN_VAL_FRAMES = 3

# Files from a run folder the UI may show. Ultralytics' names differ slightly between
# versions, so the UI asks for whichever of these exist.
RUN_FILES = (
    "results.png",
    "confusion_matrix_normalized.png",
    "BoxPR_curve.png",
    "PR_curve.png",
    "val_batch0_pred.jpg",
    "val_batch0_labels.jpg",
    "val_batch1_pred.jpg",
    "val_batch1_labels.jpg",
    "labels.jpg",
)

_ANSI = re.compile(r"\x1b\[[0-9;]*[A-Za-z]")
# Ultralytics' per-batch progress line, e.g. "   3/50   2.1G   1.23 ...   12/16 [00:03<00:01"
_EPOCH_PROGRESS = re.compile(r"^\s*(\d+)/(\d+)\s+\S+G\b.*?(\d+)/(\d+)\s+\[")
_AUTOLABEL_PROGRESS = re.compile(r"\[PROGRESS\] (\d+)/(\d+)")


# ── Helpers ─────────────────────────────────────────────────────────────────────


def _train_python() -> Path | None:
    for rel in (".venv-train/bin/python", ".venv-train/Scripts/python.exe"):
        candidate = REPO_ROOT / rel
        if candidate.exists():
            return candidate
    return None


def _read_classes(root: Path) -> list[str]:
    path = root / "classes.txt"
    if not path.is_file():
        return []
    return [ln.strip() for ln in path.read_text(encoding="utf-8").splitlines() if ln.strip()]


def _dataset_summary(root: Path) -> dict:
    classes = _read_classes(root)
    splits: dict[str, dict] = {}
    for split in SPLITS:
        img_dir = root / "images" / split
        lbl_dir = root / "labels" / split
        images = [p for p in img_dir.iterdir() if p.suffix.lower() in IMAGE_EXTENSIONS] if img_dir.is_dir() else []
        labelled = 0
        boxes = 0
        per_class = [0] * len(classes)
        for img in images:
            lbl = lbl_dir / f"{img.stem}.txt"
            if not lbl.is_file():
                continue
            lines = [ln.split() for ln in lbl.read_text(encoding="utf-8").splitlines() if ln.strip()]
            if not lines:
                continue
            labelled += 1
            for parts in lines:
                boxes += 1
                try:
                    cid = int(parts[0])
                except (ValueError, IndexError):
                    continue
                if 0 <= cid < len(per_class):
                    per_class[cid] += 1
        splits[split] = {"images": len(images), "labelled": labelled, "boxes": boxes, "per_class": per_class}

    checks = [
        {
            "ok": splits["train"]["labelled"] >= MIN_TRAIN_FRAMES,
            "label": f"At least {MIN_TRAIN_FRAMES} labelled training frames",
            "detail": f"{splits['train']['labelled']} of {splits['train']['images']} labelled",
        },
        {
            "ok": splits["val"]["labelled"] >= MIN_VAL_FRAMES,
            "label": f"At least {MIN_VAL_FRAMES} labelled validation frames",
            "detail": f"{splits['val']['labelled']} of {splits['val']['images']} labelled",
        },
        {
            "ok": any(n > 0 for n in (splits["train"]["per_class"] or [0])),
            "label": "At least one class has boxes",
            "detail": f"{sum(1 for n in splits['train']['per_class'] if n > 0)} of {len(classes)} classes used",
        },
    ]
    return {"classes": classes, "splits": splits, "checks": checks, "ready": all(c["ok"] for c in checks)}


_gpu_cache: dict | None = None


def _gpu_info() -> dict:
    """Ask the training venv which device training will use (cached, it takes a few seconds)."""
    global _gpu_cache
    if _gpu_cache is not None:
        return _gpu_cache
    py = _train_python()
    if py is None:
        _gpu_cache = {"available": False, "name": None, "installed": False}
        return _gpu_cache
    code = "import torch; print(torch.cuda.get_device_name(0) if torch.cuda.is_available() else '')"
    try:
        out = subprocess.run([str(py), "-c", code], capture_output=True, text=True, timeout=60).stdout.strip()
        _gpu_cache = {"available": bool(out), "name": out or None, "installed": True}
    except (OSError, subprocess.TimeoutExpired):
        _gpu_cache = {"available": False, "name": None, "installed": True}
    return _gpu_cache


def _read_results_csv(run_dir: Path) -> list[dict]:
    path = run_dir / "results.csv"
    if not path.is_file():
        return []
    rows: list[dict] = []
    try:
        with path.open(newline="", encoding="utf-8") as f:
            for raw in csv.DictReader(f):
                row = {k.strip(): (v.strip() if isinstance(v, str) else v) for k, v in raw.items() if k}

                def num(key: str) -> float | None:
                    try:
                        return float(row[key])
                    except (KeyError, TypeError, ValueError):
                        return None

                rows.append({
                    "epoch": int(float(row.get("epoch", len(rows) + 1))),
                    "precision": num("metrics/precision(B)"),
                    "recall": num("metrics/recall(B)"),
                    "map50": num("metrics/mAP50(B)"),
                    "map50_95": num("metrics/mAP50-95(B)"),
                    "train_box_loss": num("train/box_loss"),
                    "train_cls_loss": num("train/cls_loss"),
                    "val_box_loss": num("val/box_loss"),
                    "val_cls_loss": num("val/cls_loss"),
                    "time": num("time"),
                })
    except (OSError, csv.Error):
        return []
    return rows


def _best_row(history: list[dict]) -> dict | None:
    """Ultralytics picks best.pt by fitness = 0.1 * mAP50 + 0.9 * mAP50-95."""
    scored = [r for r in history if r["map50"] is not None and r["map50_95"] is not None]
    if not scored:
        return None
    return max(scored, key=lambda r: 0.1 * r["map50"] + 0.9 * r["map50_95"])


def _log_tail(path: Path, max_bytes: int = 24_000) -> list[str]:
    """Last lines of a log, with progress-bar redraws (carriage returns) collapsed."""
    if not path.is_file():
        return []
    with path.open("rb") as f:
        f.seek(0, 2)
        size = f.tell()
        f.seek(max(0, size - max_bytes))
        text = f.read().decode("utf-8", errors="replace")
    lines: list[str] = []
    for line in text.split("\n"):
        redraws = [seg for seg in line.split("\r") if seg.strip()]
        visible = _ANSI.sub("", redraws[-1]).rstrip() if redraws else ""
        if visible:
            lines.append(visible)
    return lines


def _last_progress_line(path: Path, pattern: re.Pattern) -> re.Match | None:
    if not path.is_file():
        return None
    with path.open("rb") as f:
        f.seek(0, 2)
        size = f.tell()
        f.seek(max(0, size - 8_000))
        text = _ANSI.sub("", f.read().decode("utf-8", errors="replace"))
    for chunk in reversed(re.split(r"[\r\n]", text)):
        m = pattern.search(chunk)
        if m:
            return m
    return None


# ── Jobs ────────────────────────────────────────────────────────────────────────


class _Job:
    """A background process (training or auto-labelling) and its record on disk."""

    def __init__(self, kind: str, run_dir: Path, meta: dict, cmd: list[str]):
        self.kind = kind
        self.run_dir = run_dir
        self.meta = meta
        self.log_path = run_dir / ("train.log" if kind == "train" else "autolabel.log")
        run_dir.mkdir(parents=True, exist_ok=True)
        self._write_meta()
        log = self.log_path.open("wb")
        kwargs: dict = {"cwd": str(REPO_ROOT), "stdout": log, "stderr": subprocess.STDOUT, "stdin": subprocess.DEVNULL}
        if sys.platform != "win32":
            kwargs["start_new_session"] = True
        env = dict(os.environ, PYTHONUNBUFFERED="1", YOLO_AUTOINSTALL="False")
        self.proc = subprocess.Popen(cmd, env=env, **kwargs)
        log.close()
        threading.Thread(target=self._wait, daemon=True).start()

    def _write_meta(self) -> None:
        (self.run_dir / JOB_FILE if self.kind == "train" else self.run_dir / "omni_autolabel.json").write_text(
            json.dumps(self.meta, indent=2), encoding="utf-8"
        )

    def _wait(self) -> None:
        code = self.proc.wait()
        self.meta["finished_at"] = time.time()
        self.meta["returncode"] = code
        if self.meta.get("state") != "stopped":
            self.meta["state"] = "done" if code == 0 else "failed"
        self._write_meta()

    def running(self) -> bool:
        return self.proc.poll() is None

    def stop(self) -> None:
        self.meta["state"] = "stopped"
        self._write_meta()
        self.proc.terminate()
        try:
            self.proc.wait(timeout=10)
        except subprocess.TimeoutExpired:
            self.proc.kill()


_lock = threading.Lock()
_job: _Job | None = None


def _busy() -> _Job | None:
    return _job if _job is not None and _job.running() else None


def stop_running_job() -> None:
    """Called when the backend shuts down, so a training run doesn't keep using the GPU unseen."""
    job = _busy()
    if job is not None:
        job.stop()


def _load_run(run_dir: Path) -> dict | None:
    path = run_dir / JOB_FILE
    if not path.is_file():
        return None
    try:
        meta = json.loads(path.read_text(encoding="utf-8"))
    except (OSError, json.JSONDecodeError):
        return None
    # A run still marked "running" with no live process was cut short (backend restarted).
    live = _job is not None and _job.kind == "train" and _job.run_dir == run_dir and _job.running()
    if meta.get("state") == "running" and not live:
        meta["state"] = "interrupted"
    return meta


def _latest_run_dir() -> Path | None:
    if not RUNS_DIR.is_dir():
        return None
    runs = [p for p in RUNS_DIR.iterdir() if (p / JOB_FILE).is_file()]
    return max(runs, key=lambda p: (p / JOB_FILE).stat().st_mtime) if runs else None


def _run_status(run_dir: Path) -> dict:
    meta = _load_run(run_dir) or {}
    history = _read_results_csv(run_dir)
    total = int(meta.get("epochs") or 0)
    state = meta.get("state", "unknown")

    # Fractional progress inside the current epoch, from the live log.
    epoch_fraction = None
    if state == "running":
        m = _last_progress_line(run_dir / "train.log", _EPOCH_PROGRESS)
        if m:
            ep, _, batch, batches = (int(g) for g in m.groups())
            epoch_fraction = (ep - 1) + (batch / batches if batches else 0)
    done_epochs = history[-1]["epoch"] if history else 0
    progress = max(done_epochs, epoch_fraction or 0) / total if total else 0

    now = time.time()
    started = meta.get("started_at")
    finished = meta.get("finished_at")
    elapsed = ((finished or now) - started) if started else None
    # Time left from the measured seconds per epoch (results.csv "time" is cumulative), which
    # leaves out the one-off setup before epoch 1. Needs two finished epochs.
    eta = None
    timed = [r for r in history if r["time"] is not None]
    if state == "running" and len(timed) >= 2 and total:
        per_epoch = (timed[-1]["time"] - timed[0]["time"]) / (len(timed) - 1)
        eta = max(0.0, (total - max(done_epochs, epoch_fraction or 0)) * per_epoch)

    recommended_conf = None
    try:
        recommended_conf = json.loads((run_dir / "recommended_conf.json").read_text(encoding="utf-8")).get("conf")
    except (OSError, ValueError):
        pass
    files = [name for name in RUN_FILES if (run_dir / name).is_file()]
    if (run_dir / "test_predictions.json").is_file():
        files.append("test_predictions.json")
    best = _best_row(history)
    weights = run_dir / "weights" / "best.pt"
    log = _log_tail(run_dir / "train.log")
    return {
        "run": run_dir.name,
        "state": state,
        "model_size": meta.get("model_size"),
        "epochs": total,
        "imgsz": meta.get("imgsz"),
        "classes": meta.get("classes", []),
        "train_frames": meta.get("train_frames"),
        "val_frames": meta.get("val_frames"),
        "started_at": started,
        "finished_at": finished,
        "elapsed": elapsed,
        "eta": eta,
        "progress": min(1.0, progress),
        "epochs_done": done_epochs,
        "history": history,
        "best": best,
        "weights": str(weights.relative_to(REPO_ROOT)) if weights.is_file() else None,
        "files": files,
        "log_tail": log[-12:],
        "stopped_early": state == "done" and total > 0 and 0 < done_epochs < total,
        "recommended_conf": recommended_conf,
    }


# ── API ─────────────────────────────────────────────────────────────────────────


class TrainRequest(BaseModel):
    model_size: Literal["nano", "small", "medium"] = "small"
    epochs: int = Field(50, ge=5, le=500)
    imgsz: int = Field(640, ge=320, le=1280)


class AutolabelRequest(BaseModel):
    run: str | None = None
    conf: float = Field(0.4, ge=0.05, le=0.95)


def _safe_run_dir(name: str) -> Path:
    if not re.fullmatch(r"[A-Za-z0-9._-]+", name or "") or name.startswith("."):
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Invalid run name.")
    path = RUNS_DIR / name
    if not path.is_dir():
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Run not found.")
    return path


def _require_root() -> Path:
    root = get_effective_dataset_root()
    if root is None:
        raise HTTPException(status_code=status.HTTP_503_SERVICE_UNAVAILABLE, detail="Dataset not configured.")
    return root


def _require_train_python() -> Path:
    py = _train_python()
    if py is None:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="The training environment isn't installed. Run install.sh (or install.bat) first.",
        )
    return py


def build_training_router() -> APIRouter:
    router = APIRouter(prefix="/api/v1/training", tags=["training"])

    @router.get("/summary")
    def summary() -> dict:
        root = _require_root()
        busy = _busy()
        return {**_dataset_summary(root), "busy": busy.kind if busy else None}

    @router.get("/device")
    def device() -> dict:
        """Which device training will use. Slow the first time (it imports torch), then cached."""
        return _gpu_info()

    @router.post("/start")
    def start(req: TrainRequest) -> dict:
        global _job
        root = _require_root()
        py = _require_train_python()
        with _lock:
            if _busy():
                raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail="A job is already running.")
            info = _dataset_summary(root)
            if not info["ready"]:
                missing = "; ".join(c["label"] for c in info["checks"] if not c["ok"])
                raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=f"Not ready to train: {missing}.")
            name = datetime.now().strftime("run-%Y%m%d-%H%M%S")
            run_dir = RUNS_DIR / name
            meta = {
                "kind": "train",
                "state": "running",
                "model_size": req.model_size,
                "model": MODEL_SIZES[req.model_size],
                "epochs": req.epochs,
                "imgsz": req.imgsz,
                "dataset": str(root),
                "classes": info["classes"],
                "train_frames": info["splits"]["train"]["labelled"],
                "val_frames": info["splits"]["val"]["labelled"],
                "started_at": time.time(),
            }
            cmd = [
                str(py), str(TRAIN_SCRIPT),
                "--model", MODEL_SIZES[req.model_size],
                "--epochs", str(req.epochs),
                "--imgsz", str(req.imgsz),
                "--name", name,
                "--dataset", str(root),
            ]
            _job = _Job("train", run_dir, meta, cmd)
        return _run_status(run_dir)

    @router.get("/status")
    def run_status() -> dict:
        run_dir = _latest_run_dir()
        if run_dir is None:
            return {"state": "idle"}
        return _run_status(run_dir)

    @router.post("/stop")
    def stop() -> dict:
        job = _busy()
        if job is None:
            raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail="Nothing is running.")
        job.stop()
        return {"stopped": job.kind}

    @router.get("/runs")
    def list_runs() -> list[dict]:
        if not RUNS_DIR.is_dir():
            return []
        out = []
        for run_dir in RUNS_DIR.iterdir():
            meta = _load_run(run_dir)
            if meta is None:
                continue
            best = _best_row(_read_results_csv(run_dir))
            out.append({
                "run": run_dir.name,
                "state": meta.get("state"),
                "model_size": meta.get("model_size"),
                "epochs": meta.get("epochs"),
                "started_at": meta.get("started_at"),
                "map50": best["map50"] if best else None,
            })
        return sorted(out, key=lambda r: r["started_at"] or 0, reverse=True)

    @router.get("/runs/{run}")
    def get_run(run: str) -> dict:
        return _run_status(_safe_run_dir(run))

    @router.get("/runs/{run}/files/{filename}")
    def run_file(run: str, filename: str) -> FileResponse:
        run_dir = _safe_run_dir(run)
        if filename not in RUN_FILES or not (run_dir / filename).is_file():
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="File not found.")
        return FileResponse(run_dir / filename)

    @router.get("/runs/{run}/test-predictions")
    def test_predictions(run: str) -> dict:
        path = _safe_run_dir(run) / "test_predictions.json"
        if not path.is_file():
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="No test predictions for this run.")
        try:
            return json.loads(path.read_text(encoding="utf-8"))
        except (OSError, json.JSONDecodeError) as e:
            raise HTTPException(status_code=status.HTTP_500_INTERNAL_SERVER_ERROR, detail=str(e)) from e

    @router.post("/autolabel")
    def autolabel(req: AutolabelRequest) -> dict:
        global _job
        root = _require_root()
        py = _require_train_python()
        with _lock:
            if _busy():
                raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail="A job is already running.")
            run_dir = _safe_run_dir(req.run) if req.run else _latest_run_dir()
            weights = run_dir / "weights" / "best.pt" if run_dir else None
            if weights is None or not weights.is_file():
                raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Train a model first.")
            meta = {"kind": "autolabel", "state": "running", "run": run_dir.name, "conf": req.conf, "started_at": time.time()}
            cmd = [
                str(py), str(AUTOLABEL_SCRIPT),
                "--weights", str(weights),
                "--dataset", str(root),
                "--conf", str(req.conf),
                "--report", str(run_dir / "autolabel_report.json"),
            ]
            (run_dir / "autolabel_report.json").unlink(missing_ok=True)
            _job = _Job("autolabel", run_dir, meta, cmd)
        return {"state": "running", "run": run_dir.name}

    @router.get("/autolabel/status")
    def autolabel_status() -> dict:
        job = _job if _job is not None and _job.kind == "autolabel" else None
        if job is None:
            return {"state": "idle"}
        m = _last_progress_line(job.log_path, _AUTOLABEL_PROGRESS)
        done, total = (int(m.group(1)), int(m.group(2))) if m else (0, 0)
        report_path = job.run_dir / "autolabel_report.json"
        report = None
        if report_path.is_file():
            try:
                report = json.loads(report_path.read_text(encoding="utf-8"))
            except (OSError, json.JSONDecodeError):
                report = None
        return {
            "state": "running" if job.running() else job.meta.get("state", "done"),
            "run": job.run_dir.name,
            "done": done,
            "total": total,
            "report": report,
            "log_tail": _log_tail(job.log_path)[-6:],
        }

    return router
