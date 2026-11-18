import type { CodingPrompt } from '@/modules/coding/model';

export function CodingPromptDetails({
  question,
  titleAs: Title = 'h3',
}: {
  question: CodingPrompt;
  titleAs?: 'h1' | 'h3';
}) {
  const Heading = Title === 'h1' ? 'h2' : 'h4';
  return (
    <div className="coding-prompt">
      <Title>{question.title}</Title>
      <p>{question.prompt}</p>
      <Heading>Input format</Heading>
      <p>{question.input_format}</p>
      <Heading>Output format</Heading>
      <p>{question.output_format}</p>
      {question.examples.map((example, index) => (
        <section key={index}>
          <Heading>Example {index + 1}</Heading>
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
