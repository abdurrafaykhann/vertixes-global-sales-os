import { z } from "zod";

export const createMeetingSchema = z.object({
  leadId: z.string().min(1),
  title: z.string().min(1),
  scheduledFor: z.string().optional(),
  notes: z.string().optional(),
});

export const updateMeetingStatusSchema = z.object({
  status: z.enum(["SCHEDULED", "COMPLETED", "CANCELLED", "NO_SHOW"]),
});
