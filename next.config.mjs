import path from "node:path";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));

/** @type {import('next').NextConfig} */
const nextConfig = {
  reactStrictMode: true,
  // Keep the file-tracing root pinned to this project so Next does not wander
  // up the tree looking for a lockfile.
  outputFileTracingRoot: here,
  // Native / optional database drivers must stay outside the bundler.
  serverExternalPackages: ["better-sqlite3", "postgres", "xlsx", "pdf-parse"],
};

export default nextConfig;
