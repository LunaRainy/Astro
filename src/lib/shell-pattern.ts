interface Atom {
  test: (char: string) => boolean;
  repeat: boolean;
}
/** Linear-state matcher for the documented BRE/glob subset; no backtracking regex. */
export function compileShellPattern(pattern: string, glob = false, ignoreCase = false) {
  if (pattern.length > 256) throw new Error('pattern: maximum length is 256');
  if (ignoreCase) pattern = pattern.toLowerCase();
  let start = glob,
    end = glob;
  if (!glob && pattern.startsWith('^')) {
    start = true;
    pattern = pattern.slice(1);
  }
  if (!glob && pattern.endsWith('$') && !pattern.endsWith('\\$')) {
    end = true;
    pattern = pattern.slice(0, -1);
  }
  const chars = [...pattern],
    atoms: Atom[] = [];
  for (let i = 0; i < chars.length; i++) {
    const char = chars[i];
    if (char === '*') {
      if (glob) {
        if (!atoms.at(-1)?.repeat || atoms.at(-1)?.test !== any)
          atoms.push({ test: any, repeat: true });
      } else {
        if (!atoms.length || atoms.at(-1)!.repeat) throw new Error('grep: invalid repetition');
        atoms.at(-1)!.repeat = true;
      }
      continue;
    }
    if (char === '\\') {
      const literal = chars[++i];
      if (literal === undefined) throw new Error('pattern: trailing backslash');
      if (!glob && /[(){}1-9]/.test(literal))
        throw new Error('grep: groups, counts and backreferences are not supported');
      atoms.push({ test: (value) => value === literal, repeat: false });
      continue;
    }
    if (char === '[') {
      let negate = false;
      const ranges: [number, number][] = [];
      if (chars[i + 1] === '^' || (glob && chars[i + 1] === '!')) {
        negate = true;
        i++;
      }
      let closed = false;
      for (i++; i < chars.length; i++) {
        if (chars[i] === ']' && ranges.length) {
          closed = true;
          break;
        }
        const from = chars[i].codePointAt(0)!;
        if (chars[i + 1] === '-' && chars[i + 2] !== ']' && chars[i + 2] !== undefined) {
          const to = chars[i + 2].codePointAt(0)!;
          if (to < from) throw new Error('pattern: invalid range');
          ranges.push([from, to]);
          i += 2;
        } else ranges.push([from, from]);
      }
      if (!closed) throw new Error('pattern: unclosed character class');
      atoms.push({
        test: (value) =>
          ranges.some(([a, b]) => value.codePointAt(0)! >= a && value.codePointAt(0)! <= b) !==
          negate,
        repeat: false,
      });
      continue;
    }
    atoms.push({
      test: (!glob && char === '.') || (glob && char === '?') ? any : (value) => value === char,
      repeat: false,
    });
  }
  if (atoms.length > 128) throw new Error('pattern: too many atoms');
  let budget = 5_000_000;
  const closure = (states: boolean[]) => {
    for (let i = 0; i < atoms.length; i++) {
      if (--budget < 0) throw new Error('pattern: operation limit exceeded');
      if (states[i] && atoms[i].repeat) states[i + 1] = true;
    }
  };
  return (text: string) => {
    if (ignoreCase) text = text.toLowerCase();
    let states = Array<boolean>(atoms.length + 1).fill(false);
    states[0] = true;
    closure(states);
    if (!end && states[atoms.length]) return true;
    for (const char of text) {
      if (!start) {
        states[0] = true;
        closure(states);
      }
      const next = Array<boolean>(atoms.length + 1).fill(false);
      for (let i = 0; i < atoms.length; i++) {
        if (--budget < 0) throw new Error('pattern: operation limit exceeded');
        if (states[i] && atoms[i].test(char)) next[atoms[i].repeat ? i : i + 1] = true;
      }
      closure(next);
      states = next;
      if (!end && states[atoms.length]) return true;
    }
    if (!start) {
      states[0] = true;
      closure(states);
    }
    return states[atoms.length];
  };
}
function any() {
  return true;
}
