import ts from 'typescript';
import { behaviorKind, type Program, type Instruction, type Value, type Values } from './document';

// Supply only the game declarations. Never resolve a file, a package, a lib or a reference from the user's machine.
const declarations = `
interface Object {} interface Function {} interface CallableFunction {} interface NewableFunction {}
interface IArguments {} interface Array<T> {} interface String {} interface Number {} interface Boolean {} interface RegExp {}
declare class Error { constructor(message:string); }
interface Game {
  readonly seesPlayer:boolean; readonly standing:boolean; readonly distance:number; readonly time:number; readonly dt:number; state:number;
  hasKey(name:string):boolean; lift(metres:number):void; turn(degrees:number):void; say(message:string):void;
}`;
/** Deeper than this is refused by count, not when some browser's stack ends: every machine takes the same programs. */
const NESTING = 512;
const binary = ['+', '-', '*', '/', '%', '===', '!==', '<', '>', '<=', '>=', '&&', '||'];

function plainType(n: ts.TypeNode) {
  const { parent } = n;
  if (ts.isParameter(parent)) return ts.isTypeReferenceNode(n) && !n.typeArguments && n.typeName.getText() === 'Game';
  if (ts.isFunctionDeclaration(parent)) return n.kind === ts.SyntaxKind.VoidKeyword;
  return (
    ts.isVariableDeclaration(parent) &&
    [ts.SyntaxKind.NumberKeyword, ts.SyntaxKind.StringKeyword, ts.SyntaxKind.BooleanKeyword].includes(n.kind)
  );
}

