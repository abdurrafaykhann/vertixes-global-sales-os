import { PrismaClient, type LeadStatus } from "@prisma/client";
import bcrypt from "bcryptjs";

const db = new PrismaClient();

async function seedAdmin() {
  const email = process.env.SEED_ADMIN_EMAIL ?? "admin@vertixesglobal.com";
  const name = process.env.SEED_ADMIN_NAME ?? "Rafay";

  const existing = await db.user.findUnique({ where: { email } });
  if (existing) {
    console.log(`Admin user ${email} already exists — skipping.`);
    return existing;
  }

  // Audit F-22: no built-in default password. The admin password must be supplied
  // explicitly, and is never echoed back to the console.
  const password = process.env.SEED_ADMIN_PASSWORD;
  if (!password || password.length < 12) {
    throw new Error(
      "SEED_ADMIN_PASSWORD must be set to a password of at least 12 characters to create the admin user.",
    );
  }

  const passwordHash = await bcrypt.hash(password, 12);
  const user = await db.user.create({
    data: { email, name, passwordHash, role: "ADMIN" },
  });

  console.log(`Seeded admin user: ${email}`);
  return user;
}

interface DemoCompanySpec {
  name: string;
  domain: string;
  website: string;
  industry: string;
  location: string;
  sizeRange: string;
  description: string;
  technologies: string[];
  contact: { name: string; jobTitle: string; email: string };
  status: LeadStatus;
  leadScore: number;
  websiteScore: number | null;
  aiOpportunityScore: number | null;
}

const DEMO_COMPANIES: DemoCompanySpec[] = [
  {
    name: "Al Falah Construction Group",
    domain: "alfalahconstruction.example",
    website: "https://alfalahconstruction.example",
    industry: "Construction",
    location: "Dubai, UAE",
    sizeRange: "50-100",
    description: "Mid-size commercial construction contractor serving Dubai and Sharjah.",
    technologies: ["WordPress", "WhatsApp Business"],
    contact: { name: "Omar Haddad", jobTitle: "Operations Manager", email: "omar@alfalahconstruction.example" },
    status: "OPPORTUNITY",
    leadScore: 82,
    websiteScore: 41,
    aiOpportunityScore: 88,
  },
  {
    name: "Meridian Dental Studio",
    domain: "meridiandental.example",
    website: "https://meridiandental.example",
    industry: "Healthcare",
    location: "Austin, TX",
    sizeRange: "10-25",
    description: "Multi-chair dental practice with two locations.",
    technologies: ["Squarespace", "Calendly"],
    contact: { name: "Dr. Lauren Kim", jobTitle: "Practice Owner", email: "lauren@meridiandental.example" },
    status: "OUTREACH",
    leadScore: 74,
    websiteScore: 58,
    aiOpportunityScore: 76,
  },
  {
    name: "Northwind Logistics",
    domain: "northwindlogistics.example",
    website: "https://northwindlogistics.example",
    industry: "Logistics",
    location: "Toronto, Canada",
    sizeRange: "100-250",
    description: "Regional freight and warehousing provider.",
    technologies: ["Custom CRM", "Zendesk"],
    contact: { name: "Priya Nair", jobTitle: "Head of Customer Ops", email: "priya@northwindlogistics.example" },
    status: "REPLIED",
    leadScore: 79,
    websiteScore: 65,
    aiOpportunityScore: 71,
  },
  {
    name: "Coastal Realty Partners",
    domain: "coastalrealtypartners.example",
    website: "https://coastalrealtypartners.example",
    industry: "Real Estate",
    location: "Miami, FL",
    sizeRange: "10-50",
    description: "Boutique residential brokerage.",
    technologies: ["Wix", "Mailchimp"],
    contact: { name: "Diego Ruiz", jobTitle: "Managing Broker", email: "diego@coastalrealtypartners.example" },
    status: "NEW",
    leadScore: 55,
    websiteScore: 39,
    aiOpportunityScore: 62,
  },
  {
    name: "Bright Path Orthodontics",
    domain: "brightpathortho.example",
    website: "https://brightpathortho.example",
    industry: "Healthcare",
    location: "Denver, CO",
    sizeRange: "10-25",
    description: "Single-location orthodontics practice, family-owned.",
    technologies: ["WordPress"],
    contact: { name: "Dr. Aisha Bello", jobTitle: "Owner", email: "aisha@brightpathortho.example" },
    status: "QUALIFIED",
    leadScore: 68,
    websiteScore: 47,
    aiOpportunityScore: 73,
  },
  {
    name: "Ironclad Fabrication Co.",
    domain: "ironcladfab.example",
    website: "https://ironcladfab.example",
    industry: "Manufacturing",
    location: "Pittsburgh, PA",
    sizeRange: "25-100",
    description: "Custom metal fabrication for industrial clients.",
    technologies: ["Static HTML site"],
    contact: { name: "Frank Delgado", jobTitle: "General Manager", email: "frank@ironcladfab.example" },
    status: "RESEARCHING",
    leadScore: 60,
    websiteScore: 28,
    aiOpportunityScore: null,
  },
  {
    name: "Zenith Legal Advisors",
    domain: "zenithlegal.example",
    website: "https://zenithlegal.example",
    industry: "Legal Services",
    location: "Manchester, UK",
    sizeRange: "10-50",
    description: "Boutique commercial law firm.",
    technologies: ["Clio", "WordPress"],
    contact: { name: "Helen Ward", jobTitle: "Managing Partner", email: "helen@zenithlegal.example" },
    status: "MEETING",
    leadScore: 85,
    websiteScore: 62,
    aiOpportunityScore: 80,
  },
  {
    name: "Summit Fitness Collective",
    domain: "summitfitnesscollective.example",
    website: "https://summitfitnesscollective.example",
    industry: "Fitness & Wellness",
    location: "Salt Lake City, UT",
    sizeRange: "10-25",
    description: "Boutique gym chain with 3 locations.",
    technologies: ["Mindbody", "Instagram"],
    contact: { name: "Jordan Lee", jobTitle: "Operations Director", email: "jordan@summitfitness.example" },
    status: "PROPOSAL",
    leadScore: 90,
    websiteScore: 54,
    aiOpportunityScore: 84,
  },
  {
    name: "Cedar & Stone Interiors",
    domain: "cedarstoneinteriors.example",
    website: "https://cedarstoneinteriors.example",
    industry: "Interior Design",
    location: "Portland, OR",
    sizeRange: "1-10",
    description: "Independent residential interior design studio.",
    technologies: ["Squarespace"],
    contact: { name: "Maya Chen", jobTitle: "Founder", email: "maya@cedarstoneinteriors.example" },
    status: "LOST",
    leadScore: 40,
    websiteScore: 70,
    aiOpportunityScore: 35,
  },
  {
    name: "Vantage HVAC Services",
    domain: "vantagehvac.example",
    website: "https://vantagehvac.example",
    industry: "Home Services",
    location: "Phoenix, AZ",
    sizeRange: "25-50",
    description: "Residential and light-commercial HVAC installation and repair.",
    technologies: ["ServiceTitan", "WordPress"],
    contact: { name: "Rick Alvarez", jobTitle: "Owner", email: "rick@vantagehvac.example" },
    status: "WON",
    leadScore: 95,
    websiteScore: 66,
    aiOpportunityScore: 91,
  },
];

