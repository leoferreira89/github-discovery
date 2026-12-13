import { Conversation, NEVERMIND, Talk } from './dialogue';

const conv = (then: () => void): Conversation => ({
  id: 'x',
  title: 'THE LOOKOUT',
  sub: 'A red eye on his armband.',
  choices: [
    { id: 'a', label: '"Where\'s Hart?"', reply: [{ speaker: 'LOOKOUT', text: "Hart's not in." }] },
    {
      id: 'b',
      label: '"The boss wants you."',
      charisma: 1,
      reply: [
        { speaker: 'THOMAS', text: 'One.' },
        { speaker: 'THOMAS', text: 'Two.' },
      ],
      ends: true,
      then,
    },
  ],
});

describe('conversations (spec 0017)', () => {
  it('offers the choices, Charisma ones marked, NEVERMIND last', () => {
    const t = new Talk(conv(() => undefined), () => 0, new Set());
    expect(t.view().choices).toEqual([
      { label: '"Where\'s Hart?"', locked: false },
      { label: '[CHARISMA 1] "The boss wants you."', locked: true },
      { label: NEVERMIND, locked: false },
    ]);
  });

  it('an answer, then back to what is left to ask', () => {
    const asked = new Set<string>();
    const t = new Talk(conv(() => undefined), () => 0, asked);
    expect(t.choose(0)?.text).toBe("Hart's not in.");
    expect(t.view().choices).toBeNull();
    t.next();
    expect(t.view().choices?.map((c) => c.label)).toEqual(['[CHARISMA 1] "The boss wants you."', NEVERMIND]);
    expect(new Talk(conv(() => undefined), () => 0, asked).offered().map((c) => c.id)).toEqual(['b']);
  });

  it('too little Charisma: his thought instead, and it can be tried again', () => {
    const then = vi.fn();
    const t = new Talk(conv(then), () => 0, new Set());
    expect(t.choose(1)?.text).toContain('Needs Charisma 1');
    t.next();
    expect(then).not.toHaveBeenCalled();
    expect(t.open).toBe(true);
    expect(t.offered().map((c) => c.id)).toContain('b');
  });

  it('with the Charisma: every line, then what it does, and the talk is over', () => {
    const then = vi.fn();
    const t = new Talk(conv(then), () => 1, new Set());
    expect(t.choose(1)?.text).toBe('One.');
    expect(t.next()?.text).toBe('Two.');
    expect(then).not.toHaveBeenCalled();
    t.next();
    expect(then).toHaveBeenCalledOnce();
    expect(t.open).toBe(false);
  });

  it('NEVERMIND walks off', () => {
    const t = new Talk(conv(() => undefined), () => 0, new Set());
    t.choose(2);
    expect(t.open).toBe(false);
  });
});
