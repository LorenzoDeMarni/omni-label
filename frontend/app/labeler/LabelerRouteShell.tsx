"use client";

import { useEffect, useRef, useState } from "react";
import { getApiBase, invalidateDatasetCaches, isBackendUp } from "../../lib/api";
import { LabelerCanvas } from "./LabelerCanvas";

export function LabelerSuspenseFallback() {
  return <main className="loading">Loading Omni-Label…</main>;
}

/**
 * Only shows the workspace once the backend answers, so a page opened while the backend
 * is still starting (or restarting) doesn't get stuck half-empty. If the backend drops
 * out later, a banner says so and the workspace reloads cleanly when it's back.
 */
export function LabelerRouteShell() {
  const [state, setState] = useState<"checking" | "up" | "down">("checking");
  const [generation, setGeneration] = useState(0);
  const everUp = useRef(false);
  const stateRef = useRef(state);

  useEffect(() => {
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout>;
    const check = async () => {
      const up = await isBackendUp();
      if (cancelled) return;
      if (up && stateRef.current !== "up" && everUp.current) {
        invalidateDatasetCaches();
        setGeneration((g) => g + 1); // back after an outage: remount the workspace so it reloads everything
      }
      if (up) everUp.current = true;
      stateRef.current = up ? "up" : "down";
      setState(stateRef.current);
      timer = setTimeout(check, up ? 8000 : 1500);
    };
    void check();
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, []);

  if (!everUp.current) {
    return (
      <main className="loading">
        <div style={{ textAlign: "center" }}>
          <div>{state === "checking" ? "Loading Omni-Label…" : "Connecting to the backend…"}</div>
          {state === "down" && (
            <div className="faint" style={{ fontSize: 12, marginTop: 8 }}>
              Waiting for {getApiBase()}. Start it with <span className="mono">bash start.sh</span>.
            </div>
          )}
        </div>
      </main>
    );
  }

  return (
    <>
      {state === "down" && (
        <div className="connection-banner" role="status">
          Lost connection to the backend. Reconnecting…
        </div>
      )}
      <LabelerCanvas key={generation} />
    </>
  );
}
