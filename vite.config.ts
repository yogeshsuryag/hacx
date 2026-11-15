import vinext from "vinext";
import { defineConfig } from "vite";
import { readExecutionProfile } from "./scripts/execution-profile.mjs";
import { configureToolEnvironment } from "./scripts/tool-environment.mjs";

const PLACEHOLDER_DATABASE_ID = "00000000-0000-4000-8000-000000000000";

// macOS Seatbelt blocks FSEvents, so Codex previews need polling for HMR.
const isCodexSeatbeltSandbox = process.env.CODEX_SANDBOX === "seatbelt";
const managedLinux = readExecutionProfile() === "managed-linux";

export default defineConfig(async ({ command }) => {
  configureToolEnvironment(process.cwd());
  const sitesTarget = process.env.HACX_TARGET !== "cloudflare";
  const hostingConfig = sitesTarget ? (await import("./.openai/hosting.json")).default : { d1: "DB", r2: null };
  const { d1, r2 } = hostingConfig;
  const e2eFixtureUrl = command === "serve" && process.env.HACX_E2E === "1"
    ? process.env.HACX_HN_FIXTURE_URL
    : undefined;
  const localBindingConfig = {
    ...(e2eFixtureUrl ? { vars: { HACX_E2E_AUTH: "1", HACX_HN_FIXTURE_URL: e2eFixtureUrl } } : {}),
    main: "./worker/index.ts",
    compatibility_flags: ["nodejs_compat"],
    d1_databases: d1 ? [{ binding: d1, database_name: sitesTarget ? "site-creator-d1" : "hacx", database_id: process.env.HACX_D1_DATABASE_ID || PLACEHOLDER_DATABASE_ID }] : [],
    r2_buckets: r2 ? [{ binding: r2, bucket_name: "site-creator-r2" }] : [],
  };
  const sitePlugins = sitesTarget ? await Promise.all([
    import("./scripts/vite/sites-vite-plugin").then(({ sites }) => sites({ mockAuth: !managedLinux })),
    import("./scripts/vite/connector-preview-plugin.mjs").then(({ connectorPreview }) => connectorPreview()),
  ]) : [];

  // Wrangler snapshots its log path while the Cloudflare plugin is imported.
  const { cloudflare } = await import("@cloudflare/vite-plugin");

  return {
    server: {
      ...(managedLinux
        ? { host: "0.0.0.0", allowedHosts: ["terminal.local"] }
        : {}),
      ...(isCodexSeatbeltSandbox
        ? { watch: { useFsEvents: false, usePolling: true } }
        : {}),
    },
    plugins: [
      vinext(),
      ...sitePlugins,
      cloudflare({
        viteEnvironment: { name: "rsc", childEnvironments: ["ssr"] },
        inspectorPort: false,
        config: {
          ...localBindingConfig,
          ...(sitesTarget && command === "serve"
            ? {
                services: [
                  {
                    binding: "CONNECTORS",
                    service: "sites-connector-preview",
                    entrypoint: "ConnectorPreview",
                  },
                ],
              }
            : {}),
        },
        ...(sitesTarget && command === "serve"
          ? {
              auxiliaryWorkers: [
                {
                  config: {
                    name: "sites-connector-preview",
                    main: "./scripts/connector-preview/worker.mjs",
                    compatibility_date: "2026-05-15",
                  },
                },
              ],
            }
          : {}),
      }),
    ],
  };
});
