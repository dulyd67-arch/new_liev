import type { NextConfig } from 'next';

const configuration: NextConfig = {
  poweredByHeader: false,
  allowedDevOrigins: ['localhost', '127.0.0.1'],
  async headers() {
    return [{
      source: '/:path*',
      headers: [
        { key: 'Content-Security-Policy', value: "frame-ancestors 'none'; base-uri 'self'; object-src 'none'; form-action 'self'" },
        { key: 'X-Frame-Options', value: 'DENY' },
        { key: 'X-Content-Type-Options', value: 'nosniff' },
        { key: 'Referrer-Policy', value: 'no-referrer' },
        { key: 'Permissions-Policy', value: 'camera=(self), microphone=(self), geolocation=(), payment=(), usb=(), display-capture=(self)' },
      ],
    }];
  },
  async rewrites() {
    const internal = (process.env.API_INTERNAL_URL || 'http://127.0.0.1:4001/api/v1').replace(/\/$/, '');
    return [{ source: '/api/v1/:path*', destination: `${internal}/:path*` }];
  },
};
export default configuration;
