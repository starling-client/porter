// Mods que so estao no CurseForge, ou que o Modrinth marca com a licenca errada: o codigo vem do repositorio do autor no
// GitHub, junto com a licenca que vale para ele. Nada do repositorio e executado.
import * as fs from 'node:fs';
import * as path from 'node:path';
import { createGunzip, inflateRawSync } from 'node:zlib';
import { Readable } from 'node:stream';
import { DADOS, MODELOS, Recusa } from './projeto.mjs';

const MAX_PACOTE = 150e6, MAX_LIDO = 60e6, AGENTE = { 'user-agent': 'starling-porter' };
const SEM_LICENCA = 'Tell the user they need the author\'s permission, or another mod.';
export const LINK = /^(?:https?:\/\/)?(?:www\.)?github\.com\/([\w-]+)\/([\w.-]+?)(?:\.git)?(?:[/?#].*)?$/i;
export const LINK_CF = /^(?:https?:\/\/)?(?:www\.)?curseforge\.com\/minecraft\/mc-mods\/([\w-]+)(?:[/?#].*)?$/i;
export const repoDe = (url) => { const m = String(url ?? '').trim().match(LINK); return m ? `${m[1]}/${m[2]}` : null; };

async function pega(url, o = {}) {
  const r = await fetch(url, { headers: { ...AGENTE, ...o.headers }, signal: AbortSignal.timeout(o.prazo ?? 15_000) }).catch(() => null);
  if (r?.status === 404) return null;
  if (!r?.ok) throw new Recusa(`${o.quem ?? 'GitHub'} did not answer. Try again in a few minutes.`);
  return r;
}

/** Dados do repositorio. Um fork pode trazer uma licenca que o autor nunca deu: so vale quando a pagina do mod aponta para ele. */
export async function repositorio(repo) {
  const r = await pega(`https://api.github.com/repos/${repo}`);
  if (!r) throw new Recusa('This GitHub repository does not exist or is private.');
  const j = await r.json();
  if (j.fork) throw new Recusa(`This repository is a copy (a fork) of ${j.parent?.full_name ?? 'another one'}. Pass the link of the original, or the Modrinth or CurseForge page of the mod.`);
  return { repo: j.full_name, ramo: j.default_branch, titulo: j.name, descricao: String(j.description ?? '').slice(0, 300), autor: j.owner?.login ?? '' };
}

function chave() {
  // A que um revisor colou na pagina vale mais que a do ambiente.
  try { return fs.readFileSync(path.join(DADOS, 'curseforge.txt'), 'utf8').trim(); } catch { return (process.env.CURSEFORGE_API_KEY ?? '').trim(); }
}
export const temChave = () => !!chave();
/** Guarda a chave so depois de o proprio CurseForge aceitar. 'guardada', 'recusada' ou 'fora' (o site nao respondeu). */
export async function guardaChave(k) {
  if (!/^[\x21-\x7e]{20,200}$/.test(k)) return 'recusada';
  const r = await fetch('https://api.curseforge.com/v1/games/432', { headers: { ...AGENTE, 'x-api-key': k }, signal: AbortSignal.timeout(15_000) }).catch(() => null);
  if (r?.status === 401 || r?.status === 403) return 'recusada';
  if (!r?.ok) return 'fora';
  const f = path.join(DADOS, 'curseforge.txt'), novo = `${f}.novo`;
  fs.rmSync(novo, { force: true }); fs.writeFileSync(novo, k, { mode: 0o600 }); fs.renameSync(novo, f);
  return 'guardada';
}
/** O CurseForge diz onde fica o codigo e tem o arquivo do mod, que serve quando o repositorio nao serve. */
export async function doCurseforge(slug) {
  const k = chave();
  if (!k) throw new Recusa('CurseForge links cannot be opened here yet. Open the CurseForge page of the mod, find its "Source" link, and pass that GitHub link instead.');
  const r = await pega(`https://api.curseforge.com/v1/mods/search?gameId=432&classId=6&slug=${encodeURIComponent(slug)}`, { quem: 'CurseForge', headers: { 'x-api-key': k, accept: 'application/json' } });
  const m = (await r?.json())?.data?.find((x) => x.slug === slug);
  if (!m) throw new Recusa('This mod was not found on CurseForge.');
  const repo = repoDe(m.links?.sourceUrl) ?? repoDe(m.links?.issuesUrl);
  return { repo, cf: m.id, titulo: m.name, descricao: String(m.summary ?? '').slice(0, 300), autor: (m.authors ?? []).map((a) => a.name).join(', '), pagina: `https://www.curseforge.com/minecraft/mc-mods/${slug}` };
}

/** O repositorio nao serve, mas nada nele diz que o mod e fechado: o arquivo do CurseForge ainda pode servir. */
const semServir = (t) => Object.assign(new Recusa(t), { semServir: true });
const novo = (g) => /^(?:2[6-9]|[3-9]\d)\./.test(g);
/** O arquivo do CurseForge mais perto da nossa versao, no formato que o Modrinth usa. Os mesmos que servem la servem aqui. */
export function escolheArquivo(arquivos) {
  const todas = arquivos.map((f) => ({ f, jogos: f.gameVersions.filter((g) => /^\d+\.\d+(?:\.\d+)?$/.test(g)), fabric: f.gameVersions.includes('Fabric'), neo: f.gameVersions.includes('NeoForge') }));
  const vale = (x) => (x.fabric || x.neo) && x.jogos.some(novo) || x.neo && x.jogos.some((g) => /^1\.21(\.\d+)?$/.test(g)), conta = (x) => (x.jogos.includes('26.3') ? 4 : x.jogos.some(novo) ? 2 : 0) + (x.fabric ? 1 : 0);
  const x = todas.filter(vale).sort((a, b) => conta(b) - conta(a) || b.f.fileDate.localeCompare(a.f.fileDate))[0];
  return x && { id: String(x.f.id), version_number: x.f.displayName, game_versions: x.jogos.sort((a, b) => a.localeCompare(b, 'en', { numeric: true })), files: [{ primary: true, url: x.f.downloadUrl, size: x.f.fileLength, sha1: x.f.hashes?.find((h) => h.algo === 1)?.value }], local: true };
}
// O nome que os autores escrevem, sem espacos nem pontuacao, e a licenca que ele quer dizer.
const NOMES = [[/^(?:the)?mit(?:license|licence|x11)?(?:mit)?$/, 'MIT'], [/^(?:gnu)?agpl(?:v?3|30)?(?:only|orlater|0only|0orlater)?$|^gnuafferogeneralpubliclicense.*3/, 'AGPL-3.0-only'], [/^(?:gnu)?lgplv?21|^gnulesser.*21/, 'LGPL-2.1-only'], [/^(?:gnu)?lgpl(?:v?3.*)?$|^gnulesser.*3/, 'LGPL-3.0-only'],
  [/^(?:gnu)?gplv?2|^gnugeneral.*2/, 'GPL-2.0-only'], [/^(?:gnu)?gpl(?:v?3.*)?$|^gnugeneral.*3/, 'GPL-3.0-only'], [/^mpl(?:v?20?)?$|^mozillapubliclicense/, 'MPL-2.0'], [/^apache(?:license)?(?:version|v)?(?:20?)?$/, 'Apache-2.0'], [/^cc0|^creativecommonszero|^creativecommonscc0/, 'CC0-1.0'], [/^(?:the)?unlicense$/, 'Unlicense'], [/^isc(?:license)?$/, 'ISC'], [/^bsd3/, 'BSD-3-Clause'], [/^bsd2/, 'BSD-2-Clause']];
/** { spdx } pelo que o autor escreveu, ou { motivo }. */
export function licencaEscrita(t) {
  const s = String(t ?? '').trim(), limpo = s.toLowerCase().replace(/[^a-z0-9]/g, '');
  if (!limpo) return { motivo: `The mod's file does not say its license. ${SEM_LICENCA}` };
  // "MIT, assets ARR" e parecidos: duas regras num campo so.
  const spdx = FECHADO.test(s) ? null : NOMES.find(([r]) => r.test(limpo))?.[1];
  return spdx && !PARTE.test(s) ? { spdx } : { motivo: `The author's own file on CurseForge says the license is "${s.replace(/[^\x20-\x7e]/g, '').slice(0, 80)}", so a port cannot be shared. ${SEM_LICENCA}` };
}
/** { id, nome, descricao, licenca } pelo que o autor escreveu dentro do .jar. */
export function lerJar(b) {
  const fim = b.lastIndexOf(Buffer.from('PK\x05\x06', 'latin1')), txt = {};
  if (fim >= 0) for (let p = b.readUInt32LE(fim + 16), i = b.readUInt16LE(fim + 10); i > 0; i--) {
    const nl = b.readUInt16LE(p + 28), nome = b.toString('utf8', p + 46, p + 46 + nl);
    if (/^(?:META-INF\/(?:neoforge\.)?mods\.toml|fabric\.mod\.json)$/.test(nome) || /^(?:META-INF\/)?[^/]+$/.test(nome) && ehLicenca(nome)) {
      const de = b.readUInt32LE(p + 42), ini = de + 30 + b.readUInt16LE(de + 26) + b.readUInt16LE(de + 28), cru = b.subarray(ini, ini + b.readUInt32LE(p + 20));
      txt[nome] = (b.readUInt16LE(p + 10) === 8 ? inflateRawSync(cru, { maxOutputLength: 1e6 }) : cru).toString('utf8');
    }
    p += 46 + nl + b.readUInt16LE(p + 30) + b.readUInt16LE(p + 32);
  }
  const toml = txt['META-INF/neoforge.mods.toml'] ?? txt['META-INF/mods.toml'], campo = (n) => { const m = toml?.match(new RegExp(`^\\s*${n}\\s*=\\s*(?:'{3}([\\s\\S]*?)'{3}|"{3}([\\s\\S]*?)"{3}|"([^"\\n]*)"|'([^'\\n]*)')`, 'm')); return (m?.slice(1).find((x) => x !== undefined) ?? '').trim(); };
  let j = {}; if (!toml) try { j = JSON.parse(txt['fabric.mod.json']); } catch {}
  const id = String(j.id ?? campo('modId')).toLowerCase().replace(/[^a-z0-9_]+/g, '_').replace(/^[^a-z]+/, '').slice(0, 60), dita = licencaEscrita(toml ? campo('license') : [j.license ?? ''].flat().join(', '));
  // Um arquivo de licenca dentro do .jar pode dizer mais que o campo, como imagens fechadas.
  const arquivos = Object.fromEntries(Object.entries(txt).filter(([n]) => ehLicenca(n)).map(([n, t]) => [n.split('/').at(-1), t])), l = Object.keys(arquivos).length ? licenca(arquivos) : null;
  const vale = !dita.spdx ? dita : l && !l.spdx ? { motivo: `${l.motivo} ${SEM_LICENCA}` } : { spdx: dita.spdx, textos: l?.textos ?? [['LICENSE', `License: ${dita.spdx}, as the author wrote inside the mod's file.\n`]] };
  return { id: id.length > 1 ? id : 'ported_mod', nome: String(j.name ?? campo('displayName')), descricao: String(j.description ?? campo('description')), licenca: vale };
}
export async function versaoCf(id) {
  const lista = async (loader) => (await (await pega(`https://api.curseforge.com/v1/mods/${id}/files?pageSize=50&modLoaderType=${loader}`, { quem: 'CurseForge', headers: { 'x-api-key': chave(), accept: 'application/json' } }))?.json())?.data ?? [];
  const v = escolheArquivo([...new Map((await Promise.all([lista(4), lista(6)])).flat().map((f) => [f.id, f])).values()]);
  if (!v) throw new Recusa('This mod has no Fabric file for Minecraft 26.1 or newer and no NeoForge file for 1.21 or newer, and other ones cannot be read yet.');
  if (!v.files[0].url) throw new Recusa('The author of this mod does not let other sites download it from CurseForge. If the mod has a Modrinth page, use that link.');
  return v;
}

// Cada licenca aceita, por um trecho que so ela tem, e o tamanho do texto padrao: o que passa muito disso tem regra a mais.
const TEXTOS = [
  ['AGPL-3.0-only', /GNU AFFERO GENERAL PUBLIC LICENSE\s+Version 3/i, 36_000], ['LGPL-3.0-only', /GNU LESSER GENERAL PUBLIC LICENSE\s+Version 3/i, 45_000], ['LGPL-2.1-only', /GNU LESSER GENERAL PUBLIC LICENSE\s+Version 2\.1/i, 28_000],
  ['GPL-3.0-only', /GNU GENERAL PUBLIC LICENSE\s+Version 3/i, 36_500], ['GPL-2.0-only', /GNU GENERAL PUBLIC LICENSE\s+Version 2/i, 19_000], ['MPL-2.0', /Mozilla Public License,? Version 2\.0/i, 17_500],
  ['Apache-2.0', /Apache License\s+Version 2\.0, January 2004/i, 12_500], ['CC0-1.0', /CC0 1\.0 Universal/i, 7_600], ['Unlicense', /This is free and unencumbered software released into the public domain/i, 1_500],
  ['ISC', /Permission to use, copy, modify, and(?:\/or)? distribute this software for any purpose with or without fee/i, 1_100],
  ['BSD-3-Clause', /Redistribution and use in source and binary forms[\s\S]*Neither the name/i, 1_900], ['BSD-2-Clause', /Redistribution and use in source and binary forms/i, 1_700],
  ['MIT', /Permission is hereby granted, free of charge, to any person obtaining a copy[\s\S]*without limitation the rights\s+to use, copy, modify, merge, publish, distribute, sublicense/i, 1_450],
];
const RUIM = /(?:^|\/)\.\.?(?:\/|$)|[\\\0-\x1f:*?"<>|]/;
const FECHADO = /all\s+rights?\s+(?:are\s+)?reserved|\bARR\b|non-?commercial|no-?derivatives|\bBY[- _]+N[CD]\b/i;
const PARTE = /\b(?:assets?|textures?|art(?:work)?|sounds?|music|models?|images?|logos?|resources?|branding)\b/i;
const ehLicenca = (n) => /(?:^|[^a-z])(?:licen[cs]es?|copying|unlicense)(?:[^a-z]|$)/i.test(n) && !/\.(?:java|gradle|kts|png|jpe?g|py)$/i.test(n);

/** So diz que e livre quando esta claro para o repositorio inteiro. `raiz`: arquivos da raiz; `declarada`: o que o proprio mod declara. */
export function licenca(raiz, declarada = '') {
  const arquivos = Object.entries(raiz).filter(([n]) => ehLicenca(n)), nao = (porque) => ({ motivo: porque });
  // O que o README fecha vale mesmo sem arquivo de licenca.
  for (const [n, t] of Object.entries(raiz).filter(([n]) => /^readme/i.test(n))) {
    // O endereco de um selo escreve o espaco como %20.
    if (FECHADO.test(t.replaceAll('%20', ' ').replace(/commercial or\s+non-commercial/gi, ''))) return nao(`The ${n} says that part of this mod (such as its images) is not free, so a port cannot be shared.`);
  }
  if (!arquivos.length) return { ...nao('The repository has no license file, so nobody may share changes to the mod.'), falta: true };
  const achadas = [];
  for (const [n, t] of arquivos) {
    const limpo = t.replaceAll('\r', '').replace(/[ \t]+/g, ' ').trim(), s = TEXTOS.find(([, r]) => r.test(limpo));
    if (PARTE.test(n.replaceAll('_', ' '))) return nao(`The images and sounds of this mod have a license of their own (${n}), and only a mod that is free as a whole can be ported here for now.`);
    if (!s) return nao(`The license in ${n} is not one of the open licenses we know, so a port cannot be shared.`);
    // "All rights reserved" ao lado do copyright faz parte do texto da BSD.
    const resto = limpo.replace(/copyright[^\n]*\n?[^\n]*all rights reserved\.?/i, (x) => (/^BSD/.test(s[0]) ? '' : x)).replace(/commercial or\s+non-commercial/i, '');
    // O corpo da GPL e da Apache fala de "noncommercially" e de outras licencas: nelas so o comeco e o tamanho contam.
    if (FECHADO.test(/GPL|MPL|Apache|CC0/.test(s[0]) ? resto.slice(0, 400) : resto) || limpo.length > s[2]) return nao(`The license in ${n} has extra rules or keeps part of the mod closed, so a port cannot be shared.`);
    achadas.push(s[0]);
  }
  if (FECHADO.test(declarada)) return nao('The mod\'s own files say "All Rights Reserved" while its repository has an open license. Only the author can say which one is right.');
  // A LGPL traz a GPL junto; com ela a que vale e a LGPL.
  const unicas = [...new Set(achadas)], lgpl = unicas.find((x) => x.startsWith('LGPL')), so = lgpl && unicas.every((x) => x === lgpl || x.startsWith('GPL')) ? [lgpl] : unicas;
  if (so.length > 1) return nao(`The repository has more than one license (${so.join(', ')}), and it is not clear which part each one covers.`);
  return { spdx: so[0], textos: arquivos };
}

const RAMO = /^(?:(?:mc|minecraft|neoforge|fabric|multi|multiloader|dev|main|port|release|v)[-/_.]?)*(26\.x|\d+\.\d+(?:\.\d+)?)(?:[-/_.]?(?:x|port|dev|neoforge|fabric|main|multi|multiloader))*$/i;
const doRamo = (n) => n.match(RAMO)?.[1].toLowerCase().replace('26.x', '26.1');
const partes = (v) => v.split('.').map(Number);
export function nota(v) {
  const [a, b = 0, c = 0] = partes(v ?? '0');
  if (a === 26) return b === 3 ? 1000 : b < 3 ? 900 + b * 10 + c : 800 - b;
  return a === 1 && b === 21 ? 100 + c : 0;
}
const versaoEm = (t) => t.match(/^\s*(?:mod\.)?(?:minecraft|mc|minecraft_mc|game)[_.-]?(?:version)?\s*=\s*["']?(\d+\.\d+(?:\.\d+)?)/im)?.[1];

/** Os ramos do repositorio e a qual versao do Minecraft cada um serve; fica com o mais perto da nossa. */
async function escolheRamo(repo, padrao) {
  const r = await pega(`https://github.com/${repo}.git/info/refs?service=git-upload-pack`);
  const cru = await r?.text() ?? '', refs = Object.fromEntries([...cru.matchAll(/([0-9a-f]{40}) refs\/heads\/([^\n\0]+)/g)].map((m) => [m[2], m[1]]));
  padrao ??= cru.match(/symref=HEAD:refs\/heads\/(\S+)/)?.[1];
  if (!refs[padrao]) throw semServir('The code of this repository could not be read. Try again in a few minutes.');
  const nomeados = Object.keys(refs).map((n) => [n, doRamo(n)]).filter(([, v]) => nota(v) > 0).sort((a, b) => nota(b[1]) - nota(a[1])).slice(0, 3);
  const deles = await Promise.all([[padrao], ...nomeados.filter(([n]) => n !== padrao)].map(async ([n, v]) => {
    for (const f of ['gradle.properties', 'gradle/libs.versions.toml']) {
      const t = await (await pega(`https://raw.githubusercontent.com/${repo}/${refs[n]}/${f}`).catch(() => null))?.text().catch(() => '');
      const achou = t && versaoEm(t);
      if (achou) return { ramo: n, sha: refs[n], jogo: achou };
    }
    return { ramo: n, sha: refs[n], jogo: v ?? doRamo(n) };
  }));
  const bom = deles.sort((a, b) => nota(b.jogo) - nota(a.jogo))[0];
  if (!nota(bom.jogo)) throw semServir('The GitHub code of this mod is not for Minecraft 1.21 or newer, and older code cannot be ported here yet.');
  return bom;
}

/** Le o pacote enquanto baixa e guarda so o que `quer` aceitar. Os nomes sao so texto: nada e gravado aqui. */
async function pacote(repo, sha, quer) {
  const r = await pega(`https://codeload.github.com/${repo}/tar.gz/${sha}`, { prazo: 60_000 });
  if (!r) throw new Recusa('The code of this mod could not be downloaded from GitHub.');
  const grande = () => new Recusa('The GitHub repository of this mod is too big to read here. This is our limit, the mod is fine. Suggest a smaller mod.');
  const achou = new Map(), gz = createGunzip(), fonte = Readable.fromWeb(r.body);
  let baixou = 0, lido = 0, longo = '', sobra = Buffer.alloc(0);
  fonte.on('data', (d) => { if ((baixou += d.length) > MAX_PACOTE) fonte.destroy(grande()); });
  fonte.on('error', (e) => gz.destroy(e));
  const vem = fonte.pipe(gz)[Symbol.asyncIterator]();
  const le = async (n, guarda) => {
    const p = [];
    while (n > 0) {
      if (!sobra.length) { const { value, done } = await vem.next(); if (done) return null; sobra = value; }
      const c = sobra.subarray(0, n);
      if (guarda) p.push(c);
      sobra = sobra.subarray(c.length); n -= c.length;
    }
    return Buffer.concat(p);
  };
  try {
    for (let h; (h = await le(512, true)) && h[0];) {
      const s = (a, n) => h.subarray(a, a + n).toString('utf8').replace(/\0[\s\S]*$/, ''), tam = parseInt(s(124, 12).trim(), 8) || 0, tipo = String.fromCharCode(h[156]);
      const meta = 'xL'.includes(tipo), nome = (longo || (s(345, 155) ? `${s(345, 155)}/` : '') + s(0, 100)).replace(/^[^/]*\//, '');
      if (meta && tam > 100_000) throw grande();
      const fica = !meta && (tipo === '0' || tipo === '\0') && !RUIM.test(nome) && quer(nome, tam);
      if (fica && (lido += tam) > MAX_LIDO) throw grande();
      const b = await le(tam, meta || fica);
      if (!b || !await le((512 - (tam % 512)) % 512) && tam % 512) throw new Error('cortado');
      if (tipo === 'x') longo = b.toString('utf8').match(/^\d+ path=(.*)$/m)?.[1] ?? '';
      else if (tipo === 'L') longo = b.toString('utf8').replace(/\0+$/, '');
      else if (tipo !== 'g') { longo = ''; if (fica) achou.set(nome, b); }
    }
  } catch (e) { throw e instanceof Recusa ? e : new Recusa('The code of this mod could not be downloaded from GitHub. Try again in a minute.'); }
  finally { fonte.destroy(); gz.destroy(); }
  return achou;
}

const JAVA = /^((?:[^/]+\/)*?)src\/(?:main|client)\/(?:java|kotlin)\/(.+\.(?:java|kt))$/, RECURSO = /^((?:[^/]+\/)*?)src\/(?:main|client|generated)(?:\/[\w-]+)?\/(?:resources\/)?((?:assets|data)\/.+)$/;
const MODS_TOML = /(?:^|\/)(?:META-INF\/)?(?:neoforge\.mods\.toml|mods\.toml|fabric\.mod\.json)$/;
const carregador = (m) => m.match(/(?:^|\/)[^/]*?(neoforge|forge|fabric|quilt|bukkit|spigot|paper)[^/]*\//i)?.[1].toLowerCase() ?? '';

/** Baixa, confere a licenca e separa o que interessa. Nao grava nada. */
export async function busca(p) {
  const { ramo, sha, jogo } = await escolheRamo(p.repo, p.ramo);
  const tudo = await pacote(p.repo, sha, (n, t) => (!n.includes('/') && t < 200_000 && (ehLicenca(n) || /^readme/i.test(n) || /^(?:gradle\.properties|build\.gradle(?:\.kts)?)$/.test(n)))
    || (t < 2e6 && JAVA.test(n)) || (t < 8e6 && RECURSO.test(n) && !/\/\.cache\//.test(n)) || (t < 200_000 && ehLicenca(n.split('/').at(-1)) && (/^[^/]+(?:\/[^/]+)?\/[^/]+$/.test(n) || /src\/main\/.*\/assets\//.test(n))) || (t < 50_000 && /^[^/]+(?:\/[^/]+)?\/gradle\.properties$/.test(n)) || (t < 100_000 && MODS_TOML.test(n) && /(?:^|\/)src\//.test(n)));
  const txt = (n) => tudo.get(n)?.toString('utf8') ?? '';
  // Alguns autores guardam todos os mods num repositorio so (os do YUNG): fica a pasta com o nome do pedido.
  const grupo = (m) => m.replace(/(?:^|(?<=\/))[\w-]*(?:neoforge|forge|fabric|quilt|common|xplat)[\w-]*\/$/i, ''), nomeDe = (t) => t.toLowerCase().replace(/\([^)]*\)|\[[^\]]*\]/g, '').replace(/[^a-z0-9]/g, '');
  const casas = [...new Set([...tudo.keys()].filter((n) => MODS_TOML.test(n)).map((n) => grupo(n.replace(/src\/.*$/, ''))))];
  let casa = casas.length === 1 ? casas[0] : '';
  if (casas.length > 1 && !casas.includes('')) {
    const quero = nomeDe(p.titulo), base = (c) => nomeDe(c.split('/').at(-2) ?? '');
    casa = casas.filter((c) => base(c).length > 3 && (quero.includes(base(c)) || base(c).includes(quero))).sort((a, b) => (base(b) === quero) - (base(a) === quero) || base(b).length - base(a).length)[0];
    if (!casa) throw new Recusa(`This repository has several mods (${casas.map((c) => c.slice(0, -1)).slice(0, 25).join(', ')}). Pass the CurseForge or Modrinth page of the one to port.`);
  }
  for (const n of [...tudo.keys()]) if (n.includes('/') && !n.startsWith(casa)) tudo.delete(n);
  // A licenca da pasta do mod, quando ha uma, vale mais que a do repositorio inteiro.
  const deLa = [...tudo.keys()].filter((n) => casa && n.startsWith(casa) && !n.slice(casa.length).includes('/') && ehLicenca(n.slice(casa.length)));
  const raiz = Object.fromEntries([...(deLa.length ? deLa : [...tudo.keys()].filter((n) => !n.includes('/') && ehLicenca(n))), ...[...tudo.keys()].filter((n) => /^readme[^/]*$/i.test(n))].map((n) => [n.split('/').at(-1), txt(n)]));
  const fechados = [...tudo.keys()].find((n) => /\/assets\//.test(n) && ehLicenca(n.split('/').at(-1)) && FECHADO.test(txt(n)));
  if (fechados) throw new Recusa(`Some images or sounds of this mod are not free (${fechados}), so a port cannot be shared. ${SEM_LICENCA}`);
  const props = Object.fromEntries([...`${txt('gradle.properties')}\n${casa ? txt(`${casa}gradle.properties`) : ''}`.matchAll(/^\s*([\w.-]+)\s*=\s*(.*?)\s*$/gm)].map((m) => [m[1], m[2]]));
  const troca = (t) => t.replace(/\$\{([\w.-]+)\}/g, (x, n) => props[n] ?? props[n.replace(/([A-Z])/g, '_$1').toLowerCase()] ?? x);
  // Um projeto com uma parte por carregador: a do NeoForge, a do Fabric so se nao houver outra, e sempre a comum.
  const modulos = new Set([...tudo.keys()].map((n) => (n.match(JAVA) ?? n.match(RECURSO))?.[1]).filter((m) => m !== undefined));
  const tem = new Set([...modulos].map(carregador)), qual = ['neoforge', 'fabric', 'forge'].find((c) => tem.has(c)) ?? '';
  const vale = (m) => !carregador(m) || carregador(m) === qual;
  const metas = [...tudo.keys()].filter((n) => MODS_TOML.test(n) && vale(n)), meta = troca(txt(metas.find((n) => n.endsWith('neoforge.mods.toml')) ?? metas.find((n) => n.endsWith('.json')) ?? metas[0] ?? ''));
  const campo = (...ns) => { for (const n of ns) { const v = meta.match(new RegExp(`["']?${n}["']?\\s*[=:]\\s*(?:'{3}([\\s\\S]*?)'{3}|"([^"\\n]*)"|'([^'\\n]*)')`)); const x = v && (v[1] ?? v[2] ?? v[3]); if (x && !x.includes('${')) return x.trim(); } return ''; };
  const l = licenca(raiz, [campo('license'), props.mod_license, props.license].filter(Boolean).join(' '));
  if (!l.spdx) throw (l.falta ? semServir : (t) => new Recusa(t))(`${l.motivo} ${SEM_LICENCA}`);
  if (/\byarn\b/i.test(`${txt('build.gradle')}${Object.keys(props).join(' ')}`) && nota(jogo) < 700) throw semServir('The GitHub code of this mod uses other names for the parts of the game, which cannot be read here yet.');
  const java = new Map(), arquivos = new Map(), muitos = [...modulos].filter(vale).length > 1;
  const gerado = [...tudo.keys()].some((n) => /src\/generated\//.test(n)); let datagen = 0;
  for (const [n, b] of tudo) {
    const j = n.match(JAVA), r = j ? null : n.match(RECURSO), m = (j ?? r)?.[1];
    if (m === undefined || !vale(m)) continue;
    // O que so serve para gerar os arquivos de data/ sobra quando eles ja vieram prontos.
    if (j && gerado && /\/(?:datagen|data_?gen(?:eration|erator)?s?)\//i.test(j[2])) { datagen++; continue; }
    if (j) java.set(muitos && m ? `${m.slice(casa.length)}${j[2]}` : j[2], b); else if (!arquivos.has(r[2]) || n.includes('/main/')) arquivos.set(r[2], b);
  }
  if (!java.size) throw new Recusa('No code of the mod was found in its GitHub repository.');
  const id = (campo('modId', 'id') || props.mod_id || props.modid || p.titulo).toLowerCase().replace(/[^a-z0-9_]+/g, '_').replace(/^[^a-z]+/, '').slice(0, 60);
  return { ramo, sha, jogo, licenca: l, java, arquivos, datagen, id: id.length > 1 ? id : 'ported_mod', nome: campo('displayName', 'name') || p.titulo, versao: campo('version') || props.mod_version || sha.slice(0, 7), descricao: campo('description') || p.descricao };
}

/** "both" faz o servidor recusar quem nao tem o mod: so quando ele registra conteudo ou conversa pela rede. */
const CONTEUDO = /\bRegistry\s*\.\s*register\w*\s*\(\s*(?:BuiltIn)?Registries\s*\.\s*(?:BLOCK|ITEM|ENTITY_TYPE|BLOCK_ENTITY_TYPE|FLUID|MENU|MOB_EFFECT|POTION|DATA_COMPONENT_TYPE)\b|\bDeferredRegister\s*\.\s*(?:create(?:Blocks|Items|Entities|DataComponents)\b|create\s*\(\s*(?:BuiltIn)?Registries\s*\.\s*(?:BLOCK|ITEM|ENTITY_TYPE|BLOCK_ENTITY_TYPE|FLUID|MENU|MOB_EFFECT|POTION|DATA_COMPONENT_TYPE)\b)|\b(?:PayloadTypeRegistry|RegisterPayloadHandlersEvent|CustomPacketPayload)\b|\bimport\s+(?:static\s+)?(?!net\.minecraft\.|[\w.]*ConnectionEvents)[\w.]*\bnetwork(?:ing)?\.|\b(?:Item|Block|BlockBehaviour)\s*\.\s*Properties\b|\bEntityType\s*\.\s*Builder\b|\bFabricParticleTypes\b|\bnew\s+SimpleParticleType\b|\bRegistries\s*\.\s*(?:PARTICLE_TYPE|ATTRIBUTE)\b/;
export const lado = (java) => ([...java.values()].some((b) => CONTEUDO.test(String(b))) ? 'both' : 'client');

const aspas = (s, n) => JSON.stringify(String(s).replace(/[\0-\x1f\x7f]+/g, ' ').trim().slice(0, n));
/** O projeto que o Hopper faria a partir do arquivo do mod, com o Java do proprio autor em vez do descompilado. */
export function escreve(proj, p, x) {
  const poe = (n, t) => { const a = path.join(proj, n); fs.mkdirSync(path.dirname(a), { recursive: true }); fs.writeFileSync(a, t); };
  const [, nativo] = fs.readFileSync(path.join(MODELOS, 'better-climbing/sunrise-mod.toml'), 'utf8').replaceAll('\r', '').split(/^(?=\[native\])/m);
  const pagina = p.repo ? `https://github.com/${p.repo}` : p.pagina, tipo = x.id.split('_').filter(Boolean).map((s) => s[0].toUpperCase() + s.slice(1)).join('');
  poe('sunrise-mod.toml', `id = "${x.id}"\nname = ${aspas(x.nome, 80)}\nversion = "0.1.0"\ndescription = ${aspas(x.descricao, 300)}\nauthors = []\nlicense = "${x.licenca.spdx}"\ncredits = ${aspas(`Port of ${x.nome} by ${p.autor} (${x.licenca.spdx}, ${pagina}). Not affiliated with the original.`, 300)}\napi = "0.2"\nside = "${lado(x.java)}"\ncapabilities = ["registries"]\n\n${nativo}`);
  poe('Cargo.toml', `[package]\nname = "mod-${x.id.replaceAll('_', '-')}"\nversion = "0.1.0"\nedition = "2024"\nlicense = "${x.licenca.spdx}"\npublish = false\n\n[dependencies]\n# The pinned SDK's API crate, fetched into .sunrise/sdk/ by any \`cargo sunrise-mod\` command.\nsunrise-mod-api = { path = ".sunrise/sdk/api/crates/sunrise-mod-api" }\n`);
  poe('LICENSE', x.licenca.textos.map(([n, t]) => (x.licenca.textos.length > 1 ? `===== ${n}\n\n${t}` : t)).join('\n\n'));
  poe('src/lib.rs', `//! A port of ${x.nome.replace(/[\r\n]+/g, ' ')} (${pagina}) for Starling and Sunrise.\n//! See PORTING.md: it says which hook each part of the Java code goes in.\n\nuse mod_api::{self, Hooks, Registrar, RegistrationContext};\n\npub const ID: &str = "${x.id}";\n\n#[derive(Default)]\nstruct ${tipo || 'Port'};\n\n#[mod_api::sunrise_mod]\nimpl Hooks for ${tipo || 'Port'} {\n    fn register(&self, _r: &mut dyn Registrar, _cx: &RegistrationContext) {\n        // TODO: the blocks, items, keys and settings of the original.\n    }\n}\n`);
  for (const [n, b] of x.java) poe(`original/${n}`, b);
}

/** O que o Hopper acha no Java: em qual gancho cada arquivo entra. */
export function ganchos(relatorio) {
  const l = [...relatorio.matchAll(/^([a-z0-9_]+) \(from [^/\s]+\/(.+?)\):$/gm)].map(([, g, f]) => `- hook \`${g}\`: \`${f.replace(/^.*src\/(?:main|client)\/(?:java|kotlin)\//, '')}\``);
  return `## Where the Java code goes\n\n${l.length ? `The tool matched these files to hooks. Anything else is for you to find with look_up.\n\n${[...new Set(l)].slice(0, 120).join('\n')}\n` : 'The tool could not match any file to a hook. Find each one with look_up.\n'}\n`;
}
