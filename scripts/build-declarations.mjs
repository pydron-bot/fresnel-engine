// Emit declarations with the same explicit relative ESM specifiers as Vite.
// Rewriting at emit time also keeps declaration map columns in sync.
import { dirname, relative, sep } from 'node:path';
import ts from 'typescript';

const format = (diagnostics) =>
  ts.formatDiagnosticsWithColorAndContext(diagnostics, {
    getCanonicalFileName: (name) => name,
    getCurrentDirectory: ts.sys.getCurrentDirectory,
    getNewLine: () => ts.sys.newLine,
  });
const config = ts.getParsedCommandLineOfConfigFile(
  'tsconfig.build.json',
  {},
  {
    ...ts.sys,
    onUnRecoverableConfigFileDiagnostic(diagnostic) {
      throw new Error(format([diagnostic]));
    },
  },
);
if (config.errors.length) throw new Error(format(config.errors));
const options = config.options;
const host = ts.createCompilerHost(options);
const program = ts.createProgram(config.fileNames, options, host);
const cache = ts.createModuleResolutionCache(host.getCurrentDirectory(), host.getCanonicalFileName, options);

function esmDeclarations(context) {
  return (file) => {
    // Resolve against the source tree. A bare './foo' may refer to either
    // foo.ts or foo/index.ts. Declarations preserve that source layout.
    function specifier(node) {
      if (!ts.isStringLiteral(node) || !/^\.{1,2}(?:\/|$)/.test(node.text)) return node;
      const target = ts.resolveModuleName(node.text, file.fileName, options, host, cache).resolvedModule;
      if (!target || !target.resolvedFileName.endsWith('.ts'))
        throw new Error(`Cannot resolve declaration import ${node.text} in ${file.fileName}`);
      const path = relative(dirname(file.fileName), target.resolvedFileName)
        .split(sep)
        .join('/')
        .replace(/(?:\.d)?\.ts$/, '.js');
      const literal = context.factory.createStringLiteral(path.startsWith('../') ? path : './' + path);
      return ts.setTextRange(literal, node);
    }
    function visit(node) {
      return ts.visitEachChild(
        node,
        (child) => {
          if ((ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) && child === node.moduleSpecifier)
            return specifier(child);
          // TypeScript can synthesize import("./foo").Type for inferred signatures.
          if (ts.isImportTypeNode(node) && child === node.argument && ts.isLiteralTypeNode(child))
            return context.factory.updateLiteralTypeNode(child, specifier(child.literal));
          return visit(child);
        },
        context,
      );
    }
    return visit(file);
  };
}

const errors = ts.getPreEmitDiagnostics(program);
if (errors.length) throw new Error(format(errors));
const emit = program.emit(undefined, undefined, undefined, true, { afterDeclarations: [esmDeclarations] });
if (emit.emitSkipped || emit.diagnostics.length)
  throw new Error(format(emit.diagnostics) || 'Declaration emit skipped');
