import { createHash } from 'node:crypto';
import type {
  Criterion,
  Question,
  Subteam,
  ApplicationDraft,
  ReviewContent,
} from '../src/lib/domain';
export const id = (name: string) => {
  const h = createHash('md5').update(`interviewflow:${name}`).digest('hex');
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-4${h.slice(13, 16)}-8${h.slice(17, 20)}-${h.slice(20)}`;
};
export const ORG = id('org:fieldwork');
export const OTHER_ORG = id('org:lantern');
export const CYCLE = id('cycle:fall');
export const SPRING_CYCLE = id('cycle:spring-2027');
export const OTHER_CYCLE = id('cycle:lantern');
export const subteams: Subteam[] = [
  {
    id: 'build',
    name: 'Build',
    description: 'Prototype useful tools, from a first sketch to a working product.',
  },
  {
    id: 'research',
    name: 'Research',
    description: 'Listen to people, ask good questions, and turn findings into direction.',
  },
  {
    id: 'design',
    name: 'Design',
    description: 'Make complex ideas clear through thoughtful interfaces and experiences.',
  },
];
export const questions: Question[] = [
  {
    id: 'motivation',
    label: 'What would you like to work on with us?',
    hint: 'Tell us what interests you about the team and a problem you would like to explore.',
    type: 'long_text',
    required: true,
    limit: 2000,
  },
  {
    id: 'learning',
    label: 'Tell us about something you learned by making or trying.',
    hint: 'Schoolwork, a hobby, a personal project, or an experiment all count. What did you try, and what changed?',
    type: 'long_text',
    required: true,
    limit: 3000,
  },
  {
    id: 'collaboration',
    label: 'When have you helped a group move forward?',
    hint: 'Describe your part, how you worked with others, and what you would do differently.',
    type: 'long_text',
    required: true,
    limit: 2000,
  },
  {
    id: 'link',
    label: 'A link you would like to share',
    hint: 'Optional. A project, portfolio, or something you made. No polished portfolio is expected.',
    type: 'url',
    required: false,
    limit: 500,
  },
];
export const rubric: Criterion[] = [
  {
    id: 'motivation',
    name: 'Motivation & understanding',
    description: 'Connect interest in the team to specific work and a realistic contribution.',
    levels: [
      {
        value: '1',
        label: 'Limited',
        description: 'Describes an interest that is disconnected from the team’s work.',
      },
      {
        value: '2',
        label: 'Developing',
        description:
          'Identifies relevant interests, with a broad or tentative connection to the work.',
      },
      {
        value: '3',
        label: 'Clear',
        description:
          'Connects a specific interest to the team’s work and a plausible contribution.',
      },
      {
        value: '4',
        label: 'Strong',
        description:
          'Explains a thoughtful problem to pursue, why it matters, and how they could contribute.',
      },
    ],
  },
  {
    id: 'learning',
    name: 'Learning & problem solving',
    description:
      'Look for curiosity, iteration, and reflection rather than access to prestigious opportunities.',
    levels: [
      {
        value: '1',
        label: 'Limited',
        description: 'Describes an approach without adapting despite a stated obstacle.',
      },
      {
        value: '2',
        label: 'Developing',
        description:
          'Tries an approach and identifies something learned, with little detail on iteration.',
      },
      {
        value: '3',
        label: 'Clear',
        description: 'Explains an obstacle, a useful adjustment, and what the result taught them.',
      },
      {
        value: '4',
        label: 'Strong',
        description:
          'Tests alternatives thoughtfully and uses the outcome to refine their understanding.',
      },
    ],
  },
  {
    id: 'collaboration',
    name: 'Collaboration & follow-through',
    description: 'Look for concrete contributions, communication, and ownership within a group.',
    levels: [
      {
        value: '1',
        label: 'Limited',
        description:
          'Describes behavior that left shared responsibilities or feedback unaddressed.',
      },
      {
        value: '2',
        label: 'Developing',
        description:
          'Describes contributing to a shared task, with limited evidence of coordination.',
      },
      {
        value: '3',
        label: 'Clear',
        description:
          'Explains their responsibility, how they coordinated, and how they followed through.',
      },
      {
        value: '4',
        label: 'Strong',
        description:
          'Helps others contribute, resolves a coordination problem, and reflects on the group’s outcome.',
      },
    ],
  },
];
const first = [
  'Maya',
  'Theo',
  'Alex',
  'Sam',
  'Rowan',
  'Jamie',
  'Avery',
  'Morgan',
  'Quinn',
  'Jordan',
  'Casey',
  'Reese',
  'Taylor',
  'Drew',
  'Riley',
  'Sage',
  'Emery',
  'Cameron',
  'Parker',
  'Skyler',
];
const last = [
  'Chen',
  'Rivera',
  'Patel',
  'Brooks',
  'Kim',
  'Reed',
  'Martinez',
  'Wilson',
  'Shah',
  'Nguyen',
];
export const applicantName = (n: number) =>
  `${first[(n - 1) % 20]} ${last[Math.floor((n - 1) / 20) % 10]}`;
export const reviewerNames = [
  'Nora Ellis',
  'Eli Park',
  'Leah Ortiz',
  'Owen Shah',
  'Milo Chen',
  'Ada Brooks',
  'Finn Reed',
  'Zoe Kim',
];
export function draft(n = 1): ApplicationDraft {
  return {
    preferred_name: applicantName(n),
    graduation_year: String(2028 + (n % 3)),
    major:
      n % 4 ? ['Computer science', 'Information science', 'Mechanical engineering'][n % 3] : '',
    preferences: [subteams[(n - 1) % 3].id, subteams[n % 3].id],
    answers: {
      motivation:
        'I want to help make campus resources easier to find and use. I like that Fieldwork starts by listening to the people who will use a tool. I would enjoy working on a small, useful prototype and learning from how people actually interact with it.',
      learning:
        'For a class project, I built a small tool to help our study group keep track of questions. My first version had too many categories, so nobody used it. I asked three classmates to walk me through how they studied and replaced the categories with a simple list of questions.\n\nThe next week we tried it together. People started adding questions before the meeting, which gave us time to prepare. I learned that making something smaller can make it more useful.' +
        (n % 7 === 0
          ? '\n\nI also kept a notebook of the ideas we did not use. Revisiting those notes helped me explain our choices without treating every rejected idea as a mistake. '.repeat(
              4,
            )
          : ''),
      collaboration:
        'Our group was falling behind because we each thought somebody else owned the final write-up. I suggested a short meeting where we divided the remaining sections and agreed on a check-in time. I took responsibility for combining the sections and flagged missing evidence early. Next time, I would agree on ownership at the start.',
      link: '',
    },
  };
}
export function review(
  n = 1,
  recommendation: ReviewContent['recommendation'] = 'advance',
): ReviewContent {
  return {
    criteria: Object.fromEntries(
      rubric.map((c) => [
        c.id,
        {
          level: n % 5 === 0 ? 'not_enough_evidence' : String(2 + (n % 3)),
          note: `The ${c.id} response gives a specific example and describes their contribution. I would ask about how they evaluated the outcome.`,
        },
      ]),
    ) as ReviewContent['criteria'],
    recommendation,
  };
}
