import { z } from "zod";
import { db } from "../db";

/**
 * Official BSC Textiles social media / company accounts shown on the public
 * QR profile. Managed in Administration → ID Card & Profile Settings; only
 * active (administrator-approved) accounts are published.
 */

export const SOCIAL_PLATFORMS = {
  instagram: { label: "Instagram", hosts: ["instagram.com"] },
  facebook: { label: "Facebook", hosts: ["facebook.com", "fb.com", "fb.me"] },
  youtube: { label: "YouTube", hosts: ["youtube.com", "youtu.be"] },
  x: { label: "X (Twitter)", hosts: ["x.com", "twitter.com"] },
  linkedin: { label: "LinkedIn", hosts: ["linkedin.com"] },
  whatsapp: { label: "WhatsApp", hosts: ["wa.me", "whatsapp.com"] },
  pinterest: { label: "Pinterest", hosts: ["pinterest.com", "pinterest.in", "pin.it"] },
  threads: { label: "Threads", hosts: ["threads.net", "threads.com"] },
  website: { label: "Website", hosts: [] as string[] },
  other: { label: "Other", hosts: [] as string[] },
} as const;

export type SocialPlatform = keyof typeof SOCIAL_PLATFORMS;

export const SOCIAL_PLATFORM_KEYS = Object.keys(SOCIAL_PLATFORMS) as SocialPlatform[];

export type SocialLink = {
  id: number;
  platform: SocialPlatform;
  label: string;
  handle: string | null;
  url: string;
  isActive: boolean;
  sortOrder: number;
};

function hostMatches(host: string, allowed: readonly string[]): boolean {
  const h = host.toLowerCase().replace(/^www\./, "").replace(/^m\./, "");
  return allowed.some((a) => h === a || h.endsWith(`.${a}`));
}

/** Returns an error message, or null when the URL is an https link to the platform's own domain. */
export function validateSocialUrl(platform: SocialPlatform, value: string): string | null {
  let url: URL;
  try {
    url = new URL(value.trim());
  } catch {
    return "Enter a full link starting with https://";
  }
  if (url.protocol !== "https:") return "Only secure https:// links are allowed";
  if (url.username || url.password) return "Links must not contain credentials";
  const hosts = SOCIAL_PLATFORMS[platform].hosts;
  if (hosts.length > 0 && !hostMatches(url.hostname, hosts)) {
    return `${SOCIAL_PLATFORMS[platform].label} links must point to ${hosts.join(" or ")}`;
  }
  return null;
}

export const socialLinkSchema = z
  .object({
    platform: z.enum(SOCIAL_PLATFORM_KEYS as [SocialPlatform, ...SocialPlatform[]]),
    label: z.string().trim().max(80).optional().default(""),
    handle: z.string().trim().max(120).optional().nullable(),
    url: z.string().trim().min(1, "Link is required").max(500),
    isActive: z.boolean().optional().default(true),
    sortOrder: z.coerce.number().int().min(0).max(999).optional().default(0),
  })
  .superRefine((value, ctx) => {
    const error = validateSocialUrl(value.platform, value.url);
    if (error) ctx.addIssue({ code: "custom", path: ["url"], message: error });
  })
  .transform((value) => ({
    ...value,
    label: value.label || SOCIAL_PLATFORMS[value.platform].label,
    handle: value.handle ? value.handle : null,
    url: new URL(value.url).toString(),
  }));

function toLink(row: Record<string, unknown>): SocialLink {
  return {
    id: Number(row.id),
    platform: (SOCIAL_PLATFORM_KEYS.includes(row.platform as SocialPlatform) ? row.platform : "other") as SocialPlatform,
    label: String(row.label ?? ""),
    handle: (row.handle as string | null) ?? null,
    url: String(row.url ?? ""),
    isActive: Boolean(row.isActive),
    sortOrder: Number(row.sortOrder ?? 0),
  };
}

export async function listSocialLinks(activeOnly = false): Promise<SocialLink[]> {
  try {
    const rows = await db.companySocialLink.findMany({
      where: activeOnly ? { isActive: true } : {},
      orderBy: [{ sortOrder: "asc" }, { id: "asc" }],
    });
    // Re-validate on read: a link edited directly in the database is never published unchecked.
    return (rows as Record<string, unknown>[])
      .map(toLink)
      .filter((l) => !activeOnly || validateSocialUrl(l.platform, l.url) === null);
  } catch {
    return [];
  }
}
