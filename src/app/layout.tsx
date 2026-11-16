import type { Metadata } from 'next';
import './globals.css';
export const metadata: Metadata = {
  title: { default: 'InterviewFlow', template: '%s · InterviewFlow' },
  description: 'A thoughtful application and independent review workspace for student teams.',
  robots: { index: false, follow: false },
};
export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>
        <a href="#main" className="skip-link">
          Skip to content
        </a>
        {children}
      </body>
    </html>
  );
}
