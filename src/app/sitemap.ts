import type { MetadataRoute } from "next";

export default function sitemap(): MetadataRoute.Sitemap {
  const base = "https://radiogen.ai";

  // Only pages anyone can open. Support needs an account, sign-in is not
  // something to find in a search, and public registration no longer exists.
  // No lastModified: stamping "now" on every request claims changes that did
  // not happen, and crawlers learn to ignore it.
  return [
    { url: base, changeFrequency: "weekly", priority: 1.0 },
    { url: `${base}/guide`, changeFrequency: "monthly", priority: 0.6 },
    { url: `${base}/legal`, changeFrequency: "monthly", priority: 0.3 },
  ];
}
