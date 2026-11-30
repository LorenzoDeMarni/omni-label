"""
Train a YOLOv11 detector on your labeled dataset.

The easiest way is the Train tab in the labeler UI, which runs this script for you.
To run it yourself:

    source .venv-train/bin/activate        (Linux/macOS)
    .venv-train\\Scripts\\activate           (Windows)
    python scripts/3_train.py                       # uses the defaults below
    python scripts/3_train.py --model yolo11n.pt --epochs 50 --name quick

Every setting below can be overridden on the command line (see --help).
Trained weights are saved to runs/<name>/weights/best.pt
"""
from __future__ import annotations

# ── Training config — edit these before running ──────────────────────────────
MODEL    = "yolo11m.pt"   # model size: yolo11n (nano), yolo11s, yolo11m (medium), yolo11l, yolo11x
EPOCHS   = 100            # number of training epochs
BATCH    = 8              # batch size (reduce to 4 if you run out of GPU memory)
IMGSZ    = 640            # input image size in pixels (use same value for train, export, inference)
PATIENCE = 30             # early stopping patience (0 = disable)
WORKERS  = 0              # dataloader workers (0 is safest on Windows)
DEVICE   = None           # None = auto-detect GPU; set "cpu" to force CPU training
RUN_NAME = "run1"         # name for this training run (results saved to runs/<RUN_NAME>)
# ─────────────────────────────────────────────────────────────────────────────

import argparse
import os
from pathlib import Path

os.environ.setdefault("YOLO_AUTOINSTALL", "False")

REPO_ROOT   = Path(__file__).resolve().parents[1]
DATASET_DIR = REPO_ROOT / "dataset"
RUNS_DIR    = REPO_ROOT / "runs"
IMAGE_EXTENSIONS = {".jpg", ".jpeg", ".png", ".bmp", ".tif", ".tiff"}


def _build_resolved_yaml(dataset_dir: Path, classes_txt: Path) -> Path:
    """Write a temporary data.yaml with absolute paths that Ultralytics can resolve."""
    import tempfile

    # Read class names from classes.txt
    names: dict[int, str] = {}
    if classes_txt.is_file():
        for i, line in enumerate(classes_txt.read_text().splitlines()):
            name = line.strip()
            if name:
                names[i] = name
    if not names:
        names = {0: "object"}

    lines = [
        f"path: {dataset_dir.as_posix()}",
        "train: images/train",
        "val: images/val",
        "test: images/test",
        "names:",
    ]
    for idx, name in sorted(names.items()):
        lines.append(f"  {idx}: {name}")

    tmp = tempfile.NamedTemporaryFile(
        mode="w", suffix=".yaml", delete=False, prefix="omni_train_"
    )
    tmp.write("\n".join(lines) + "\n")
    tmp.close()
    return Path(tmp.name)


def parse_args() -> argparse.Namespace:
    p = argparse.ArgumentParser(description="Train a YOLOv11 detector on an Omni-Label dataset.")
    p.add_argument("--model", default=MODEL, help=f"starting weights, e.g. yolo11n.pt / yolo11s.pt / yolo11m.pt (default {MODEL})")
    p.add_argument("--epochs", type=int, default=EPOCHS, help=f"number of epochs (default {EPOCHS})")
    p.add_argument("--batch", type=int, default=BATCH, help=f"batch size (default {BATCH})")
    p.add_argument("--imgsz", type=int, default=IMGSZ, help=f"input image size (default {IMGSZ})")
    p.add_argument("--patience", type=int, default=PATIENCE, help=f"early-stopping patience, 0 = off (default {PATIENCE})")
    p.add_argument("--workers", type=int, default=WORKERS, help=f"dataloader workers (default {WORKERS})")
    p.add_argument("--device", default=DEVICE, help='"cpu", a GPU index like 0, or omit to auto-detect')
    p.add_argument("--name", default=RUN_NAME, help=f"run name; results go to runs/<name> (default {RUN_NAME})")
    p.add_argument("--dataset", type=Path, default=DATASET_DIR, help="dataset folder (default: dataset/ in this repo)")
    return p.parse_args()


