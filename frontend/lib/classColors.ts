// Class colors: a categorical palette validated for colour-blind separation and 3:1 contrast
// on the dark surface, assigned in this fixed order (class 0 is always blue, class 1 orange, ...).
// Every box also shows its class name, so identity never depends on colour alone.
export const CLASS_COLORS = [
  "#338ced", // blue
  "#e76624", // orange
  "#00a888", // aqua
  "#d28e05", // yellow
  "#e24d8b", // magenta
  "#0aac23", // green
  "#9887ef", // violet
  "#eb6263" // red
] as const;

export function getClassColor(classId: number): string {
  const id = Math.max(0, classId);
  return CLASS_COLORS[id % CLASS_COLORS.length];
}
