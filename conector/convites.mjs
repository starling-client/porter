// Convites da versao interna: um endereco pessoal para cada pessoa.
//   node convites.mjs cria 15 https://endereco     escreve <dados>/convites.txt (segredo: um por pessoa)
//   node convites.mjs endereco https://outro        troca o comeco dos links, mantendo as chaves
//   node convites.mjs lista | revoga <numero>
import * as fs from 'node:fs';
import * as path from 'node:path';
import { criarPessoa, apagaPessoa, achaPessoa, username } from './pessoas.mjs';
import { DADOS } from './projeto.mjs';

const ARQUIVO = path.join(DADOS, 'convites.txt');
const [acao, a, b] = process.argv.slice(2);
const le = () => (fs.existsSync(ARQUIVO) ? fs.readFileSync(ARQUIVO, 'utf8').split('\n').filter(Boolean).map((l) => { const [n, link] = l.split('\t'); return { n: Number(n), chave: link.split('/').at(-2), base: link.split('/').slice(0, -2).join('/') }; }) : []);
const grava = (l) => fs.writeFileSync(ARQUIVO, l.map((c) => `${String(c.n).padStart(2, '0')}\t${c.base}/${c.chave}/mcp\n`).join(''));
const base = (u) => { const x = new URL(u); if (x.protocol !== 'https:' || x.port) throw new Error('o endereco precisa ser https na porta 443'); return x.origin; };
const l = le();
if (acao === 'cria') {
  const u = base(b), de = l.at(-1)?.n ?? 0;
  for (let i = 1; i <= Number(a); i++) l.push({ n: de + i, chave: criarPessoa(), base: u });
  grava(l); console.log(`${a} convites novos em ${ARQUIVO}`);
} else if (acao === 'endereco') { const u = base(a); grava(l.map((c) => ({ ...c, base: u }))); console.log(`${l.length} convites com o endereco novo`);
} else if (acao === 'revoga') {
  const c = l.find((x) => x.n === Number(a));
  if (!c) throw new Error('convite nao encontrado');
  apagaPessoa(c.chave); grava(l.filter((x) => x !== c)); console.log(`convite ${a} revogado`);
} else for (const c of l) console.log(String(c.n).padStart(2, '0'), username(achaPessoa(c.chave)) ?? '(sem username)');
