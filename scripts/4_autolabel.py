"""
Auto-label: use a trained model to draw boxes on frames that have no labels yet.

The easiest way is the "Auto-label" button in the labeler's Train tab. To run it yourself:

    source .venv-train/bin/activate        (Linux/macOS)
    python scripts/4_autolabel.py --weights runs/<name>/weights/best.pt

Only frames without a label file are touched, so your own labels are never
overwritten. By default only the train split is auto-labelled: val and test stay
hand-labelled so the accuracy you measure is honest. Review the new boxes in the
labeler before training again.
"""
from __future__ import annotations

import argparse
import json
import os
import sys
from pathlib import Path

os.environ.setdefault("YOLO_AUTOINSTALL", "False")

REPO_ROOT = Path(__file__).resolve().parents[1]
IMAGE_EXTENSIONS = {".jpg", ".jpeg", ".png", ".bmp", ".tif", ".tiff"}


def parse_args() -> argparse.Namespace:
    p = argparse.ArgumentParser(description="Auto-label unlabelled frames with a trained YOLO model.")
    p.add_argument("--weights", type=Path, required=True, help="trained weights, e.g. runs/run1/weights/best.pt")
    p.add_argument("--dataset", type=Path, default=REPO_ROOT / "dataset", help="dataset folder (default: dataset/)")
    p.add_argument("--splits", nargs="+", default=["train"], choices=["train", "val", "test"], help="splits to auto-label (default: train)")
    p.add_argument("--conf", type=float, default=0.4, help="minimum confidence for a box (default 0.4)")
    p.add_argument("--device", default=None, help='"cpu", a GPU index like 0, or omit to auto-detect')
    p.add_argument("--report", type=Path, default=None, help="write a JSON summary of the frames that were labelled")
    return p.parse_args()


def read_classes(dataset: Path) -> list[str]:
    path = dataset / "classes.txt"
    if not path.is_file():
        return []
    return [ln.strip() for ln in path.read_text(encoding="utf-8").splitlines() if ln.strip()]


def main() -> None:
    args = parse_args()
    dataset = args.dataset.resolve()
    if not args.weights.is_file():
        raise SystemExit(f"[ERROR] weights not found: {args.weights}")

    from ultralytics import YOLO

    model = YOLO(str(args.weights))
    classes = read_classes(dataset)
    # Map the model's classes onto the dataset's classes by name, so a class list that was
    # reordered or extended since training still gets the right ids.
    name_to_id = {name: i for i, name in enumerate(classes)}
    model_to_dataset = {int(k): name_to_id[v] for k, v in model.names.items() if v in name_to_id}
    skipped = sorted(v for v in model.names.values() if v not in name_to_id)
    if skipped:
        print(f"[WARN] Model classes not in classes.txt, skipped: {', '.join(skipped)}")

    todo: list[tuple[str, Path]] = []
    for split in args.splits:
        img_dir = dataset / "images" / split
        lbl_dir = dataset / "labels" / split
        lbl_dir.mkdir(parents=True, exist_ok=True)
        for img in sorted(img_dir.iterdir()) if img_dir.is_dir() else []:
            if img.suffix.lower() in IMAGE_EXTENSIONS and not (lbl_dir / f"{img.stem}.txt").exists():
                todo.append((split, img))

    print(f"[INFO] {len(todo)} unlabelled frame(s) in {', '.join(args.splits)}")
    labelled: list[dict] = []
    total_boxes = 0
    for i, (split, img) in enumerate(todo, start=1):
        res = model.predict(str(img), conf=args.conf, device=args.device, verbose=False)[0]
        lines = []
        for cls, xywhn in zip(res.boxes.cls.tolist(), res.boxes.xywhn.tolist()):
            cid = model_to_dataset.get(int(cls))
            if cid is not None:
                lines.append(f"{cid} " + " ".join(f"{v:.6f}" for v in xywhn))
        if lines:
            (dataset / "labels" / split / f"{img.stem}.txt").write_text("\n".join(lines) + "\n", encoding="utf-8")
            labelled.append({"split": split, "stem": img.stem, "boxes": len(lines)})
            total_boxes += len(lines)
        print(f"[PROGRESS] {i}/{len(todo)} {img.name} boxes={len(lines)}", flush=True)

    summary = {"frames_checked": len(todo), "frames_labelled": len(labelled), "boxes": total_boxes, "labelled": labelled}
    if args.report:
        args.report.write_text(json.dumps(summary, indent=2), encoding="utf-8")
    print(f"[DONE] Auto-labelled {len(labelled)} of {len(todo)} frame(s) with {total_boxes} box(es).")


if __name__ == "__main__":
    sys.exit(main())