async function seedCrmDemoData() {
  const existingDemo = await db.company.findFirst({ where: { isDemo: true } });
  if (existingDemo) {
    console.log("Demo CRM data already present — skipping.");
    return;
  }

  const campaign = await db.campaign.create({
    data: {
      name: "Q1 Automation Outreach — North America & UAE",
      industry: "Multiple",
      location: "North America & UAE",
      companySizeRange: "10-250",
      opportunityFocus: "AI Automation",
      targetLeadCount: DEMO_COMPANIES.length,
      status: "ACTIVE",
      isDemo: true,
    },
  });

  await db.activity.create({
    data: {
      type: "CAMPAIGN_CREATED",
      message: `Campaign "${campaign.name}" created (demo data).`,
    },
  });

  for (const spec of DEMO_COMPANIES) {
    const company = await db.company.create({
      data: {
        name: spec.name,
        domain: spec.domain,
        website: spec.website,
        industry: spec.industry,
        location: spec.location,
        sizeRange: spec.sizeRange,
        description: spec.description,
        technologies: spec.technologies,
        source: "Demo seed",
        isDemo: true,
      },
    });

    await db.contact.create({
      data: {
        companyId: company.id,
        name: spec.contact.name,
        jobTitle: spec.contact.jobTitle,
        email: spec.contact.email,
        isVerified: true,
      },
    });

    const lead = await db.lead.create({
      data: {
        companyId: company.id,
        campaignId: campaign.id,
        status: spec.status,
        leadScore: spec.leadScore,
        websiteScore: spec.websiteScore,
        aiOpportunityScore: spec.aiOpportunityScore,
        researchStatus: spec.status === "NEW" ? "PENDING" : "DONE",
      },
    });

    await db.activity.create({
      data: {
        companyId: company.id,
        leadId: lead.id,
        type: "LEAD_DISCOVERED",
        message: `${company.name} discovered via campaign "${campaign.name}".`,
      },
    });

    if (spec.status !== "NEW") {
      await db.activity.create({
        data: {
          companyId: company.id,
          leadId: lead.id,
          type: "STATUS_CHANGED",
          message: `${company.name} moved to ${spec.status.replaceAll("_", " ")}.`,
          metadata: { status: spec.status },
        },
      });
    }
  }

  console.log(`Seeded ${DEMO_COMPANIES.length} demo companies/leads under "${campaign.name}".`);
}

