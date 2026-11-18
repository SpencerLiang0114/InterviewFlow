import type { CodingPrompt } from '@/modules/coding/model';

export function CodingPromptDetails({ question }: { question: CodingPrompt }) {
  return (
    <div className="coding-prompt">
      <h3>{question.title}</h3>
      <p>{question.prompt}</p>
      <h4>Input format</h4>
      <p>{question.input_format}</p>
      <h4>Output format</h4>
      <p>{question.output_format}</p>
      {question.examples.map((example, index) => (
        <section key={index}>
          <h4>Example {index + 1}</h4>
          <dl className="coding-example">
            <dt>Input</dt>
            <dd>
              <pre>{example.input}</pre>
            </dd>
            <dt>Expected output</dt>
            <dd>
              <pre>{example.output}</pre>
            </dd>
          </dl>
        </section>
      ))}
    </div>
  );
}
