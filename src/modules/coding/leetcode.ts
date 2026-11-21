import { questionDefinition, type CodingQuestion } from './model';
import type { CodingLanguage, LanguageOptions } from './languages';

function htmlText(html: string) {
  // Detached template contents are inert. Only plain text leaves this function.
  const template = document.createElement('template');
  template.innerHTML = html;
  template.content.querySelectorAll('script,style').forEach((node) => node.remove());
  template.content
    .querySelectorAll('img[alt]')
    .forEach((img) => img.replaceWith(img.getAttribute('alt') ?? ''));
  template.content.querySelectorAll('p,pre,li,div,br').forEach((node) => node.append('\n'));
  return (template.content.textContent ?? '').replaceAll('\u00a0', ' ').trim();
}

// LeetCode prints named arguments separated by commas. Split only between arguments.
function argumentArray(input: string) {
  let depth = 0,
    quoted = false,
    escaped = false,
    start = 0;
  const args: string[] = [];
  function add(end: number) {
    const raw = input
      .slice(start, end)
      .trim()
      .replace(/^\w+\s*=\s*/, '');
    JSON.parse(raw);
    args.push(raw);
    start = end + 1;
  }
  for (let i = 0; i < input.length; i++) {
    const c = input[i];
    if (quoted) {
      if (escaped) escaped = false;
      else if (c === '\\') escaped = true;
      else if (c === '"') quoted = false;
    } else if (c === '"') quoted = true;
    else if (c === '[' || c === '{') depth++;
    else if (c === ']' || c === '}') depth--;
    else if (c === ',' && depth === 0) add(i);
  }
  add(input.length);
  return '[' + args.join(',') + ']';
}

