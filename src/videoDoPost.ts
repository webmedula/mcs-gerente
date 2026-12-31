import { spawn } from 'node:child_process';
import { existsSync, promises as fs } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { randomBytes } from 'node:crypto';
import { config } from './config';

/**
 * VIDEO VERTICAL DO POST DO DIA (v1.16.0), 1080x1920, H.264 + AAC (audio mudo), pronto para Reels, TikTok,
 * YouTube Shorts e Facebook.
 *
 * Cada foto fica POST_DIA_SEGUNDOS_POR_FOTO s numa tela branca com o logo no alto, o nome do produto, o preco e o Pix
 * numa faixa laranja e o site; troca com fade. No fim, um quadro escuro "Compre no site mcs.ind.br" + WhatsApp.
 * Feito com ffmpeg (sem custo). Quando o produto ja tem video aprovado na aba Videos, o post usa aquele e nao este.
 */

export interface DadosDoVideo {
  nome: string;
  /** "R$ 35,99  •  Pix R$ 34,91" (ou so o preco). Vazio = sem faixa de preco. */
  preco: string;
  site: string;
  rodape: string[];
  fotos: Buffer[];
}

const LARGURA = 1080;
const ALTURA = 1920;
const LARANJA = '0xff5a1f';

/** Quebra o nome em ate `max` linhas de `porLinha` caracteres, com reticencias se sobrar. Pura. */
export function quebrarLinhas(texto: string, porLinha = 26, max = 3): string[] {
  const palavras = texto.replace(/\s+/g, ' ').trim().split(' ').filter(Boolean);
  const linhas: string[] = [];
  let atual = '';
  for (const p of palavras) {
    const junto = atual ? `${atual} ${p}` : p;
    if (junto.length <= porLinha || !atual) atual = junto;
    else { linhas.push(atual); atual = p; }
  }
  if (atual) linhas.push(atual);
  if (linhas.length > max) {
    const cortadas = linhas.slice(0, max);
    cortadas[max - 1] = `${cortadas[max - 1].replace(/[\s,.;:-]+$/, '')}…`;
    return cortadas;
  }
  return linhas;
}

export function fonteDoVideo(): string | null {
  const opcoes = [config.postDiaFonte, '/usr/share/fonts/dejavu/DejaVuSans-Bold.ttf', '/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf', '/usr/share/fonts/TTF/DejaVuSans-Bold.ttf'].filter(Boolean);
  return opcoes.find((f) => existsSync(f)) ?? null;
}

const LOGO = () => join(process.cwd(), 'assets', 'logo.png');

function rodar(args: string[], ms = 180000): Promise<void> {
  return new Promise((ok, falha) => {
    const p = spawn(config.ffmpeg, ['-hide_banner', '-loglevel', 'error', '-y', ...args], { stdio: ['ignore', 'ignore', 'pipe'] });
    let erro = '';
    p.stderr.on('data', (d) => { erro = (erro + d).slice(-2000); });
    const t = setTimeout(() => { p.kill('SIGKILL'); falha(new Error('ffmpeg demorou demais.')); }, ms);
    p.on('error', (e) => { clearTimeout(t); falha(new Error(`ffmpeg nao encontrado (${e.message}).`)); });
    p.on('close', (c) => { clearTimeout(t); if (c === 0) ok(); else falha(new Error(`ffmpeg falhou: ${erro.trim() || `codigo ${c}`}`)); });
  });
}

/** Trecho drawtext centralizado lendo de arquivo (sem problema de aspas e dois-pontos). */
const texto = (fonte: string, arq: string, tamanho: number, cor: string, y: number) =>
  `drawtext=fontfile=${fonte}:textfile=${arq}:expansion=none:fontsize=${tamanho}:fontcolor=${cor}:x=(w-text_w)/2:y=${y}`;

