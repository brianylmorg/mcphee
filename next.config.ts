import type { NextConfig } from "next";

// Baseline security headers for every response (pattern from OGP's starter-kit).
// The app never uses the camera, microphone or location; the screenshot import
// uses a plain file picker, which Permissions-Policy does not affect.
export const securityHeaders = [
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  { key: "X-Frame-Options", value: "DENY" },
  {
    key: "Permissions-Policy",
    value: "camera=(), microphone=(), geolocation=(), payment=(), usb=(), browsing-topics=()",
  },
  // Production only, so local `next dev` over https never pins localhost.
  ...(process.env.NODE_ENV === "production"
    ? [{ key: "Strict-Transport-Security", value: "max-age=63072000; includeSubDomains" }]
    : []),
];

const nextConfig: NextConfig = {
  serverExternalPackages: ["@libsql/client"],
  poweredByHeader: false,
  // Only scripts/verify.sh sets this, right after its own typecheck step. Vercel still checks types.
  typescript: { ignoreBuildErrors: process.env.MCPHEE_VERIFY_TYPES_DONE === "1" },
  // Lets an installed app know which release it is running (see AppUpdateWatcher).
  env: { NEXT_PUBLIC_BUILD_ID: process.env.VERCEL_GIT_COMMIT_SHA ?? "dev" },
  turbopack: {
    root: process.cwd(),
  },
  async headers() {
    return [{ source: "/:path*", headers: securityHeaders }];
  },
};

export default nextConfig;