interface AgentSpec {
  name: string;
  slug: string;
  description: string;
  category: string;
  capabilities: string[];
  problemsSolved: string[];
  industries: string[];
  integrations: string[];
  inputRequirements: string;
  output: string;
  deploymentRequirements: string;
  estImplementationDays: number;
  setupPrice: number;
  monthlyPrice: number;
  tags: string[];
}

const AGENTS: AgentSpec[] = [
  {
    name: "AI Customer Support Agent",
    slug: "ai-customer-support-agent",
    description:
      "Answers routine customer questions on the website and email 24/7, escalating anything it isn't confident about to a human.",
    category: "Customer Support",
    capabilities: [
      "Answers FAQs from a knowledge base",
      "Handles order/booking status questions",
      "Escalates low-confidence or sensitive queries",
      "Multi-channel: web chat + email",
    ],
    problemsSolved: [
      "Repetitive customer inquiries handled manually",
      "Slow response times outside business hours",
    ],
    industries: ["Healthcare", "Home Services", "Retail", "Professional Services"],
    integrations: ["Website chat widget", "Email inbox", "Knowledge base / FAQ source"],
    inputRequirements: "Website FAQ/knowledge content, support email access.",
    output: "Chat and email responses, escalation tickets for the human team.",
    deploymentRequirements: "Chat widget embed or email forwarding rule; no CRM required to start.",
    estImplementationDays: 7,
    setupPrice: 1500,
    monthlyPrice: 300,
    tags: ["support", "chat", "email"],
  },
  {
    name: "AI Lead Qualification Agent",
    slug: "ai-lead-qualification-agent",
    description:
      "Engages inbound leads immediately, asks qualifying questions, and scores/routes them so sales only spends time on real opportunities.",
    category: "Sales",
    capabilities: [
      "Instant response to inbound form submissions",
      "Structured qualifying questions",
      "Lead scoring",
      "CRM handoff with full context",
    ],
    problemsSolved: [
      "Inbound leads go cold waiting for manual follow-up",
      "Sales time wasted on unqualified leads",
    ],
    industries: ["Real Estate", "Construction", "Professional Services", "SaaS"],
    integrations: ["Web forms", "CRM", "Email/SMS"],
    inputRequirements: "Lead intake form or CRM webhook, qualifying-question script.",
    output: "Qualified lead record with score and summary, routed to the right rep.",
    deploymentRequirements: "Form webhook or CRM API access.",
    estImplementationDays: 10,
    setupPrice: 2000,
    monthlyPrice: 400,
    tags: ["leads", "qualification", "crm"],
  },
  {
    name: "AI Sales Email Agent",
    slug: "ai-sales-email-agent",
    description:
      "Drafts personalized outreach and follow-up emails from real research on each prospect, for human approval before sending.",
    category: "Sales",
    capabilities: [
      "Research-grounded personalized drafts",
      "Follow-up sequencing",
      "Reply intent classification",
      "Human approval queue",
    ],
    problemsSolved: [
      "Manual outreach doesn't scale",
      "Generic templates get low reply rates",
    ],
    industries: ["Any B2B"],
    integrations: ["Email provider (SMTP/Gmail)", "CRM"],
    inputRequirements: "Prospect research, case studies, sending mailbox.",
    output: "Draft emails pending approval, sent messages, classified replies.",
    deploymentRequirements: "SMTP or Gmail API credentials; sending domain warm-up recommended.",
    estImplementationDays: 12,
    setupPrice: 2500,
    monthlyPrice: 500,
    tags: ["outreach", "email", "sales"],
  },
  {
    name: "AI Appointment Booking Agent",
    slug: "ai-appointment-booking-agent",
    description:
      "Lets prospects and customers book meetings or service appointments in natural language, synced directly to the real calendar.",
    category: "Scheduling",
    capabilities: [
      "Natural-language scheduling",
      "Calendar availability sync",
      "Automated reminders",
      "Reschedule/cancel handling",
    ],
    problemsSolved: [
      "Back-and-forth email scheduling",
      "No-shows from lack of reminders",
    ],
    industries: ["Healthcare", "Home Services", "Fitness & Wellness", "Professional Services"],
    integrations: ["Calendar provider", "SMS/Email reminders"],
    inputRequirements: "Calendar access, service/meeting types and durations.",
    output: "Booked calendar events, reminder messages.",
    deploymentRequirements: "Calendar provider API credentials.",
    estImplementationDays: 8,
    setupPrice: 1800,
    monthlyPrice: 350,
    tags: ["scheduling", "calendar"],
  },
  {
    name: "CRM Automation Agent",
    slug: "crm-automation-agent",
    description:
      "Keeps the CRM up to date automatically — logging activity, updating pipeline stages, and flagging stale deals — without manual data entry.",
    category: "Operations",
    capabilities: [
      "Automatic activity logging",
      "Pipeline stage updates from email/call signals",
      "Stale-deal alerts",
      "Data hygiene / deduplication",
    ],
    problemsSolved: [
      "Reps skip manual CRM updates",
      "Pipeline data becomes stale and unreliable",
    ],
    industries: ["Any B2B with a CRM"],
    integrations: ["CRM", "Email", "Calendar"],
    inputRequirements: "CRM API access and pipeline stage definitions.",
    output: "Updated CRM records, stale-deal notifications.",
    deploymentRequirements: "CRM API credentials with write access.",
    estImplementationDays: 9,
    setupPrice: 2200,
    monthlyPrice: 450,
    tags: ["crm", "automation", "operations"],
  },
];

