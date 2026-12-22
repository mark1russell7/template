// The bundle of src/select-main.ts of @mark1russell7/conventions. Do not edit: pnpm build:actions writes it.
import { execFileSync } from "node:child_process";
import { appendFileSync, mkdirSync, writeFileSync } from "node:fs";
import { dirname, posix } from "node:path";

/**
* This function gives all descendants of a node: the nodes that depend on this node, transitively.
*/
function getDescendants(nodes, id) {
	const descendants = /* @__PURE__ */ new Set();
	const visited = /* @__PURE__ */ new Set();
	const dependents = /* @__PURE__ */ new Map();
	for (const [nodeId, node] of nodes) for (const dep of node.dependencies) {
		if (!dependents.has(dep)) dependents.set(dep, /* @__PURE__ */ new Set());
		dependents.get(dep).add(nodeId);
	}
	function visit(n) {
		if (visited.has(n)) return;
		visited.add(n);
		const deps = dependents.get(n);
		if (!deps) return;
		for (const dep of deps) {
			descendants.add(dep);
			visit(dep);
		}
	}
	visit(id);
	return descendants;
}

/** The characters of a regular expression that a glob character escapes. */
const SPECIAL$1 = /* @__PURE__ */ new Set([..."\\^$.|+()[]{}"]);
/** This function gives the pattern with `/` and with no leading `./`. */
function normalize(glob) {
	return glob.replaceAll("\\", "/").replace(/^(?:\.\/)+/, "");
}
/** This function gives the index of the `}` that closes the `{` at `open`, or -1. */
function closingBrace(glob, open) {
	let depth = 0;
	for (let index = open; index < glob.length; index++) {
		if (glob[index] === "{") depth++;
		if (glob[index] === "}" && --depth === 0) return index;
	}
	return -1;
}
/** This function gives the alternatives of a group. A comma in a nested group does not divide them. */
function alternatives(body) {
	const parts = [];
	let depth = 0;
	let start = 0;
	for (let index = 0; index < body.length; index++) {
		if (body[index] === "{") depth++;
		if (body[index] === "}") depth--;
		if (body[index] === "," && depth === 0) {
			parts.push(body.slice(start, index));
			start = index + 1;
		}
	}
	parts.push(body.slice(start));
	return parts;
}
/**
* This function gives the regular expression source of `glob`. The value of `start` tells if the first
* character of `glob` is at the start of a segment.
*/
function source(glob, dot, start) {
	const guard = dot ? "" : "(?!\\.)";
	const segment = `${guard}[^/]+`;
	let out = "";
	let index = 0;
	while (index < glob.length) {
		const char = glob.charAt(index);
		const atStart = index === 0 ? start : glob.charAt(index - 1) === "/";
		if (char === "/" && index > 0 && glob.slice(index) === "/**") {
			out += dot ? "(?:/.*)?" : `(?:/(?:${segment})?)*`;
			break;
		}
		if (char === "*" && glob.charAt(index + 1) === "*" && atStart) {
			const after = glob.charAt(index + 2);
			if (after === "/") {
				out += `(?:${segment}/)*`;
				index += 3;
				continue;
			}
			if (after === "") {
				out += dot ? ".*" : `(?:${segment}(?:/${segment})*)?`;
				index += 2;
				continue;
			}
		}
		if (char === "*") {
			out += `${atStart ? guard : ""}[^/]*`;
			while (glob.charAt(index) === "*") index++;
			continue;
		}
		if (char === "?") {
			out += `${atStart ? guard : ""}[^/]`;
			index++;
			continue;
		}
		if (char === "[") {
			const close = glob.indexOf("]", index + 1);
			if (close > index + 1) {
				let set = glob.slice(index + 1, close).replaceAll("\\", "\\\\");
				if (set.startsWith("!") || set.startsWith("^")) set = `^/${set.slice(1)}`;
				out += `${atStart ? guard : ""}[${set}]`;
				index = close + 1;
				continue;
			}
		}
		if (char === "{") {
			const close = closingBrace(glob, index);
			if (close !== -1) {
				const parts = alternatives(glob.slice(index + 1, close)).map((part) => source(part, dot, atStart));
				out += `(?:${parts.join("|")})`;
				index = close + 1;
				continue;
			}
		}
		out += SPECIAL$1.has(char) ? `\\${char}` : char;
		index++;
	}
	return out;
}
/** This function gives a regular expression that matches a whole relative path with `/` for `glob`. */
function globToRegExp$1(glob, options = {}) {
	return new RegExp(`^${source(normalize(glob), options.dot ?? true, true)}$`);
}

