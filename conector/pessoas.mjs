// Quem usa o conector. Cada pessoa tem um endereco proprio, e o endereco e a identidade dela:
// um username so, que vale para todos os ports e pode ser trocado.
import { createHash, randomBytes } from 'node:crypto';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { DADOS, Recusa } from './projeto.mjs';

const ARQUIVO = path.join(DADOS, 'people.json');
const le = () => (fs.existsSync(ARQUIVO) ? JSON.parse(fs.readFileSync(ARQUIVO, 'utf8')) : {});
const grava = (p) => { fs.mkdirSync(DADOS, { recursive: true }); fs.writeFileSync(`${ARQUIVO}.novo`, JSON.stringify(p, null, 2)); fs.renameSync(`${ARQUIVO}.novo`, ARQUIVO); };
// Guarda so o resumo da chave: quem ler o arquivo nao consegue usar o endereco de ninguem.
const resumo = (chave) => createHash('sha256').update(chave).digest('hex');

export function criarPessoa() {
  const chave = randomBytes(16).toString('hex'), p = le();
  p[resumo(chave)] = { username: null, created_at: new Date().toISOString() };
  grava(p);
  return chave;
}
/** Quem entrou com uma conta: cria na primeira vez. */
export function entraPessoa(id) { const p = le(); if (!p[id]) { p[id] = { username: null, created_at: new Date().toISOString() }; grava(p); } return id; }
export const achaPessoa = (chave) => { const id = resumo(chave); return le()[id] ? id : null; };
/** Tira o acesso. Os projetos e ports enviados continuam guardados. */
export function apagaPessoa(chave) { const p = le(); delete p[resumo(chave)]; grava(p); }
export const username = (id) => (id && le()[id]?.username) || null;

// "Zé", "ze" e "Z e" contam como o mesmo nome, para ninguem se passar por outra pessoa.
export const igual = (n) => n.normalize('NFKD').replace(/[^\p{L}\p{N}]/gu, '').toLowerCase();
export function valida(nome, id) {
  const n = nome?.trim().normalize('NFC') ?? '';
  if (!/^[\p{L}\p{N}][\p{L}\p{N} ._-]{0,30}[\p{L}\p{N}]$/u.test(n) || ['anonymous', 'anonimo', 'starling', 'starlingteam'].includes(igual(n))) throw new Recusa('Invalid username: use 2 to 32 letters, digits, spaces, dots, _ or -. Ask the user for another one.');
  if (Object.entries(le()).some(([outro, p]) => outro !== id && p.username && igual(p.username) === igual(n))) throw new Recusa(`The username "${n}" is taken. Ask the user for another one.`);
  return n;
}
export function trocaUsername(id, nome) { const p = le(); p[id].username = nome; grava(p); }

if (process.argv[1] === import.meta.filename) console.log(criarPessoa());
