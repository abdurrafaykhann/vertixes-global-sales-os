// Everything the page says lives here. Each claim is taken from the product's own screens, docs or tests.
// Numbers marked `sample` describe the SAMPLE data set on the demo site, never real results.

export const DEMO_URL = "https://vertixes-global-demo.vercel.app";
export const DEMO_LOGIN = { email: "demo@vertixesglobal.com", password: "Demo-e649e15d79a3a6" };

export const STAGES = [
  { key: "discover", label: "Discover", title: "Find the businesses", shot: "leads", page: "Leads · Campaigns",
    text: "Search by industry, place and size with free OpenStreetMap data (Google Places is optional), import a CSV, or add a lead by hand. Every source is labelled, and nothing is invented to fill a gap.",
    bullets: ["Discovery campaigns by industry, location and size", "CSV import with preview and duplicate checks", "Provenance on each contact field: verified, unverified or unavailable"] },
  { key: "research", label: "Research", title: "Read their own website", shot: "lead-detail-research", page: "Lead · Research",
    text: "Research reads each company's own pages and records evidence with its source link. Problems are listed with a confidence tier, and anything it could not find is listed as unknown.",
    bullets: ["Evidence is checked against pages actually fetched", "Problems tiered: observed, strong or weak inference", "Unknowns are listed, never filled in"] },
  { key: "qualify", label: "Qualify", title: "Score the lead, with reasons", shot: "lead-detail", page: "Lead · Score",
    text: "A transparent lead score built from named components: contactability, online presence, completeness, industry and location fit, and a capped AI assessment. Each shows its maximum and a one-line reason.",
    bullets: ["A missing input is left out, never guessed", "The AI is one capped component with its reasoning kept", "Scores can be recomputed without another AI call"] },
  { key: "opportunity", label: "Opportunity", title: "Rank the opportunities", shot: "opportunities", page: "Opportunities",
    text: "A deterministic weighted score (business fit, problem severity, solution fit, budget potential, evidence confidence, contactability) places each researched lead in a tier from low to very high.",
    bullets: ["Computed from research already on file", "Never a second AI opinion on top", "Weights and tier thresholds are editable settings"] },
  { key: "draft", label: "Draft", title: "Draft with evidence", shot: "outreach-review", page: "Outreach · Review",
    text: "Each outreach email cites a real fact from the research, is tried at several angles, and must pass twelve quality checks (hype, fabrication, spam risk, repetition and more) before it can reach the approval queue.",
    bullets: ["Cites a source for the fact it opens with", "Banned-phrase and fabrication checks", "Only approved case-study claims may be quoted"] },
  { key: "approve", label: "Approve", title: "A person approves every message", shot: "outreach", page: "Outreach · Queue",
    text: "Nothing is sent until a person approves that exact message. There is no setting, flag or API that skips this, and a test enumerates every combination of the gate's inputs to prove it.",
    bullets: ["Approve, edit, regenerate or reject", "Approval is per message, or for a follow-up, per wording", "A source scan fails the build if an auto-send switch ever returns"] },
  { key: "gate", label: "Send", title: "One gate for all mail", shot: "outreach-campaign", page: "Outreach campaigns",
    text: "Every email leaves through SendGate: a valid address, the do-not-contact list, unsubscribes, your compliance identity, the kill switch, the campaign's window and its daily cap. A blocked send says exactly why.",
    bullets: ["Sending windows and daily caps per campaign", "A global kill switch that stops everything at once", "Footer, postal address and one-click unsubscribe on every email"] },
  { key: "follow", label: "Follow up", title: "Follow up, reviewed", shot: "followups", page: "Follow-ups",
    text: "Follow-ups are drafted ahead of time and go out only after you approve that text. They stop on their own when someone replies, bounces or unsubscribes.",
    bullets: ["Scheduled steps with day offsets", "Automatic stop on reply, bounce or unsubscribe", "Failed sends are retried with limits, and shown"] },
  { key: "reply", label: "Replies", title: "Understand the replies", shot: "conversations", page: "Inbox · Conversations",
    text: "The inbox is read, never changed. Replies are threaded and classified. Unsubscribe requests and legal topics are handled by fixed rules rather than the model, and pricing questions are escalated to you.",
    bullets: ["Read-only mailbox access with a saved cursor", "Bounces recognised; permanent ones suppress the address", "Every draft you edit or dismiss becomes feedback"] },
  { key: "win", label: "Win", title: "Meetings, deals, tasks", shot: "pipeline", page: "Pipeline · Meetings",
    text: "Replies become meetings and deals with stage history, owners, notes and tasks. Duplicate companies can be merged, with a way back.",
    bullets: ["Kanban pipeline from new lead to won or lost", "Cal.com bookings and manually logged meetings", "Merge duplicates and undo the merge"] },
  { key: "measure", label: "Measure", title: "Measure what happened", shot: "reports", page: "Reports",
    text: "Reports are counted from the records on every load: the funnel, performance by angle, deliverability by inbox, pipeline and AI cost. Where the data does not exist, you get a dash, not a guess.",
    bullets: ["Every report downloads as CSV", "Spam complaints shown as not tracked, never zero", "AI cost is a lower bound until prices are set"] },
];

