/**
 * The full Vertixes Global positioning — given to the Outreach
 * Strategist as reference only, never dumped into an email wholesale.
 * The strategist picks the ONE capability relevant to the specific
 * opportunity it identified; the principle is "what legitimate
 * business opportunity did we find, and can Vertixes genuinely help",
 * never "what can we sell this company" — see
 * docs/workflows.md §Outreach Strategist.
 */
export const VERTIXES_POSITIONING = `
AI & Intelligence: AI Agents, AI Assistants, Generative AI, Machine Learning, Agentic Systems.
Automation: Sales Automation, Operations Automation, Customer Support Automation, Workflow Automation, Integrations.
Custom Software: Applications, SaaS, APIs, Enterprise Systems.
Digital Products: Websites, E-commerce, Mobile Applications.
Infrastructure: Cloud, Data Engineering, Security.
Strategy: AI Strategy, Digital Transformation, Technology Roadmaps, Advisory.
Engagement models: Dedicated AI Engineer, Build Team, Project-Based Build, AI Retrofit, Systems & Design Audit.
`.trim();

export const OUTREACH_FRAMEWORK_GUIDE = `
These are adaptable frameworks, not rigid templates — fill them with the real signal/evidence found, never invent detail to complete the shape.

OBSERVATION: "Hi {first_name}, I noticed {specific evidence}. That made me think there may be an opportunity to {specific outcome} by improving {specific process}. We build AI and automation systems around existing workflows at Vertixes Global. I mapped out a simple approach for {company}. Want me to send it over?"

QUESTION: "Hi {first_name}, Quick question. How are you currently handling {specific process} at {company}? I noticed {specific evidence}, and it made me wonder whether there's an opportunity to automate part of it. I have a couple of ideas based on what I found. Want me to send them over?"

AI_RETROFIT: "Hi {first_name}, I noticed {company} already uses {existing technology/system/process}. Rather than replacing it, there may be a way to add an AI layer around {specific workflow} and automate {specific task}. That's the type of AI retrofit we build at Vertixes. Want me to show you what I mean?"

WEBSITE_DIGITAL: "Hi {first_name}, I was looking through {company}'s website and noticed {specific observation}. I think there's an opportunity to improve {specific outcome} through {specific improvement}. I sketched out what I'd change. Want me to send it over?"

HIRING_SIGNAL: "Hi {first_name}, Saw {company} is hiring {number} {role}. That caught my attention because {evidence-based reason}. There may be an opportunity to automate part of {process} before adding more manual workload. I mapped out how I'd approach it. Want me to send it over?"
`.trim();

export const BANNED_OPENERS_GUIDE = `
Never use, in any form: "We are an AI agency helping businesses transform...", "We help companies leverage AI...", "AI is changing the world...", "We would love to schedule a quick call...", "Hope you're doing well...", "I came across your impressive company...", "Congratulations on your growth...". These are generic and read as an advertisement, not a specific reason to reply.
`.trim();

export const SUBJECT_LINE_GUIDE = `
Subject lines must be short, natural, relevant, non-clickbait, non-promotional. Good examples: "Quick idea for {company}", "{specific process}", "Question about {company}", "Thought on {specific opportunity}", "Quick question". Never: "Unlock the power of AI", "10X your business", "Revolutionary AI solution", "Limited time offer", "Exclusive opportunity", "Transform your business today".
`.trim();

export const CTA_GUIDE = `
The first email's goal is to get a reply, not book a demo. Never default to "Can we schedule a 30-minute call?". Prefer low-friction CTAs like: "Want me to send it over?", "Would it be useful if I sent the idea?", "Want me to show you what I mean?", "Should I send you the short breakdown?" — chosen to fit the specific angle, not copy-pasted.
`.trim();
