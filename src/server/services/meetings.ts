import { db } from "@/server/db";
import { logActivity } from "./activity";

export async function listMeetings() {
  return db.meeting.findMany({
    orderBy: { createdAt: "desc" },
    include: { company: true, lead: true },
  });
}

export async function createManualMeeting(input: {
  leadId: string;
  title: string;
  scheduledFor?: string;
  notes?: string;
}) {
  const lead = await db.lead.findUnique({ where: { id: input.leadId }, include: { company: true } });
  if (!lead) throw new Error("Lead not found");

  const meeting = await db.meeting.create({
    data: {
      companyId: lead.companyId,
      leadId: lead.id,
      source: "MANUAL",
      status: "SCHEDULED",
      title: input.title,
      scheduledFor: input.scheduledFor ? new Date(input.scheduledFor) : undefined,
      notes: input.notes,
    },
  });

  await logActivity({
    companyId: lead.companyId,
    leadId: lead.id,
    type: "MEETING_BOOKED",
    message: `Meeting logged manually for ${lead.company.name}: ${input.title}.`,
  });

  if (!["MEETING", "PROPOSAL", "NEGOTIATION", "WON", "LOST"].includes(lead.status)) {
    await db.lead.update({ where: { id: lead.id }, data: { status: "MEETING" } });
  }

  return meeting;
}

export async function updateMeetingStatus(id: string, status: "SCHEDULED" | "COMPLETED" | "CANCELLED" | "NO_SHOW") {
  return db.meeting.update({ where: { id }, data: { status } });
}