export const GROUPS = [
  { id: "control", label: "Control room" },
  { id: "prospecting", label: "Prospecting" },
  { id: "sales", label: "Sales" },
  { id: "catalog", label: "Catalog" },
  { id: "insight", label: "Insight" },
  { id: "admin", label: "Administration" },
];

export const PAGES = [
  { group: "control", slug: "overview", title: "Overview", route: "/overview", text: "Pipeline health, the funnel and today's priorities: what needs your approval, which conversations were escalated, and the top opportunity." },
  { group: "control", slug: "assistant", title: "AI Assistant", route: "/assistant", text: "Type an instruction or attach a CSV. It only runs actions the app already offers, and always shows you the exact lead list to confirm first." },
  { group: "control", slug: "jobs", title: "Background jobs", route: "/jobs", text: "Bulk research, qualify and full-pipeline runs happen on the server, one lead at a time, and keep going if you close the tab. Failures are recorded, never hidden." },
  { group: "control", slug: "activity", title: "Activity", route: "/activity", text: "A global feed of everything the system and its agents have done, filterable by type." },
  { group: "control", slug: "workflows", title: "Workflows", route: "/workflows", text: "Live status of every automated pipeline step: queued, running, completed or failed, with the stage and progress." },
  { group: "prospecting", slug: "leads", title: "Leads", route: "/leads", text: "Thousands of leads, paged and fast. Filter by status, industry, owner and score, save views, assign owners in bulk, find duplicates and import a CSV." },
  { group: "prospecting", slug: "lead-detail", title: "Lead: score", route: "/leads/:id", text: "Lead score with the reasons behind it, website score, AI opportunity and deals, all on one page." },
  { group: "prospecting", slug: "lead-detail-research", title: "Lead: research", route: "/leads/:id", text: "The research report: business model, services, technology, what is unknown, and each problem with its evidence and confidence." },
  { group: "prospecting", slug: "lead-detail-crm", title: "Lead: CRM", route: "/leads/:id", text: "Outreach, conversation, meetings, tasks, notes and deals for the lead, so the whole story is in one place." },
  { group: "prospecting", slug: "campaigns", title: "Discovery campaigns", route: "/campaigns", text: "Create a lead-discovery campaign by industry, location and size and watch it fill." },
  { group: "prospecting", slug: "opportunities", title: "Opportunities", route: "/opportunities", text: "Scored, tiered opportunities with the matched solution and sales strategy, from a deterministic formula over the research on file." },
  { group: "prospecting", slug: "research", title: "Research reports", route: "/research", text: "Every research report in one table: summary, problem count, website score and confidence." },
  { group: "sales", slug: "outreach", title: "Outreach queue", route: "/outreach", text: "The approval queue for drafted messages, plus sent history and a ranked list of prospects that need a draft." },
  { group: "sales", slug: "outreach-review", title: "Outreach review", route: "/outreach", text: "Open a draft to see why this lead, the signal and its source, the angle, the twelve quality checks, and Approve & Send." },
  { group: "sales", slug: "outreach-campaigns", title: "Outreach campaigns", route: "/outreach/campaigns", text: "Multi-step sequences to a chosen audience, with sending windows, daily caps and the global kill switch." },
  { group: "sales", slug: "outreach-campaign", title: "Campaign detail", route: "/outreach/campaigns/:id", text: "Emails awaiting approval, sent today against the cap, and the steps of the sequence, with pause and end controls." },
  { group: "sales", slug: "followups", title: "Follow-ups", route: "/followups", text: "Drafted ahead of time, sent only after approval, and stopped automatically when someone replies, bounces or unsubscribes." },
  { group: "sales", slug: "inbox", title: "Inbox", route: "/inbox", text: "Every message that reaches your sending mailboxes: replies, bounces, auto-replies and mail it could not place. Read-only. (No mailbox is connected in the sample.)" },
  { group: "sales", slug: "conversations", title: "Conversations", route: "/conversations", text: "Replies with intent and sentiment, a recommended response, and escalation for pricing, legal topics and low-confidence cases." },
  { group: "sales", slug: "suppression", title: "Do-not-contact", route: "/suppression", text: "Addresses and whole domains that must never be emailed. Unsubscribes and permanent bounces are added automatically." },
  { group: "sales", slug: "tasks", title: "Tasks", route: "/tasks", text: "Things to do on leads, who is doing them and when, with overdue ones surfaced." },
  { group: "sales", slug: "meetings", title: "Meetings", route: "/meetings", text: "Real Cal.com bookings and manually logged meetings. Never a fabricated sync." },
  { group: "sales", slug: "pipeline", title: "Pipeline", route: "/pipeline", text: "A kanban view of the CRM pipeline from new lead to won or lost. Drag a card to change its status." },
  { group: "catalog", slug: "agents", title: "Agent inventory", route: "/agents", text: "The AI products the agency sells: what each does, the problems it solves, the industries it suits and its pricing." },
  { group: "catalog", slug: "case-studies", title: "Case studies", route: "/case-studies", text: "Approved, citable case studies. Outreach may only quote the claims recorded here, never invent results." },
  { group: "catalog", slug: "website-concepts", title: "Website concepts", route: "/website-concepts", text: "Redesign concepts with private preview links, grounded in each lead's research. (Needs a live AI run, so none are generated in the sample.)" },
  { group: "insight", slug: "reports", title: "Reports", route: "/reports", text: "Activity over time, the funnel, performance by angle, framework, inbox and campaign, deliverability, pipeline and AI cost, each with CSV export." },
  { group: "insight", slug: "analytics", title: "Analytics", route: "/analytics", text: "Funnel, reply rate, agent performance and revenue, computed live from the CRM." },
  { group: "insight", slug: "integrations", title: "Integrations health", route: "/integrations", text: "Whether the database, each AI provider, each mailbox and n8n are working. Checks log in but never send mail or spend AI quota." },
  { group: "insight", slug: "settings", title: "Settings", route: "/settings", text: "Provider status, scoring weights, sending limits and mailboxes. Secrets are never shown; set them as environment variables." },
  { group: "admin", slug: "admin-users", title: "Users and roles", route: "/admin/users", text: "Administrators, members and read-only viewers. Changing a role or deactivating someone ends their open sessions at once." },
  { group: "admin", slug: "admin-audit", title: "Audit log", route: "/admin/audit", text: "Every approval, send and administrative change, newest first, with filters. Entries never contain passwords or message bodies." },
  { group: "admin", slug: "admin-data", title: "Data requests", route: "/admin/data", text: "Export everything held about a company, or erase it while keeping each address on the do-not-contact list." },
  { group: "admin", slug: "about-demo", title: "About the demo", route: "/about-demo", text: "What in the sample is real and what is not, with live counts from the demo database." },
];

