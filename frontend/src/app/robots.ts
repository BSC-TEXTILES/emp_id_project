import type { MetadataRoute } from "next";

/**
 * robots.txt for the internal HR system.
 *
 * Employee records are private, so nothing here is meant to be indexed by
 * search engines or AI crawlers. Signed-in areas and the API are disallowed
 * outright; the remaining public pages (login, apply, register) stay crawlable
 * only so crawlers can read their `noindex` meta tag from the root layout
 * (a disallowed page can still be listed by URL without it).
 */
export default function robots(): MetadataRoute.Robots {
  return {
    rules: {
      userAgent: "*",
      allow: "/",
      disallow: ["/api/", "/dashboard", "/employee"],
    },
  };
}
