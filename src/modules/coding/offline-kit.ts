import { zipSync, strToU8 } from 'fflate';
import type { CodingPrompt } from './model';

export type ReleasedQuestion = CodingPrompt & {
  assignment_id: string;
  question_id: string;
  starter_code: string;
  driver_code: string;
  comparison: string;
};

export async function downloadKit(question: ReleasedQuestion, source: string) {
  const files: Record<string, Uint8Array> = {};
  const assets = ['check.mjs', 'compare.mjs'];
  if (question.driver_code) {
    assets.push('adapter.hpp', 'picojson.h');
    files['driver.cpp'] = strToU8(
      '#define PICOJSON_USE_INT64\n#include "picojson.h"\n#include "adapter.hpp"\n#include "solution.cpp"\n' +
        question.driver_code,
    );
  }
  await Promise.all(
    assets.map(async (name) => {
      const result = await fetch('/coding-kit/' + name);
      if (!result.ok) throw new Error('Download unavailable');
      files[name] = new Uint8Array(await result.arrayBuffer());
    }),
  );
  files['solution.cpp'] = strToU8(source);
  files['examples.json'] = strToU8(
    JSON.stringify(
      {
        examples: question.examples,
        comparison: question.comparison,
        entry: question.driver_code ? 'driver.cpp' : 'solution.cpp',
      },
      null,
      2,
    ),
  );
  files['README.txt'] = strToU8(
    [
      question.title,
      question.prompt,
      'Input',
      question.input_format,
      'Output',
      question.output_format,
      'Edit solution.cpp. With Node.js 22+ and a C++20 compiler installed, run "node check.mjs" from the extracted folder. Set CXX to choose your compiler. When you reconnect, load solution.cpp in the interview room and submit.',
    ].join('\n\n'),
  );
  const url = URL.createObjectURL(
    new Blob([new Uint8Array(zipSync(files))], { type: 'application/zip' }),
  );
  const a = document.createElement('a');
  a.href = url;
  a.download = (question.title.replace(/[^a-z0-9-]/gi, '-').slice(0, 80) || 'interview') + '.zip';
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 10000);
}
