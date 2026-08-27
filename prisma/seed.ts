import { PrismaClient, type LeadStatus } from "@prisma/client";
import bcrypt from "bcryptjs";

const db = new PrismaClient();

async function seedAdmin() {
  const email = process.env.SEED_ADMIN_EMAIL ?? "admin@vertixesglobal.com";
  const password = process.env.SEED_ADMIN_PASSWORD ?? "changeme123";
  const name = process.env.SEED_ADMIN_NAME ?? "Rafay";

  const existing = await db.user.findUnique({ where: { email } });
  if (existing) {
    console.log(`Admin user ${email} already exists — skipping.`);
    return existing;
  }

  const passwordHash = await bcrypt.hash(password, 10);
  const user = await db.user.create({
    data: { email, name, passwordHash, role: "ADMIN" },
  });

  console.log(`Seeded admin user: ${email} / ${password}`);
  console.log(
    "Set SEED_ADMIN_EMAIL / SEED_ADMIN_PASSWORD env vars before seeding in a real environment.",
  );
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
    domain: "alfalahconstruction.ae",
    website: "https://alfalahconstruction.ae",
    industry: "Construction",
    location: "Dubai, UAE",
    sizeRange: "50-100",
    description: "Mid-size commercial construction contractor serving Dubai and Sharjah.",
    technologies: ["WordPress", "WhatsApp Business"],
    contact: { name: "Omar Haddad", jobTitle: "Operations Manager", email: "omar@alfalahconstruction.ae" },
    status: "OPPORTUNITY",
    leadScore: 82,
    websiteScore: 41,
    aiOpportunityScore: 88,
  },
  {
    name: "Meridian Dental Studio",
    domain: "meridiandental.com",
    website: "https://meridiandental.com",
    industry: "Healthcare",
    location: "Austin, TX",
    sizeRange: "10-25",
    description: "Multi-chair dental practice with two locations.",
    technologies: ["Squarespace", "Calendly"],
    contact: { name: "Dr. Lauren Kim", jobTitle: "Practice Owner", email: "lauren@meridiandental.com" },
    status: "OUTREACH",
    leadScore: 74,
    websiteScore: 58,
    aiOpportunityScore: 76,
  },
  {
    name: "Northwind Logistics",
    domain: "northwindlogistics.ca",
    website: "https://northwindlogistics.ca",
    industry: "Logistics",
    location: "Toronto, Canada",
    sizeRange: "100-250",
    description: "Regional freight and warehousing provider.",
    technologies: ["Custom CRM", "Zendesk"],
    contact: { name: "Priya Nair", jobTitle: "Head of Customer Ops", email: "priya@northwindlogistics.ca" },
    status: "REPLIED",
    leadScore: 79,
    websiteScore: 65,
    aiOpportunityScore: 71,
  },
  {
    name: "Coastal Realty Partners",
    domain: "coastalrealtypartners.com",
    website: "https://coastalrealtypartners.com",
    industry: "Real Estate",
    location: "Miami, FL",
    sizeRange: "10-50",
    description: "Boutique residential brokerage.",
    technologies: ["Wix", "Mailchimp"],
    contact: { name: "Diego Ruiz", jobTitle: "Managing Broker", email: "diego@coastalrealtypartners.com" },
    status: "NEW",
    leadScore: 55,
    websiteScore: 39,
    aiOpportunityScore: 62,
  },
  {
    name: "Bright Path Orthodontics",
    domain: "brightpathortho.com",
    website: "https://brightpathortho.com",
    industry: "Healthcare",
    location: "Denver, CO",
    sizeRange: "10-25",
    description: "Single-location orthodontics practice, family-owned.",
    technologies: ["WordPress"],
    contact: { name: "Dr. Aisha Bello", jobTitle: "Owner", email: "aisha@brightpathortho.com" },
    status: "QUALIFIED",
    leadScore: 68,
    websiteScore: 47,
    aiOpportunityScore: 73,
  },
  {
    name: "Ironclad Fabrication Co.",
    domain: "ironcladfab.com",
    website: "https://ironcladfab.com",
    industry: "Manufacturing",
    location: "Pittsburgh, PA",
    sizeRange: "25-100",
    description: "Custom metal fabrication for industrial clients.",
    technologies: ["Static HTML site"],
    contact: { name: "Frank Delgado", jobTitle: "General Manager", email: "frank@ironcladfab.com" },
    status: "RESEARCHING",
    leadScore: 60,
    websiteScore: 28,
    aiOpportunityScore: null,
  },
  {
    name: "Zenith Legal Advisors",
    domain: "zenithlegal.co.uk",
    website: "https://zenithlegal.co.uk",
    industry: "Legal Services",
    location: "Manchester, UK",
    sizeRange: "10-50",
    description: "Boutique commercial law firm.",
    technologies: ["Clio", "WordPress"],
    contact: { name: "Helen Ward", jobTitle: "Managing Partner", email: "helen@zenithlegal.co.uk" },
    status: "MEETING",
    leadScore: 85,
    websiteScore: 62,
    aiOpportunityScore: 80,
  },
  {
    name: "Summit Fitness Collective",
    domain: "summitfitnesscollective.com",
    website: "https://summitfitnesscollective.com",
    industry: "Fitness & Wellness",
    location: "Salt Lake City, UT",
    sizeRange: "10-25",
    description: "Boutique gym chain with 3 locations.",
    technologies: ["Mindbody", "Instagram"],
    contact: { name: "Jordan Lee", jobTitle: "Operations Director", email: "jordan@summitfitness.com" },
    status: "PROPOSAL",
    leadScore: 90,
    websiteScore: 54,
    aiOpportunityScore: 84,
  },
  {
    name: "Cedar & Stone Interiors",
    domain: "cedarstoneinteriors.com",
    website: "https://cedarstoneinteriors.com",
    industry: "Interior Design",
    location: "Portland, OR",
    sizeRange: "1-10",
    description: "Independent residential interior design studio.",
    technologies: ["Squarespace"],
    contact: { name: "Maya Chen", jobTitle: "Founder", email: "maya@cedarstoneinteriors.com" },
    status: "LOST",
    leadScore: 40,
    websiteScore: 70,
    aiOpportunityScore: 35,
  },
  {
    name: "Vantage HVAC Services",
    domain: "vantagehvac.com",
    website: "https://vantagehvac.com",
    industry: "Home Services",
    location: "Phoenix, AZ",
    sizeRange: "25-50",
    description: "Residential and light-commercial HVAC installation and repair.",
    technologies: ["ServiceTitan", "WordPress"],
    contact: { name: "Rick Alvarez", jobTitle: "Owner", email: "rick@vantagehvac.com" },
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

async function main() {
  await seedAdmin();
  await seedCrmDemoData();
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(async () => {
    await db.$disconnect();
  });
