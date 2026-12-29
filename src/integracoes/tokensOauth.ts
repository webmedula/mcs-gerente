import { promises as fs } from 'node:fs';
import { dirname } from 'node:path';
import { randomBytes } from 'node:crypto';
import { logger } from '../logger';

/**
 * v1.16.0: guarda o token OAuth (TikTok e YouTube) num arquivo em data/ e renova sozinho.
 * O login e feito uma vez pelo dono no navegador (/oauth/<rede>/entrar?key=), o Gerente guarda o refresh token.
 */

export interface TokenOauth {
  accessToken: string;
  refreshToken?: string;
  /** ms */
  venceEm: number;
  refreshVenceEm?: number;
  conta?: string;
  guardadoEm: string;
}

export class CofreDeToken {
  private cache: TokenOauth | null | undefined;
  private renovando: Promise<TokenOauth> | null = null;

  constructor(private arquivo: () => string, private rotulo: string, private renovar: (refresh: string) => Promise<TokenOauth>) {}

  async ler(): Promise<TokenOauth | null> {
    if (this.cache !== undefined) return this.cache;
    try {
      const j = JSON.parse(await fs.readFile(this.arquivo(), 'utf8'));
      this.cache = j?.accessToken ? j : null;
    } catch {
      this.cache = null;
    }
    return this.cache ?? null;
  }

  async gravar(t: TokenOauth): Promise<void> {
    this.cache = t;
    await fs.mkdir(dirname(this.arquivo()), { recursive: true });
    await fs.writeFile(this.arquivo(), JSON.stringify(t, null, 2));
  }

  /** Token valido (renova se faltar menos de 5 min). Sem login: erro explicando como entrar. */
  async token(): Promise<string> {
    const t = await this.ler();
    if (!t) throw new Error(`${this.rotulo}: falta entrar com a conta. Abra /oauth/${this.rotulo.toLowerCase()}/entrar?key=SUA_SERVICE_API_KEY no Gerente.`);
    if (t.venceEm - Date.now() > 5 * 60000) return t.accessToken;
    if (!t.refreshToken) throw new Error(`${this.rotulo}: o acesso venceu. Entre de novo em /oauth/${this.rotulo.toLowerCase()}/entrar.`);
    if (!this.renovando) {
      this.renovando = this.renovar(t.refreshToken)
        .then(async (novo) => {
          const final = { ...novo, refreshToken: novo.refreshToken || t.refreshToken, conta: novo.conta || t.conta };
          await this.gravar(final);
          logger.info(`[${this.rotulo.toUpperCase()}] Token renovado.`);
          return final;
        })
        .finally(() => { this.renovando = null; });
    }
    return (await this.renovando).accessToken;
  }

  async estado(): Promise<Record<string, unknown>> {
    const t = await this.ler();
    if (!t) return { conectado: false };
    return { conectado: true, conta: t.conta, desde: t.guardadoEm, acessoVence: new Date(t.venceEm).toISOString(), renovacaoVence: t.refreshVenceEm ? new Date(t.refreshVenceEm).toISOString() : undefined };
  }

  _limpar(): void {
    this.cache = undefined;
  }
}

/** state do OAuth: aleatorio, vale 15 min, uso unico. */
const estados = new Map<string, number>();
export function novoEstado(): string {
  const s = randomBytes(16).toString('hex');
  estados.set(s, Date.now() + 15 * 60000);
  return s;
}
export function conferirEstado(s: unknown): boolean {
  const v = typeof s === 'string' ? estados.get(s) : undefined;
  if (typeof s === 'string') estados.delete(s);
  return !!v && v > Date.now();
}
