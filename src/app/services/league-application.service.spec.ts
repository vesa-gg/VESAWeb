import type { ApplicationQuestion } from '@vesa-gg/core/web';
import { answersToSubmit, isSectionComplete, visibleQuestions } from './league-application.service';

const choice = (key: string, values: string[], extra: Partial<ApplicationQuestion> = {}): ApplicationQuestion =>
  ({
    key,
    section: 'team',
    type: 'choice',
    label: key,
    required: true,
    options: values.map(value => ({ value, label: value })),
    ...extra,
  }) as ApplicationQuestion;

// scrims -> (rarely) why -> (other) whyOther: a follow-up of a follow-up.
const QUESTIONS: ApplicationQuestion[] = [
  choice('scrims', ['often', 'rarely']),
  choice('why', ['busy', 'other'], { showIf: { questionKey: 'scrims', anyOf: ['rarely'] } }),
  { key: 'whyOther', section: 'team', type: 'text', label: 'whyOther', required: true, showIf: { questionKey: 'why', anyOf: ['other'] } } as ApplicationQuestion,
];

describe('visibleQuestions', () => {
  it('shows each follow-up while its parent matches', () => {
    const keys = visibleQuestions(QUESTIONS, { scrims: 'rarely', why: 'other' }).map(q => q.key);
    expect(keys).toEqual(['scrims', 'why', 'whyOther']);
  });

  it('hides a nested follow-up when its parent is hidden, even with a stale answer', () => {
    const answers = { scrims: 'often', why: 'other' };
    expect(visibleQuestions(QUESTIONS, answers).map(q => q.key)).toEqual(['scrims']);
    expect(isSectionComplete(QUESTIONS, 'team', answers)).toBe(true);
    expect(answersToSubmit(QUESTIONS, { ...answers, whyOther: 'stale' })).toEqual({ scrims: 'often' });
  });
});
