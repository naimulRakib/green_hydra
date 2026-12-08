import type { NextConfig } from "next";

const supabaseHost = (() => {
  try { return new URL(process.env.NEXT_PUBLIC_SUPABASE_URL ?? "").hostname } catch { return null }
})();

const nextConfig: NextConfig = {
  // Ensure leaflet and react-leaflet are bundled for the browser (they use window/document)
  transpilePackages: ["leaflet", "react-leaflet", "@react-leaflet"],
  // Keep supabase out of the edge/browser SSR bundle — use it only in Node server context
  serverExternalPackages: ["@supabase/supabase-js", "@supabase/ssr"],
  // Public scan photos from Supabase storage are resized by next/image (older scans are full size, ~730 KB).
  images: {
    remotePatterns: supabaseHost
      ? [{ protocol: "https", hostname: supabaseHost, pathname: "/storage/v1/object/public/scan-images/**" }]
      : [],
  },
};

export default nextConfig;
