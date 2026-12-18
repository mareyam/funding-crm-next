import type { NextConfig } from 'next';

const nextConfig: NextConfig = {
  reactStrictMode: true,
  poweredByHeader: false,
  // each deploy gets a new engine URL so browsers never keep running an old copy
  env: { NEXT_PUBLIC_BUILD: (process.env.VERCEL_GIT_COMMIT_SHA || String(Date.now())).slice(0, 8) },
  // the original app opens stored files at /_blob/<id>; folders starting with _ are private in the App Router
  async rewrites() { return [{ source: '/_blob/:path*', destination: '/api/blob/:path*' }]; },
};

export default nextConfig;
