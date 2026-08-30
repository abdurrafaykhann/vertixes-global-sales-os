import { z } from "zod";

export const startWebsiteConceptSchema = z.object({
  leadId: z.string().min(1),
});

export const websiteConceptSectionSchema = z.object({
  title: z.string().min(1),
  purpose: z.string().min(1),
  contentSummary: z.string().min(1),
});

export const websiteConceptColorPaletteSchema = z.object({
  primary: z.string().min(1),
  secondary: z.string().min(1),
  accent: z.string().min(1),
});

export const websiteConceptResultSchema = z.object({
  headline: z.string().min(1),
  subheadline: z.string().min(1),
  sections: z.array(websiteConceptSectionSchema).min(3).max(7),
  styleDirection: z.string().min(1),
  colorPalette: websiteConceptColorPaletteSchema,
  redesignPitch: z.string().min(1),
  groundedFacts: z.array(z.string()),
});

export type WebsiteConceptResult = z.infer<typeof websiteConceptResultSchema>;
