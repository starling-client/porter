// Baixa o SDK uma vez para o cofre (dados/.sdk), usando um modelo nosso. Rodar de novo quando a versao do SDK mudar.
process.env.PORTER_SEMEIA = '1';
const path = await import('node:path'), { DADOS } = await import('./projeto.mjs');
const { criar, pasta } = await import('./projeto.mjs'), { compilar } = await import('./compila.mjs'), fs = await import('node:fs');
const raiz = pasta(await criar('better-climbing')), r = await compilar(raiz, false, true);
// O que a ferramenta guarda na pasta pessoal: vai para um lugar so, que as caixas veem sem poder mudar.
const casa = path.join(raiz, '.casa'), fora = path.join(process.env.PORTER_SDK ?? DADOS, '.casa-sdk');
if (r.passou && r.smod) { fs.rmSync(fora, { recursive: true, force: true }); fs.cpSync(casa, fora, { recursive: true }); }
fs.rmSync(raiz, { recursive: true, force: true });
console.log(r.passou && r.smod ? 'SDK guardado' : `FALHOU\n${r.texto}`, `${r.segundos} s`);
process.exitCode = r.passou && r.smod ? 0 : 1;
