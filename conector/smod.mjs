// A ferramenta do Sunrise escreve `game = "26.3"` solto no sunrise-mod.toml, e o Starling 0.9.3 recusa campo que nao conhece.
// Num mod com [native] as versoes novas aceitam sem ele: [native] game continua dizendo a versao.
import fs from 'node:fs';
import zlib from 'node:zlib';

const MANIFESTO = 'sunrise-mod.toml';
/** Tira o `game` de cima da primeira tabela, so em mod com [native]. */
export function semJogo(toml) {
  const i = toml.search(/^\[/m);
  if (i < 0 || !/^\[native\]/m.test(toml)) return toml;
  return toml.slice(0, i).replace(/^game\s*=.*\r?\n/m, '') + toml.slice(i);
}
/** O .smod com o manifesto que o 0.9.3 le; o mesmo Buffer se nao ha o que mudar. */
export function paraEstavel(zip) {
  const fim = zip.lastIndexOf(Buffer.from('PK\x05\x06', 'latin1'));
  if (fim < 0) throw new Error('nao e um ZIP');
  const partes = [], centro = []; let p = zip.readUInt32LE(fim + 16), pos = 0, mudou = false;
  for (let i = zip.readUInt16LE(fim + 10); i > 0; i--) {
    if (zip.readUInt32LE(p) !== 0x02014b50) throw new Error('ZIP com indice estranho');
    const nl = zip.readUInt16LE(p + 28), tam = 46 + nl + zip.readUInt16LE(p + 30) + zip.readUInt16LE(p + 32);
    const c = Buffer.from(zip.subarray(p, p + tam)), nome = c.toString('utf8', 46, 46 + nl), de = c.readUInt32LE(42); p += tam;
    const ini = de + 30 + zip.readUInt16LE(de + 26) + zip.readUInt16LE(de + 28);
    let dados = zip.subarray(ini, ini + c.readUInt32LE(20));
    if (nome === MANIFESTO) {
      const velho = (c.readUInt16LE(10) === 8 ? zlib.inflateRawSync(dados) : dados).toString('utf8'), novo = semJogo(velho);
      if (novo !== velho) {
        const b = Buffer.from(novo); mudou = true; dados = zlib.deflateRawSync(b);
        c.writeUInt16LE(8, 10); c.writeUInt32LE(zlib.crc32(b), 16); c.writeUInt32LE(dados.length, 20); c.writeUInt32LE(b.length, 24);
      }
    }
    // Cabecalho local refeito do indice: sem descritor depois dos dados.
    c.writeUInt16LE(c.readUInt16LE(8) & ~8, 8);
    const l = Buffer.alloc(30); l.writeUInt32LE(0x04034b50, 0); c.copy(l, 4, 6, 28); l.writeUInt16LE(nl, 26);
    c.writeUInt32LE(pos, 42); centro.push(c); partes.push(l, c.subarray(46, 46 + nl), dados); pos += 30 + nl + dados.length;
  }
  if (!mudou) return zip;
  const indice = Buffer.concat(centro), e = Buffer.from(zip.subarray(fim));
  e.writeUInt32LE(indice.length, 12); e.writeUInt32LE(pos, 16);
  return Buffer.concat([...partes, indice, e]);
}
/** Acerta um arquivo ja guardado, trocando de uma vez. */
export function acerta(arq) {
  const b = fs.readFileSync(arq), n = paraEstavel(b);
  if (n !== b) { fs.writeFileSync(`${arq}.novo`, n); fs.renameSync(`${arq}.novo`, arq); }
}
