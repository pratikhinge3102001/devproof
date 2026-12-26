import type { MetadataRoute } from "next";

export default function sitemap(): MetadataRoute.Sitemap {
  const baseUrl = (
    process.env.NEXT_PUBLIC_APP_URL || "https://devproof-eta.vercel.app"
  ).replace(/\/$/, "");

  const now = new Date();
  const routes: Array<{
    path: string;
    changeFrequency: MetadataRoute.Sitemap[number]["changeFrequency"];
    priority: number;
  }> = [
    { path: "", changeFrequency: "daily", priority: 1.0 },
    { path: "/qa", changeFrequency: "hourly", priority: 0.9 },
    { path: "/mentorship", changeFrequency: "hourly", priority: 0.85 },
    { path: "/campus", changeFrequency: "daily", priority: 0.85 },
    { path: "/jobs", changeFrequency: "daily", priority: 0.85 },
    { path: "/relay", changeFrequency: "daily", priority: 0.8 },
    { path: "/startup-lab", changeFrequency: "daily", priority: 0.8 },
    { path: "/channels", changeFrequency: "hourly", priority: 0.75 },
    { path: "/events", changeFrequency: "daily", priority: 0.75 },
  ];

  return routes.map((r) => ({
    url: `${baseUrl}${r.path}`,
    lastModified: now,
    changeFrequency: r.changeFrequency,
    priority: r.priority,
  }));
}