/** Strict TypeScript, then lower only a finite set of syntax nodes to instructions. No JS emission. */
export function compile(source: string): Program {
  try {
    return lower(source);
  } catch (e) {
    // The parser itself recurses. It keeps nothing between two runs, so nothing is left half done.
    if (e instanceof RangeError) throw Error('Line 1 · Nested too deeply. Use fewer brackets.');
    throw e;
  }
}
function lower(source: string): Program {
  behaviorKind.check({ format: 'fresnel-behavior-v1', source });
  if (source.split(/\r\n|[\n\r\u2028\u2029]/).length > 500) throw Error('Line 501 · Use up to 500 lines.');
  const file = ts.createSourceFile('behavior.ts', source, ts.ScriptTarget.ES2022, true);
  const lib = ts.createSourceFile('game.d.ts', declarations, ts.ScriptTarget.ES2022);
  const line = (n: ts.Node) => file.getLineAndCharacterOfPosition(n.getStart(file)).line + 1;
  const fail = (node: ts.Node, why: string): never => {
    throw Error('Line ' + line(node) + ' · ' + why);
  };
  const options: ts.CompilerOptions = {
    strict: true,
    noLib: true,
    noResolve: true,
    noEmit: true,
    types: [],
    target: ts.ScriptTarget.ES2022,
  };
  const host: ts.CompilerHost = {
    getSourceFile: (n) => (n === file.fileName ? file : n === lib.fileName ? lib : undefined),
    getDefaultLibFileName: () => '',
    writeFile() {},
    getCurrentDirectory: () => '',
    getDirectories: () => [],
    fileExists: (n) => n === file.fileName || n === lib.fileName,
    readFile: () => undefined,
    getCanonicalFileName: (n) => n,
    useCaseSensitiveFileNames: () => true,
    getNewLine: () => '\n',
  };
  const checker = ts.createProgram([lib.fileName, file.fileName], options, host);
  function report(ds: readonly ts.Diagnostic[]) {
    const d = ds[0];
    if (d)
      throw Error(
        'Line ' +
          (file.getLineAndCharacterOfPosition(d.start ?? 0).line + 1) +
          ' · ' +
          ts.flattenDiagnosticMessageText(d.messageText, ' '),
      );
  }
  report(checker.getSyntacticDiagnostics(file));
  if (/@ts-(ignore|nocheck|expect-error)/i.test(source)) throw Error('Line 1 · Type checking must stay on.');
  // The checker works types out before it reports them, and a short type can take it for ever. Nothing written with
  // types reaches it but the few plain names this language has. A list of its own, since the tree can be very deep.
  const rest: ts.Node[] = [file];
  for (let n = rest.pop(); n; n = rest.pop()) {
    if (ts.isDecorator(n) || ts.isTypeParameterDeclaration(n) || (ts.isTypeNode(n) && !plainType(n)))
      fail(n, 'Leave types out here. Only game: Game, update(): void and number, string or boolean locals have one.');
    ts.forEachChild(n, (child) => void rest.push(child));
  }
  const [vars, fn, extra] = file.statements;
  if (extra) return fail(extra, 'Only fields and update belong at the top level.');
  const decl = vars && ts.isVariableStatement(vars) ? vars.declarationList : undefined;
  const first = decl?.declarations[0];
  if (
    !decl ||
    !(decl.flags & ts.NodeFlags.Const) ||
    decl.declarations.length !== 1 ||
    first?.name.getText() !== 'fields' ||
    !first.initializer ||
    !ts.isObjectLiteralExpression(first.initializer) ||
    first.type
  )
    return fail(vars ?? file, 'Start with export const fields = { ... }.');
  if (
    !fn ||
    !ts.isFunctionDeclaration(fn) ||
    fn.name?.text !== 'update' ||
    !fn.body ||
    fn.parameters.length !== 1 ||
    fn.parameters[0].name.getText() !== 'game' ||
    fn.parameters[0].type?.getText() !== 'Game' ||
    fn.parameters[0].initializer ||
    fn.parameters[0].questionToken ||
    fn.parameters[0].dotDotDotToken ||
    fn.typeParameters ||
    fn.asteriskToken ||
    fn.modifiers?.some((m) => m.kind !== ts.SyntaxKind.ExportKeyword) ||
    (fn.type && fn.type.kind !== ts.SyntaxKind.VoidKeyword)
  )
    return fail(fn ?? vars, 'Write export function update(game: Game): void { ... }.');
  const defaults: Values = {},
    code: Instruction[] = [];
  const literal = (n: ts.Expression): Value => {
    if (ts.isStringLiteral(n) && n.text.length <= 160) return n.text;
    if (ts.isNumericLiteral(n) && Number.isFinite(+n.text)) return +n.text;
    if (
      ts.isPrefixUnaryExpression(n) &&
      n.operator === ts.SyntaxKind.MinusToken &&
      ts.isNumericLiteral(n.operand) &&
      Number.isFinite(+n.operand.text)
    )
      return -Number(n.operand.text);
    if (n.kind === ts.SyntaxKind.TrueKeyword || n.kind === ts.SyntaxKind.FalseKeyword)
      return n.kind === ts.SyntaxKind.TrueKeyword;
    return fail(n, 'Use a finite number, switch or short string.');
  };
  for (const p of first.initializer.properties) {
    if (
      !ts.isPropertyAssignment(p) ||
      !ts.isIdentifier(p.name) ||
      !/^[a-zA-Z]\w{0,39}$/.test(p.name.text) ||
      p.name.text in defaults
    )
      return fail(p, 'Use a unique field name starting with a letter.');
    defaults[p.name.text] = literal(p.initializer);
    if (Object.keys(defaults).length > 32) return fail(p, 'Use up to 32 fields.');
  }
  const push = (node: ts.Node, op: string, arg?: Value) => {
    const inst: Instruction = { line: line(node), op, ...(arg !== undefined && { arg }) };
    code.push(inst);
    if (code.length > 1024) fail(node, 'Split this behavior into smaller steps.');
    return inst;
  };
  const locals = new Set<string>();
  let depth = 0;
  const nested = (node: ts.Node, visit: () => void) => {
    if (++depth > NESTING) fail(node, 'Nested too deeply. Use fewer brackets.');
    visit();
    depth--;
  };
  const expression = (e: ts.Expression) => nested(e, () => value(e));
  const value = (e: ts.Expression): void => {
    if (ts.isParenthesizedExpression(e)) return expression(e.expression);
    if (ts.isPropertyAccessExpression(e)) {
      const owner = e.expression.getText(),
        k = e.name.text;
      if (owner === 'fields' && Object.hasOwn(defaults, k)) {
        push(e, 'field', k);
        return;
      }
      if (owner === 'game' && ['time', 'dt', 'distance', 'state', 'standing', 'seesPlayer'].includes(k)) {
        push(e, k);
        return;
      }
      return fail(e, 'Use a field or a supported game value.');
    }
    if (ts.isIdentifier(e) && locals.has(e.text)) {
      push(e, 'read', e.text);
      return;
    }
    if (
      ts.isPrefixUnaryExpression(e) &&
      (e.operator === ts.SyntaxKind.ExclamationToken || e.operator === ts.SyntaxKind.MinusToken)
    ) {
      expression(e.operand);
      push(e, e.operator === ts.SyntaxKind.ExclamationToken ? 'not' : 'neg');
      return;
    }
    if (ts.isBinaryExpression(e) && binary.includes(e.operatorToken.getText())) {
      const op = e.operatorToken.getText();
      expression(e.left);
      const branch = op === '&&' || op === '||' ? push(e, op) : undefined;
      expression(e.right);
      if (branch) branch.arg = code.length;
      else push(e, op);
      return;
    }
    if (ts.isCallExpression(e) && !e.questionDotToken && e.expression.getText() === 'game.hasKey' && e.arguments.length === 1) {
      expression(e.arguments[0]);
      push(e, 'hasKey');
      return;
    }
    const v = literal(e);
    push(e, 'value', v);
    return;
  };
  const statement = (s: ts.Statement) => nested(s, () => step(s));
  function step(s: ts.Statement): void {
    if (ts.isBlock(s)) {
      for (const child of s.statements) statement(child);
      return;
    }
    if (ts.isIfStatement(s) || ts.isWhileStatement(s)) {
      const start = code.length;
      expression(s.expression);
      const no = push(s, 'unless');
      if (ts.isWhileStatement(s)) {
        statement(s.statement);
        push(s, 'goto', start);
        no.arg = code.length;
        return;
      }
      statement(s.thenStatement);
      const skip = s.elseStatement ? push(s, 'goto') : undefined;
      no.arg = code.length;
      if (skip && s.elseStatement) {
        statement(s.elseStatement);
        skip.arg = code.length;
      }
      return;
    }
    if (ts.isReturnStatement(s) && !s.expression) {
      push(s, 'stop');
      return;
    }
    if (ts.isThrowStatement(s)) {
      const e = s.expression;
      const msg =
        ts.isNewExpression(e) && e.expression.getText() === 'Error' && e.arguments?.length === 1
          ? e.arguments[0]
          : e;
      expression(msg);
      push(s, 'throw');
      return;
    }
    if (ts.isVariableStatement(s) && s.declarationList.declarations.length === 1) {
      const d = s.declarationList.declarations[0],
        key = d.name.getText();
      if (
        !ts.isIdentifier(d.name) ||
        !d.initializer ||
        locals.has(key) ||
        ['game', 'fields'].includes(key) ||
        (d.type && !['number', 'string', 'boolean'].includes(d.type.getText()))
      )
        return fail(d, 'Use a distinct local with a starting value.');
      expression(d.initializer);
      locals.add(key);
      push(s, 'write', key);
      return;
    }
    if (ts.isExpressionStatement(s)) {
      const e = s.expression;
      if (
        ts.isCallExpression(e) &&
        !e.questionDotToken &&
        ['game.lift', 'game.turn', 'game.say'].includes(e.expression.getText()) &&
        e.arguments.length === 1
      ) {
        expression(e.arguments[0]);
        push(e, e.expression.getText().slice(5));
        return;
      }
      if (ts.isBinaryExpression(e) && e.operatorToken.kind === ts.SyntaxKind.EqualsToken) {
        const key = e.left.getText();
        if (key === 'game.state' || locals.has(key)) {
          expression(e.right);
          push(e, 'write', key);
          return;
        }
      }
    }
    return fail(s, 'Use if, while, a local variable, game methods, return or throw.');
  }
  statement(fn.body);
  report(checker.getSemanticDiagnostics(file));
  return { defaults, code };
}
