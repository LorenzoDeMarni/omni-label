# Omni-Label Local

**Label a few video frames, train your own YOLOv11 object detector, and let it label the rest. All on your own machine.**

No cloud, no accounts, nothing uploaded. Clone it, run one install script, and you have a full computer-vision loop: video → frames → labels → trained model → auto-labels → better model.

![The labeler: classes on the left, the frame with its boxes in the middle, the boxes on this frame on the right](docs/label.webp)

![The Train tab: live scores and loss per epoch, and the trained model's boxes on test frames it never saw](docs/train.webp)

## How it works

1. **Label.** Drop a video in, extract frames, and draw boxes in the browser. Keyboard-first: number keys pick the class, <kbd>A</kbd>/<kbd>D</kbd> move between frames, <kbd>N</kbd> jumps to the next unlabelled one.
2. **Train.** Pick a model size and press *Train model*. A YOLOv11 model pre-trained on COCO is fine-tuned on your frames, on your GPU, with live progress, scores and loss charts.
3. **Check.** See how the model does on **test frames it never trained or validated on**, with its boxes and confidences drawn over your own labels.
4. **Auto-label.** Let the model draw boxes on every training frame you haven't labelled yet, then step through them in review mode and fix what it got wrong. Train again on the bigger dataset.

## Features

- **Fast, forgiving labelling.** Draw boxes on top of other boxes (a person on a boat), resize with handles, move by the outline, relabel a box with a number key, unlimited undo/redo, autosave.
- **Progress you can see.** Labelled/total per split, boxes per class, and a readiness checklist that says exactly what's missing before you can train.
- **Training in the app.** Nano / Small / Medium models, epoch count and image size, with a GPU check, live epoch progress and an honest time estimate. Every run is kept, so you can compare past runs.
- **Plain-language results.** Detection score (mAP50), strict score (mAP50-95), precision and recall, each explained in one line, plus charts with hover readouts and a per-epoch table.
- **Auto-label with review.** Never overwrites your labels, never touches validation or test frames (so the score stays honest), and walks you through every frame it labelled.
- **Safe dataset edits.** Deleting a class rewrites the label files so every other box keeps its class.
- **Local and private.** The backend only listens on your own machine, and other websites open in your browser can't call it.
- **Scriptable.** Every step is also a plain Python script: extract, split, train and auto-label.

## Quick start

You need **Python 3.10+**, **Node.js 18+** and **Git** ([details below](#prerequisites)). An NVIDIA GPU makes training much faster, but isn't required.

```bash
git clone https://github.com/LorenzoDeMarni/omni-label-local.git
cd omni-label-local
bash install.sh                                   # Windows: install.bat

cp ~/Videos/my_clip.mp4 dataset/videos/           # any .mp4 .mov .mkv .avi .m4v .webm
.venv/bin/python scripts/1_extract_frames.py      # 5 frames per second by default
.venv/bin/python scripts/2_split_dataset.py       # 70 / 20 / 10 train / val / test

bash start.sh                                     # Windows: start.bat
```

Then open **http://localhost:3000**, add your classes, and start drawing.

---

## The labeler

| To… | Do this |
|---|---|
| Draw a box | Drag anywhere, including on top of other boxes |
| Select a box | Click it (where boxes overlap, the most recently drawn wins) |
| Resize / move | Drag a handle of the selected box / drag its outline or name tag |
| Pick the class for new boxes | <kbd>0</kbd>–<kbd>9</kbd>, or click it in the class list |
| Change a box's class | Select it, then press <kbd>0</kbd>–<kbd>9</kbd> or click a class |
| Next / previous frame | <kbd>D</kbd> / <kbd>A</kbd> (or the arrow keys) |
| Next unlabelled frame | <kbd>N</kbd> |
| Delete / deselect | <kbd>Del</kbd> / <kbd>Esc</kbd> |
| Undo / redo | <kbd>Ctrl</kbd>+<kbd>Z</kbd> / <kbd>Ctrl</kbd>+<kbd>Shift</kbd>+<kbd>Z</kbd> |
| Copy / paste / duplicate a box | <kbd>Ctrl</kbd>+<kbd>C</kbd> / <kbd>Ctrl</kbd>+<kbd>V</kbd> / <kbd>Ctrl</kbd>+<kbd>D</kbd> |
| Zoom | Scroll over the image |

Labels are saved automatically as YOLO `.txt` files in `dataset/labels/<split>/`. Double-click a class to rename it; deleting a class also removes its boxes and renumbers the others, so nothing gets silently relabelled. The settings button (top right) switches the dataset folder and changes the canvas colours.

## Training

Open the **Train & auto-label** tab. The checklist shows whether you're ready: at least 10 labelled training frames and 3 labelled validation frames. More, and more varied, frames make a better model.

| Model size | Use it for |
|---|---|
| **Nano** | The quickest to train: a good first try |
| **Small** | The best balance for most datasets (recommended) |
| **Medium** | The most accuracy, if you have the GPU memory and time |

Training stops early once the score stops improving. Each run is saved in `runs/<run-name>/`, with the best model at `runs/<run-name>/weights/best.pt`, plus Ultralytics' plots and `test_predictions.json` (the model's boxes on your test frames).

The validation split is never trained on, so the score is an honest measure; the test split is held back entirely and only used for the preview.

You can also train from the command line:

```bash
.venv-train/bin/python scripts/3_train.py --model yolo11s.pt --epochs 50 --name my-run
.venv-train/bin/python scripts/3_train.py --help      # every option
```

## Auto-labelling

When a run finishes, **Auto-label N unlabelled frames** runs the model on every training frame that has no label file yet and saves its boxes (above a confidence you choose). Your own labels are never changed, and validation and test frames stay hand-labelled. Press **Review them** to step through every auto-labelled frame and fix any mistakes, then train again.

From the command line:

```bash
.venv-train/bin/python scripts/4_autolabel.py --weights runs/my-run/weights/best.pt --conf 0.4
```

---

## Prerequisites

| Tool | Minimum version | Download |
|------|----------------|---------|
| Python | 3.10+ | https://python.org |
| Node.js | 18+ | https://nodejs.org |
| Git | any | https://git-scm.com |

- **Windows:** tick *Add Python to PATH* in the Python installer.
- **Debian/Ubuntu:** if your Python has no `venv` module, the installer uses [`uv`](https://docs.astral.sh/uv/) when it's installed, or tells you to run `sudo apt install python3.X-venv`.

The installer sets up two Python environments, `.venv` (FastAPI backend and frame extraction) and `.venv-train` (PyTorch and Ultralytics), installs the frontend packages, and creates the `dataset/` folders with a default `classes.txt`. The first install downloads about 2–3 GB, mostly PyTorch.

| Platform | Install | Start |
|----------|---------|-------|
| Linux / macOS | `bash install.sh` | `bash start.sh` |
| Windows | `install.bat` | `start.bat` |

## Preparing frames

```bash
.venv/bin/python scripts/1_extract_frames.py --fps 2                         # a different rate
.venv/bin/python scripts/1_extract_frames.py --video dataset/videos/clip.mp4 # one video
.venv/bin/python scripts/2_split_dataset.py
```

The split is **interleaved** (about every 7th frame goes to val and every 10th to test) so every split sees the whole video, not just its end. It's safe to re-run: frames already split are never moved again, so you can add a new video at any time.

## Dataset folder

```
dataset/
├── videos/          ← drop videos here; extracted frames land here until split
├── images/
│   ├── train/       ← 70% of frames
│   ├── val/         ← 20%: never trained on, used for the score
│   └── test/        ← 10%: held back, used for the test preview
├── labels/          ← YOLO .txt files, one per labelled frame (same split folders)
├── classes.txt      ← one class name per line (managed by the labeler)
└── data.yaml        ← YOLO config (created by the installer)
```

## Troubleshooting

| Problem | Fix |
|---------|-----|
| **"Cannot reach backend API"** | Run `bash start.sh` first, and check `.backend.log`. |
| **"Port 8000 is already used by another program"** | Stop that program, or pick other ports: `BACKEND_PORT=8001 FRONTEND_PORT=3001 bash start.sh` |
| **Training fails with "CUDA out of memory"** | Choose a smaller model or image size. |
| **"No GPU found"** | Training still works on the CPU, just slowly. For NVIDIA GPUs, install a CUDA build of PyTorch into `.venv-train`. |
| **No frames appear** | Make sure you ran the extract and split scripts, and that the dataset folder (settings button) is the right one. |

## Project structure

| Path | Purpose |
|------|---------|
| `frontend/` | Next.js + React app: the labeler and the Train tab |
| `backend/app/dataset/` | FastAPI dataset API: images, labels, classes, label progress |
| `backend/app/training/` | FastAPI training API: runs training and auto-labelling in the background, reports progress |
| `scripts/` | `1_extract_frames.py`, `2_split_dataset.py`, `3_train.py`, `4_autolabel.py` |
| `install.sh` / `install.bat` | One-shot setup |
| `start.sh` / `start.bat` | Start the backend and the labeler together |

## Credits

The screenshots use frames from [*Red nun in Gloucester harbor*](https://commons.wikimedia.org/wiki/File:Red_nun_in_Gloucester_harbor.webm) by Oakley413, licensed [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/). Object detection by [Ultralytics YOLOv11](https://docs.ultralytics.com).
