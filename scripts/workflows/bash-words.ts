// The command words of a bash script. The check of the runner tools (runner-tools.ts) reads each run block of a
// workflow or an action with this parser, and not with a regular expression: a word of a string, the JavaScript of
// `node -e`, the body of a here-document and the name of a shell function are not commands.
//
// The parser reads the bash grammar that the run blocks of the template use: quotes (single, double, `$'...'`), escapes,
// comments, command substitutions (`$(...)` and backquotes, also in double quotes and in here-documents), process
// substitutions, arithmetic, parameter expansions, here-documents, redirections, pipelines and lists, compound commands
// (`if`, `for`, `while`, `until`, `case`, `{ }`, subshells, `[[ ]]`), function definitions, assignments before a
// command, and the wrappers that start another command (`command`, `exec`, `env`, `sudo`, `xargs`, `timeout`).
//
// Limits: a `case` inside a command substitution with a pattern that ends in `)` ends the substitution early, and a
// GitHub expression `${{ ... }}` is a parameter expansion here (the runner puts its value there before bash starts).

/** A command word that the script starts: the word, and its line in the script (from 1). */
export interface Call {
  readonly word: string;
  readonly line: number;
}

/** The commands of a script. */
export interface BashCommands {
  /** Each literal command word, in the order of the script. A word with an expansion (`"$cli"`) is not here. */
  readonly calls: readonly Call[];
  /** The names of the shell functions that the script defines. */
  readonly functions: readonly string[];
  /** The count of command words with an expansion, which the parser cannot name. */
  readonly dynamic: number;
}

/** The words that open a compound command or a list: the next word is a command word again. */
const OPEN = new Set(["if", "then", "else", "elif", "do", "while", "until", "{", "!"]);
/** The words that close a compound command: the next word is not a command word. */
const CLOSE = new Set(["fi", "done", "}", "esac"]);
/** The wrappers that start the command of a later word, with the options that take a value. */
const WRAPPERS: Readonly<Record<string, readonly string[]>> = {
  command: [],
  exec: ["-a"],
  builtin: [],
  time: [],
  nohup: [],
  sudo: ["-u", "-g", "-C", "-D", "-h", "-p", "-r", "-t", "-U"],
  env: ["-u", "-C", "-S"],
  xargs: ["-I", "-n", "-P", "-d", "-L", "-s", "-a", "-E"],
  timeout: ["-s", "-k"],
  nice: ["-n"],
};
/** The wrappers that take one value before the command: the duration of `timeout`. */
const FIRST_VALUE = new Set(["timeout"]);
/** An assignment at the start of a word: `name=`, `name+=` or `name[index]=`. */
const ASSIGNMENT = /^[A-Za-z_][A-Za-z0-9_]*(\[[^\]]*\])?\+?=/;
/** A redirection operator, with an optional file descriptor before it. */
const REDIRECTION = /^(?:[0-9]+|\{[A-Za-z_][A-Za-z0-9_]*\})?(<<<|<<-|<<|<>|<&|>&|>>|>\||&>>|&>|<|>)/;
/** A character that ends a word. */
const META = " \t\n;&|<>()";

/** A word of the script: its text with no quotes, if it has an expansion, if it has a quote, and its start. */
interface Word {
  readonly text: string;
  readonly literal: boolean;
  readonly quoted: boolean;
  readonly start: number;
}

/** A here-document that waits for the end of its line: its end word, the `<<-` form, and a quoted end word. */
interface Here {
  readonly delimiter: string;
  readonly strip: boolean;
  readonly quoted: boolean;
}

/** The state of the list that the parser reads. */
type Mode = "none" | "args" | "for" | "case" | "cond" | "function" | "wrapper";

class Parser {
  readonly calls: Call[] = [];
  readonly functions = new Set<string>();
  dynamic = 0;
  private pos = 0;
  private heres: Here[] = [];

  private readonly src: string;
  private readonly lineBase: number;
  private readonly lineStarts: readonly number[];

  constructor(src: string, lineBase: number, lineStarts: readonly number[]) {
    this.src = src;
    this.lineBase = lineBase;
    this.lineStarts = lineStarts;
  }