function solutionDriver(starter: string, language: CodingLanguage) {
  if (language === 'cpp') {
    const signature =
      /\bclass\s+Solution\b[\s\S]*?public\s*:\s*([\w:<>,\s*&]+?)\s+(\w+)\s*\(([^()]*)\)/.exec(
        starter,
      );
    if (/\bint\s+main\s*\(/.test(starter))
      return { driver: '', args: '', main: true, returnsVoid: false };
    if (!signature)
      throw new Error('Use a C++ Solution method or a standalone program with main().');
    return {
      driver: 'int main() { return interview::run(&Solution::' + signature[2] + '); }',
      args: signature[3],
      main: false,
      returnsVoid: signature[1].trim() === 'void',
    };
  }
  if (language === 'python3') {
    const signature = /\bdef\s+(\w+)\s*\(self\s*(?:,\s*([^)]*))?\)\s*(?:->\s*([^:]+))?\s*:/.exec(
      starter,
    );
    if (!signature) return { driver: '', args: '', main: true, returnsVoid: false };
    const returnsVoid = signature[3]?.trim() === 'None';
    return {
      driver:
        'import json, sys\n_args = json.loads(sys.stdin.read())\n_result = Solution().' +
        signature[1] +
        '(*_args)\nprint(json.dumps(' +
        (returnsVoid ? '_args[0] if _args else None' : '_result') +
        '))',
      args: signature[2] ?? '',
      main: false,
      returnsVoid,
    };
  }
  if (/\bstatic\s+void\s+main\s*\(/.test(starter))
    return { driver: '', args: '', main: true, returnsVoid: false };
  const signature = /\bpublic\s+(?:static\s+)?([\w<>?,\[\]\s]+?)\s+(\w+)\s*\(([^()]*)\)/.exec(
    starter,
  );
  if (!signature) return { driver: '', args: '', main: true, returnsVoid: false };
  // Node/tree and other custom types need a staff-authored driver.
  const supported = !/\b(?:TreeNode|ListNode|Node)\b/.test(signature[0]);
  return {
    driver: supported
      ? 'public class Main { public static void main(String[] args) throws Exception { InterviewJson.run("' +
        signature[2] +
        '"); } }'
      : '',
    args: signature[3],
    main: false,
    returnsVoid: signature[1].trim() === 'void',
  };
}

export function importLeetCode(
  text: string,
  pastedStarter: string,
  pastedLanguage: CodingLanguage = 'cpp',
): CodingQuestion {
  let statement = text.trim();
  let starter = pastedStarter.trim();
  let title = '';
  const languages: LanguageOptions = {};
  let rawExamples: string[] = [];
  let privateCases: CodingQuestion['private_cases'] = [];
  if (statement.startsWith('{')) {
    let payload;
    try {
      payload = JSON.parse(statement);
    } catch {
      throw new Error('The question file contains invalid JSON.');
    }
    const q = payload?.data?.question ?? payload?.question ?? payload;
    const includedCases = questionDefinition.shape.private_cases.safeParse(q?.private_cases ?? []);
    if (!includedCases.success)
      throw new Error('Private cases need input and output strings, with up to 20 cases.');
    privateCases = includedCases.data;
    if (
      Array.isArray(q?.exampleTestcaseList) &&
      q.exampleTestcaseList.every((item: unknown) => typeof item === 'string')
    )
      rawExamples = q.exampleTestcaseList;
    if (typeof q?.content !== 'string' || typeof q.title !== 'string')
      throw new Error('The question file needs a title and problem content.');
    title = q.title;
    statement = htmlText(q.content);
    if (Array.isArray(q.codeSnippets)) {
      for (const language of ['cpp', 'python3', 'java'] as const) {
        const snippet = q.codeSnippets.find(
          (s: { langSlug?: string; code?: string } | null) => s?.langSlug === language,
        );
        if (typeof snippet?.code === 'string' && snippet.code.trim()) {
          languages[language] = {
            starter_code: snippet.code,
            driver_code: solutionDriver(snippet.code, language).driver,
          };
        }
      }
    }
    if (starter)
      languages[pastedLanguage] = {
        starter_code: starter,
        driver_code: solutionDriver(starter, pastedLanguage).driver,
      };
    const first = languages.cpp ?? languages.python3 ?? languages.java;
    starter = first?.starter_code ?? '';
  } else {
    const lines = statement.split(/\r?\n/);
    title = (lines.shift() ?? '').replace(/^\s*\d+\.\s*/, '').trim();
    statement = lines.join('\n').trim();
  }
  if (!title || !statement)
    throw new Error(
      'Paste the question title on the first line, followed by its description and examples.',
    );
  if (!starter) throw new Error('Include a C++20, Python 3, or Java starter.');
  if (!Object.keys(languages).length)
    languages[pastedLanguage] = {
      starter_code: starter,
      driver_code: solutionDriver(starter, pastedLanguage).driver,
    };
  const primary: CodingLanguage = languages.cpp ? 'cpp' : languages.python3 ? 'python3' : 'java';
  const signature = solutionDriver(starter, primary);
  const main = signature.main;
  const examples: CodingQuestion['examples'] = [];
  const sections = statement.split(/(?:^|\n)\s*Example\s+\d+\s*:\s*/i);
  const notes: string[] = [];
  for (const [index, section] of sections.slice(1).entries()) {
    const match =
      /\bInput\s*:\s*([\s\S]*?)\s*\bOutput\s*:\s*([\s\S]*?)(?=\s*(?:Explanation|Constraints|Follow[- ]up)\s*:|$)/i.exec(
        section,
      );
    if (!match) throw new Error('Each example needs an Input and an Output.');
    try {
      const output = match[2].trim();
      if (!main) JSON.parse(output);
      let input = match[1].trim();
      if (!main) {
        if (rawExamples.length === sections.length - 1) {
          const args = rawExamples[index].trim().split(/\r?\n/);
          for (const arg of args) JSON.parse(arg);
          input = '[' + args.join(',') + ']';
        } else input = argumentArray(input);
      }
      examples.push({ input, output });
      const explanation = /\bExplanation\s*:\s*([\s\S]*?)(?=\s*(?:Constraints|Follow[- ]up)\s*:|$)/i
        .exec(section)?.[1]
        .trim();
      if (explanation) notes.push('Example ' + (index + 1) + ' explanation\n' + explanation);
    } catch {
      throw new Error(
        'Use JSON values for the input arguments and expected output of each Solution example.',
      );
    }
  }
  if (!examples.length)
    throw new Error('Include at least one numbered example with Input and Output.');
  const end = statement.search(/(?:^|\n)\s*Constraints\s*:/i);
  const prompt = [
    sections[0].trim(),
    ...notes,
    end >= 0 && sections.length > 1 && !sections[0].includes('Constraints:')
      ? statement.slice(end).trim()
      : '',
  ]
    .filter(Boolean)
    .join('\n\n');
  return {
    title,
    prompt,
    languages,
    starter_code: starter,
    examples,
    private_cases: privateCases,
    input_format: main
      ? 'Standard input, as shown in the examples.'
      : 'JSON array of arguments in signature order: ' + (signature.args.trim() || '(none)') + '.',
    output_format: main
      ? 'Standard output, as shown in the examples.'
      : signature.returnsVoid
        ? 'The updated first argument as JSON.'
        : 'The return value as JSON.',
    driver_code: signature.driver,
    comparison: main ? 'text' : /any order/i.test(prompt) ? 'unordered' : 'json',
  };
}