/** This function compares two strings by their code units, as the default sort does. */
const byCode = (a, b) => a < b ? -1 : a > b ? 1 : 0;
/** The characters that have a meaning in a regular expression. */
const SPECIAL = /* @__PURE__ */ new Set([..."\\^$.|+()[]{}*?/"]);
/**
* This function gives a regular expression for a glob of `/` paths. `*` matches a part of one path
* segment, `?` matches one character, `**` matches zero or more segments, and `{a,b}` matches one of
* its parts. The function escapes each other special character.
*/
function globToRegExp(glob) {
	let source = "";
	let braces = 0;
	for (let index = 0; index < glob.length; index++) {
		const char = glob.charAt(index);
		if (char === "/" && glob.slice(index + 1) === "**") {
			source += "(?:/.*)?";
			break;
		}
		if (char === "*" && glob.charAt(index + 1) === "*") {
			const atStart = index === 0 || glob.charAt(index - 1) === "/";
			const after = glob.charAt(index + 2);
			if (atStart && after === "/") {
				source += "(?:[^/]+/)*";
				index += 2;
			} else if (atStart && after === "") {
				source += ".*";
				index += 1;
			} else {
				source += "[^/]*";
				index += 1;
			}
		} else if (char === "*") source += "[^/]*";
		else if (char === "?") source += "[^/]";
		else if (char === "{") {
			braces++;
			source += "(?:";
		} else if (char === "}" && braces > 0) {
			braces--;
			source += ")";
		} else if (char === "," && braces > 0) source += "|";
		else if (SPECIAL.has(char)) source += `\\${char}`;
		else source += char;
	}
	if (braces > 0) throw new Error(`A glob with a "{" that has no "}": ${glob}`);
	return new RegExp(`^${source}$`);
}
/** This function removes the `/` characters at the end of a path, with a loop in place of a regular expression. */
function trimEndSlashes(path) {
	let end = path.length;
	while (end > 0 && path.charAt(end - 1) === "/") end -= 1;
	return path.slice(0, end);
}
/**
* This function removes a comment at the end of a line of YAML: the first `#` after a space, and the text after it.
* The caller trims the spaces before it. A search for one space and a `#` takes linear time on each text.
*/
function stripComment(text) {
	const at = text.search(/\s#/);
	return at < 0 ? text : text.slice(0, at);
}
/** This function removes a comment at the end of a YAML value, the spaces and the quotes around it. */
function unquote(text) {
	const value = stripComment(text).trim();
	return /^(["']).*\1$/.test(value) ? value.slice(1, -1) : value;
}
/**
* This function gives the `packages` list of the text of a `pnpm-workspace.yaml` file, or undefined when the file has
* no key `packages`. It reads a block list (also at the column of the key) and a flow list on one or more lines. It
* throws on each other form, because a list that it reads in part names too few packages.
*/
function parseWorkspaceGlobs(text) {
	const lines = text.split(/\r?\n/);
	const start = lines.findIndex((line) => /^packages\s*:/.test(line));
	if (start < 0) return void 0;
	const rest = stripComment((lines[start] ?? "").replace(/^packages\s*:/, "")).trim();
	if (rest.startsWith("[")) {
		let flow = rest;
		for (let index = start + 1; !flow.includes("]"); index++) {
			if (index >= lines.length) throw new Error("The list packages of pnpm-workspace.yaml has no \"]\"");
			flow += ` ${stripComment(lines[index] ?? "")}`;
		}
		const close = flow.indexOf("]");
		if (flow.slice(close + 1).trim() !== "") throw new Error(`The list packages of pnpm-workspace.yaml has text after its "]": ${flow}`);
		return flow.slice(1, close).split(",").map(unquote).filter((glob) => glob !== "");
	}
	if (rest !== "") throw new Error(`The key packages of pnpm-workspace.yaml is not a list: ${rest}`);
	const globs = [];
	for (const line of lines.slice(start + 1)) {
		if (/^\s*(#.*)?$/.test(line)) continue;
		const item = /^\s*-\s(.+)$/.exec(line);
		if (item) {
			globs.push(unquote(item[1] ?? ""));
			continue;
		}
		if (!/^\s/.test(line)) break;
		throw new Error(`A line of the list packages of pnpm-workspace.yaml is not an item: ${line.trim()}`);
	}
	return globs;
}
/** The folders that pnpm does not take as packages of a workspace: the default ignore of its search for packages. */
const IGNORED_FOLDERS = /* @__PURE__ */ new Set([
	"node_modules",
	"bower_components",
	"test",
	"tests"
]);
/**
* This function tells if a folder is a package folder of the workspace globs, as in pnpm. The folder is a `/` path
* relative to the root, or `.` for the root. A glob matches it, and no `!` glob matches it. No part of it starts with
* `.` or is a folder of the default ignore of pnpm. The function does not look for a `package.json` file.
*/
function isWorkspaceFolder(folder, globs) {
	if (folder.split("/").some((part) => part !== "." && part.startsWith(".") || IGNORED_FOLDERS.has(part))) return false;
	const matches = (glob) => globToRegExp(trimEndSlashes(glob.startsWith("./") ? glob.slice(2) : glob)).test(folder);
	return globs.some((glob) => !glob.startsWith("!") && matches(glob)) && !globs.some((glob) => glob.startsWith("!") && matches(glob.slice(1)));
}

/** The fields of `package.json` that hold dependencies. */
const DEPENDENCY_FIELDS = [
	"dependencies",
	"devDependencies",
	"peerDependencies",
	"optionalDependencies"
];
/**
* This function reads the output of `git cat-file --batch` for `count` names. It gives the text of each blob, or
* undefined for a name that git does not have or that is not a blob. It gives fewer than `count` entries when the output
* ends early.
*/
function parseCatFileBatch(out, count) {
	const data = Buffer.from(out.buffer, out.byteOffset, out.byteLength);
	const texts = [];
	let at = 0;
	while (texts.length < count) {
		const end = data.indexOf(10, at);
		if (end < 0) break;
		const header = data.toString("utf8", at, end).split(" ");
		at = end + 1;
		const size = Number(header.at(-1));
		if (header.length !== 3 || !/^[0-9a-f]+$/.test(header[0] ?? "") || !Number.isInteger(size)) {
			texts.push(void 0);
			continue;
		}
		texts.push(header[1] === "blob" ? data.toString("utf8", at, at + size) : void 0);
		at += size + 1;
	}
	return texts;
}

/**
* The test selection of precise CI (CI.md, "The test selection"). It gives the test files that a change can affect, each
* with the changed file that selects it. A repository turns it on with the input `selection-tests` of `reusable-ci.yml`.
*
* The graph is a graph of names, not only of imports. A loader of a file holds its name or its path: it can import it,
* start it or read it. A name of two or more files is a reference in code only with a path that comes to the file. A
* walker of a file lists a folder that holds it, and reads it as data. A test file is selected when a changed file is in
* the closure of its loaders.
*
* The rules fail open: the record selects each test file when the selector cannot see the effect of a change.
* - A changed file that is not code, not a test and not inert selects everything.
* - A changed config of a test runner or a package (`TEST_GLOBAL_FILES`) selects everything.
* - A closure that comes to a loader that the graph cannot follow selects everything. Such a loader is a config of a
*   test runner (a setup file) or the field `imports` of a `package.json`.
* - A page goes on to the tests that name its path. A page with a route (`TestRules.routes`) also goes on to the tests
*   that load its address. A file of an unknown kind (a shell script) goes on as code.
* - A data file (`DATA_FILE`) only mentions a name, and an inert file only holds words.
* - The output of a walker changes when a file of its folder changes, but its code does not. A change selects each test
*   that walks, and each test that loads a walker. The closure does not go further from a walker. Code that names a file
*   that is not code reads it as data in the same way.
* - A scan gate is a test that reads files as text and gives their globs in a mark (`SCANS_MARK`). The graph cannot see
*   such a read when the test makes the paths. A changed file that a glob matches selects the test, also an inert file.
*
* Tenet 3: the first pilot cuts the tests with this selection before the shadow period. The reason is the cost of
* private CI (item Q15). The shortcut ends with the items d41-shadow, d41-zero-miss-gate and d41-enforce. Until then,
* a free full run of main finds each miss, and a miss turns the cut off.
*/
/** A code file: TypeScript or JavaScript. */
const CODE_FILE = /\.(?:[cm]?[jt]s|[jt]sx)$/;
/** The globs of the configs that each test reads. A change to one selects each test file, at each depth of the tree. */
const TEST_GLOBAL_FILES = [
	"**/package.json",
	"**/tsconfig*.json",
	"**/jsconfig*.json",
	"**/vitest.config.*",
	"**/vitest.workspace.*",
	"**/vite.config.*",
	"**/.npmrc"
];
/**
* A data file: a name in it is a mention, not a load. A change to the named file does not change the data file. A
* `package.json` is a data file, but the fields `PACKAGE_LOAD_FIELDS` of it load code.
*/
const DATA_FILE = /(?:\.(?:jsonc?|jsonl|ndjson|ya?ml|toml|txt|csv|tsv|svg|css|map|xml|lock)|(?:^|\/)\.(?:\w+ignore|gitattributes|editorconfig|gitmodules))$/;
/**
* The fields of `package.json` that load a file with no import of the package name: the `#name` imports. A command of
* the field `bin` loads its file for each code reader that names the command.
*/
const PACKAGE_LOAD_FIELDS = ["imports"];
/** The fields of `package.json` that give the files of an import of the package name. */
const PACKAGE_ENTRY_FIELDS = [
	"main",
	"module",
	"exports",
	"browser",
	"types"
];
/** A page: its text loads a file only by an attribute, an import, a fetch or a worker. Other names in it are words. */
const PAGE_FILE = /\.(?:html?|xhtml)$/;
/** This function reads the routes of the rules. A line with no address is an error. */
function parseRoutes(lines) {
	return lines.map((line) => {
		const [glob, address, extra] = line.trim().split(/\s+/);
		if (glob === void 0 || address === void 0 || extra !== void 0 || !address.startsWith("/")) throw new Error(`select-tests: a route is "<glob> <address>", with an address from "/": ${line}`);
		const source = glob.split("*").map((part) => part.replace(/[.+?^${}()|[\]\\]/g, "\\$&")).join("([^/]+)");
		return {
			pattern: new RegExp(`^${source}$`),
			address
		};
	});
}
/** This function gives the address of a page from the routes, or `undefined` for a page with no route. */
function pageAddress(page, routes) {
	for (const route of routes) {
		const match = route.pattern.exec(page);
		if (match === null) continue;
		let at = 1;
		return route.address.replace(/\*/g, () => match[at++] ?? "");
	}
}
/** The names of a file in the text of a reader. A file `a.ts` is also `a.js`: the import of TypeScript source names it so. */
function namesOf(path) {
	const base = posix.basename(path);
	const swap = {
		".ts": [".js"],
		".tsx": [".jsx", ".js"],
		".mts": [".mjs"],
		".cts": [".cjs"]
	};
	const ext = posix.extname(base);
	const stem = base.slice(0, base.length - ext.length);
	return [base, ...(swap[ext] ?? []).map((other) => stem + other)];
}
/**
* The mark of a scan gate: a line `// @scans <glob> ... !<glob>`. The mark can have the name of a project before `scans`, as in
* `// @site-scans`. The mark `// @scans none: <reason>` tells that the test reads no file of the repository.
*/
const SCANS_MARK = /^\/\/ @(?:[\w-]+-)?scans[ \t]+(.+)$/gm;
/**
* The mark of the inputs of a test: a line `// @inputs <glob> @<set>`, also with the name of a project. Its globs are scan
* globs too. A token `@<set>` stands for code that the graph follows, so it is not a glob.
*/
const INPUTS_MARK = /^\/\/ @(?:[\w-]+-)?inputs[ \t]+(.+)$/gm;
/** This function gives the globs of the marks in the text of a test file, or `undefined` for a test with no glob. */
function scanGlobs(text) {
	const globs = [];
	const excludes = [];
	const tokens = (mark) => [...text.matchAll(mark)].map((match) => (match[1] ?? "").trim().split(/\s+/));
	for (const line of tokens(SCANS_MARK)) {
		if (/^none(?::|$)/.test(line[0] ?? "")) continue;
		for (const token of line) (token.startsWith("!") ? excludes : globs).push(token.replace(/^!/, ""));
	}
	for (const line of tokens(INPUTS_MARK)) globs.push(...line.filter((token) => !token.startsWith("@")));
	return globs.length === 0 ? void 0 : {
		globs,
		excludes
	};
}
/**
* This function gives the scan gates of the changed files, in the order of their paths. The texts are the texts of the test
* files by path. A change to the test itself is no reason, because the selection has each changed test file.
*
* The match is the one of Node.js (`posix.matchesGlob`), because a mark can have an extended glob, as in `src/!(data)/**`. The
* function `globToRegExp` reads such a glob as literal text, so it misses the file.
*/
function scanPicks(changed, texts, isTest) {
	const picks = [];
	const paths = [...changed].sort(byCode);
	for (const [path, text] of texts) {
		if (!isTest(path)) continue;
		const mark = scanGlobs(text);
		if (mark === void 0) continue;
		for (const via of paths) {
			if (via === path || mark.excludes.some((glob) => posix.matchesGlob(via, glob))) continue;
			const glob = mark.globs.find((item) => posix.matchesGlob(via, item));
			if (glob === void 0) continue;
			picks.push({
				path,
				via,
				glob
			});
			break;
		}
	}
	return picks.sort((a, b) => byCode(a.path, b.path));
}
/** A name token in a text: one segment of a path, with an extension. */
const NAME_TOKEN = /[\w@$+-][\w.@$+-]*\.[A-Za-z0-9]+/g;
/** This function gives each name in a text. A token `a.b.ts` also gives `b.ts`, so a prefix does not hide a name. */
function namesIn(text) {
	const names = /* @__PURE__ */ new Set();
	for (const [token] of text.matchAll(NAME_TOKEN)) {
		let at = 0;
		while (at >= 0) {
			const name = token.slice(at);
			if (name.includes(".")) names.add(name);
			const dot = token.indexOf(".", at);
			at = dot < 0 ? -1 : dot + 1;
		}
	}
	return names;
}
/** A string literal of code: in quotes, or the start of a template literal before its first `${`. */
const LITERAL = /"([^"\n\\]{1,300})"|'([^'\n\\]{1,300})'|`([^`\n\\$]{1,300})/g;
/** A type import or a type export from a module: `import type { A } from "./a.js"`. */
const TYPE_IMPORT = /^[ \t]*(?:import|export)[ \t]+type[ \t]+[^;'"]*?from[ \t]*["'][^"'\n]+["'];?/gm;
/** This function gives each string literal of a code text. */
function literalsIn(text) {
	const out = [];
	const code = text.replace(TYPE_IMPORT, "").split("\n").filter((line) => !/^\s*(?:\/\/|\/\*|\*)/.test(line)).join("\n");
	for (const match of code.matchAll(LITERAL)) {
		const value = match[1] ?? match[2] ?? match[3];
		if (value !== void 0) out.push(value);
	}
	return out;
}
/** A call that lists the files of a folder. */
const WALKS = /\b(?:readdirSync|readdir|opendirSync|opendir|globSync|glob|walk\w*|ls-files|ls-tree)\b/;
/** A call that starts a process. Only such a reader runs a command of the field `bin`: another reader names it as a word. */
const SPAWNS = /\b(?:spawn|spawnSync|exec|execSync|execFile|execFileSync|execa|execProgram\w*|fork)\s*\(/;
/** This function tells if a `package.json` text loads a file by `PACKAGE_LOAD_FIELDS`. A text that is not JSON loads each file. */
function packageLoads(text, path) {
	const record = jsonRecord(text);
	if (record === void 0) return true;
	const fields = namesIn(PACKAGE_LOAD_FIELDS.map((field) => JSON.stringify(record[field] ?? null)).join("\n"));
	return namesOf(path).some((name) => fields.has(name));
}
/** The places where a page loads a file: a `src` or `href` attribute, an import, a fetch or a worker. */
const PAGE_LOAD = /\b(?:src|href)\s*=\s*["']([^"']+)["']|\bfrom\s*["']([^"']+)["']|\bimport\s*\(?\s*["']([^"']+)["']|\b(?:fetch|Worker|SharedWorker|importScripts)\s*\(\s*["'`]([^"'`]+)["'`]/g;
/**
* This function tells if a page loads a file. A relative address must come to the path of the file. An address from
* the root of a site goes by a route that the graph does not see. So one of the names of the file is sufficient.
*/
function pageLoads(text, page, path) {
	const names = namesOf(path);
	const dir = posix.dirname(page);
	for (const match of text.matchAll(PAGE_LOAD)) {
		const address = (match[1] ?? match[2] ?? match[3] ?? match[4] ?? "").replace(/[?#].*$/, "");
		if (/^[a-z][\w+.-]*:/i.test(address) || address === "") continue;
		if (address.startsWith("/")) {
			if (names.some((name) => namesIn(address).has(name))) return true;
			continue;
		}
		const target = posix.normalize(posix.join(dir, address));
		if (posix.dirname(target) === posix.dirname(path) && names.includes(posix.basename(target))) return true;
	}
	return false;
}
/** This function gives the record of a JSON text, or `undefined` when the text is not a JSON record. */
function jsonRecord(text) {
	try {
		const data = JSON.parse(text);
		return typeof data === "object" && data !== null && !Array.isArray(data) ? data : void 0;
	} catch {
		return;
	}
}
/**
* This function gives the files of an import of a package name, from the fields `PACKAGE_ENTRY_FIELDS` of its
* `package.json`. It gives `undefined` when it cannot place each entry (no JSON, a pattern with `*`, a missing file):
* then each file of the package folder is an entry.
*/
function packageEntries(text, folder, files) {
	const record = text === void 0 ? void 0 : jsonRecord(text);
	if (record === void 0) return void 0;
	const targets = [];
	const collect = (value) => {
		if (typeof value === "string") targets.push(value);
		else if (Array.isArray(value)) for (const item of value) collect(item);
		else if (typeof value === "object" && value !== null) for (const item of Object.values(value)) collect(item);
	};
	for (const field of PACKAGE_ENTRY_FIELDS) collect(record[field]);
	if (targets.length === 0) targets.push("./index.js");
	const out = [];
	for (const target of targets) {
		if (target.includes("*")) return void 0;
		const joined = posix.normalize(posix.join(folder, target));
		const found = [joined, ...[
			"ts",
			"tsx",
			"mts",
			"js",
			"mjs"
		].map((ext) => `${joined.replace(/\.[^./]+$/, "")}.${ext}`)].find((candidate) => files.has(candidate));
		if (found === void 0) {
			if (target.endsWith(".d.ts")) continue;
			return;
		}
		out.push(found);
	}
	return out;
}
/** The extensions that an import with no extension can have. */
const IMPORT_EXTENSIONS = [
	".ts",
	".tsx",
	".mts",
	".cts",
	".js",
	".jsx",
	".mjs",
	".cjs",
	".json"
];
/** A named import of a module: `import { a, b as c } from "./x.ts"`. A default or a namespace import is not in it. */
const NAMED_IMPORT = /\bimport\s*\{([^}]*)\}\s*from\s*["']([^"'\n]+)["']/g;
/** A list of re-exports: `export { a, b as c } from "./x.ts"`. */
const REEXPORT_LIST = /\bexport\s*\{([^}]*)\}\s*from\s*["']([^"'\n]+)["']/g;
/** A re-export of all the names of a module: `export * from "./x.ts"`. A namespace re-export (`export * as`) is a local name. */
const REEXPORT_ALL = /\bexport\s*\*\s*from\s*["']([^"'\n]+)["']/g;
/** A local export: a declaration, or a list with no source. */
const LOCAL_EXPORT = /\bexport\s+(?:declare\s+)?(?:default\s+)?(?:async\s+)?(?:function\*?|const|let|var|class|abstract\s+class|enum)\s+([\w$]+)|\bexport\s*\*\s*as\s+([\w$]+)|\bexport\s*\{([^}]*)\}(?!\s*from)/g;
/** The names of a brace list of an import or an export: the imported name of `a as b` is `a`. A `type` name is not in it. */
function braceNames(list, side) {
	const out = [];
	for (const raw of list.split(",")) {
		const item = raw.replace(/\/\/[^\n]*|\/\*[\s\S]*?\*\//g, "").trim();
		if (item === "" || /^type\s/.test(item)) continue;
		const [from, to] = item.split(/\s+as\s+/);
		const name = side === "from" ? from : to ?? from;
		if (name !== void 0 && name !== "") out.push(name.trim());
	}
	return out;
}
/** This function gives the re-exports of a module text, or `undefined` when the text re-exports nothing. */
function barrelOf(text) {
	const code = text.replace(TYPE_IMPORT, "");
	const sources = /* @__PURE__ */ new Map();
	const all = [];
	const local = /* @__PURE__ */ new Set();
	for (const match of code.matchAll(REEXPORT_LIST)) for (const name of braceNames(match[1] ?? "", "to")) sources.set(name, match[2] ?? "");
	for (const match of code.matchAll(REEXPORT_ALL)) all.push(match[1] ?? "");
	if (sources.size === 0 && all.length === 0) return void 0;
	for (const match of code.matchAll(LOCAL_EXPORT)) {
		if (match[1] !== void 0) local.add(match[1]);
		if (match[2] !== void 0) local.add(match[2]);
		if (match[3] !== void 0) for (const name of braceNames(match[3], "to")) local.add(name);
	}
	if (/\bexport\s+default\b/.test(code)) local.add("default");
	return {
		sources,
		all,
		local
	};
}
/** This function gives the named imports of a code text: the specifier and the imported names of each. */
function namedImports(text) {
	return [...text.replace(TYPE_IMPORT, "").matchAll(NAMED_IMPORT)].map((match) => ({
		spec: match[2] ?? "",
		names: braceNames(match[1] ?? "", "from")
	}));
}
/** This function gives the folder of a package that holds a path, or "" for no package. */
function packageFolderOf(path, folders) {
	let best = "";
	for (const folder of folders) if (folder !== "" && path.startsWith(`${folder}/`) && folder.length > best.length) best = folder;
	return best;
}
/**
* This function gives the references of each reader. A reader is a file with a text. Each reader refers to the names in its
* text, except a config in code. A code reader also refers to the paths and the folders of its literals. It also refers
* to the entries of each package that it names, and to the file of each command that it starts. A code reader that lists folders walks
* its own folder. The `isInert` files are not readers.
*/
function buildReferences(input, isInert, isConfig = () => false) {
	const files = new Set(input.paths);
	const folderSet = /* @__PURE__ */ new Set([""]);
	for (const path of input.paths) for (let dir = posix.dirname(path); dir !== "." && !folderSet.has(dir); dir = posix.dirname(dir)) folderSet.add(dir);
	const packageFolders = input.packages.map((pkg) => pkg.folder);
	const entries = new Map(input.packages.map((pkg) => [pkg.name, packageEntries(input.texts.get(posix.join(pkg.folder, "package.json")), pkg.folder, files)]));
	const names = /* @__PURE__ */ new Map();
	const mentions = /* @__PURE__ */ new Map();
	const paths = /* @__PURE__ */ new Map();
	const trees = /* @__PURE__ */ new Map();
	const folders = /* @__PURE__ */ new Map();
	const addresses = /* @__PURE__ */ new Map();
	const through = /* @__PURE__ */ new Map();
	let hits;
	const add = (map, key, reader) => {
		if (map === paths) hits?.add(key);
		const set = map.get(key);
		if (set === void 0) map.set(key, /* @__PURE__ */ new Set([reader]));
		else set.add(reader);
	};
	const place = (candidate, reader, relative) => {
		const clean = candidate.replace(/[?#].*$/, "").replace(/\/+$/, "");
		if (clean === "" || clean === ".") return;
		const source = clean.replace(/\.([cm]?)js(x?)$/, ".$1ts$2");
		const file = [...["", ...IMPORT_EXTENSIONS].map((ext) => clean + ext), source].find((item) => files.has(item));
		if (file !== void 0) {
			add(paths, file, reader);
			return;
		}
		if (!folderSet.has(clean)) return;
		add(folders, clean, reader);
		if (!relative) return;
		const index = IMPORT_EXTENSIONS.map((ext) => `${clean}/index${ext}`).find((item) => files.has(item));
		if (index !== void 0) add(paths, index, reader);
	};
	const fileOf = (spec, dir) => {
		if (spec.startsWith("./") || spec.startsWith("../")) {
			const clean = posix.normalize(posix.join(dir, spec));
			const source = clean.replace(/\.([cm]?)js(x?)$/, ".$1ts$2");
			return [
				...["", ...IMPORT_EXTENSIONS].map((ext) => clean + ext),
				source,
				...IMPORT_EXTENSIONS.map((ext) => `${clean}/index${ext}`)
			].find((item) => files.has(item));
		}
		const pkg = input.packages.find((item) => spec === item.name || spec.startsWith(`${item.name}/`));
		if (pkg === void 0) return void 0;
		if (spec !== pkg.name) return fileOf(`./${spec.slice(pkg.name.length + 1)}`, pkg.folder);
		const found = entries.get(pkg.name);
		return found?.length === 1 ? found[0] : void 0;
	};
	const barrels = /* @__PURE__ */ new Map();
	const barrelAt = (file) => {
		if (!barrels.has(file)) barrels.set(file, CODE_FILE.test(file) ? barrelOf(input.texts.get(file) ?? "") : void 0);
		return barrels.get(file);
	};
	const sourcesOf = (file, names) => {
		const barrel = barrelAt(file);
		if (barrel === void 0 || names.length === 0) return void 0;
		const dir = posix.dirname(file);
		const out = /* @__PURE__ */ new Set();
		for (const name of names) {
			if (barrel.local.has(name)) return void 0;
			const specs = barrel.sources.has(name) ? [barrel.sources.get(name) ?? ""] : barrel.all;
			if (specs.length === 0) return void 0;
			for (const spec of specs) {
				const source = fileOf(spec, dir);
				if (source === void 0) return void 0;
				out.add(source);
			}
		}
		return [...out];
	};
	const commands = /* @__PURE__ */ new Map();
	for (const [path, text] of input.texts) {
		if (posix.basename(path) !== "package.json") continue;
		const bin = jsonRecord(text)?.["bin"];
		const folder = posix.dirname(path) === "." ? "" : posix.dirname(path);
		const list = typeof bin === "string" ? [[String(jsonRecord(text)?.["name"] ?? "").replace(/^@[^/]+\//, ""), bin]] : typeof bin === "object" && bin !== null ? Object.entries(bin) : [];
		for (const [command, target] of list) {
			if (command === "" || typeof target !== "string") continue;
			const file = posix.normalize(posix.join(folder, target));
			if (files.has(file)) commands.set(command, [...commands.get(command) ?? [], file]);
		}
	}
	const owners = /* @__PURE__ */ new Map();
	for (const path of input.paths) for (const name of namesOf(path)) owners.set(name, (owners.get(name) ?? 0) + 1);
	for (const [reader, text] of input.texts) {
		if (isInert(reader)) continue;
		const code = CODE_FILE.test(reader);
		if (!code) for (const name of namesIn(text)) add(names, name, reader);
		else if (!isConfig(reader)) {
			for (const name of namesIn(literalsIn(text).join("\n"))) if ((owners.get(name) ?? 0) <= 1) add(mentions, name, reader);
		}
		if (!code) continue;
		const dir = posix.dirname(reader) === "." ? "" : posix.dirname(reader);
		const own = packageFolderOf(reader, packageFolders);
		const walks = WALKS.test(text);
		const spawns = SPAWNS.test(text);
		if (walks) add(folders, dir, reader);
		const narrow = /* @__PURE__ */ new Map();
		const wide = /* @__PURE__ */ new Set();
		for (const { spec, names } of namedImports(text)) {
			const file = fileOf(spec, dir);
			if (file === void 0) continue;
			const sources = sourcesOf(file, names);
			if (sources === void 0) wide.add(file);
			else narrow.set(file, /* @__PURE__ */ new Set([...narrow.get(file) ?? [], ...sources]));
		}
		for (const file of wide) narrow.delete(file);
		const rest = narrow.size === 0 ? text : text.replace(TYPE_IMPORT, "").replace(NAMED_IMPORT, (statement, _list, spec) => {
			const file = fileOf(spec, dir);
			return file !== void 0 && narrow.has(file) ? "" : statement;
		});
		hits = /* @__PURE__ */ new Set();
		for (const literal of literalsIn(rest)) {
			const value = literal.trim();
			if (value.startsWith("/") && value.length > 1 && !value.startsWith("//")) add(addresses, value.replace(/[?#].*$/, ""), reader);
			if (spawns) for (const file of commands.get(value) ?? []) add(paths, file, reader);
			if (/^\.{1,2}(?:\/\.{1,2})*\/?$/.test(value)) {
				if (walks) add(folders, "", reader);
				continue;
			}
			if (value.startsWith("./") || value.startsWith("../")) {
				const joined = posix.normalize(posix.join(dir, value));
				if (!joined.startsWith("..")) place(joined, reader, true);
				continue;
			}
			const pkg = input.packages.find((item) => value === item.name || value.startsWith(`${item.name}/`));
			if (pkg !== void 0) {
				const found = value === pkg.name ? entries.get(pkg.name) : void 0;
				if (found === void 0) add(trees, pkg.folder, reader);
				else for (const entry of found) add(paths, entry, reader);
				continue;
			}
			if (value === "." || !/^[\w@.+-][\w@.+/-]*$/.test(value)) continue;
			for (const base of /* @__PURE__ */ new Set([
				"",
				dir,
				own
			])) place(base === "" ? value : posix.join(base, value), reader, false);
		}
		const placed = hits;
		hits = void 0;
		for (const [file, sources] of narrow) {
			if (placed.has(file)) continue;
			add(paths, file, reader);
			add(through, file, reader);
			for (const source of sources) add(paths, source, reader);
		}
	}
	return {
		names,
		mentions,
		paths,
		trees,
		folders,
		addresses,
		through
	};
}
/** This function gives each reader of a path. A reader that loads the path is not also a walker of it. */
function readersOf(path, refs) {
	const loaders = /* @__PURE__ */ new Set();
	const walkers = /* @__PURE__ */ new Set();
	const take = (into, set) => {
		if (set !== void 0) {
			for (const reader of set) if (reader !== path) into.add(reader);
		}
	};
	for (const name of namesOf(path)) {
		take(loaders, refs.names.get(name));
		take(walkers, refs.mentions.get(name));
	}
	take(loaders, refs.paths.get(path));
	take(walkers, refs.folders.get(""));
	for (let dir = posix.dirname(path); dir !== "."; dir = posix.dirname(dir)) {
		take(loaders, refs.trees.get(dir));
		take(walkers, refs.folders.get(dir));
	}
	for (const reader of loaders) walkers.delete(reader);
	return {
		loaders,
		walkers
	};
}
/** This function gives each code reader of an address: a literal that starts it, or that is a path under it. */
function addressReaders(address, refs) {
	const out = /* @__PURE__ */ new Set();
	for (const [literal, readers] of refs.addresses) if (address.startsWith(literal) || literal.startsWith(address)) for (const reader of readers) out.add(reader);
	return out;
}
/** This function gives a test of a path from globs. */
function globTest(globs) {
	const patterns = globs.map((glob) => globToRegExp$1(glob));
	return (path) => patterns.some((re) => re.test(path));
}
/**
* This function gives the test choice of a change. It is a pure function: `readTestTree` reads git and gives it the data.
* The caller gives each change that the package selection placed: a global or an unplaced file selects everything first.
*/
function selectTests(input) {
	const isTest = globTest(input.rules.tests);
	const isInert = globTest(input.rules.inert);
	const isGlobal = globTest([...TEST_GLOBAL_FILES, ...input.rules.global]);
	const isConfig = globTest(TEST_GLOBAL_FILES);
	const count = input.paths.filter(isTest).length;
	const scans = scanPicks(input.changes.map((change) => change.path), input.texts, isTest);
	const everything = (because) => ({
		everything: true,
		because,
		count,
		selected: [],
		scans
	});
	const global = input.changes.filter((change) => isGlobal(change.path)).map((change) => change.path);
	if (global.length > 0) return everything({
		kind: "global",
		files: global
	});
	const notCode = input.changes.filter((change) => !isTest(change.path) && !CODE_FILE.test(change.path) && !isInert(change.path)).map((change) => change.path);
	if (notCode.length > 0) return everything({
		kind: "not-code",
		files: notCode
	});
	const refs = buildReferences(input, isInert, isConfig);
	const routes = parseRoutes(input.rules.routes ?? []);
	const selected = /* @__PURE__ */ new Map();
	const select = (path, via) => {
		if (!selected.has(path)) selected.set(path, via);
	};
	for (const change of [...input.changes].sort((a, b) => byCode(a.path, b.path))) {
		if (isTest(change.path) && change.status !== "D") select(change.path, change.path);
		const reached = /* @__PURE__ */ new Map([[change.path, "code"]]);
		const queue = [{
			path: change.path,
			data: !CODE_FILE.test(change.path)
		}];
		const parents = /* @__PURE__ */ new Map();
		const chainTo = (path) => {
			const chain = [path];
			for (let at = parents.get(path); at !== void 0; at = parents.get(at)) chain.unshift(at);
			return chain;
		};
		const reach = (path, data, parent) => {
			const before = reached.get(path);
			if (before === "code" || before === "data" && data) return;
			reached.set(path, data ? "data" : "code");
			parents.set(path, parent);
			queue.push({
				path,
				data
			});
		};
		while (queue.length > 0) {
			const node = queue.shift();
			const { loaders, walkers } = readersOf(node.path, refs);
			if (node.path !== change.path) for (const reader of refs.through.get(node.path) ?? []) loaders.delete(reader);
			const address = PAGE_FILE.test(node.path) ? pageAddress(node.path, routes) : void 0;
			if (address !== void 0) {
				for (const reader of [
					...loaders,
					...walkers,
					...addressReaders(address, refs)
				].sort(byCode)) if (isTest(reader)) select(reader, change.path);
				else if (CODE_FILE.test(reader) && !isConfig(reader)) reach(reader, true, node.path);
				continue;
			}
			if (node.data && node.path !== change.path) {
				for (const reader of loaders) if (isTest(reader)) select(reader, change.path);
				continue;
			}
			for (const reader of [...walkers].sort(byCode)) if (isTest(reader)) select(reader, change.path);
			else if (CODE_FILE.test(reader)) reach(reader, true, node.path);
			for (const reader of [...loaders].sort(byCode)) {
				if (isTest(reader)) {
					select(reader, change.path);
					reach(reader, false, node.path);
					continue;
				}
				const code = CODE_FILE.test(reader);
				if (code && !isConfig(reader)) {
					if (isTest(node.path)) continue;
					reach(reader, node.data, node.path);
					continue;
				}
				if (isTest(node.path) || node.data) continue;
				const text = input.texts.get(reader) ?? "";
				if (PAGE_FILE.test(reader)) {
					if (pageLoads(text, reader, node.path)) reach(reader, false, node.path);
					continue;
				}
				if (posix.basename(reader) === "package.json") {
					if (packageLoads(text, node.path)) return everything({
						kind: "loader",
						file: reader,
						chain: chainTo(node.path)
					});
					continue;
				}
				if (code) return everything({
					kind: "loader",
					file: reader,
					chain: chainTo(node.path)
				});
				if (!DATA_FILE.test(reader)) reach(reader, false, node.path);
			}
		}
	}
	for (const scan of scans) select(scan.path, scan.via);
	return {
		everything: false,
		because: { kind: "files" },
		count,
		selected: [...selected].map(([path, via]) => ({
			path,
			via
		})).sort((a, b) => byCode(a.path, b.path)),
		scans
	};
}
/** This function gives the lines of the summary of a test choice, in Markdown: the test files, then the scan gates. */
function testSummary(choice) {
	const code = (text) => `\`${text}\``;
	const scans = choice.scans.map((scan) => `- ${code(scan.path)} reads ${code(scan.via)} (glob ${code(scan.glob)})`);
	return [...causeLines(choice, code), ...scans.length === 0 ? [] : [
		"",
		`Scan gates: ${String(scans.length)}. Each one reads a changed file as text.`,
		...scans
	]];
}
/** This function gives the lines of the test files of a choice, with the cause. */
function causeLines(choice, code) {
	const cause = choice.because;
	const all = `Tests: each of the ${String(choice.count)} test files`;
	if (cause.kind === "global") return [`${all}, because a global file changed: ${cause.files.map(code).join(", ")}.`];
	if (cause.kind === "unplaced") return [`${all}, because the selector cannot place ${cause.files.map(code).join(", ")}.`];
	if (cause.kind === "not-code") return [`${all}, because a changed file is not code: ${cause.files.map(code).join(", ")}.`];
	if (cause.kind === "loader") return [`${all}, because ${code(cause.file)} loads ${code(cause.chain.at(-1) ?? "")} by a way that the selector cannot follow. The chain: ${cause.chain.map(code).join(" < ")}.`];
	return [`Tests: ${String(choice.selected.length)} of ${String(choice.count)} test files.`, ...choice.selected.map((test) => `- ${code(test.path)} (by ${code(test.via)})`)];
}

/**
* The selector of precise CI (CI.md, "The selection"). It reads the change of a pull request and the workspace of the
* repository. It gives a record of the format `selection/1`: the packages that the change can affect, and the choice of
* each shared job with its cause.
*
* The rules fail open. A global file selects everything, and so does a file that the selector cannot place. A change
* that the selector cannot read gives "no read", not a smaller selection.
*
* The shared actions run with no install, so the action `select` runs a bundle of this module with its dependencies
* (`.github/actions/bundles/select.mjs`, from `tsdown.actions.config.ts`). The script `check:actions` fails when the
* bundle is not current.
*/
/** The name of the format of the selection. */
const SELECTION_FORMAT = "selection/1";
/**
* The global files, relative to the workspace root. The selector cannot see the effect of these files on each test, so
* a change to one of them selects everything.
*/
const GLOBAL_FILES = [
	{
		glob: "pnpm-lock.yaml",
		reason: "the lockfile"
	},
	{
		glob: "package.json",
		reason: "the root package.json: the tools, the scripts and the settings of each package"
	},
	{
		glob: "pnpm-workspace.yaml",
		reason: "the packages and the settings of the workspace"
	},
	{
		glob: ".npmrc",
		reason: "the settings of the install"
	},
	{
		glob: ".nvmrc",
		reason: "the Node.js version"
	},
	{
		glob: ".node-version",
		reason: "the Node.js version"
	},
	{
		glob: "patches/**",
		reason: "a patch of a dependency"
	},
	{
		glob: "tsconfig*.json",
		reason: "a root TypeScript config"
	},
	{
		glob: "vitest.*",
		reason: "a root vitest config"
	},
	{
		glob: "eslint.config.*",
		reason: "the root lint config"
	},
	{
		glob: "ste.config.json",
		reason: "the config of the prose lint"
	},
	{
		glob: "*.cue",
		reason: "a CUE preset of the generated configs"
	},
	{
		glob: "cue.mod/**",
		reason: "a CUE preset of the generated configs"
	}
];
/** The global files relative to the repository root: the workflows and the local actions. */
const REPOSITORY_GLOBAL_FILES = [{
	glob: ".github/workflows/**",
	reason: "a workflow"
}, {
	glob: ".github/actions/**",
	reason: "a local action"
}];
/** The jobs of `reusable-ci.yml`, and the packages and the paths that each job reads. */
const SHARED_JOBS = [
	{
		workflow: "reusable-ci.yml",
		job: "checks",
		packages: "all",
		paths: []
	},
	{
		workflow: "reusable-ci.yml",
		job: "coverage",
		packages: "all",
		paths: []
	},
	{
		workflow: "reusable-ci.yml",
		job: "changesets",
		packages: "published",
		paths: [".changeset/**"]
	},
	{
		workflow: "reusable-ci.yml",
		job: "release-check",
		packages: "published",
		paths: ["scripts/release/**"]
	},
	{
		workflow: "reusable-ci.yml",
		job: "release-window",
		packages: "none",
		paths: [".github/workflows/**", "scripts/release/**"]
	}
];
/**
* This function gives the packages of a workspace. The input is the text of `pnpm-workspace.yaml` (undefined in a
* repository of one package) and the text of each `package.json` by its path from the workspace root.
*/
function readWorkspace(workspaceYaml, manifests) {
	const globs = workspaceYaml === void 0 ? [] : parseWorkspaceGlobs(workspaceYaml) ?? [];
	const found = [];
	for (const [path, text] of manifests) {
		const id = posix.dirname(path);
		if (id !== "." && !isWorkspaceFolder(id, globs)) continue;
		let json;
		try {
			json = JSON.parse(text);
		} catch (error) {
			throw new Error(`${path} is not valid JSON: ${error instanceof Error ? error.message : String(error)}`);
		}
		if (typeof json !== "object" || json === null || Array.isArray(json)) throw new Error(`${path} is not a JSON object`);
		found.push({
			id,
			json
		});
	}
	const byName = /* @__PURE__ */ new Map();
	for (const { id, json } of found) if (typeof json["name"] === "string") byName.set(json["name"], id);
	return found.map(({ id, json }) => {
		const deps = /* @__PURE__ */ new Set();
		for (const field of DEPENDENCY_FIELDS) {
			const block = json[field];
			if (typeof block !== "object" || block === null) continue;
			for (const name of Object.keys(block)) {
				const dep = byName.get(name);
				if (dep !== void 0 && dep !== id) deps.add(dep);
			}
		}
		return {
			id,
			name: typeof json["name"] === "string" ? json["name"] : id,
			private: json["private"] === true,
			deps: [...deps].sort(byCode)
		};
	}).sort((a, b) => byCode(a.id, b.id));
}
/** This function gives the id of the package of a path from the workspace root: the deepest package folder that holds it, else the root. */
function packageOf(path, ids) {
	let best = ".";
	for (const id of ids) if (id !== "." && path.startsWith(`${id}/`) && id.length > best.length) best = id;
	return best;
}
/**
* This function gives the changed packages and each package that depends on one of them. For a dependent, `via` is the
* first changed package, in the order of the code units, that it depends on.
*/
function affectedPackages(changed, packages) {
	const nodes = new Map(packages.map((pkg) => [pkg.id, {
		id: pkg.id,
		dependencies: [...pkg.deps]
	}]));
	const via = new Map(changed.map((id) => [id, "changed"]));
	for (const id of [...changed].sort(byCode)) for (const dependent of getDescendants(nodes, id)) if (!via.has(dependent)) via.set(dependent, id);
	return [...via].map(([id, from]) => ({
		id,
		via: from
	})).sort((a, b) => byCode(a.id, b.id));
}
/** This function gives the selection of a change. It is a pure function: `selectFromGit` reads git and gives it the data. */
function select(input) {
	const { base, head, files, packages } = input;
	const root = input.root.replace(/\/+$/, "");
	const prefix = root === "" ? "" : `${root}/`;
	const global = (input.global ?? GLOBAL_FILES).map((rule) => ({
		...rule,
		re: globToRegExp$1(rule.glob)
	}));
	const repositoryGlobal = (input.repositoryGlobal ?? REPOSITORY_GLOBAL_FILES).map((rule) => ({
		...rule,
		re: globToRegExp$1(rule.glob)
	}));
	const ids = packages.map((pkg) => pkg.id);
	const placed = [];
	const globals = [];
	const unplaced = [];
	for (const file of files) {
		const repositoryRule = repositoryGlobal.find((rule) => rule.re.test(file.path));
		if (repositoryRule !== void 0) {
			globals.push({
				path: file.path,
				reason: repositoryRule.reason
			});
			placed.push({
				...file,
				package: null
			});
			continue;
		}
		if (!file.path.startsWith(prefix)) {
			unplaced.push({
				path: file.path,
				reason: `the file is outside the workspace root ${root}`
			});
			placed.push({
				...file,
				package: null
			});
			continue;
		}
		const local = file.path.slice(prefix.length);
		const rule = global.find((item) => item.re.test(local));
		if (rule !== void 0) globals.push({
			path: file.path,
			reason: rule.reason
		});
		else if (local.endsWith("/package.json") && (file.status === "A" || file.status === "D")) globals.push({
			path: file.path,
			reason: file.status === "A" ? "a package comes into the workspace" : "a package goes out of the workspace"
		});
		placed.push({
			...file,
			package: packageOf(local, ids)
		});
	}
	const everything = globals.length > 0 || unplaced.length > 0;
	const changed = [...new Set(placed.flatMap((file) => file.package === null ? [] : [file.package]))].sort(byCode);
	const affected = everything ? packages.map((pkg) => ({
		id: pkg.id,
		via: "everything"
	})) : affectedPackages(changed, packages);
	const affectedIds = new Set(affected.map((pkg) => pkg.id));
	const published = new Set(packages.filter((pkg) => !pkg.private).map((pkg) => pkg.id));
	const jobs = (input.jobs ?? SHARED_JOBS).map((job) => {
		const reads = (id) => job.packages === "all" || job.packages === "published" && published.has(id);
		const choice = {
			workflow: job.workflow,
			job: job.job,
			packages: ids.filter((id) => reads(id) && affectedIds.has(id))
		};
		if (globals.length > 0) return {
			...choice,
			run: true,
			because: {
				kind: "global",
				files: globals.map((item) => item.path)
			}
		};
		if (unplaced.length > 0) return {
			...choice,
			run: true,
			because: {
				kind: "unplaced",
				files: unplaced.map((item) => item.path)
			}
		};
		if (choice.packages.length > 0) return {
			...choice,
			run: true,
			because: {
				kind: "packages",
				packages: choice.packages
			}
		};
		const patterns = job.paths.map((glob) => globToRegExp$1(glob));
		const hits = files.filter((file) => patterns.some((re) => re.test(file.path))).map((file) => file.path);
		if (hits.length > 0) return {
			...choice,
			run: true,
			because: {
				kind: "paths",
				files: hits
			}
		};
		return {
			...choice,
			run: false,
			because: { kind: "none" }
		};
	});
	return {
		format: SELECTION_FORMAT,
		base,
		head,
		everything,
		global: globals,
		unplaced,
		files: placed,
		packages: {
			all: ids,
			changed,
			affected
		},
		jobs
	};
}
const code = (text) => `\`${text}\``;
/** This function gives the lines of the summary of a selection, in Markdown. */
function selectionSummary(record) {
	const lines = ["### Selection (shadow mode: each job still runs)", ""];
	if ("noRead" in record) return [...lines, `No read: ${record.noRead}`];
	const files = `${String(record.files.length)} changed ${record.files.length === 1 ? "file" : "files"}`;
	if (record.global.length > 0) lines.push(`${files}. A global file selects everything: ${record.global.map((item) => `${code(item.path)} (${item.reason})`).join(", ")}.`);
	else if (record.unplaced.length > 0) lines.push(`${files}. A file that the selector cannot place selects everything: ${record.unplaced.map((item) => `${code(item.path)} (${item.reason})`).join(", ")}.`);
	else {
		const list = record.packages.affected.map((pkg) => `${code(pkg.id)}${pkg.via === "changed" ? "" : ` (by ${code(pkg.via)})`}`).join(", ");
		lines.push(`${files}. The change affects ${String(record.packages.affected.length)} of ${String(record.packages.all.length)} packages: ${list || "none"}.`);
	}
	lines.push("", "| Job | Choice | Cause |", "| --- | --- | --- |");
	for (const job of record.jobs) {
		const cause = job.because;
		const text = cause.kind === "global" ? "a global file" : cause.kind === "unplaced" ? "a file that it cannot place" : cause.kind === "packages" ? `the packages ${cause.packages.map(code).join(", ")}` : cause.kind === "paths" ? `the files ${cause.files.map(code).join(", ")}` : "no file that the job reads";
		lines.push(`| ${job.job} | ${job.run ? "runs" : "skips"} | ${text} |`);
	}
	if (record.tests !== void 0) lines.push("", ...testSummary(record.tests));
	return lines;
}
/** The git command in a folder, as text. */
const git = (cwd, ...args) => execFileSync("git", args, {
	cwd,
	encoding: "utf8",
	maxBuffer: 268435456,
	stdio: [
		"ignore",
		"pipe",
		"pipe"
	]
});
/** This function gives the text of each path at a commit, with one git process. A path that the commit does not have is not in the map. */
function readAt(cwd, commit, paths) {
	const texts = /* @__PURE__ */ new Map();
	if (paths.length === 0) return texts;
	const input = paths.map((path) => `${commit}:${path}\n`).join("");
	const data = execFileSync("git", ["cat-file", "--batch"], {
		cwd,
		input,
		maxBuffer: 268435456
	});
	const shown = parseCatFileBatch(data, paths.length);
	paths.forEach((path, index) => {
		const text = shown[index];
		if (text !== void 0) texts.set(path, text);
	});
	return texts;
}
/** This function gives the selection of a change from git. It throws when git cannot read the change. */
function selectFromGit(input) {
	const { cwd } = input;
	const commit = (spec) => git(cwd, "rev-parse", "--verify", "--quiet", `${spec}^{commit}`).trim();
	const base = commit(input.base === "" ? "HEAD^1" : input.base);
	const head = commit(input.head !== "" ? input.head : input.base === "" ? "HEAD^2" : "HEAD");
	const trimmed = input.root.replace(/^(\.\/)+/, "").replace(/\/+$/, "");
	const root = trimmed === "." ? "" : trimmed;
	const prefix = root === "" ? "" : `${root}/`;
	const diff = git(cwd, "diff", "--name-status", "--no-renames", "-z", `${base}...${head}`).split("\0").filter((part) => part !== "");
	const files = [];
	for (let index = 0; index + 1 < diff.length; index += 2) files.push({
		status: (diff[index] ?? "").charAt(0),
		path: diff[index + 1] ?? ""
	});
	const tree = git(cwd, "ls-tree", "-r", "-z", "--name-only", "--full-tree", head, "--", root === "" ? "." : root).split("\0").filter((path) => path !== "");
	const manifests = tree.filter((path) => path.startsWith(prefix) && (path === `${prefix}package.json` || path.endsWith("/package.json")));
	const texts = readAt(cwd, head, [`${prefix}pnpm-workspace.yaml`, ...manifests]);
	const local = /* @__PURE__ */ new Map();
	for (const path of manifests) {
		const text = texts.get(path);
		if (text !== void 0) local.set(path.slice(prefix.length), text);
	}
	const extra = (input.global ?? []).map((glob) => ({
		glob,
		reason: "a global file of the input global"
	}));
	const packages = readWorkspace(texts.get(`${prefix}pnpm-workspace.yaml`), local);
	const selection = select({
		base,
		head,
		files,
		root,
		packages,
		global: [...GLOBAL_FILES, ...extra]
	});
	if (input.tests === void 0) return selection;
	return {
		...selection,
		tests: testsAt(cwd, head, tree, prefix, selection, packages, input.tests)
	};
}
/**
* This function gives the test choice of a selection. A selection of everything selects each test, and it reads only the text
* of the test files, for the scan gates. Else the function reads the text of each file of the tree that is not inert, with
* one git process, and gives them to `selectTests`.
*/
function testsAt(cwd, head, tree, prefix, selection, packages, rules) {
	const paths = tree.filter((path) => path.startsWith(prefix)).map((path) => path.slice(prefix.length));
	const isTest = globTest(rules.tests);
	const testFiles = paths.filter(isTest);
	const isInert = globTest(rules.inert);
	const textsOf = (list) => {
		const texts = /* @__PURE__ */ new Map();
		for (const [path, text] of readAt(cwd, head, list.filter((path) => !isInert(path)).map((path) => prefix + path))) if (!text.includes("\0")) texts.set(path.slice(prefix.length), text);
		return texts;
	};
	const changes = selection.files.filter((file) => file.path.startsWith(prefix)).map((file) => ({
		path: file.path.slice(prefix.length),
		status: file.status
	}));
	const all = (because) => {
		const scans = scanPicks(changes.map((change) => change.path), textsOf(testFiles), isTest);
		return {
			everything: true,
			because,
			count: testFiles.length,
			selected: [],
			scans
		};
	};
	if (selection.global.length > 0) return all({
		kind: "global",
		files: selection.global.map((item) => item.path)
	});
	if (selection.everything) return all({
		kind: "unplaced",
		files: selection.unplaced.map((item) => item.path)
	});
	const folders = packages.map((pkg) => ({
		folder: pkg.id === "." ? "" : pkg.id,
		name: pkg.name
	}));
	return selectTests({
		changes,
		paths,
		texts: textsOf(paths),
		packages: folders,
		rules
	});
}
/** This function gives the lines of a text input: one value on each line, with no empty line and no `#` comment. */
function linesOf(text) {
	return (text ?? "").split(/\r?\n/).map((line) => line.trim()).filter((line) => line !== "" && !line.startsWith("#"));
}
/**
* This function is the entry of the action `select`. It reads its input from the environment, and writes the record and
* the summary. It gives the exit code 0, also when it cannot read the change.
*/
function runSelect(env, cwd, now) {
	let result;
	try {
		const global = linesOf(env["GLOBAL"]);
		const tests = linesOf(env["TESTS"]);
		const rules = tests.length === 0 ? void 0 : {
			tests,
			inert: linesOf(env["INERT"]),
			global,
			routes: linesOf(env["ROUTES"])
		};
		result = selectFromGit({
			cwd,
			base: env["BASE_SHA"] ?? "",
			head: env["HEAD_SHA"] ?? "",
			root: env["ROOT"] ?? "",
			global,
			...rules === void 0 ? {} : { tests: rules }
		});
	} catch (error) {
		const message = error instanceof Error ? error.message : String(error);
		result = {
			format: SELECTION_FORMAT,
			noRead: message.split("\n")[0] ?? message
		};
	}
	const lines = selectionSummary(result);
	const record = {
		...result,
		ref: env["SELECTOR_REF"] ?? "",
		durationMs: Math.round(now())
	};
	const out = env["OUT"] ?? "";
	if (out !== "") {
		mkdirSync(dirname(out), { recursive: true });
		writeFileSync(out, `${JSON.stringify(record, null, 2)}\n`);
	}
	const cut = env["CUT_OUT"] ?? "";
	if (cut !== "" && !("noRead" in result) && result.tests !== void 0 && !result.tests.everything) {
		mkdirSync(dirname(cut), { recursive: true });
		writeFileSync(cut, result.tests.selected.map((test) => `${test.path}\n`).join(""));
	}
	process.stdout.write(`${lines.join("\n")}\n`);
	const summary = env["GITHUB_STEP_SUMMARY"] ?? "";
	if (summary !== "") appendFileSync(summary, `${lines.join("\n")}\n`);
	return 0;
}

/**
* The entry of the bundle of the action `select` (`tsdown.actions.config.ts`). It runs the selector on the git checkout of
* the current folder.
*/
process.exitCode = runSelect(process.env, process.cwd(), () => performance.now());

export {  };