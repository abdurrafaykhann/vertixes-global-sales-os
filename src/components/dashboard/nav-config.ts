export interface NavItem {
  label: string;
  href: string;
}

export interface NavSection {
  label?: string;
  items: NavItem[];
}

export const navSections: NavSection[] = [
  {
    items: [
      { label: "Overview", href: "/overview" },
      { label: "AI Assistant", href: "/assistant" },
      { label: "Jobs", href: "/jobs" },
    ],
  },
  {
    label: "Prospecting",
    items: [
      { label: "Leads", href: "/leads" },
      { label: "Campaigns", href: "/campaigns" },
      { label: "Opportunities", href: "/opportunities" },
      { label: "Research", href: "/research" },
    ],
  },
  {
    label: "Sales",
    items: [
      { label: "Outreach", href: "/outreach" },
      { label: "Conversations", href: "/conversations" },
      { label: "Follow-ups", href: "/followups" },
      { label: "Meetings", href: "/meetings" },
      { label: "Pipeline", href: "/pipeline" },
    ],
  },
  {
    label: "Products",
    items: [
      { label: "Agent Inventory", href: "/agents" },
      { label: "Case Studies", href: "/case-studies" },
      { label: "Website Concepts", href: "/website-concepts" },
    ],
  },
  {
    label: "Automation",
    items: [
      { label: "Workflows", href: "/workflows" },
      { label: "Activity", href: "/activity" },
      { label: "n8n", href: "/n8n" },
    ],
  },
  {
    items: [
      { label: "Analytics", href: "/analytics" },
      { label: "Settings", href: "/settings" },
    ],
  },
];
