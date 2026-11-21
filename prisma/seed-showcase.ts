/**
 * Sample-data showcase generator. Fills a SEPARATE demo database with a large, clearly synthetic data set so the
 * screens can be seen at scale: thousands of leads with research, scores and opportunity tiers, drafted and sent
 * outreach, replies, meetings, deals, background-job history and AI usage.
 *
 * What this is and isn't:
 *  - Everything is invented. Companies are fictional, every address is on the reserved `.example` domain (it can
 *    never resolve or receive mail), and every company is flagged `isDemo`, which SendGate refuses to email.
 *  - It writes records; it performs no operations. Nothing was researched, scored or sent by this script, and the
 *    demo site says so on every page.
 *  - Deterministic: the same seed gives the same data (dates are relative to the moment it runs).
 *
 * Safety: refuses to run unless the database name contains "demo", and unless SHOWCASE_CONFIRM matches it.
 *
 *   SEED_SCOPE=reference npm run db:seed      # admin, agent inventory, case studies (once)
 *   SHOWCASE_CONFIRM=<dbname> npx tsx prisma/seed-showcase.ts
 */
import { Prisma, PrismaClient } from "@prisma/client";

const db = new PrismaClient();
const N = Number(process.env.SHOWCASE_LEADS ?? 3000);
const DAY = 86_400_000;
const NOW = Date.now();

