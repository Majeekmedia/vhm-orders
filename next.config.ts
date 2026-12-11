import type { NextConfig } from 'next';

const nextConfig: NextConfig = {
  reactStrictMode: true,
  poweredByHeader: false,
  typescript: {
    // A type error must fail the build, never be ignored.
    ignoreBuildErrors: false,
  },
};

export default nextConfig;
