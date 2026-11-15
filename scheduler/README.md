# Legacy reply scheduler

This directory contains the retired separate-Worker scheduler for the ChatGPT Sites hosting path. New Cloudflare deployments run Cron in the app Worker (`worker/index.ts`) and invoke the shared push dispatch logic directly. See [../docs/HOSTING.md](../docs/HOSTING.md). Do not deploy this scheduler alongside the app Worker unless intentionally preserving an older Sites deployment.

The old implementation used HTTP dispatch plus Sites service authorization. That path is retained only as legacy source; it is not required for app hosting. Its origin is supplied via `HACX_ORIGIN` rather than embedded in code.
