import { MetadataRoute } from "next";

export default function robots(): MetadataRoute.Robots {
  return {
    // /audit?channel=<name> reruns an audit of one channel. Those links are for
    // the person who shares them, not for search results about that channel.
    rules: { userAgent: "*", allow: "/", disallow: ["/audit?", "/api/audit/"] },
    sitemap: "https://tradeclaw.win/sitemap.xml",
  };
}
