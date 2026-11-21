// Not a client module: server pages call defaultValues(), and the client builder imports the types.
export interface BuilderStep {
  stepIndex: number;
  dayOffset: number;
  approvalMode: "REVIEW_EACH" | "PRE_APPROVED_TEMPLATE";
  subjectTemplate: string;
  bodyTemplate: string;
}

export interface BuilderValues {
  name: string;
  minLeadScore: string;
  leadCampaignId: string;
  timezone: string;
  sendDays: number[];
  windowStartHour: number;
  windowEndHour: number;
  dailyCap: number;
  steps: BuilderStep[];
}

export function defaultValues(timezone: string): BuilderValues {
  return {
    name: "",
    minLeadScore: "",
    leadCampaignId: "",
    timezone,
    sendDays: [1, 2, 3, 4, 5],
    windowStartHour: 9,
    windowEndHour: 17,
    dailyCap: 20,
    steps: [
      { stepIndex: 0, dayOffset: 0, approvalMode: "REVIEW_EACH", subjectTemplate: "", bodyTemplate: "" },
      { stepIndex: 1, dayOffset: 3, approvalMode: "REVIEW_EACH", subjectTemplate: "", bodyTemplate: "" },
    ],
  };
}
