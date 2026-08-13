/** @type {import('next').NextConfig} */
const nextConfig = {
  // Static export — FastAPI serves `out/` + /api/v1 on one port (no HTML-for-API bugs)
  output: 'export',
  images: {
    unoptimized: true,
  },
  outputFileTracingRoot: __dirname,
};

module.exports = nextConfig;