export const HIGHLIGHTS = [
  { slug: "overview", kicker: "Control room", title: "What needs you, first", text: "160 drafts waiting for approval and 18 escalated conversations, surfaced at the top." },
  { slug: "lead-detail", kicker: "Prospecting", title: "A lead with its reasons", text: "Scores come with an explanation, and the deal's stage history sits beside them." },
  { slug: "outreach-review", kicker: "Sales", title: "A draft you can trust or reject", text: "Evidence, source, angle and twelve quality checks, then Approve & Send." },
  { slug: "pipeline", kicker: "Sales", title: "The pipeline, as a board", text: "From new lead to won or lost, with counts per stage." },
  { slug: "reports", kicker: "Insight", title: "Numbers counted from records", text: "Charts that each have a table, and CSV for every report." },
  { slug: "admin-data", kicker: "Administration", title: "Data requests, handled", text: "Export or erase a company, keeping the do-not-contact entry." },
];

// A simplified model of SendGate's decision order, for the interactive demo (the real rules live in the app).
export const GATE_RULES = [
  { key: "valid", label: "Recipient is a valid address", block: "The recipient is not a valid email address." },
  { key: "demo", label: "Not a demo record or demo site", block: "This is demo data, which is never emailed." },
  { key: "kill", label: "Kill switch is off", block: "The outbound kill switch is on." },
  { key: "suppress", label: "Not on the do-not-contact list", block: "This address is on the do-not-contact list." },
  { key: "unsub", label: "Nobody at the company has unsubscribed", block: "This company has an unsubscribe on file." },
  { key: "approved", label: "A person approved this exact message", block: "This message has not been approved by a person." },
  { key: "identity", label: "Sender identity and postal address set", block: "Your sender identity and postal address are not configured." },
  { key: "campaign", label: "Campaign is active", block: "The campaign is paused." },
  { key: "window", label: "Inside the sending window", block: "It is outside the campaign's sending days and hours." },
  { key: "cap", label: "Daily cap not reached", block: "The campaign's daily cap is reached." },
];

