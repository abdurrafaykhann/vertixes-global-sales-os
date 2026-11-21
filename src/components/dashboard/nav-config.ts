import {
  Activity,
  BarChart3,
  Bot,
  Inbox,
  BookOpen,
  CalendarDays,
  CheckSquare,
  FileBarChart,
  HeartPulse,
  ScrollText,
  ShieldBan,
  ShieldCheck,
  UserCog,
  KanbanSquare,
  LayoutDashboard,
  LayoutTemplate,
  ListChecks,
  ListOrdered,
  Megaphone,
  MessagesSquare,
  Microscope,
  Plug,
  Repeat,
  Send,
  Settings,
  Sparkles,
  Target,
  Users,
  Workflow,
  type LucideIcon,
} from "lucide-react";

export interface NavItem {
  label: string;
  href: string;
  icon: LucideIcon;
}

export interface NavSection {
  label?: string;
  items: NavItem[];
}

export const navSections: NavSection[] = [
  {
    items: [
      { label: "Overview", href: "/overview", icon: LayoutDashboard },
      { label: "AI Assistant", href: "/assistant", icon: Sparkles },
      { label: "Jobs", href: "/jobs", icon: ListChecks },
    ],
  },
  {
    label: "Prospecting",
    items: [
      { label: "Leads", href: "/leads", icon: Users },
      { label: "Campaigns", href: "/campaigns", icon: Megaphone },
      { label: "Opportunities", href: "/opportunities", icon: Target },
      { label: "Research", href: "/research", icon: Microscope },
    ],
  },
  {
    label: "Sales",
    items: [
      { label: "Outreach", href: "/outreach", icon: Send },
      { label: "Outreach campaigns", href: "/outreach/campaigns", icon: ListOrdered },
      { label: "Inbox", href: "/inbox", icon: Inbox },
      { label: "Conversations", href: "/conversations", icon: MessagesSquare },
      { label: "Follow-ups", href: "/followups", icon: Repeat },
      { label: "Do-not-contact", href: "/suppression", icon: ShieldBan },
      { label: "Tasks", href: "/tasks", icon: CheckSquare },
      { label: "Meetings", href: "/meetings", icon: CalendarDays },
      { label: "Pipeline", href: "/pipeline", icon: KanbanSquare },
    ],
  },
  {
    label: "Products",
    items: [
      { label: "Agent Inventory", href: "/agents", icon: Bot },
      { label: "Case Studies", href: "/case-studies", icon: BookOpen },
      { label: "Website Concepts", href: "/website-concepts", icon: LayoutTemplate },
    ],
  },
  {
    label: "Automation",
    items: [
      { label: "Workflows", href: "/workflows", icon: Workflow },
      { label: "Activity", href: "/activity", icon: Activity },
      { label: "n8n", href: "/n8n", icon: Plug },
      { label: "Integrations health", href: "/integrations", icon: HeartPulse },
    ],
  },
  {
    items: [
      { label: "Analytics", href: "/analytics", icon: BarChart3 },
      { label: "Reports", href: "/reports", icon: FileBarChart },
      { label: "Settings", href: "/settings", icon: Settings },
    ],
  },
];

/** Only shown to administrators. The pages and APIs behind them refuse everyone else regardless. */
export const adminNavSection: NavSection = {
  label: "Administration",
  items: [
    { label: "Users", href: "/admin/users", icon: UserCog },
    { label: "Audit log", href: "/admin/audit", icon: ScrollText },
    { label: "Data requests", href: "/admin/data", icon: ShieldCheck },
  ],
};
