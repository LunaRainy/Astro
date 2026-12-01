import { SHELL_HOME, ShellFileSystem, shellPath, fileName } from './shell-fs.ts';
import { compileShellPattern } from './shell-pattern.ts';
export interface ShellPart {
  text: string;
  quote: 'none' | 'single' | 'double' | 'literal';
}
export interface ShellWord {
  parts: ShellPart[];
}
type Token = { word: ShellWord } | { op: string };
export interface ShellRedirection {
  fd: 0 | 1 | 2;
  mode: '<' | '>' | '>>' | 'dup';
  target: ShellWord | 1 | 2;
}
export interface ShellCommand {
  words: ShellWord[];
  redirects: ShellRedirection[];
}
export interface ShellPipeline {
  commands: ShellCommand[];
  condition: ';' | '&&' | '||';
}

export function parseShell(input: string): ShellPipeline[] {
  if (input.length > 32768) throw new Error('shell: input exceeds 32768 characters');
  const tokens: Token[] = [];
  let parts: ShellPart[] = [];
  const part = (text: string, quote: ShellPart['quote']) => {
    if (parts.at(-1)?.quote === quote) parts.at(-1)!.text += text;
    else parts.push({ text, quote });
  };
  const flush = () => {
    if (parts.length) {
      tokens.push({ word: { parts } });
      parts = [];
    }
  };
  for (let i = 0; i < input.length; i++) {
    const ch = input[i];
    if (ch === '\\') {
      if (input[i + 1] === undefined) throw new Error('shell: trailing backslash');
      if (input[i + 1] === '\n') i++;
      else part(input[++i], 'literal');
      continue;
    }
    if (ch === "'" || ch === '"') {
      const quote = ch === "'" ? 'single' : 'double';
      part('', quote);
      let closed = false;
      for (i++; i < input.length; i++) {
        if (input[i] === ch) {
          closed = true;
          break;
        }
        if (ch === '"' && input[i] === '\\' && /[$`"\\\n]/.test(input[i + 1] || ' ')) {
          if (input[i + 1] === '\n') i++;
          else part(input[++i], 'literal');
          continue;
        }
        if (ch === '"' && (input[i] === '`' || input.slice(i, i + 2) === '$('))
          throw new Error('shell: command substitution is not supported');
        part(input[i], quote);
      }
      if (!closed) throw new Error('shell: unclosed quote');
      continue;
    }
    if (ch === '#' && !parts.length) {
      while (i < input.length && input[i] !== '\n') i++;
      if (i === input.length) break;
    }
    if (ch === '\n' || input[i] === '\n') {
      flush();
      if (
        tokens.length &&
        !(
          'op' in tokens.at(-1)! &&
          [';', '&&', '||', '|'].includes((tokens.at(-1)! as { op: string }).op)
        )
      )
        tokens.push({ op: ';' });
      continue;
    }
    if (/[ \t\r]/.test(ch)) {
      flush();
      continue;
    }
    if (ch === '`' || input.slice(i, i + 2) === '$(' || ch === '(' || ch === ')')
      throw new Error('shell: substitutions and subshell syntax are not supported');
    const redirect = !parts.length
      ? input.slice(i).match(/^(2>&1|1>&2|[012]>>|[012]>|0<)/)?.[0]
      : undefined;
    if (redirect) {
      tokens.push({ op: redirect });
      i += redirect.length - 1;
      continue;
    }
    if (/[|&;<>]/.test(ch)) {
      flush();
      const pair = input.slice(i, i + 2);
      const op = ['&&', '||', '>>'].includes(pair) ? pair : ch;
      if (op === '&' || pair === '<<' || pair === '|&')
        throw new Error('shell: background jobs and here-documents are not supported');
      tokens.push({ op });
      i += op.length - 1;
      continue;
    }
    part(ch, 'none');
  }
  flush();
  const pipelines: ShellPipeline[] = [];
  let commands: ShellCommand[] = [],
    command: ShellCommand = { words: [], redirects: [] },
    condition: ShellPipeline['condition'] = ';';
  const finishCommand = () => {
    if (!command.words.length && !command.redirects.length)
      throw new Error('shell: expected command');
    commands.push(command);
    command = { words: [], redirects: [] };
  };
  for (let i = 0; i < tokens.length; i++) {
    const token = tokens[i];
    if ('word' in token) {
      command.words.push(token.word);
      continue;
    }
    const op = token.op;
    if (op.includes('>') || op.endsWith('<')) {
      if (op === '2>&1' || op === '1>&2') {
        command.redirects.push({
          fd: op.startsWith('2') ? 2 : 1,
          mode: 'dup',
          target: op.endsWith('1') ? 1 : 2,
        });
        continue;
      }
      const target = tokens[++i];
      if (!target || !('word' in target)) throw new Error('shell: redirection requires a filename');
      command.redirects.push({
        fd: op.endsWith('<') ? 0 : op.startsWith('2') ? 2 : 1,
        mode: op.endsWith('<') ? '<' : op.endsWith('>>') ? '>>' : '>',
        target: target.word,
      });
      continue;
    }
    finishCommand();
    if (op === '|') continue;
    pipelines.push({ commands, condition });
    commands = [];
    condition = op as ShellPipeline['condition'];
    if (i === tokens.length - 1 && op !== ';') throw new Error('shell: expected command');
  }
  if (command.words.length || command.redirects.length) {
    finishCommand();
    pipelines.push({ commands, condition });
  } else if (commands.length) throw new Error('shell: expected command after pipe');
  if (pipelines.reduce((sum, pipe) => sum + pipe.commands.length, 0) > 128)
    throw new Error('shell: too many commands');
  return pipelines;
}

export function expandParameters(value: string, env: Map<string, string>, status: number) {
  return value.replace(
    /\$(\$|\?|#|[0-9]|[A-Za-z_][A-Za-z_0-9]*|\{[^}]*\})/g,
    (_all, name: string) => {
      if (name === '?') return String(status);
      if (name.startsWith('{')) {
        name = name.slice(1, -1);
        if (!/^(?:[A-Za-z_][A-Za-z_0-9]*|[0-9]|#|\?|\$)$/.test(name))
          throw new Error('shell: unsupported parameter expansion');
      }
      return name === '?' ? String(status) : env.get(name) || '';
    },
  );
}
export function expandWord(
  word: ShellWord,
  env: Map<string, string>,
  status: number,
  fs: ShellFileSystem,
  cwd: string,
  assignment = false,
  allowGlob = true,
): string[] {
  const fields: { text: string; pattern: string; keep: boolean }[] = [
    { text: '', pattern: '', keep: false },
  ];
  const literal = (text: string) => text.replace(/[\\*?\[\]]/g, '\\$&');
  for (let p = 0; p < word.parts.length; p++) {
    const part = word.parts[p];
    let value = part.text;
    if (p === 0 && part.quote === 'none' && (value === '~' || value.startsWith('~/')))
      value = (env.get('HOME') || SHELL_HOME) + value.slice(1);
    if (part.quote === 'none' || part.quote === 'double') {
      if (/\$\{[^}]*$/.test(value)) throw new Error('shell: unclosed parameter expansion');
      value = expandParameters(value, env, status);
    }
    if (part.quote !== 'none' || assignment) {
      const field = fields.at(-1)!;
      field.text += value;
      field.pattern += literal(value);
      field.keep = true;
      continue;
    }
    for (const piece of value.split(/([ \t\n]+)/)) {
      if (!piece) continue;
      const field = fields.at(-1)!;
      if (/^[ \t\n]+$/.test(piece)) {
        if (field.text || field.keep) fields.push({ text: '', pattern: '', keep: false });
      } else {
        field.text += piece;
        field.pattern += piece;
        field.keep = true;
      }
    }
  }
  return fields
    .filter((field) => field.keep || field.text)
    .flatMap((field) => {
      if (assignment || !allowGlob || !/(?<!\\)[*?\[]/.test(field.pattern)) return [field.text];
      const absolute = field.pattern.startsWith('/'),
        segments = field.pattern.split('/');
      let candidates = [absolute ? '/' : cwd];
      for (const segment of segments.filter(Boolean)) {
        if (segment === '.' || segment === '..') {
          candidates = candidates.map((path) => shellPath(segment, path));
          continue;
        }
        let match: (text: string) => boolean;
        try {
          match = compileShellPattern(segment, true);
        } catch {
          return [field.text];
        }
        candidates = candidates.flatMap((path) =>
          fs.get(path)?.directory
            ? fs
                .children(path)
                .filter(
                  (node) =>
                    (segment.startsWith('.') || !fileName(node.path).startsWith('.')) &&
                    match(fileName(node.path)),
                )
                .map((node) => node.path)
            : [],
        );
        if (candidates.length > 256) throw new Error('shell: too many glob matches');
      }
      return candidates.length
        ? candidates.map((path) =>
            absolute ? path : path.startsWith(cwd + '/') ? path.slice(cwd.length + 1) : path,
          )
        : [field.text];
    });
}
