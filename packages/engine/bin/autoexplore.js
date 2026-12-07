#!/usr/bin/env node
// Entry point of the `autoexplore` command.
// The engine is TypeScript and runs straight from source: tsx translates it on the fly,
// so there is no build step to forget.
import { register } from 'tsx/esm/api';

register();
const { main } = await import('../src/cli/main.ts');
process.exitCode = await main(process.argv);
