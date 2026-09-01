import { z } from "zod";

export const createEmailAccountSchema = z.object({
  label: z.string().min(1),
  smtpHost: z.string().min(1),
  smtpPort: z.number().int().min(1).max(65535).optional(),
  smtpUser: z.string().min(1),
  smtpPassword: z.string().min(1),
  smtpFrom: z.string().optional(),
  imapHost: z.string().optional(),
  imapUser: z.string().optional(),
  imapPassword: z.string().optional(),
  dailySendLimit: z.number().int().min(1).max(10000).optional(),
  isDefault: z.boolean().optional(),
});

export const updateEmailAccountSchema = z.object({
  label: z.string().min(1).optional(),
  smtpHost: z.string().min(1).optional(),
  smtpPort: z.number().int().min(1).max(65535).optional(),
  smtpUser: z.string().min(1).optional(),
  smtpPassword: z.string().min(1).optional(),
  smtpFrom: z.string().optional(),
  imapHost: z.string().optional(),
  imapUser: z.string().optional(),
  imapPassword: z.string().optional(),
  dailySendLimit: z.number().int().min(1).max(10000).optional(),
  isDefault: z.boolean().optional(),
  isActive: z.boolean().optional(),
});
