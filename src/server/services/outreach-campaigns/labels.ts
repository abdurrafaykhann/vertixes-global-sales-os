export const DAY_NAMES = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"] as const;

/** Shared by the campaign list and detail pages. */
export const STATUS_LABEL: Record<string, string> = { DRAFT: "Draft", ACTIVE: "Active", PAUSED: "Paused", COMPLETED: "Ended" };
export const STATUS_TONE: Record<string, "neutral" | "success" | "warning"> = {
  DRAFT: "neutral",
  ACTIVE: "success",
  PAUSED: "warning",
  COMPLETED: "neutral",
};
