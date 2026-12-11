import type { Metadata } from 'next';
import type { ReactNode } from 'react';

export const metadata: Metadata = {
  title: 'Village Headmaster Orders',
  description: 'QR ordering for restaurants, bars and hotels.',
  // The platform attribution is enforced in the rendered output, not only here.
  applicationName: 'Village Headmaster',
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en">
      <body style={{ margin: 0 }}>{children}</body>
    </html>
  );
}
