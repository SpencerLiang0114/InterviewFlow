import type { Metadata } from 'next';
import { PublicHeader } from '@/components/public-header';

export const metadata: Metadata = { title: 'Interview Guide' };

export default function InterviewGuide() {
  return (
    <>
      <PublicHeader />
      <main className="interview-guide">
        <h1 id="main" tabIndex={-1}>
          Interview Guide
        </h1>
        <section>
          <h2>Before the interview</h2>
          <p>
            Reread your application and choose one experience to discuss. Schoolwork, personal
            projects, and team activities all work. Contact the team if you need an accommodation.
          </p>
        </section>
        <section>
          <h2>Talk through your work</h2>
          <div>
            <p>
              Explain the goal, your contribution, and what you learned. Ask questions when a prompt
              is unclear.
            </p>
            <blockquote>
              “Our group built a website. I wrote the search feature, tested it with classmates, and
              simplified the filters after their feedback.”
            </blockquote>
          </div>
        </section>
        <section>
          <h2>If there is a coding question</h2>
          <p>
            Open the interview room from your application. Your interviewer releases the questions.
            Explain your approach, run the examples, and select <strong>Submit solution</strong>{' '}
            when you’re ready.
          </p>
        </section>
      </main>
    </>
  );
}