def main() -> None:
    args = parse_args()
    dataset_dir = args.dataset.resolve()
    try:
        import torch
        from ultralytics import YOLO
    except ImportError as exc:
        raise SystemExit(
            "ultralytics / torch not found.\n"
            "Activate the training venv and install deps:\n\n"
            "    source .venv-train/bin/activate\n"
            "    pip install -r requirements-train.txt\n"
        ) from exc

    if not dataset_dir.is_dir():
        raise SystemExit(f"[ERROR] dataset folder not found at {dataset_dir}")

    classes_txt = dataset_dir / "classes.txt"

    # Resolve device
    if args.device is not None:
        device = int(args.device) if str(args.device).isdigit() else args.device
    elif torch.cuda.is_available():
        device = 0
        print(f"[INFO] GPU detected: {torch.cuda.get_device_name(0)}")
    else:
        print("[WARN] No CUDA GPU found — training on CPU (will be slow).")
        print("       Pass --device cpu to silence this warning, or install CUDA torch.")
        device = "cpu"

    resolved_yaml = _build_resolved_yaml(dataset_dir, classes_txt)

    print(f"[INFO] Model   : {args.model}")
    print(f"[INFO] Epochs  : {args.epochs}  Batch: {args.batch}  Imgsz: {args.imgsz}")
    print(f"[INFO] Device  : {device}")
    print(f"[INFO] Data    : {dataset_dir}")
    print(f"[INFO] Output  : {RUNS_DIR / args.name}")

    model = YOLO(args.model)
    try:
        model.train(
            data=str(resolved_yaml),
            epochs=args.epochs,
            patience=args.patience,
            batch=args.batch,
            imgsz=args.imgsz,
            device=device,
            workers=args.workers,
            seed=42,
            deterministic=True,
            pretrained=True,
            project=str(RUNS_DIR),
            name=args.name,
            exist_ok=True,
            plots=True,  # saves results.png, confusion matrix and example predictions
        )
        best_weights = RUNS_DIR / args.name / "weights" / "best.pt"
        if best_weights.is_file():
            save_recommended_conf(best_weights, resolved_yaml, RUNS_DIR / args.name, device, args.imgsz)
    finally:
        Path(resolved_yaml).unlink(missing_ok=True)

    if best_weights.is_file():
        save_test_predictions(best_weights, dataset_dir, RUNS_DIR / args.name, device)
    print(f"\n[DONE] Training complete.")
    print(f"       Best weights: {best_weights}")


def save_recommended_conf(weights: Path, data_yaml: Path, run_dir: Path, device, imgsz: int) -> None:
    """Find the confidence cut-off that balances precision and recall best (max F1) on the
    validation frames, and save it to runs/<name>/recommended_conf.json.

    A freshly fine-tuned model is often under-confident (its class head starts from scratch),
    so a fixed cut-off like 0.5 can hide most of its correct boxes. Auto-labelling uses this
    value as its default instead."""
    import json
    import shutil

    import numpy as np
    from ultralytics import YOLO

    metrics = YOLO(str(weights)).val(
        data=str(data_yaml), imgsz=imgsz, device=device, plots=False, verbose=False,
        project=str(run_dir), name="_final_val", exist_ok=True,
    )
    shutil.rmtree(run_dir / "_final_val", ignore_errors=True)
    f1 = np.asarray(metrics.box.f1_curve)
    px = np.asarray(metrics.box.px)
    if f1.size == 0 or px.size == 0:
        return
    curve = f1.reshape(-1, px.size).mean(0)
    i = int(curve.argmax())
    conf = float(min(0.9, max(0.05, px[i])))
    (run_dir / "recommended_conf.json").write_text(json.dumps({"conf": round(conf, 3), "f1": round(float(curve[i]), 3)}), encoding="utf-8")
    print(f"[INFO] Recommended confidence for auto-labelling: {conf:.2f} (F1 {curve[i]:.2f} on validation frames)")


def save_test_predictions(weights: Path, dataset_dir: Path, run_dir: Path, device, limit: int = 30, conf: float = 0.05) -> None:
    """Run the trained model on the test split and save its boxes, so you can see how it does on
    frames it never trained or validated on. Written to runs/<name>/test_predictions.json.

    Boxes are kept down to a low confidence; the UI hides those below the model's recommended
    cut-off (see save_recommended_conf), the same cut-off auto-labelling uses."""
    import json

    from ultralytics import YOLO

    test_dir = dataset_dir / "images" / "test"
    images = sorted(p for p in test_dir.glob("*") if p.suffix.lower() in IMAGE_EXTENSIONS)[:limit] if test_dir.is_dir() else []
    if not images:
        return
    model = YOLO(str(weights))
    frames = []
    for img, res in zip(images, model.predict([str(p) for p in images], conf=conf, device=device, verbose=False, stream=True)):
        boxes = [
            {"cls": int(c), "conf": round(float(conf), 3), "x": round(x, 5), "y": round(y, 5), "w": round(w, 5), "h": round(h, 5)}
            for c, conf, (x, y, w, h) in zip(res.boxes.cls.tolist(), res.boxes.conf.tolist(), res.boxes.xywhn.tolist())
        ]
        frames.append({"file": img.name, "boxes": boxes})
    (run_dir / "test_predictions.json").write_text(json.dumps({"conf": conf, "frames": frames}), encoding="utf-8")
    print(f"[INFO] Saved predictions for {len(frames)} test frame(s).")


if __name__ == "__main__":
    main()
