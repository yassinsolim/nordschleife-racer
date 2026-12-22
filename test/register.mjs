// Lets `node --test` import the engine's TypeScript directly. The host-site
// modules the engine plugs into are not part of this repo, so missing imports
// fall back to the small runtime stubs in test/host.
import { existsSync, readFileSync } from 'node:fs';
import { registerHooks } from 'node:module';
import { basename } from 'node:path';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';

registerHooks({
    resolve(specifier, context, nextResolve) {
        const isSourceImport =
            specifier.startsWith('.') && context.parentURL?.endsWith('.ts');
        if (isSourceImport) {
            const source = new URL(`${specifier}.ts`, context.parentURL);
            if (existsSync(source)) {
                return nextResolve(source.href, context);
            }
            const stub = new URL(
                `./host/${basename(specifier)}.mjs`,
                import.meta.url
            );
            return nextResolve(stub.href, context);
        }
        if (/^three\/examples\/.*(?<!\.js)$/.test(specifier)) {
            return nextResolve(`${specifier}.js`, context);
        }
        return nextResolve(specifier, context);
    },
    load(url, context, nextLoad) {
        if (!url.endsWith('.ts')) return nextLoad(url, context);
        const fileName = fileURLToPath(url);
        const { outputText } = ts.transpileModule(
            readFileSync(fileName, 'utf8'),
            {
                fileName,
                compilerOptions: {
                    module: ts.ModuleKind.ESNext,
                    target: ts.ScriptTarget.ES2020,
                    inlineSourceMap: true,
                },
            }
        );
        return { format: 'module', source: outputText, shortCircuit: true };
    },
});
