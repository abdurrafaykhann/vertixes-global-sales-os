import type { NextConfig } from "next";
import { withWorkflow } from "workflow/next";

const nextConfig: NextConfig = {
  turbopack: {
    root: __dirname,
  },
};

// Enables the "use workflow" / "use step" directives used by src/workflows (durable
// background jobs: research, bulk lead jobs, scheduled maintenance).
export default withWorkflow(nextConfig);
