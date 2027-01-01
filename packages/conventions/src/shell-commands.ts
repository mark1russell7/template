/**
 * The reader of the commands of a shell script, for a rule that must find each start of a program. `shellTokens` of
 * `workflow.ts` reads one line, and a word of it can hold a command (`"$(curl ...)"`). This reader reads the full script:
 *
 * - A command in `$( )` or in backquotes is a command, also in a text in double quotes.
 * - A text in quotes can have more than one line. A `\` at the end of a line continues the command.
 * - A comment, a text in single quotes and the body of a here-document hold no command.
 *
 * The reader keeps the value of each variable that the script sets, so a rule can expand `"${options[@]}"`.
 */

/** The commands of a script, with the names that the script defines. */
export interface ShellScript {
  /** The words of each command, with no quotes. A substitution gives the text `$()` in its word. */
  readonly commands: readonly (readonly string[])[];
  /** The words of each variable that the script sets. Two values of one variable give the words of both. */
  readonly variables: ReadonlyMap<string, readonly string[]>;
  /** The names of the functions that the script defines (`name() {`). */
  readonly functions: ReadonlySet<string>;
}

/** An assignment at the start of a word: `NAME=value` or `NAME+=value`. */
const ASSIGNMENT = /^([A-Za-z_]\w*)\+?=([\s\S]*)$/;

/** A word that is one variable and no more: `$NAME`, `${NAME}` or `${NAME[@]}`. */
const VARIABLE = /^\$(?:([A-Za-z_]\w*)|\{([A-Za-z_]\w*)(?:\[[@*]\])?\})$/;

/** This function gives the words of a text between its white space. */
const wordsOf = (text: string): string[] => text.split(/\s+/).filter((word) => word !== "");

/** One read of a script, from its start to its end. */
class Reader {
  readonly commands: (readonly string[])[] = [];
  readonly variables = new Map<string, string[]>();
  readonly functions = new Set<string>();
  private at = 0;
  /** The end words of the here-documents that start at the next line. */
  private documents: { readonly end: string; readonly tabs: boolean }[] = [];

  private readonly text: string;

  constructor(text: string) {
    this.text = text;
  }

  /** This method adds words to a variable. */
  private assign(name: string, words: readonly string[]): void {
    this.variables.set(name, [...(this.variables.get(name) ?? []), ...words]);
  }

