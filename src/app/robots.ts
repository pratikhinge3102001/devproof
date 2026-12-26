import type { MetadataRoute } from "next";

export default function robots(): MetadataRoute.Robots {
  const baseUrl = (
    process.env.NEXT_PUBLIC_APP_URL || "https://devproof-eta.vercel.app"
  ).replace(/\/$/, "");

  return {
    rules: [
      {
        userAgent: "*",
        allow: [
          "/",
          "/qa",
          "/mentorship",
          "/channels",
          "/startup-lab",
          "/campus",
          "/events",
          "/jobs",
          "/relay",
          "/u/",
        ],
        disallow: ["/org/", "/api/", "/auth/", "/reset-password"],
      },
    ],
    sitemap: `${baseUrl}/sitemap.xml`,
  };
}
