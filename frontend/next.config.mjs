import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const projectRoot = path.resolve(__dirname, "..");

// Next.js only loads .env files from its own project directory. This app keeps
// the single source of truth at the repository root, so load it here.
function loadRootEnv() {
  const file = path.join(projectRoot, ".env");
  if (!fs.existsSync(file)) return;
  for (const rawLine of fs.readFileSync(file, "utf8").split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith("#")) continue;
    const eq = line.indexOf("=");
    if (eq === -1) continue;
    const key = line.slice(0, eq).trim();
    let value = line.slice(eq + 1).trim();
    if (
      (value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'"))
    ) {
      value = value.slice(1, -1);
    }
    if (!(key in process.env)) process.env[key] = value;
  }
  // Resolve storage paths relative to the repository root.
  if (process.env.STORAGE_ROOT && !path.isAbsolute(process.env.STORAGE_ROOT)) {
    process.env.STORAGE_ROOT = path.resolve(projectRoot, process.env.STORAGE_ROOT);
  }
}

loadRootEnv();

/** @type {import('next').NextConfig} */
const nextConfig = {
  output: "standalone",
  poweredByHeader: false,
  outputFileTracingRoot: projectRoot,
  transpilePackages: ["@bsc/backend"],
  serverExternalPackages: ["@node-rs/argon2", "archiver", "exceljs", "pdf-lib", "pdfkit", "qrcode", "nodemailer", "sharp"],
  async headers() {
    return [
      {
        source: "/(.*)",
        headers: [
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "X-Frame-Options", value: "DENY" },
          { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
          { key: "Permissions-Policy", value: "camera=(self), microphone=(), geolocation=(self)" },
          ...(process.env.NODE_ENV === "production"
            ? [{ key: "Strict-Transport-Security", value: "max-age=31536000; includeSubDomains" }]
            : []),
        ],
      },
    ];
  },
  experimental: {
    optimizePackageImports: ["lucide-react"],
    serverActions: {
      bodySizeLimit: "25mb",
    },
    // The proxy buffers request bodies and silently truncates them past this
    // size (default 10 MB), which broke uploads the routes themselves allow
    // (15 MB documents and imports, 50 MB images). Each route still enforces
    // its own, smaller limit.
    proxyClientMaxBodySize: "55mb",
  },
  turbopack: {},
  webpack: (config, { isServer }) => {
    config.cache = false;
    if (isServer) {
      const prev = Array.isArray(config.externals)
        ? config.externals
        : config.externals
          ? [config.externals]
          : [];
      config.externals = [...prev, "exceljs", "archiver"];
    }
    return config;
  },
};

export default nextConfig;
