// Roda um teste em WebAssembly sem pasta, rede nem variavel de ambiente.
import { readFileSync } from 'node:fs';
import { WASI } from 'node:wasi';
const [arquivo, ...args] = process.argv.slice(2);
const wasi = new WASI({ version: 'preview1', args: ['teste', ...args], env: {}, preopens: {}, returnOnExit: true });
const { instance } = await WebAssembly.instantiate(readFileSync(arquivo), wasi.getImportObject());
process.exitCode = wasi.start(instance);