// Counts in the SAMPLE data set on the demo site (generated, fictional).
export const SAMPLE_NUMBERS = [
  { n: 3000, label: "leads", note: "in the sample" },
  { n: 2160, label: "researched and scored", note: "opportunities with tiers" },
  { n: 390, label: "outreach messages", note: "180 awaiting approval, 210 sent history" },
  { n: 100, label: "replies classified", note: "18 escalated to a person" },
  { n: 37, label: "meetings", note: "from replies" },
  { n: 52, label: "deals", note: "with stage history" },
  { n: 9, label: "background jobs", note: "3,350 operations, all complete in the sample" },
  { n: 6000, label: "AI calls recorded", note: "feeding the usage report" },
];

export const SOFTWARE_FACTS = [
  { big: "677", label: "automated tests", note: "including tests against a real, freshly migrated database" },
  { big: "34", label: "screens", note: "each shown on this page" },
  { big: "10k", label: "leads in one dev test", note: "first page about 14 ms on a laptop; real times vary" },
  { big: "0", label: "switches to skip approval", note: "none exists; a test fails if one appears" },
];

export const HONEST = [
  { title: "Sample is not results", text: "The demo's companies, people and messages are fictional, written into a database by a script. Nothing was researched, scored or sent by the system. The banner on every demo page says so." },
  { title: "Failures are recorded, not hidden", text: "In real use on free AI tiers, large batches can hit rate limits. The system records those failures so they can be retried. The sample's jobs list shows none only because it was generated that way." },
  { title: "Nothing is sent without a person", text: "Every outreach message, follow-up and reply needs a person's approval of that exact message. The demo cannot send at all: it has no mail account, no AI key, and the gate refuses every message." },
];

export const STACK = [
  { k: "Next.js 16 · React 19", v: "App Router, server components, a typed API" },
  { k: "PostgreSQL · Prisma", v: "Additive migrations; tests run on a real database" },
  { k: "Durable workflows", v: "Lease-protected jobs, one 15-minute schedule" },
  { k: "SendGate", v: "The single choke point for every outbound email" },
  { k: "Roles and sessions", v: "Administrator, member, read-only viewer; sessions checked on every read" },
  { k: "Free-first AI", v: "Ollama or free cloud tiers with automatic fallback" },
];
