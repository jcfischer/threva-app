import type { AreaReview } from "@the-metafactory/cortex/desk-api";

export const balanceRows: AreaReview[] = [
  { areaId: "area:me", areaTitle: "Me", actualShare: 0.96, targetShare: 0.5, completions: 24 },
  { areaId: "area:study", areaTitle: "Learning", actualShare: 0.04, targetShare: 0.3, completions: 1 },
  { areaId: "area:work", areaTitle: "Work", actualShare: 0, targetShare: 0.2, completions: 0 },
];
