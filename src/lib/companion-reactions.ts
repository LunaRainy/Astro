export type ReactionName =
  'bounce' | 'sway' | 'tilt' | 'cheer' | 'bow' | 'pet' | 'celebrate' | 'settle' | 'reset';
export interface TapMemory {
  count: number;
  at: number;
}
export interface ReactionPlan {
  name: ReactionName;
  duration: number;
  frames: Keyframe[];
  symbols: readonly string[];
  particles: number;
  tone: 'mint' | 'rose' | 'gold';
  line?: string;
}
const rest = 'translate(0, 0) rotate(0deg)';
const poses: Record<ReactionName, string[]> = {
  bounce: [
    rest,
    'translateY(2px) rotate(-1deg)',
    'translateY(-4px) rotate(1deg)',
    'translateY(1px) rotate(-.3deg)',
    rest,
  ],
  cheer: [rest, 'translateY(-4px) rotate(-3deg)', 'translateY(1px) rotate(1deg)', rest],
  tilt: [rest, 'rotate(-4deg)', 'rotate(1.5deg)', 'rotate(-.5deg)', rest],
  sway: [rest, 'translateX(-2px) rotate(-3deg)', 'translateX(1px) rotate(1deg)', rest],
  bow: [rest, 'translateY(3px) rotate(-2deg)', 'translateY(-1px) rotate(.5deg)', rest],
  pet: [rest, 'translateY(2px) rotate(-3deg)', 'rotate(2deg)', 'rotate(-1deg)', rest],
  celebrate: [
    rest,
    'translateY(-5px) rotate(-4deg)',
    'translateY(1px) rotate(2deg)',
    'translateY(-1px) rotate(-.5deg)',
    rest,
  ],
  settle: ['rotate(-3deg)', 'translateY(1px) rotate(1.2deg)', 'rotate(-.4deg)', rest],
  reset: ['translateX(-3px) rotate(-2deg)', 'translateX(1px) rotate(.8deg)', rest],
};
function plan(name: ReactionName, line?: string): ReactionPlan {
  return {
    name,
    duration: name === 'pet' ? 440 : name === 'celebrate' ? 460 : 340,
    frames: poses[name].map((transform) => ({ transform })),
    symbols: name === 'pet' ? ['♡'] : ['✧', '♡'],
    particles: name === 'celebrate' ? 3 : name === 'pet' ? 1 : 0,
    tone: name === 'pet' ? 'rose' : 'mint',
    line,
  };
}
export function advanceTap(previous: TapMemory | null, now: number): TapMemory {
  return {
    count: previous && now >= previous.at && now - previous.at <= 900 ? previous.count + 1 : 1,
    at: now,
  };
}
/** Original site dialogue, guided by ATRI's curiosity and pride in being high-performance. */
export function reactionFor(
  _id: string,
  step: number,
  kind: 'tap' | 'pet' = 'tap',
  taps = 1,
): ReactionPlan {
  if (kind === 'pet') return plan('pet', '摸头也不会让我变得更高性能……不过，再一下也可以。');
  if (taps >= 3 && taps % 3 === 0)
    return plan('celebrate', '连续呼叫三次！哼哼，高性能的我当然都收到了。');
  const sequence: ReactionName[] = ['bounce', 'cheer', 'tilt', 'sway', 'bow'];
  const index = Number.isFinite(step) ? Math.max(0, Math.trunc(step)) : 0;
  return plan(sequence[index % sequence.length]);
}
export function placementReaction(kind: 'release' | 'reset'): ReactionPlan {
  return kind === 'release'
    ? plan('settle', '着陆成功！这种程度的平衡，当然难不倒我。')
    : plan('reset', '回到原位了。高性能的导航可不会迷路！');
}
