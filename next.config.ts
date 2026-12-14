import type { NextConfig } from 'next';

const nextConfig: NextConfig = {
  reactStrictMode: true,
  poweredByHeader: false,
  // the original app opens stored files at /_blob/<id>; folders starting with _ are private in the App Router
  async rewrites() { return [{ source: '/_blob/:path*', destination: '/api/blob/:path*' }]; },
};

export default nextConfig;