  /**
   * This method reads commands to the character `stop` or to the end of the text. It gives the words of all these commands.
   * With `items`, the text is the value of an array: its words are not a command, and only a substitution in it has one.
   */
  read(stop?: ")" | "`", items = false): string[] {
    const all: string[] = [];
    let words: string[] = [];
    let word: string | undefined;
    const endWord = (): void => {
      if (word === undefined) return;
      const [, name, value] = ASSIGNMENT.exec(word) ?? [];
      if (name !== undefined && value !== undefined) this.assign(name, wordsOf(value));
      words.push(word);
      word = undefined;
    };
    const endCommand = (): void => {
      endWord();
      if (words.length > 0 && !items) this.commands.push(words);
      all.push(...words);
      words = [];
    };
    while (this.at < this.text.length) {
      const char = this.text.charAt(this.at);
      const next = this.text.charAt(this.at + 1);
      if (char === stop) {
        this.at += 1;
        break;
      }
      if (char === "\\") {
        const line = /^\\\r?\n/.exec(this.text.slice(this.at, this.at + 3))?.[0];
        if (line === undefined) word = (word ?? "") + next;
        this.at += line?.length ?? 2;
      } else if (char === "\n") {
        this.at += 1;
        endCommand();
        this.skipDocuments();
      } else if (char === " " || char === "\t" || char === "\r") {
        this.at += 1;
        endWord();
      } else if (char === "#" && word === undefined) {
        while (this.at < this.text.length && this.text.charAt(this.at) !== "\n") this.at += 1;
      } else if (char === "'") {
        const close = this.text.indexOf("'", this.at + 1);
        const end = close < 0 ? this.text.length : close;
        word = (word ?? "") + this.text.slice(this.at + 1, end);
        this.at = end + 1;
      } else if (char === '"') {
        word = (word ?? "") + this.quoted();
      } else if (char === "$" || char === "`") {
        word = (word ?? "") + this.expansion();
      } else if (char === "(") {
        this.at += 1;
        const array = /^([A-Za-z_]\w*)\+?=$/.exec(word ?? "")?.[1];
        if (array !== undefined) {
          word = undefined;
          this.assign(array, this.read(")", true));
        } else {
          const name = word ?? words.at(-1);
          endCommand();
          if (name !== undefined && this.text.charAt(this.at) === ")") this.functions.add(name);
          this.read(")");
        }
      } else if (char === "<" && next === "<" && this.text.charAt(this.at + 2) !== "<") {
        endWord();
        const [mark = "<<", tabs = "", end = ""] = /^<<(-?)[ \t]*["'\\]?([\w.-]+)["']?/.exec(this.text.slice(this.at, this.at + 200)) ?? [];
        if (end !== "") this.documents.push({ end, tabs: tabs !== "" });
        this.at += mark.length;
      } else if (char === "<" && next === "<") {
        this.at += 3;
        endWord();
      } else if (char === ";" || char === "|" || char === ")" || (char === "&" && next !== ">" && !/[<>]$/.test(word ?? ""))) {
        this.at += 1;
        endCommand();
      } else {
        word = (word ?? "") + char;
        this.at += 1;
      }
    }
    endCommand();
    return all;
  }

  /** This method reads a text in double quotes. It gives the text with no quotes. */
  private quoted(): string {
    let out = "";
    this.at += 1;
    while (this.at < this.text.length) {
      const char = this.text.charAt(this.at);
      if (char === '"') {
        this.at += 1;
        break;
      }
      if (char === "\\") {
        const next = this.text.charAt(this.at + 1);
        if (next !== "\n") out += next;
        this.at += 2;
      } else if (char === "$" || char === "`") {
        out += this.expansion();
      } else {
        out += char;
        this.at += 1;
      }
    }
    return out;
  }

  /** This method reads a text that starts with `$` or a backquote: an expression of GitHub, a substitution or a variable. */
  private expansion(): string {
    const start = this.at;
    if (this.text.charAt(start) === "`" || this.text.startsWith("$(", start)) {
      this.at += this.text.charAt(start) === "`" ? 1 : 2;
      this.read(this.text.charAt(start) === "`" ? "`" : ")");
      return "$()";
    }
    if (!this.text.startsWith("${", start)) {
      this.at += 1;
      return "$";
    }
    const close = this.text.startsWith("${{", start) ? "}}" : "}";
    const end = this.text.indexOf(close, start);
    this.at = end < 0 ? this.text.length : end + close.length;
    return this.text.slice(start, this.at);
  }

  /** This method goes to the line after the here-documents that started on the line before. */
  private skipDocuments(): void {
    for (const { end, tabs } of this.documents) {
      while (this.at < this.text.length) {
        const stop = this.text.indexOf("\n", this.at);
        const line = this.text.slice(this.at, stop < 0 ? undefined : stop).replace(/\r$/, "");
        this.at = stop < 0 ? this.text.length : stop + 1;
        if ((tabs ? line.replace(/^\t+/, "") : line) === end) break;
      }
    }
    this.documents = [];
  }
}

/** This function reads the commands, the variables and the functions of a shell script. */
export function shellScript(text: string): ShellScript {
  const reader = new Reader(text);
  reader.read();
  return reader;
}

/** This function gives the words of a command with the value of each word that is one known variable. */
export function expandWords(words: readonly string[], variables: ReadonlyMap<string, readonly string[]>): string[] {
  return words.flatMap((word) => {
    const [, plain, braces] = VARIABLE.exec(word) ?? [];
    return variables.get(plain ?? braces ?? "") ?? [word];
  });
}