// ───────────────────────────── deterministic randomness ─────────────────────────────
function mulberry32(seed: number) {
  return () => {
    seed |= 0;
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const rnd = mulberry32(20261121);
const int = (lo: number, hi: number) => lo + Math.floor(rnd() * (hi - lo + 1));
const pick = <T,>(a: readonly T[]): T => a[Math.floor(rnd() * a.length)];
const chance = (p: number) => rnd() < p;
const ago = (days: number, jitterDays = 0) => new Date(NOW - days * DAY - Math.floor(rnd() * jitterDays * DAY));
const slug = (s: string) => s.toLowerCase().replace(/&/g, "and").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
const batches = async <T,>(rows: T[], size: number, write: (chunk: T[]) => Promise<unknown>) => {
  for (let i = 0; i < rows.length; i += size) await write(rows.slice(i, i + size));
};

// ───────────────────────────── vocabulary ─────────────────────────────
interface Industry {
  name: string;
  kinds: string[];
  channel: string;
  sizes: string[];
  agentSlug: string;
  problems: { statement: string; why: string; impact: string }[];
  tech: string[];
}
const INDUSTRIES: Industry[] = [
  { name: "Healthcare", kinds: ["Dental Care", "Family Clinic", "Physio Centre", "Veterinary Practice", "Eye Care"], channel: "walk-ins, phone bookings and a basic website", sizes: ["10-50", "50-100"], agentSlug: "ai-appointment-booking-agent", tech: ["WordPress", "Phone system"],
    problems: [{ statement: "Appointments can only be booked by phone during opening hours", why: "Missed calls are missed bookings, and front-desk staff are tied up answering routine questions", impact: "Lost out-of-hours bookings and a heavier front-desk workload" }, { statement: "No reminder system is visible, so no-shows are likely to be common", why: "Empty slots are lost revenue that cannot be re-sold at short notice", impact: "Avoidable no-shows and idle clinician time" }] },
  { name: "Home Services", kinds: ["Plumbing", "Heating and Cooling", "Electrical", "Roofing", "Landscaping"], channel: "local search, referrals and phone enquiries", sizes: ["10-50", "50-100"], agentSlug: "ai-lead-qualification-agent", tech: ["Wix", "Google Business Profile"],
    problems: [{ statement: "Quote requests are collected through a contact form with no automatic reply", why: "Home-service buyers usually contact several firms and choose the first to respond", impact: "Quotes won by faster competitors" }, { statement: "Enquiries arrive across phone, form and social messages with no shared record", why: "Without one place for leads, follow-up depends on memory", impact: "Warm leads that go cold" }] },
  { name: "Real Estate", kinds: ["Realty", "Property Management", "Lettings", "Estate Agents"], channel: "portal listings and inbound enquiries", sizes: ["10-50", "50-100", "100-250"], agentSlug: "ai-lead-qualification-agent", tech: ["Squarespace", "Listings portal"],
    problems: [{ statement: "Portal enquiries are answered manually, often hours later", why: "Response speed strongly affects whether an enquiry becomes a viewing", impact: "Slower response and unqualified viewings" }, { statement: "No visible way to qualify buyers before an agent calls", why: "Agents spend time on enquiries that were never serious", impact: "Wasted agent time" }] },
  { name: "Legal Services", kinds: ["Law Partners", "Solicitors", "Legal Advisers", "Immigration Law"], channel: "referrals and a brochure-style website", sizes: ["10-50", "50-100"], agentSlug: "ai-customer-support-agent", tech: ["WordPress"],
    problems: [{ statement: "General questions are handled by email and phone with no self-service answers", why: "Fee-earners are interrupted by routine questions that do not need a lawyer", impact: "Billable time lost to admin" }, { statement: "New-client enquiries go to a shared inbox with no triage", why: "Urgent matters can wait behind routine ones", impact: "Slow response on urgent enquiries" }] },
  { name: "Logistics", kinds: ["Freight", "Courier", "Warehousing", "Fleet Services"], channel: "account managers and quote requests", sizes: ["50-100", "100-250", "250-500"], agentSlug: "crm-automation-agent", tech: ["Spreadsheets", "Legacy TMS"],
    problems: [{ statement: "Shipment status questions are answered manually by the operations team", why: "Status calls are high-volume, repetitive and interrupt planning work", impact: "Operations time spent on lookups" }, { statement: "Customer records appear to live in spreadsheets rather than a shared CRM", why: "Account history is hard to share and easy to lose", impact: "Inconsistent service and missed renewals" }] },
  { name: "Fitness & Wellness", kinds: ["Studio", "Gym", "Yoga Collective", "Wellness Clinic", "Pilates House"], channel: "social media and class bookings", sizes: ["10-50", "50-100"], agentSlug: "ai-appointment-booking-agent", tech: ["Mindbody", "Instagram"],
    problems: [{ statement: "Trial-class enquiries arrive through social messages with no booking link in the reply", why: "Interest fades quickly if the next step takes extra effort", impact: "Trial enquiries that never book" }, { statement: "Membership questions are answered individually by front-desk staff", why: "The same answers are repeated many times a day", impact: "Staff time and slower replies" }] },
  { name: "Construction", kinds: ["Builders", "Civil Works", "Fit-Out", "Contractors"], channel: "tenders, referrals and repeat clients", sizes: ["50-100", "100-250"], agentSlug: "crm-automation-agent", tech: ["Excel", "Email"],
    problems: [{ statement: "Tender enquiries and follow-ups are tracked in email threads", why: "Without a pipeline, stale opportunities are not noticed", impact: "Tenders that lapse without follow-up" }, { statement: "Project updates to clients are compiled by hand", why: "Regular updates take time from site managers", impact: "Admin load on delivery staff" }] },
  { name: "Professional Services", kinds: ["Consulting", "Accountancy", "Advisory", "Recruitment"], channel: "referrals and LinkedIn", sizes: ["10-50", "50-100", "100-250"], agentSlug: "ai-sales-email-agent", tech: ["HubSpot Free", "LinkedIn"],
    problems: [{ statement: "Outbound prospecting appears to be done manually by senior staff", why: "Senior time spent on first-touch outreach does not scale", impact: "Inconsistent pipeline" }, { statement: "Enquiries from the website are followed up when someone has time", why: "Slow follow-up lowers conversion of inbound interest", impact: "Lost inbound opportunities" }] },
  { name: "Retail", kinds: ["Boutique", "Home Store", "Specialty Foods", "Cycle Shop"], channel: "online store and phone orders", sizes: ["10-50", "50-100"], agentSlug: "ai-customer-support-agent", tech: ["Shopify", "Email"],
    problems: [{ statement: "Order and delivery questions arrive by email and phone with no automated answers", why: "Repetitive status questions use staff time that could serve customers", impact: "Slow replies and staff time on lookups" }, { statement: "No visible way to recover abandoned enquiries after hours", why: "Out-of-hours visitors leave without an answer", impact: "Lost sales" }] },
];
const PREFIX_A = ["Harbor", "Summit", "Cedar", "Northwind", "Ironwood", "Brightpath", "Meridian", "Willow", "Granite", "Larkspur", "Redwood", "Silverline", "Bluebird", "Foxglove", "Pinecrest", "Kingsway", "Oakridge", "Riverstone", "Stonebridge", "Thornfield", "Wexford", "Ashgrove", "Beacon", "Copperfield", "Driftwood", "Elmhurst", "Fairmont", "Glenmore", "Hawthorne", "Ivybridge", "Juniper", "Kestrel", "Lakeshore", "Maplewood", "Nightingale", "Orchard", "Parkside", "Quayside", "Rosewood", "Sandpiper", "Tidewater", "Underhill", "Vantage", "Westbrook", "Yarrow", "Zenith", "Alder", "Birchwood", "Clearwater", "Dunmore"];
const PREFIX_B = ["", "", "", "Point", "Ridge", "Hill", "Park", "Bay", "Gate", "Lane", "Court", "Works"];
const CITIES = ["Manchester, UK", "Leeds, UK", "Bristol, UK", "Glasgow, UK", "Dublin, IE", "Toronto, CA", "Calgary, CA", "Vancouver, CA", "Austin, US", "Denver, US", "Phoenix, US", "Raleigh, US", "Portland, US", "Nashville, US", "Dubai, AE", "Abu Dhabi, AE", "Sydney, AU", "Melbourne, AU", "Auckland, NZ", "Cape Town, ZA", "Singapore, SG", "Lisbon, PT", "Amsterdam, NL", "Berlin, DE"];
const FIRST = ["Alex", "Priya", "Omar", "Maya", "Diego", "Aisha", "Frank", "Helen", "Jordan", "Rick", "Sofia", "Liam", "Chloe", "Noah", "Zara", "Ethan", "Ivy", "Hugo", "Nina", "Owen", "Leila", "Marcus", "Tara", "Jonas", "Elena", "Callum", "Ruth", "Tomas", "Amara", "Felix"];
const LAST = ["Brooks", "Nair", "Haddad", "Chen", "Ruiz", "Bello", "Delgado", "Ward", "Lee", "Alvarez", "Moreau", "Kowalski", "Hughes", "Okafor", "Singh", "Larsen", "Patel", "Novak", "Fischer", "Reyes", "Walsh", "Osei", "Costa", "Murphy", "Santos", "Bauer", "Khan", "Rossi", "Dube", "Ito"];
const TITLES = ["Owner", "Managing Director", "Practice Manager", "Operations Manager", "General Manager", "Founder", "Head of Customer Operations", "Partner"];
const TASKS = ["Review pending outreach drafts", "Check reply from warm lead", "Prepare proposal outline", "Confirm meeting agenda", "Update CRM notes", "Follow up on proposal", "Send case study", "Schedule intro call"];
const NOTES = ["Spoke briefly, interested in a pilot for the booking flow.", "Asked about pricing and integration with their existing calendar.", "Decision maker confirmed; wants a short written summary first.", "Referred us to their operations lead.", "Budget approval expected next quarter.", "Wants to see a case study from the same industry."];
const REPLIES: { intent: "INTERESTED" | "REQUEST_MEETING" | "QUESTION" | "PRICE" | "REQUEST_CASE_STUDY" | "NOT_INTERESTED" | "LATER" | "REFERRAL"; sentiment: "POSITIVE" | "NEUTRAL" | "NEGATIVE"; text: string; draft: string }[] = [
  { intent: "INTERESTED", sentiment: "POSITIVE", text: "Thanks for reaching out. This is something we have been discussing internally. Can you tell me more about how it would work?", draft: "Thank you for the quick reply. In short, it answers routine questions and books appointments straight into your calendar, and anything it is unsure about goes to your team. Would a 20-minute call this week suit?" },
  { intent: "REQUEST_MEETING", sentiment: "POSITIVE", text: "Happy to have a chat. Do you have time on Thursday afternoon?", draft: "Thursday afternoon works. Here is a link to pick a time that suits you." },
  { intent: "QUESTION", sentiment: "NEUTRAL", text: "How does it connect to the booking system we already use?", draft: "Good question. It connects through your existing calendar, so nothing changes for your team. I can share how it works for a setup like yours." },
  { intent: "PRICE", sentiment: "NEUTRAL", text: "Roughly what does something like this cost?", draft: "Pricing depends on the setup, so I would rather give you a real figure after a short call. Could we find 15 minutes?" },
  { intent: "REQUEST_CASE_STUDY", sentiment: "POSITIVE", text: "Do you have an example from a business like ours?", draft: "Yes, here is a short case study from a similar business, with the results they have approved us to share." },
  { intent: "NOT_INTERESTED", sentiment: "NEGATIVE", text: "Thanks, but this is not a priority for us right now.", draft: "Understood, and thank you for letting me know. I will not follow up." },
  { intent: "LATER", sentiment: "NEUTRAL", text: "Interesting, but timing is bad. Could you check back next quarter?", draft: "Of course. I will note that and check back next quarter." },
  { intent: "REFERRAL", sentiment: "POSITIVE", text: "Not me, but our operations lead might be the right person to speak to.", draft: "Thank you. I will reach out to them and mention you suggested it." },
];

// Transparent lead score, in the exact shape the app writes (see src/server/services/scoring/lead-score.ts).
function makeBreakdown(l: { industry: Industry; city: string }, withAi: boolean) {
  const comps = [
    { key: "contactability", label: "Contactability", max: 30, points: int(18, 30), detail: "Email on file; contact is a likely decision-maker" },
    { key: "presence", label: "Online presence", max: 15, points: int(8, 15), detail: "Own website and a local listing found" },
    { key: "completeness", label: "Data completeness", max: 15, points: int(9, 15), detail: "Most business fields are filled in" },
    { key: "industryFit", label: "Industry fit", max: 15, points: int(9, 15), detail: `${l.industry.name} matches the campaign's target industry` },
    { key: "locationFit", label: "Location fit", max: 10, points: int(5, 10), detail: `Based in ${l.city}` },
    { key: "ai", label: "AI assessment", max: 15, points: int(8, 15), detail: "Sample assessment" },
  ].map((c) => ({ ...c, available: c.key !== "ai" || withAi }));
  const avail = comps.filter((c) => c.available);
  const earned = avail.reduce((n, c) => n + c.points, 0);
  const assessableMax = avail.reduce((n, c) => n + c.max, 0);
  const score = Math.round((earned / assessableMax) * 100);
  const ai = withAi ? { score: comps[5].points * 6, reasoning: `Sample reasoning: ${l.industry.problems[0].statement.toLowerCase()}.` } : null;
  return { score, breakdown: { version: 1, score, earned, assessableMax, confidence: withAi ? "high" : "medium", components: comps, aiInput: ai, computedAt: new Date().toISOString() } };
}

// ───────────────────────────── plan ─────────────────────────────
type LeadStatus = "NEW" | "QUALIFIED" | "RESEARCHING" | "OPPORTUNITY" | "OUTREACH" | "REPLIED" | "QUALIFIED_CONVERSATION" | "MEETING" | "PROPOSAL" | "NEGOTIATION" | "WON" | "LOST";
// Proportions of N (the headline N=3000 gives the counts in the comments).
const MIX: [LeadStatus, number][] = [["NEW", 0.14], ["QUALIFIED", 0.127], ["RESEARCHING", 0.013], ["OPPORTUNITY", 0.65], ["OUTREACH", 0.0367], ["REPLIED", 0.01], ["QUALIFIED_CONVERSATION", 0.006], ["MEETING", 0.0047], ["PROPOSAL", 0.0027], ["NEGOTIATION", 0.002], ["WON", 0.003], ["LOST", 0.005]];
const statusFor = (i: number): LeadStatus => {
  let acc = 0;
  for (const [s, p] of MIX) {
    acc += Math.round(N * p);
    if (i < acc) return s;
  }
  return "OPPORTUNITY";
};
const ADVANCED = new Set<LeadStatus>(["OUTREACH", "REPLIED", "QUALIFIED_CONVERSATION", "MEETING", "PROPOSAL", "NEGOTIATION", "WON", "LOST"]);
const HAS_RESEARCH = (s: LeadStatus) => !["NEW", "QUALIFIED", "RESEARCHING"].includes(s);

const weights = { businessFit: 20, problemSeverity: 20, solutionFit: 20, budgetPotential: 15, evidenceConfidence: 15, contactability: 10 };
const tierFor = (t: number) => (t >= 85 ? "VERY_HIGH" : t >= 65 ? "HIGH" : t >= 40 ? "MEDIUM" : "LOW") as "VERY_HIGH" | "HIGH" | "MEDIUM" | "LOW";

async function main() {
  const dbName = new URL(process.env.DATABASE_URL ?? "postgresql://x/none").pathname.slice(1);
  if (!/demo/i.test(dbName)) throw new Error(`Refusing to run: database "${dbName}" does not contain "demo". This script only fills a separate demo database.`);
  if (process.env.SHOWCASE_CONFIRM !== dbName) throw new Error(`Set SHOWCASE_CONFIRM=${dbName} to confirm you mean this database.`);
  if ((await db.company.count()) > 0) throw new Error("This database already has companies. The showcase fills an empty database only.");

  const admin = await db.user.findFirst({ where: { role: "ADMIN" } });
  if (!admin) throw new Error("Run `SEED_SCOPE=reference npm run db:seed` first (creates the admin user and the agent inventory).");
  const agents = await db.agent.findMany({ select: { id: true, slug: true } });
  if (agents.length === 0) throw new Error("No agent inventory: run the reference seed first.");
  const agentId = (slugName: string) => (agents.find((a) => a.slug === slugName) ?? agents[0]).id;

  console.log(`Generating ${N} sample leads in "${dbName}"…`);

  // ── discovery campaigns (the "where leads came from" grouping) ──
  const campaignRows = Array.from({ length: 8 }, (_, i) => ({
    id: `shw_camp_${i}`, name: ["Healthcare clinics: UK and Ireland", "Home services: North America", "Real estate: UAE and UK", "Legal and professional: Commonwealth", "Logistics and construction", "Fitness and wellness studios", "Retail and specialty shops", "Mixed SMB: pilot batch"][i],
    industry: ["Healthcare", "Home Services", "Real Estate", "Legal Services", "Logistics", "Fitness & Wellness", "Retail", "Multiple"][i], location: ["UK and Ireland", "North America", "UAE and UK", "Commonwealth", "Global", "Global", "Global", "Global"][i],
    companySizeRange: "10-250", opportunityFocus: "AI Automation", targetLeadCount: Math.round(N / 8), status: "COMPLETED" as const, isDemo: true, createdById: admin.id, createdAt: ago(55 - i * 4),
  }));
  await db.campaign.createMany({ data: campaignRows });

  // ── companies, contacts, leads ──
  const usedNames = new Set<string>();
  const L: { id: string; companyId: string; contactId: string; status: LeadStatus; industry: Industry; name: string; domain: string; createdAt: Date; score: number | null; contactName: string; contactEmail: string; city: string; size: string }[] = [];
  const companies: Prisma.CompanyCreateManyInput[] = [];
  const contacts: Prisma.ContactCreateManyInput[] = [];
  for (let i = 0; i < N; i++) {
    const industry = pick(INDUSTRIES);
    let name = "";
    do name = `${pick(PREFIX_A)}${pick(PREFIX_B) ? " " + pick(PREFIX_B) : ""} ${pick(industry.kinds)}`.replace(/\s+/g, " ");
    while (usedNames.has(name));
    usedNames.add(name);
    const domain = `${slug(name)}.example`;
    const city = pick(CITIES);
    const size = pick(industry.sizes);
    const createdAt = ago(int(1, 55), 1);
    const first = pick(FIRST), last = pick(LAST);
    const email = `${first.toLowerCase()}.${last.toLowerCase()}@${domain}`;
    const id = `shw_co_${String(i).padStart(5, "0")}`;
    const status = statusFor(i);
    companies.push({ id, name, domain, website: `https://${domain}`, industry: industry.name, location: city, sizeRange: size, description: `${name} is a fictional ${industry.name.toLowerCase()} business in ${city}, used as sample data.`, technologies: industry.tech, source: "Sample data (synthetic)", isDemo: true, createdAt });
    const contactId = `shw_ct_${String(i).padStart(5, "0")}`;
    contacts.push({ id: contactId, companyId: id, name: `${first} ${last}`, jobTitle: pick(TITLES), email, isVerified: false, emailMxStatus: "UNCHECKED", seniority: chance(0.6) ? "DECISION_MAKER" : "TEAM_MEMBER", createdAt });
    L.push({ id: `shw_ld_${String(i).padStart(5, "0")}`, companyId: id, contactId, status, industry, name, domain, createdAt, score: null, contactName: `${first} ${last}`, contactEmail: email, city, size });
  }
  await batches(companies, 1000, (data) => db.company.createMany({ data }));
  await batches(contacts, 1000, (data) => db.contact.createMany({ data }));

  // ── research, evidence, problems, matches, intelligence, opportunities (for researched leads) ──
  const workflowRuns: Prisma.WorkflowRunCreateManyInput[] = [];
  const reports: Prisma.ResearchReportCreateManyInput[] = [];
  const evidence: Prisma.EvidenceCreateManyInput[] = [];
  const problems: Prisma.ProblemCreateManyInput[] = [];
  const problemEvidence: Prisma.ProblemEvidenceCreateManyInput[] = [];
  const matches: Prisma.SolutionMatchCreateManyInput[] = [];
  const intel: Prisma.SalesIntelligenceCreateManyInput[] = [];
  const opps: Prisma.OpportunityCreateManyInput[] = [];
  const oppByLead = new Map<string, { id: string; total: number; problem: string; evidence: string }>();
  const leadsRows: Prisma.LeadCreateManyInput[] = [];

  L.forEach((l, i) => {
    const researched = HAS_RESEARCH(l.status);
    const rid = `shw_rr_${String(i).padStart(5, "0")}`;
    let bd: ReturnType<typeof makeBreakdown> | null = null;
    let leadScore: number | null = null;
    let aiScore: number | null = null;
    let websiteScore: number | null = null;
    if (researched) {
      const confidence = int(55, 93);
      const wid = `shw_wr_${String(i).padStart(5, "0")}`;
      const started = new Date(l.createdAt.getTime() + int(1, 5) * DAY);
      workflowRuns.push({ id: wid, workflowType: "COMPANY_RESEARCH", companyId: l.companyId, leadId: l.id, status: "COMPLETED", currentStage: "Research complete", progress: 100, startedAt: started, finishedAt: new Date(started.getTime() + int(40, 140) * 1000), createdAt: started });
      reports.push({
        id: rid, workflowRunId: wid, companyId: l.companyId, summary: `${l.name} is a ${l.industry.name.toLowerCase()} business in ${l.city} that wins customers through ${l.industry.channel}.`,
        businessModel: pick(["B2C", "B2B", "B2B and B2C"]), services: l.industry.kinds.join(", "), targetCustomers: `Local ${l.industry.name.toLowerCase()} customers`,
        industryNotes: `Typical for ${l.industry.name.toLowerCase()} businesses of this size: manual enquiry handling and limited after-hours coverage.`,
        technology: l.industry.tech, unknowns: ["Current monthly enquiry volume", "Existing CRM, if any"], researchConfidence: confidence, createdAt: new Date(l.createdAt.getTime() + int(1, 5) * DAY),
      });
      const evIds = [0, 1].map((k) => `shw_ev_${String(i).padStart(5, "0")}_${k}`);
      const probs = l.industry.problems;
      probs.slice(0, 2).forEach((p, k) => {
        const conf = int(52, 92);
        evidence.push({ id: evIds[k], researchReportId: rid, statement: `On its own site, ${l.name} describes ${p.statement.charAt(0).toLowerCase()}${p.statement.slice(1)}.`, sourceUrl: `https://${l.domain}/${k === 0 ? "contact" : "services"}`, sourceType: "WEBSITE_PAGE", confidence: conf, section: k === 0 ? "contact" : "services" });
        const pid = `shw_pr_${String(i).padStart(5, "0")}_${k}`;
        problems.push({ id: pid, companyId: l.companyId, researchReportId: rid, statement: p.statement, whyItMatters: p.why, potentialImpact: p.impact, confidence: conf, confidenceTier: conf >= 80 ? "CONFIRMED_OBSERVATION" : conf >= 62 ? "STRONG_INFERENCE" : "WEAK_INFERENCE" });
        problemEvidence.push({ problemId: pid, evidenceId: evIds[k] });
        matches.push({ id: `shw_sm_${String(i).padStart(5, "0")}_${k}`, companyId: l.companyId, researchReportId: rid, problemId: pid, agentId: agentId(l.industry.agentSlug), matchScore: int(68, 97), reasoning: `The ${l.industry.agentSlug.replace(/-/g, " ")} directly addresses: ${p.statement.toLowerCase()}.`, rank: k + 1 });
      });
      const parts = { businessFit: int(55, 100), problemSeverity: int(50, 95), solutionFit: int(60, 98), budgetPotential: pick([50, 75, 75, 100]), evidenceConfidence: int(55, 92), contactability: pick([70, 70, 100]) };
      const total = Math.round((Object.keys(weights) as (keyof typeof weights)[]).reduce((s, k) => s + (parts[k] * weights[k]) / 100, 0));
      bd = makeBreakdown(l, true);
      leadScore = bd.score;
      aiScore = total;
      websiteScore = int(30, 88);
      const oid = `shw_op_${String(i).padStart(5, "0")}`;
      opps.push({ id: oid, companyId: l.companyId, leadId: l.id, researchReportId: rid, businessFitScore: parts.businessFit, problemSeverityScore: parts.problemSeverity, solutionFitScore: parts.solutionFit, budgetPotentialScore: parts.budgetPotential, evidenceConfidenceScore: parts.evidenceConfidence, contactabilityScore: parts.contactability, totalScore: total, tier: tierFor(total), weightsSnapshot: weights, primarySolutionMatchId: `shw_sm_${String(i).padStart(5, "0")}_0`, createdAt: new Date(l.createdAt.getTime() + int(2, 6) * DAY) });
      intel.push({ id: `shw_si_${String(i).padStart(5, "0")}`, researchReportId: rid, opportunityScore: total, salesAngle: `Lead with: ${probs[0].statement.toLowerCase()}.`, primaryProblemId: `shw_pr_${String(i).padStart(5, "0")}_0`, secondaryProblemId: `shw_pr_${String(i).padStart(5, "0")}_1`, recommendedCta: "Offer a 20-minute walkthrough of how it would work for them", likelyObjections: ["We already handle this ourselves", "Concerned about quality of automated replies"], talkingPoints: [probs[0].impact, "Anything uncertain is handed to a person"] });
      oppByLead.set(l.id, { id: oid, total, problem: probs[0].statement, evidence: `shw_ev_${String(i).padStart(5, "0")}_0` });
    } else if (l.status === "QUALIFIED") {
      bd = makeBreakdown(l, false);
      leadScore = bd.score;
      websiteScore = int(30, 88);
    }
    l.score = leadScore;
    leadsRows.push({
      id: l.id, companyId: l.companyId, campaignId: `shw_camp_${i % 8}`, status: l.status, leadScore, websiteScore, aiOpportunityScore: aiScore,
      scoreBreakdown: bd === null ? Prisma.JsonNull : (bd.breakdown as Prisma.InputJsonObject),
      scoredAt: leadScore === null ? null : new Date(l.createdAt.getTime() + DAY), websiteOpportunityTier: websiteScore === null ? "NONE" : websiteScore >= 70 ? "HIGH" : websiteScore >= 50 ? "MEDIUM" : "LOW",
      researchStatus: researched ? "DONE" : l.status === "RESEARCHING" ? "RUNNING" : "PENDING", sourceType: chance(0.5) ? "CSV" : "MANUAL", sourceName: "Sample data (synthetic)", createdAt: l.createdAt,
    });
  });
  await batches(leadsRows, 1000, (data) => db.lead.createMany({ data }));
  await batches(workflowRuns, 1000, (data) => db.workflowRun.createMany({ data }));
  await batches(reports, 1000, (data) => db.researchReport.createMany({ data }));
  await batches(evidence, 1000, (data) => db.evidence.createMany({ data }));
  await batches(problems, 1000, (data) => db.problem.createMany({ data }));
  await batches(problemEvidence, 1000, (data) => db.problemEvidence.createMany({ data }));
  await batches(matches, 1000, (data) => db.solutionMatch.createMany({ data }));
  await batches(intel, 1000, (data) => db.salesIntelligence.createMany({ data }));
  await batches(opps, 1000, (data) => db.opportunity.createMany({ data }));
  console.log(`  ${reports.length} research reports, ${problems.length} problems, ${opps.length} scored opportunities`);

  // ── outreach: sent history for advanced leads, plus drafts waiting for approval ──
  const outreachRows: Prisma.OutreachCreateManyInput[] = [];
  const strategies: Prisma.OutreachStrategyCreateManyInput[] = [];
  const variants: Prisma.OutreachVariantCreateManyInput[] = [];
  const checks: Prisma.OutreachQualityCheckCreateManyInput[] = [];
  const followUps: Prisma.FollowUpCreateManyInput[] = [];
  const outreachOf = new Map<string, { id: string; sentAt: Date }>();
  const angles = ["OPPORTUNITY", "PROBLEM", "INSIGHT"] as const;
  const frameworks = ["OBSERVATION", "QUESTION", "AI_RETROFIT", "WEBSITE_DIGITAL", "HIRING_SIGNAL"] as const;
  const draftPlan: Record<string, number> = { PENDING_APPROVAL: Math.round(N * 0.0533), APPROVED: Math.round(N * 0.004), REJECTED: Math.round(N * 0.0027) };
  const draftQueue: ("PENDING_APPROVAL" | "APPROVED" | "REJECTED")[] = Object.entries(draftPlan).flatMap(([s, n]) => Array.from({ length: n }, () => s as "PENDING_APPROVAL"));
  let draftIdx = 0;
  let sentCount = 0;

  L.forEach((l, i) => {
    const opp = oppByLead.get(l.id);
    if (!opp) return;
    let status: "SENT" | "PENDING_APPROVAL" | "APPROVED" | "REJECTED" | null = null;
    if (ADVANCED.has(l.status)) status = "SENT";
    else if (l.status === "OPPORTUNITY" && opp.total >= 70 && draftIdx < draftQueue.length) status = draftQueue[draftIdx++];
    if (!status) return;
    const oid = `shw_ou_${String(i).padStart(5, "0")}`;
    const angle = pick(angles), framework = pick(frameworks);
    const first = l.contactName.split(" ")[0];
    const subject = pick([`A quick idea for ${l.name}`, `${l.name}: handling enquiries after hours`, `Question about how ${l.name} handles bookings`, `One observation about ${l.name}`]);
    const prob = l.industry.problems[0];
    const body = `Hi ${first},\n\nI was reading about ${l.name} and noticed that ${prob.statement.charAt(0).toLowerCase()}${prob.statement.slice(1)}. In similar businesses that tends to mean ${prob.impact.charAt(0).toLowerCase()}${prob.impact.slice(1)}.\n\nWe build AI agents that handle this kind of routine work and pass anything uncertain to your team. Would a short call next week be useful?\n\nBest,\nThe Vertixes team`;
    const sentAt = status === "SENT" ? ago(int(2, 27), 1) : null;
    outreachRows.push({
      id: oid, opportunityId: opp.id, leadId: l.id, companyId: l.companyId, contactId: l.contactId, status, subject, body, citedFacts: [`${l.name}: ${prob.statement}`], angle, framework,
      subjectCandidates: [subject, `${first}, a thought on ${l.name}`, `Ideas for ${l.name}`], rejectionReason: status === "REJECTED" ? "Too generic for this company; needs a more specific observation." : null,
      approvedById: status === "SENT" || status === "APPROVED" ? admin.id : null, approvedAt: status === "SENT" || status === "APPROVED" ? ago(int(1, 28)) : null, sentAt, createdAt: ago(int(1, 28), 1),
    });
    strategies.push({ id: `shw_os_${String(i).padStart(5, "0")}`, outreachId: oid, signal: prob.statement, evidenceStatement: `On its own site, ${l.name} describes ${prob.statement.toLowerCase()}.`, evidenceSourceUrl: `https://${l.domain}/contact`, opportunitySummary: prob.impact, vertixesSolution: l.industry.agentSlug.replace(/-/g, " "), additionalCapabilities: [], decisionMakerRelevance: chance(0.6) ? "HIGH" : "MEDIUM", outreachAngle: angle, cta: "A 20-minute walkthrough", confidence: int(60, 92) });
    [0, 1, 2].forEach((k) => variants.push({ id: `shw_ov_${String(i).padStart(5, "0")}_${k}`, outreachId: oid, angle: angles[k % 3], framework: frameworks[(k + i) % 5], subject: k === 0 ? subject : `${subject} (${k + 1})`, body: k === 0 ? body : body.replace("Would a short call next week be useful?", "Is this something you are looking at?"), score: k === 0 ? int(84, 96) : int(62, 83), scoreReasoning: k === 0 ? "Specific, evidenced observation with a single clear next step." : "Reasonable, but less specific.", selected: k === 0 }));
    checks.push({ id: `shw_oq_${String(i).padStart(5, "0")}`, outreachId: oid, passed: true, dimensions: Object.fromEntries(["evidence", "relevance", "personalization", "opportunity", "vertixesFit", "naturalness", "brevity", "cta", "hype", "fabrication", "spamRisk", "repetition"].map((d) => [d, { ok: true, note: "Checked" }])) });
    if (status === "SENT" && sentAt) {
      sentCount++;
      outreachOf.set(l.id, { id: oid, sentAt });
      const replied = ["REPLIED", "QUALIFIED_CONVERSATION", "MEETING", "PROPOSAL", "NEGOTIATION", "WON", "LOST"].includes(l.status);
      [1, 2].forEach((step) => {
        const due = new Date(sentAt.getTime() + (step === 1 ? 3 : 7) * DAY);
        const past = due.getTime() < NOW;
        const stopped = replied;
        followUps.push({
          id: `shw_fu_${String(i).padStart(5, "0")}_${step}`, outreachId: oid, sequenceStep: step, dayOffset: step === 1 ? 3 : 7, scheduledFor: due,
          status: stopped ? "STOPPED" : past ? "SENT" : "SCHEDULED", subject: `Re: ${subject}`, body: `Hi ${first}, just following up on my note about ${l.name}. Happy to share a short example if useful.`,
          sentAt: !stopped && past ? due : null, stoppedReason: stopped ? "Reply received" : null, reviewStatus: !stopped && !past ? "PENDING_REVIEW" : stopped ? "NOT_REQUIRED" : "APPROVED", draftedAt: ago(2), approvedById: !stopped && past ? admin.id : null, approvedAt: !stopped && past ? due : null,
        });
      });
    }
  });
  await batches(outreachRows, 1000, (data) => db.outreach.createMany({ data }));
  await batches(strategies, 1000, (data) => db.outreachStrategy.createMany({ data }));
  await batches(variants, 1000, (data) => db.outreachVariant.createMany({ data }));
  await batches(checks, 1000, (data) => db.outreachQualityCheck.createMany({ data }));
  await batches(followUps, 1000, (data) => db.followUp.createMany({ data }));
  console.log(`  ${outreachRows.length} outreach messages (${sentCount} sent history, ${outreachRows.length - sentCount} drafts), ${followUps.length} follow-ups`);

  // ── replies, meetings, deals ──
  const conversations: Prisma.ConversationCreateManyInput[] = [];
  const messages: Prisma.MessageCreateManyInput[] = [];
  const meetings: Prisma.MeetingCreateManyInput[] = [];
  const deals: Prisma.DealCreateManyInput[] = [];
  const dealHistory: Prisma.DealStageHistoryCreateManyInput[] = [];
  L.forEach((l, i) => {
    const o = outreachOf.get(l.id);
    if (!o || l.status === "OUTREACH") return;
    const reply = l.status === "LOST" ? pick(REPLIES.filter((r) => ["NOT_INTERESTED", "LATER"].includes(r.intent))) : pick(REPLIES.filter((r) => !["NOT_INTERESTED", "LATER"].includes(r.intent)));
    const cid = `shw_cv_${String(i).padStart(5, "0")}`;
    const at = new Date(o.sentAt.getTime() + int(1, 3) * DAY);
    conversations.push({ id: cid, outreachId: o.id, leadId: l.id, companyId: l.companyId, contactId: l.contactId, status: l.status === "REPLIED" ? "ACTIVE" : l.status === "LOST" ? "RESOLVED" : l.status === "QUALIFIED_CONVERSATION" ? "ESCALATED" : "RESOLVED", escalationReason: l.status === "QUALIFIED_CONVERSATION" ? "Asked about pricing; needs a person." : null, escalatedAt: l.status === "QUALIFIED_CONVERSATION" ? at : null, createdAt: at });
    messages.push({ id: `shw_ms_${String(i).padStart(5, "0")}_in`, conversationId: cid, direction: "INBOUND", subject: "Re: your note", body: reply.text, fromEmail: l.contactEmail, intent: reply.intent, sentiment: reply.sentiment, confidence: int(78, 97), recommendedResponse: reply.draft, receivedAt: at, createdAt: at });
    if (["MEETING", "PROPOSAL", "NEGOTIATION", "WON"].includes(l.status)) {
      messages.push({ id: `shw_ms_${String(i).padStart(5, "0")}_out`, conversationId: cid, direction: "OUTBOUND", subject: "Re: your note", body: reply.draft, sentById: admin.id, sentAt: new Date(at.getTime() + 3 * 3600_000), createdAt: new Date(at.getTime() + 3 * 3600_000) });
      meetings.push({ id: `shw_mt_${String(i).padStart(5, "0")}`, companyId: l.companyId, leadId: l.id, source: chance(0.6) ? "CAL_COM" : "MANUAL", status: l.status === "MEETING" ? "SCHEDULED" : "COMPLETED", title: `Intro call: ${l.name}`, scheduledFor: l.status === "MEETING" ? new Date(NOW + int(1, 6) * DAY) : new Date(at.getTime() + int(2, 6) * DAY), durationMinutes: 30, attendeeEmail: l.contactEmail, attendeeName: l.contactName, externalBookingId: `shw-booking-${i}` });
    }
    if (["MEETING", "PROPOSAL", "NEGOTIATION", "WON", "LOST"].includes(l.status)) {
      type Stage = "QUALIFYING" | "PROPOSAL" | "NEGOTIATION" | "WON" | "LOST";
      const stage: Stage = l.status === "MEETING" ? "QUALIFYING" : (l.status as Stage);
      const did = `shw_dl_${String(i).padStart(5, "0")}`;
      const created = new Date(at.getTime() + 2 * DAY);
      const path: Stage[] = ["QUALIFYING", "PROPOSAL", "NEGOTIATION", "WON"];
      const reached: Stage[] = stage === "LOST" ? ["QUALIFYING", "LOST"] : path.slice(0, path.indexOf(stage) + 1);
      deals.push({ id: did, name: `${l.name}: AI automation`, leadId: l.id, companyId: l.companyId, valueMinor: int(15, 120) * 10000, currency: "GBP", stage, closedAt: stage === "WON" || stage === "LOST" ? new Date(created.getTime() + int(5, 14) * DAY) : null, ownerId: admin.id, createdAt: created });
      reached.forEach((s, k) => dealHistory.push({ dealId: did, fromStage: k === 0 ? null : reached[k - 1], toStage: s, changedById: admin.id, changedAt: new Date(created.getTime() + k * 3 * DAY) }));
    }
  });
  await batches(conversations, 1000, (data) => db.conversation.createMany({ data }));
  await batches(messages, 1000, (data) => db.message.createMany({ data }));
  await batches(meetings, 1000, (data) => db.meeting.createMany({ data }));
  await batches(deals, 1000, (data) => db.deal.createMany({ data }));
  await batches(dealHistory, 1000, (data) => db.dealStageHistory.createMany({ data }));
  console.log(`  ${conversations.length} replies, ${meetings.length} meetings, ${deals.length} deals`);

  // ── outreach campaigns (the multi-step sending campaigns) ──
  const steps = (id: string) => [0, 1, 2].map((k) => ({ id: `${id}_s${k}`, campaignId: id, stepIndex: k, dayOffset: [0, 3, 7][k], approvalMode: "REVIEW_EACH" as const }));
  const ocs = [{ id: "shw_oc_1", name: "Q4 booking automation: clinics and studios", status: "ACTIVE" as const }, { id: "shw_oc_2", name: "Home services: fast-response pilot", status: "COMPLETED" as const }, { id: "shw_oc_3", name: "Professional services: referral-led outreach", status: "PAUSED" as const }];
  await db.outreachCampaign.createMany({ data: ocs.map((c, i) => ({ ...c, audience: { minLeadScore: 60, statuses: ["OPPORTUNITY"] }, timezone: "Europe/London", sendDays: [1, 2, 3, 4, 5], windowStartHour: 9, windowEndHour: 17, dailyCap: 40, launchedAt: ago(30 - i * 8), pausedAt: c.status === "PAUSED" ? ago(3) : null, pauseReason: c.status === "PAUSED" ? "Paused by an administrator to review replies." : null, createdById: admin.id, createdAt: ago(32 - i * 8) })) });
  await db.sequenceStep.createMany({ data: ocs.flatMap((c) => steps(c.id)) });
  await db.$executeRawUnsafe(`UPDATE "Outreach" SET "campaignId" = 'shw_oc_1' WHERE "status" = 'SENT' AND random() < 0.5`);
  await db.$executeRawUnsafe(`UPDATE "Outreach" SET "campaignId" = 'shw_oc_2' WHERE "status" = 'SENT' AND "campaignId" IS NULL AND random() < 0.4`);
  await db.$executeRawUnsafe(`UPDATE "FollowUp" f SET "campaignId" = o."campaignId" FROM "Outreach" o WHERE f."outreachId" = o.id AND o."campaignId" IS NOT NULL`);

  // ── tasks, notes, saved views, activity ──
  const sent = [...outreachOf.keys()].slice(0, 60);
  await db.task.createMany({ data: Array.from({ length: 40 }, (_, k) => ({ id: `shw_tk_${k}`, title: pick(TASKS), leadId: sent[k % sent.length], dueAt: new Date(NOW + (k % 9 - 3) * DAY), doneAt: k % 4 === 0 ? ago(1) : null, assigneeId: admin.id, createdById: admin.id, createdAt: ago(int(1, 10)) })) });
  await db.note.createMany({ data: Array.from({ length: 60 }, (_, k) => ({ id: `shw_nt_${k}`, body: pick(NOTES), leadId: sent[k % sent.length], authorId: admin.id, createdAt: ago(int(1, 20)) })) });
  await db.savedView.createMany({ data: [{ id: "shw_sv_1", name: "Hot opportunities", entity: "lead", query: { status: "OPPORTUNITY", sortBy: "score", dir: "desc" }, ownerId: admin.id, shared: true }, { id: "shw_sv_2", name: "Waiting on a reply", entity: "lead", query: { status: "OUTREACH" }, ownerId: admin.id, shared: true }] });
  const activity: Prisma.ActivityCreateManyInput[] = [];
  L.slice(0, 600).forEach((l, k) => {
    activity.push({ companyId: l.companyId, leadId: l.id, type: "LEAD_DISCOVERED", message: `${l.name} added from sample data.`, createdAt: l.createdAt });
    if (k % 3 === 0 && HAS_RESEARCH(l.status)) activity.push({ companyId: l.companyId, leadId: l.id, type: "RESEARCH_COMPLETED", message: `Sample research recorded for ${l.name}.`, createdAt: new Date(l.createdAt.getTime() + 2 * DAY) });
  });
  await batches(activity, 1000, (data) => db.activity.createMany({ data }));

  // ── background-job history ("what ran", all of it sample) ──
  const researched = L.filter((l) => HAS_RESEARCH(l.status));
  const jobDefs: { kind: "RESEARCH" | "QUALIFY" | "AUTO_PIPELINE"; size: number; daysAgo: number }[] = [
    { kind: "QUALIFY", size: 400, daysAgo: 50 }, { kind: "AUTO_PIPELINE", size: 250, daysAgo: 46 }, { kind: "RESEARCH", size: 300, daysAgo: 40 }, { kind: "QUALIFY", size: 500, daysAgo: 34 },
    { kind: "AUTO_PIPELINE", size: 400, daysAgo: 27 }, { kind: "RESEARCH", size: 500, daysAgo: 20 }, { kind: "AUTO_PIPELINE", size: 450, daysAgo: 13 }, { kind: "QUALIFY", size: 300, daysAgo: 8 }, { kind: "AUTO_PIPELINE", size: 250, daysAgo: 3 },
  ];
  let cursor = 0;
  const jobs: Prisma.BackgroundJobCreateManyInput[] = jobDefs.map((j, k) => {
    const chosen = researched.slice(cursor, cursor + j.size);
    cursor = (cursor + j.size) % Math.max(1, researched.length - 500);
    const ms = int(2500, 4200);
    const started = ago(j.daysAgo);
    return { id: `shw_job_${k}`, kind: j.kind, leadIds: chosen.map((c) => c.id), status: "COMPLETED", totalCount: chosen.length, processedCount: chosen.length, succeededCount: chosen.length, failedCount: 0, avgMsPerLead: ms, results: chosen.map((c) => ({ ok: true, error: null, leadId: c.id, companyName: c.name })), createdById: admin.id, startedAt: started, completedAt: new Date(started.getTime() + chosen.length * ms), lastTickAt: new Date(started.getTime() + chosen.length * ms), createdAt: started };
  });
  await db.backgroundJob.createMany({ data: jobs });

  // ── AI usage (illustrative; free-tier providers so cost is zero) ──
  const tasks = ["lead.qualify", "research.summarize", "problem.discover", "solution.match", "strategy.generate", "outreach.generate", "outreach.variants", "outreach.qc", "conversation.classify"];
  const providers = [["groq", "openai/gpt-oss-120b"], ["cerebras", "gpt-oss-120b"], ["mistral", "mistral-small-latest"]] as const;
  const aiRuns: Prisma.AiRunCreateManyInput[] = Array.from({ length: 6000 }, (_, k) => {
    const [provider, model] = providers[k % 3];
    return { id: `shw_ai_${k}`, task: tasks[k % tasks.length], provider, model, status: "SUCCESS", promptTokens: int(900, 4200), completionTokens: int(200, 1400), latencyMs: int(450, 2800), createdAt: ago(int(0, 30), 1) };
  });
  await batches(aiRuns, 1000, (data) => db.aiRun.createMany({ data }));
  await db.settings.upsert({ where: { key: "ai.prices" }, create: { key: "ai.prices", value: { groq: { inputPerMillion: 0, outputPerMillion: 0, currency: "GBP" }, cerebras: { inputPerMillion: 0, outputPerMillion: 0, currency: "GBP" }, mistral: { inputPerMillion: 0, outputPerMillion: 0, currency: "GBP" } } }, update: {} });

  const counts = { companies: await db.company.count(), leads: await db.lead.count(), researchReports: await db.researchReport.count(), opportunities: await db.opportunity.count(), outreach: await db.outreach.count(), followUps: await db.followUp.count(), conversations: await db.conversation.count(), meetings: await db.meeting.count(), deals: await db.deal.count(), jobs: await db.backgroundJob.count(), aiRuns: await db.aiRun.count() };
  console.log("Done:", JSON.stringify(counts));
}

main()
  .catch((e) => {
    console.error(e instanceof Error ? e.message : e);
    process.exit(1);
  })
  .finally(async () => {
    await db.$disconnect();
  });