  /** This function gives the line (from 1) of a place in the source. */
  lineOf(at: number): number {
    let low = 0;
    let high = this.lineStarts.length - 1;
    while (low < high) {
      const mid = (low + high + 1) >> 1;
      if ((this.lineStarts[mid] ?? 0) <= at) low = mid;
      else high = mid - 1;
    }
    return this.lineBase + low + 1;
  }

  private char(at = this.pos): string {
    return this.src.charAt(at);
  }

  private skipBlanks(): void {
    for (;;) {
      const c = this.char();
      if (c === " " || c === "\t") this.pos += 1;
      else if (c === "\\" && this.char(this.pos + 1) === "\n") this.pos += 2;
      else return;
    }
  }

  /**
   * This function reads a list of commands to the end of the source, or to the `)` that closes a substitution or a
   * subshell when `nested` is true.
   */
  list(nested: boolean): void {
    let expect = true;
    let mode: Mode = "none";
    let patterns = false;
    let wrapper = "";
    let skipValue = false;
    let firstValue = false;
    let lastCall = -1;
    const separate = (): void => {
      if (mode === "cond") return;
      mode = "none";
      expect = true;
      wrapper = "";
    };
    while (this.pos < this.src.length) {
      this.skipBlanks();
      if (this.pos >= this.src.length) break;
      const c = this.char();
      const rest = this.src.slice(this.pos, this.pos + 3);
      if (c === "#") {
        while (this.pos < this.src.length && this.char() !== "\n") this.pos += 1;
        continue;
      }
      if (c === "\n") {
        this.pos += 1;
        this.readHeres();
        separate();
        continue;
      }
      if (mode === "cond") {
        // In `[[ ]]`, `&&`, `||`, `<`, `>` and parentheses are parts of the test
        if (META.includes(c)) {
          this.pos += 1;
          continue;
        }
        const word = this.word();
        if (word.text === "]]" && word.literal) {
          mode = "none";
          expect = false;
        }
        continue;
      }
      if (c === ")") {
        this.pos += 1;
        if (patterns) {
          patterns = false;
          expect = true;
          continue;
        }
        if (nested) return;
        continue;
      }
      if (rest.startsWith(";;&") || rest.startsWith(";;") || rest.startsWith(";&")) {
        this.pos += rest.startsWith(";;&") ? 3 : 2;
        separate();
        patterns = true;
        continue;
      }
      if (patterns && (c === "|" || c === "(")) {
        this.pos += 1;
        continue;
      }
      const redirection = c === "<" || c === ">" || c === "&" || /[0-9{]/.test(c) ? REDIRECTION.exec(this.src.slice(this.pos, this.pos + 40)) : null;
      if (redirection !== null && !/^[<>]\(/.test(this.src.slice(this.pos + redirection[0].length - 1, this.pos + redirection[0].length + 1))) {
        this.pos += redirection[0].length;
        this.skipBlanks();
        const target = this.word();
        const op = redirection[1];
        if (op === "<<" || op === "<<-") this.heres.push({ delimiter: target.text, strip: op === "<<-", quoted: target.quoted });
        continue;
      }
      if (rest.startsWith("&&") || rest.startsWith("||") || rest.startsWith("|&")) {
        this.pos += 2;
        separate();
        continue;
      }
      if (c === "|" || c === ";" || c === "&") {
        this.pos += 1;
        separate();
        continue;
      }
      if (rest.startsWith("((") && mode === "for") {
        // for ((i = 0; i < n; i++))
        this.skipArithmetic(this.pos + 2);
        continue;
      }
      if (rest.startsWith("((") && expect) {
        this.skipArithmetic(this.pos + 2);
        expect = false;
        mode = "args";
        continue;
      }
      if (c === "(") {
        if (lastCall >= 0 && /^\(\s*\)/.test(this.src.slice(this.pos))) {
          // `name()`: the definition of a function, not a call
          const call = this.calls.splice(lastCall, 1)[0];
          if (call !== undefined) this.functions.add(call.word);
          this.pos += (/^\(\s*\)/.exec(this.src.slice(this.pos))?.[0].length ?? 2);
          lastCall = -1;
          expect = true;
          mode = "none";
          continue;
        }
        this.pos += 1;
        this.list(true);
        expect = false;
        mode = "args";
        continue;
      }
      const word = this.word();
      if (patterns) {
        if (word.literal && word.text === "esac") {
          patterns = false;
          expect = false;
          mode = "args";
        }
        continue;
      }
      lastCall = -1;
      if (mode === "for") continue;
      if (mode === "case") {
        if (word.literal && word.text === "in") {
          patterns = true;
          mode = "none";
        }
        continue;
      }
      if (mode === "function") {
        this.functions.add(word.text);
        const parens = /^[ \t]*\(\s*\)/.exec(this.src.slice(this.pos));
        if (parens !== null) this.pos += parens[0].length;
        mode = "none";
        expect = true;
        continue;
      }
      if (mode === "wrapper") {
        if (skipValue) {
          skipValue = false;
          continue;
        }
        if (word.literal && word.text.startsWith("-")) {
          if (wrapper === "command" && /^-[a-zA-Z]*[vV]/.test(word.text)) {
            // `command -v name` asks for a command and does not start it
            mode = "args";
            continue;
          }
          if ((WRAPPERS[wrapper] ?? []).includes(word.text)) skipValue = true;
          continue;
        }
        if (wrapper === "env" && ASSIGNMENT.test(word.text)) continue;
        if (firstValue) {
          firstValue = false;
          continue;
        }
        lastCall = this.command(word);
        if (word.literal && WRAPPERS[word.text] !== undefined) {
          wrapper = word.text;
          firstValue = FIRST_VALUE.has(word.text);
        } else mode = "args";
        continue;
      }
      if (!expect) continue;
      if (word.literal && !word.quoted) {
        if (OPEN.has(word.text)) continue;
        if (CLOSE.has(word.text)) {
          expect = false;
          mode = "args";
          continue;
        }
        if (word.text === "for" || word.text === "select") {
          mode = "for";
          expect = false;
          continue;
        }
        if (word.text === "case") {
          mode = "case";
          expect = false;
          continue;
        }
        if (word.text === "function") {
          mode = "function";
          continue;
        }
        if (word.text === "[[") {
          mode = "cond";
          expect = false;
          continue;
        }
      }
      if (ASSIGNMENT.test(this.src.slice(word.start, word.start + 200))) continue;
      lastCall = this.command(word);
      expect = false;
      if (word.literal && WRAPPERS[word.text] !== undefined) {
        mode = "wrapper";
        wrapper = word.text;
        firstValue = FIRST_VALUE.has(word.text);
        skipValue = false;
      } else mode = "args";
    }
  }

  /** This function keeps a command word, and gives its index in the calls, or -1 for a word with an expansion. */
  private command(word: Word): number {
    if (!word.literal) {
      this.dynamic += 1;
      return -1;
    }
    this.calls.push({ word: word.text, line: this.lineOf(word.start) });
    return this.calls.length - 1;
  }

  /** This function reads the bodies of the here-documents of the line that just ended. */
  private readHeres(): void {
    const heres = this.heres;
    this.heres = [];
    for (const here of heres) {
      for (;;) {
        if (this.pos >= this.src.length) return;
        const end = this.src.indexOf("\n", this.pos);
        const stop = end < 0 ? this.src.length : end;
        const line = this.src.slice(this.pos, stop);
        const text = here.strip ? line.replace(/^\t+/, "") : line;
        if (text === here.delimiter) {
          this.pos = end < 0 ? stop : end + 1;
          break;
        }
        // The text of a here-document with an end word with no quote has its substitutions
        if (!here.quoted) this.expansions(this.pos, stop);
        this.pos = end < 0 ? stop : end + 1;
      }
    }
  }

  /** This function reads the substitutions in the text from `from` to `to`, as in double quotes with no closing quote. */
  private expansions(from: number, to: number): void {
    const keep = this.pos;
    this.pos = from;
    while (this.pos < to) {
      const c = this.char();
      if (c === "\\") this.pos += 2;
      else if (c === "$") this.dollar();
      else if (c === "`") this.backquote();
      else this.pos += 1;
    }
    this.pos = keep;
  }

  /** This function reads a word, and the substitutions in it. */
  private word(): Word {
    const start = this.pos;
    let text = "";
    let literal = true;
    let quoted = false;
    while (this.pos < this.src.length) {
      const c = this.char();
      if (c === "(" && /^[A-Za-z_][A-Za-z0-9_]*(\[[^\]]*\])?\+?=$/.test(this.src.slice(start, this.pos))) {
        // An array: name=(a b c)
        this.pos += 1;
        this.arrayBody();
        literal = false;
        continue;
      }
      if (c === "(" && text !== "" && "@!+*?".includes(this.char(this.pos - 1))) {
        // An extended glob: @(a|b)
        this.skipParens();
        literal = false;
        continue;
      }
      if ((c === "<" || c === ">") && this.char(this.pos + 1) === "(" && text === "") {
        // A process substitution: <(command)
        this.pos += 2;
        this.list(true);
        literal = false;
        continue;
      }
      if (META.includes(c)) break;
      if (c === "\\") {
        if (this.char(this.pos + 1) !== "\n") text += this.char(this.pos + 1);
        this.pos += 2;
      } else if (c === "'") {
        quoted = true;
        const end = this.src.indexOf("'", this.pos + 1);
        const stop = end < 0 ? this.src.length : end;
        text += this.src.slice(this.pos + 1, stop);
        this.pos = stop + 1;
      } else if (c === '"') {
        quoted = true;
        this.pos += 1;
        const inner = this.double();
        text += inner.text;
        literal &&= inner.literal;
      } else if (c === "$" && this.char(this.pos + 1) === "'") {
        quoted = true;
        this.pos += 2;
        while (this.pos < this.src.length && this.char() !== "'") {
          if (this.char() === "\\") this.pos += 1;
          text += this.char();
          this.pos += 1;
        }
        this.pos += 1;
      } else if (c === "$" && this.char(this.pos + 1) === '"') {
        quoted = true;
        this.pos += 2;
        const inner = this.double();
        text += inner.text;
        literal &&= inner.literal;
      } else if (c === "$") {
        if (!this.dollar()) literal = false;
        text += "$";
      } else if (c === "`") {
        this.backquote();
        literal = false;
      } else {
        text += c;
        this.pos += 1;
      }
    }
    return { text, literal, quoted, start };
  }

  /** This function reads the words of an array to its `)`. */
  private arrayBody(): void {
    while (this.pos < this.src.length) {
      const c = this.char();
      if (c === ")") {
        this.pos += 1;
        return;
      }
      if (c === " " || c === "\t" || c === "\n") this.pos += 1;
      else if (c === "#") while (this.pos < this.src.length && this.char() !== "\n") this.pos += 1;
      else if (META.includes(c)) this.pos += 1;
      else this.word();
    }
  }

  /** This function reads the text in double quotes after the opening quote, to its closing quote. */
  private double(): { readonly text: string; readonly literal: boolean } {
    let text = "";
    let literal = true;
    while (this.pos < this.src.length) {
      const c = this.char();
      if (c === '"') {
        this.pos += 1;
        break;
      }
      if (c === "\\") {
        const next = this.char(this.pos + 1);
        if ('$`"\\'.includes(next)) text += next;
        else if (next !== "\n") text += c + next;
        this.pos += 2;
      } else if (c === "$") {
        if (!this.dollar()) literal = false;
        text += "$";
      } else if (c === "`") {
        this.backquote();
        literal = false;
      } else {
        text += c;
        this.pos += 1;
      }
    }
    return { text, literal };
  }

  /** This function reads a `$` form. It gives true for a `$` with no expansion after it. */
  private dollar(): boolean {
    const next = this.char(this.pos + 1);
    if (next === "(") {
      if (this.char(this.pos + 2) === "(") this.skipArithmetic(this.pos + 3);
      else {
        this.pos += 2;
        this.list(true);
      }
      return false;
    }
    if (next === "{") {
      this.pos += 2;
      let depth = 1;
      while (this.pos < this.src.length && depth > 0) {
        const c = this.char();
        if (c === "\\") this.pos += 2;
        else if (c === "'") {
          const end = this.src.indexOf("'", this.pos + 1);
          this.pos = end < 0 ? this.src.length : end + 1;
        } else if (c === '"') {
          this.pos += 1;
          this.double();
        } else if (c === "$") this.dollar();
        else if (c === "`") this.backquote();
        else {
          if (c === "{") depth += 1;
          if (c === "}") depth -= 1;
          this.pos += 1;
        }
      }
      return false;
    }
    if (/[A-Za-z0-9_?@#$!*-]/.test(next)) {
      this.pos += 1;
      if (/[A-Za-z_]/.test(next)) while (/[A-Za-z0-9_]/.test(this.char())) this.pos += 1;
      else this.pos += 1;
      return false;
    }
    this.pos += 1;
    return true;
  }

  /** This function reads a command substitution in backquotes, with a parser of its own text. */
  private backquote(): void {
    const start = this.pos;
    this.pos += 1;
    let body = "";
    while (this.pos < this.src.length && this.char() !== "`") {
      if (this.char() === "\\" && "`\\$".includes(this.char(this.pos + 1))) {
        body += this.char(this.pos + 1);
        this.pos += 2;
      } else {
        body += this.char();
        this.pos += 1;
      }
    }
    this.pos += 1;
    const inner = parse(body, this.lineOf(start) - 1);
    this.calls.push(...inner.calls);
    for (const name of inner.functions) this.functions.add(name);
    this.dynamic += inner.dynamic;
  }

  /** This function skips arithmetic to its `))`, from the place after `((`. */
  private skipArithmetic(from: number): void {
    this.pos = from;
    let depth = 2;
    while (this.pos < this.src.length && depth > 0) {
      const c = this.char();
      if (c === "$" && this.char(this.pos + 1) === "(" && this.char(this.pos + 2) !== "(") {
        this.pos += 2;
        this.list(true);
        continue;
      }
      if (c === "(") depth += 1;
      if (c === ")") depth -= 1;
      this.pos += 1;
    }
  }

  /** This function skips the parentheses of an extended glob, with the quotes in them. */
  private skipParens(): void {
    let depth = 0;
    while (this.pos < this.src.length) {
      const c = this.char();
      if (c === "\\") this.pos += 2;
      else if (c === "'" || c === '"') {
        const end = this.src.indexOf(c, this.pos + 1);
        this.pos = end < 0 ? this.src.length : end + 1;
      } else {
        if (c === "(") depth += 1;
        if (c === ")") depth -= 1;
        this.pos += 1;
        if (depth === 0) return;
      }
    }
  }
}

/** This function parses a script, with the number of lines before it for the line of each call. */
function parse(script: string, lineBase: number): BashCommands {
  const starts = [0];
  for (let i = 0; i < script.length; i++) if (script.charAt(i) === "\n") starts.push(i + 1);
  const parser = new Parser(script, lineBase, starts);
  parser.list(false);
  return { calls: parser.calls, functions: [...parser.functions], dynamic: parser.dynamic };
}

/**
 * This function gives the command words of a bash script, the functions that it defines, and the count of command
 * words that it cannot name. A call of a function of the script is not in the calls.
 */
export function bashCommands(script: string): BashCommands {
  // The runner puts the value of a GitHub expression in place before bash starts. Its text is not bash.
  const text = script.replace(/\$\{\{[^}]*\}\}/g, "${GITHUB_EXPRESSION}");
  const result = parse(text, 0);
  const functions = new Set(result.functions);
  return { calls: result.calls.filter((call) => !functions.has(call.word)), functions: result.functions, dynamic: result.dynamic };
}

/** The builtins and the keywords of bash. They are not tools of the runner image. */
export const BASH_BUILTINS: ReadonlySet<string> = new Set([
  ":", ".", "[", "alias", "bg", "bind", "break", "builtin", "caller", "cd", "command", "compgen", "complete", "compopt",
  "continue", "declare", "dirs", "disown", "echo", "enable", "eval", "exec", "exit", "export", "false", "fc", "fg",
  "getopts", "hash", "help", "history", "jobs", "kill", "let", "local", "logout", "mapfile", "popd", "printf", "pushd",
  "pwd", "read", "readarray", "readonly", "return", "set", "shift", "shopt", "source", "suspend", "test", "time", "times",
  "trap", "true", "type", "typeset", "ulimit", "umask", "unalias", "unset", "wait",
]);
