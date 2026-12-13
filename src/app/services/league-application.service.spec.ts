import type { ApplicationQuestion } from '@vesa-gg/core/web';
import { answersToSubmit, currentAnswer, isSectionComplete, visibleQuestions } from './league-application.service';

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

describe('answers to options since removed', () => {
  const multi = { ...choice('modes', ['ranked', 'scrims']), type: 'multi' } as ApplicationQuestion;

  it('counts a removed choice as unanswered and never sends it', () => {
    const answers = { scrims: 'sometimes' };
    expect(currentAnswer(QUESTIONS[0], 'sometimes')).toBe('');
    expect(isSectionComplete(QUESTIONS, 'team', answers)).toBe(false);
    expect(answersToSubmit(QUESTIONS, answers)).toEqual({});
  });

  it('keeps only the multi picks still on the form', () => {
    expect(answersToSubmit([multi], { modes: ['ranked', 'pubs'] })).toEqual({ modes: ['ranked'] });
    expect(isSectionComplete([multi], 'team', { modes: ['pubs'] })).toBe(false);
  });

  it("hides a follow-up whose parent's answer was removed", () => {
    const questions = [
      choice('scrims', ['often']),
      choice('why', ['busy'], { showIf: { questionKey: 'scrims', anyOf: ['rarely'] } }),
    ];
    expect(visibleQuestions(questions, { scrims: 'rarely', why: 'busy' }).map(q => q.key)).toEqual(['scrims']);
  });

  it('treats an answer of the wrong shape as unanswered', () => {
    expect(currentAnswer(QUESTIONS[0], ['often'])).toBe('');
    expect(currentAnswer(multi, 'ranked')).toEqual([]);
  });
});
