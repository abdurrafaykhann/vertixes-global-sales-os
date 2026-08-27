import { db } from "@/server/db";
import type { CompanyInput, ContactInput } from "@/lib/validation/crm";

export async function createCompany(input: CompanyInput) {
  return db.company.create({ data: input });
}

export async function getCompany(id: string) {
  return db.company.findUnique({
    where: { id },
    include: { contacts: true, leads: { include: { campaign: true } } },
  });
}

export async function listCompanies() {
  return db.company.findMany({ orderBy: { createdAt: "desc" } });
}

export async function createContact(input: ContactInput) {
  return db.contact.create({
    data: {
      ...input,
      email: input.email || undefined,
    },
  });
}

export async function deleteDemoData() {
  await db.lead.deleteMany({
    where: { OR: [{ company: { isDemo: true } }, { campaign: { isDemo: true } }] },
  });
  await db.company.deleteMany({ where: { isDemo: true } });
  await db.campaign.deleteMany({ where: { isDemo: true } });
}
