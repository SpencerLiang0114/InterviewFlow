import type { Metadata } from 'next';
import './globals.css';
export const metadata: Metadata = {
  title: { default: 'InterviewFlow', template: '%s · InterviewFlow' },
  description: 'Application and review workspace for student teams.',
  robots: { index: false, follow: false },
  other: { 'text-scale': 'scale' },
};
export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>
        <nav aria-label="Page shortcuts">
          <a href="#main" className="skip-link">
            Skip to content
          </a>
        </nav>
        {children}
      </body>
    </html>
  );
}
