// Used by CI: opens and compiles two ports through the local port, with a personal link read from the file.
import * as http from 'node:http'; import * as fs from 'node:fs';
const [, , porta, host, dados] = process.argv, c = /\/([0-9a-f]{32})\/mcp/.exec(fs.readFileSync(`${dados}/convites.txt`, 'utf8'))[1];
const pede = (name, args) => new Promise((ok, no) => { const q = http.request({ host: '127.0.0.1', port: porta, path: `/${c}/mcp`, method: 'POST', headers: { host, 'content-type': 'application/json', accept: 'application/json, text/event-stream' } }, (r) => { let s = ''; r.on('data', (d) => { s += d; }); r.on('end', () => { try { ok(JSON.parse(s).result.content[0].text); } catch { no(new Error(`${r.statusCode} ${s.slice(0, 200)}`)); } }); }); q.on('error', no); q.end(JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: args } })); });
let falhou = false;
const abre = async (mod) => { let t; for (let i = 0; i < 4; i++) { t = await pede('open_project', { mod, anyway: true }); if (!/STILL/.test(t)) break; } return t; };
for (const mod of ['better-climbing', 'https://modrinth.com/mod/nowheel']) {
  const a = Date.now(), t = await abre(mod), code = /Code: ([\w-]+)/.exec(t)?.[1]; console.log(mod, '|', t.split('\n')[0].slice(0, 120), `${(Date.now() - a) / 1000} s`);
  if (!code) { falhou = true; continue; }
  let r; for (let i = 0; i < 6; i++) { r = await pede('compile', { code }); if (!/STILL/.test(r)) break; } console.log('  compila:', r.split('\n')[0].slice(0, 160), `${(Date.now() - a) / 1000} s`, 'link:', /Test file: https/.test(r)); falhou ||= !/^COMPILED/.test(r);
}
if (falhou) { console.log('FAILED'); process.exit(1); }
