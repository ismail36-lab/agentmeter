import type { MetadataRoute } from "next";

export default function robots(): MetadataRoute.Robots {
  return {
    rules: [
      {
        userAgent: "*",
        allow: ["/", "/docs", "/login", "/signup", "/privacy", "/terms", "/dpa"],
        disallow: ["/api/", "/dashboard"],
      },
    ],
    sitemap: "https://meterix.dev/sitemap.xml",
  };
}
