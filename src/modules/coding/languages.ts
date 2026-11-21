import type { CodingLanguage } from './judge-model';
export { codingLanguage, type CodingLanguage } from './judge-model';
export type LanguageOptions = Partial<
  Record<CodingLanguage, { starter_code: string; driver_code: string }>
>;
export const languageLabels: Record<CodingLanguage, string> = {
  cpp: 'C++20',
  python3: 'Python 3',
  java: 'Java',
};
export const languageDefaults: Record<CodingLanguage, string> = {
  cpp: '#include <iostream>\n\nint main() {\n    \n    return 0;\n}\n',
  python3: 'import sys\n\ndef main():\n    pass\n\nif __name__ == "__main__":\n    main()\n',
  java: 'import java.util.*;\n\npublic class Main {\n    public static void main(String[] args) {\n        \n    }\n}\n',
};
export function languageOptions(question: {
  languages?: LanguageOptions;
  starter_code: string;
  driver_code: string;
}): LanguageOptions {
  return (
    question.languages ?? {
      cpp: { starter_code: question.starter_code, driver_code: question.driver_code },
    }
  );
}