/** Argumentos do ffmpeg que junta os quadros com fade. Pura, exportada para teste. */
export function argsDaMontagem(base: string, fotos: string[], final: string, segundos: number, saida: string): string[] {
  const n = fotos.length;
  const fade = 0.5;
  const args: string[] = [];
  for (const f of fotos) args.push('-loop', '1', '-t', String(segundos), '-i', base, '-loop', '1', '-t', String(segundos), '-i', f);
  args.push('-loop', '1', '-t', String(segundos), '-i', final);
  const total = segundos * (n + 1) - fade * n;
  args.push('-f', 'lavfi', '-t', total.toFixed(2), '-i', 'anullsrc=r=44100:cl=stereo');
  const partes: string[] = [];
  for (let i = 0; i < n; i++) {
    partes.push(`[${2 * i + 1}:v]scale=960:960:force_original_aspect_ratio=decrease,setsar=1[f${i}]`);
    partes.push(`[${2 * i}:v][f${i}]overlay=(W-w)/2:300+(960-h)/2,setsar=1,fps=30,format=yuv420p[s${i}]`);
  }
  partes.push(`[${2 * n}:v]setsar=1,fps=30,format=yuv420p[s${n}]`);
  let anterior = 's0';
  for (let i = 1; i <= n; i++) {
    const rotulo = i === n ? 'v' : `x${i}`;
    partes.push(`[${anterior}][s${i}]xfade=transition=fade:duration=${fade}:offset=${(segundos * i - fade * i).toFixed(2)}[${rotulo}]`);
    anterior = rotulo;
  }
  args.push('-filter_complex', partes.join(';'), '-map', '[v]', '-map', `${2 * n + 1}:a`,
    '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '23', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-b:a', '96k', '-shortest', '-movflags', '+faststart', saida);
  return args;
}

export async function gerarVideo(d: DadosDoVideo): Promise<Buffer> {
  if (!d.fotos.length) throw new Error('Video sem foto.');
  const fonte = fonteDoVideo();
  if (!fonte) throw new Error('Sem fonte para o texto do video (instale font-dejavu ou defina POST_DIA_FONTE).');
  const pasta = join(tmpdir(), `post-${randomBytes(6).toString('hex')}`);
  await fs.mkdir(pasta, { recursive: true });
  try {
    const escrever = async (nome: string, t: string) => { const c = join(pasta, nome); await fs.writeFile(c, t); return c; };
    const linhas = quebrarLinhas(d.nome);
    const filtrosBase: string[] = [];
    let y = 1330;
    for (let i = 0; i < linhas.length; i++) { filtrosBase.push(texto(fonte, await escrever(`n${i}.txt`, linhas[i]), 56, '0x191919', y)); y += 70; }
    if (d.preco) {
      filtrosBase.push(`drawbox=x=90:y=1580:w=900:h=140:color=${LARANJA}:t=fill`);
      filtrosBase.push(texto(fonte, await escrever('preco.txt', d.preco), 56, 'white', 1620));
    }
    filtrosBase.push(texto(fonte, await escrever('site.txt', d.site), 50, '0x191919', 1765));
    const temLogo = existsSync(LOGO());
    const base = join(pasta, 'base.png');
    await rodar([
      '-f', 'lavfi', '-i', `color=white:s=${LARGURA}x${ALTURA}`, ...(temLogo ? ['-i', LOGO()] : []),
      '-filter_complex', `${temLogo ? '[1:v]scale=480:-1[l];[0:v][l]overlay=(W-w)/2:90,' : '[0:v]'}${filtrosBase.join(',')}`,
      '-frames:v', '1', base,
    ]);

    const filtrosFinal: string[] = [
      texto(fonte, await escrever('f1.txt', 'Compre no site'), 80, 'white', 860),
      texto(fonte, await escrever('f2.txt', d.site), 96, LARANJA, 960),
    ];
    let yf = 1120;
    for (let i = 0; i < d.rodape.length; i++) { filtrosFinal.push(texto(fonte, await escrever(`r${i}.txt`, d.rodape[i]), 40, '0xdddddd', yf)); yf += 64; }
    const final = join(pasta, 'final.png');
    await rodar([
      '-f', 'lavfi', '-i', `color=0x141414:s=${LARGURA}x${ALTURA}`, ...(temLogo ? ['-i', LOGO()] : []),
      '-filter_complex', `${temLogo ? '[1:v]scale=480:-1[l];[0:v][l]overlay=(W-w)/2:620,' : '[0:v]'}${filtrosFinal.join(',')}`,
      '-frames:v', '1', final,
    ]);

    const fotos: string[] = [];
    for (let i = 0; i < d.fotos.length; i++) {
      const arq = join(pasta, `foto${i}.img`);
      await fs.writeFile(arq, d.fotos[i]);
      const png = join(pasta, `foto${i}.png`);
      await rodar(['-i', arq, '-frames:v', '1', png]); // normaliza webp/jpg/png
      fotos.push(png);
    }
    const saida = join(pasta, 'video.mp4');
    await rodar(argsDaMontagem(base, fotos, final, Math.max(2, config.postDiaSegundosPorFoto), saida), 300000);
    return await fs.readFile(saida);
  } finally {
    await fs.rm(pasta, { recursive: true, force: true }).catch(() => undefined);
  }
}