async function seedAgents() {
  const existing = await db.agent.findFirst();
  if (existing) {
    console.log("Agent inventory already seeded — skipping.");
    return;
  }

  const created: Record<string, string> = {};
  for (const spec of AGENTS) {
    const agent = await db.agent.create({ data: { ...spec, status: "ACTIVE" } });
    created[spec.slug] = agent.id;
  }

  const caseStudies = [
    {
      title: "24/7 Customer Support Without Adding Headcount",
      clientName: "Meridian Health Partners",
      industry: "Healthcare",
      problem:
        "Front-desk staff were spending hours a day answering the same insurance and scheduling questions by phone and email, causing hold times to climb.",
      solution:
        "Deployed the AI Customer Support Agent on the website and patient email inbox, trained on the practice's FAQ and insurance policies.",
      implementation: "Live within 8 business days; escalation rules tuned over the first two weeks.",
      results:
        "Cut average response time from 6 hours to under 2 minutes for routine questions, with front-desk call volume down noticeably.",
      metrics: { responseTimeBefore: "6 hours", responseTimeAfter: "2 minutes" },
      technologies: ["Website chat", "Email"],
      approvedClaims: [
        "Reduced average response time from 6 hours to under 2 minutes",
        "Lowered front-desk phone volume",
      ],
      mediaUrls: [],
      agentSlugs: ["ai-customer-support-agent"],
    },
    {
      title: "Doubling Qualified Leads Reaching Sales",
      clientName: "Northgate Realty Group",
      industry: "Real Estate",
      problem:
        "Inbound web leads sat unanswered for hours before an agent could follow up, and many turned out to be unqualified once contacted.",
      solution:
        "Deployed the AI Lead Qualification Agent to respond within seconds, ask qualifying questions, and route only scored leads to agents.",
      implementation: "Connected to the existing web forms and CRM within two weeks.",
      results:
        "The share of inbound leads that reached a qualified conversation with an agent roughly doubled within the first quarter.",
      metrics: { qualifiedLeadRateChange: "~2x" },
      technologies: ["Web forms", "CRM"],
      approvedClaims: ["Roughly doubled the qualified-lead rate within one quarter"],
      mediaUrls: [],
      agentSlugs: ["ai-lead-qualification-agent"],
    },
    {
      title: "Eliminating No-Shows With Automated Booking",
      clientName: "Summit Wellness Clinics",
      industry: "Fitness & Wellness",
      problem:
        "Clients booked appointments by phone during business hours only, and no-shows were common with no reminder system in place.",
      solution:
        "Deployed the AI Appointment Booking Agent with calendar sync and automated SMS/email reminders.",
      implementation: "Connected to the clinic's existing calendar system in one week.",
      results: "No-show rate dropped noticeably after reminders went live, and after-hours bookings became possible for the first time.",
      metrics: { noShowRateChange: "reduced" },
      technologies: ["Calendar sync", "SMS", "Email"],
      approvedClaims: ["Reduced no-show rate after introducing automated reminders"],
      mediaUrls: [],
      agentSlugs: ["ai-appointment-booking-agent"],
    },
  ];

  for (const cs of caseStudies) {
    const { agentSlugs, ...rest } = cs;
    await db.caseStudy.create({
      data: {
        ...rest,
        agents: {
          create: agentSlugs.map((slug) => ({ agentId: created[slug] })),
        },
      },
    });
  }

  console.log(`Seeded ${AGENTS.length} agents and ${caseStudies.length} case studies.`);
}

async function main() {
  await seedAdmin();
  // SEED_SCOPE=reference seeds only the admin, agent inventory and case studies (used by the sample-data
  // showcase, which brings its own, much larger, clearly labelled data set).
  if (process.env.SEED_SCOPE !== "reference") await seedCrmDemoData();
  await seedAgents();
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(async () => {
    await db.$disconnect();
  });
