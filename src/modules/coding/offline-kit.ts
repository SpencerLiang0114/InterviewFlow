import { zipSync, strToU8 } from 'fflate';
import type { CodingPrompt } from './model';
import type { CodingLanguage, LanguageOptions } from './languages';

export type ReleasedQuestion = CodingPrompt & {
  assignment_id: string;
  question_id: string;
  starter_code: string;
  driver_code: string;
  languages?: LanguageOptions;
  comparison: string;
};

export async function kitFiles(
  question: ReleasedQuestion,
  source: string,
  language: CodingLanguage = 'cpp',
) {
  const files: Record<string, Uint8Array> = {};
  const configured = question.languages?.[language];
  if (!configured && (question.languages || language !== 'cpp'))
    throw new Error('This language is not configured for the question.');
  const driver = configured?.driver_code ?? question.driver_code;
  const assets = ['check.mjs', 'compare.mjs'];
  let filename = 'solution.cpp';
  let entry = driver ? 'driver.cpp' : filename;
  let tools = 'a C++20 compiler';
  if (language === 'cpp' && driver) {
    assets.push('adapter.hpp', 'picojson.h');
    files['driver.cpp'] = strToU8(
      '#define PICOJSON_USE_INT64\n#include "picojson.h"\n#include "adapter.hpp"\n#include "solution.cpp"\n' +
        driver,
    );
  } else if (language === 'python3') {
    filename = 'solution.py';
    entry = driver ? 'driver.py' : filename;
    tools = 'Python 3';
    if (driver)
      files['driver.py'] = strToU8(
        'from typing import *\nfrom collections import *\nfrom functools import *\nimport heapq, bisect, math, itertools\n' +
          'exec(compile(open("solution.py", encoding="utf-8").read(), "solution.py", "exec"))\n' +
          driver,
      );
  } else if (language === 'java') {
    filename = driver ? 'Solution.java' : 'Main.java';
    entry = 'Main.java';
    tools = 'JDK 17+';
    if (driver) {
      assets.push('InterviewJson.java');
      files['Main.java'] = strToU8(driver);
    }
  }
  await Promise.all(
    assets.map(async (name) => {
      const result = await fetch('/coding-kit/' + name);
      if (!result.ok) throw new Error('Download unavailable');
      files[name] = new Uint8Array(await result.arrayBuffer());
    }),
  );
  files[filename] = strToU8(source);
  files['examples.json'] = strToU8(
    JSON.stringify(
      {
        examples: question.examples,
        comparison: question.comparison,
        language,
        entry,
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
      `Edit ${filename}. With Node.js 22+ and ${tools} installed, run "node check.mjs" from the extracted folder.`,
      language === 'cpp'
        ? 'Set CXX to choose your compiler.'
        : language === 'python3'
          ? 'Set PYTHON to choose your interpreter.'
          : 'Set JAVAC and JAVA to choose your JDK tools.',
      `When you reconnect, load ${filename} in the interview room and submit.`,
    ].join('\n\n'),
  );
  return files;
}

export async function downloadKit(
  question: ReleasedQuestion,
  source: string,
  language: CodingLanguage = 'cpp',
) {
  const files = await kitFiles(question, source, language);
  const url = URL.createObjectURL(
    new Blob([new Uint8Array(zipSync(files))], { type: 'application/zip' }),
  );
  const a = document.createElement('a');
  a.href = url;
  a.download = (question.title.replace(/[^a-z0-9-]/gi, '-').slice(0, 80) || 'interview') + '.zip';
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 10000);
}
