// API da loja: guarda o catálogo e as fotos no Vercel Blob (store PRIVADO).
// Requer a variável de ambiente ADMIN_SENHA no projeto da Vercel.
import { get, put } from "@vercel/blob";
import { createHash, randomUUID, timingSafeEqual } from "node:crypto";

const USUARIO = "VGWEARADM";
const CATALOGO = "loja/produtos.json";
const PRIVADO = { access: "private" };

const json = (dados, status = 200, cache = "no-store") =>
  Response.json(dados, { status, headers: { "Cache-Control": cache } });

const hash = (v) => createHash("sha256").update(String(v)).digest();

async function autorizar(request) {
  const senha = (process.env.ADMIN_SENHA || "").trim(); // ignora espaço ou Enter sobrando
  if (senha.length < 10) {
    return json({ erro: "Configure ADMIN_SENHA na Vercel (mínimo de 10 caracteres) e faça um Redeploy." }, 503);
  }
  const ok = (request.headers.get("x-usuario") || "").toUpperCase() === USUARIO &&
    timingSafeEqual(hash(request.headers.get("x-senha") || ""), hash(encodeURIComponent(senha)));
  if (ok) return null;
  await new Promise((r) => setTimeout(r, 1500)); // atrasa tentativas de adivinhar a senha
  return json({ erro: "Usuário ou senha incorretos." }, 401);
}

export async function GET(request) {
  const params = new URL(request.url).searchParams;
  try {
    const foto = params.get("foto");
    if (foto) {
      if (!/^[\w-]+\.jpg$/.test(foto)) return json({ erro: "Foto inválida." }, 400);
      const r = await get("loja/fotos/" + foto, PRIVADO);
      if (!r || !r.stream) return json({ erro: "Foto não encontrada." }, 404);
      // cada foto tem nome único, então pode ficar em cache por muito tempo
      return new Response(r.stream, {
        headers: { "Content-Type": "image/jpeg", "Cache-Control": "public, max-age=31536000, immutable" },
      });
    }
    const r = await get(CATALOGO, { ...PRIVADO, useCache: false });
    // o painel envia ?t=... para sempre receber a versão mais nova
    const cache = params.has("t") ? "no-store" : "public, max-age=0, s-maxage=20";
    if (!r || !r.stream) return json({ produtos: null, versao: null }, 200, cache);
    const produtos = await new Response(r.stream).json();
  return json({ produtos, versao: r.blob.etag.replace(/^W\//, "") }, 200, cache);
  } catch (erro) {
    console.error(erro);
    return json({ erro: "Armazenamento indisponível. Confira se o Blob está conectado ao projeto." }, 500);
  }
}

export async function POST(request) {
  const negado = await autorizar(request);
  if (negado) return negado;
  const acao = new URL(request.url).searchParams.get("acao");
  try {
    if (acao === "entrar") return json({ ok: true });

    if (acao === "foto") {
      const bytes = Buffer.from(await request.arrayBuffer());
      const jpeg = bytes[0] === 0xff && bytes[1] === 0xd8;
      if (!jpeg || bytes.length > 2_000_000) return json({ erro: "Foto inválida ou grande demais." }, 400);
      const nome = randomUUID() + ".jpg";
      await put("loja/fotos/" + nome, bytes, { ...PRIVADO, contentType: "image/jpeg" });
      return json({ url: "/api/loja?foto=" + nome });
    }

    if (acao === "salvar") {
      const { produtos, versao } = await request.json();
      if (!Array.isArray(produtos) || produtos.length > 500) return json({ erro: "Lista inválida." }, 400);
      let salvo;
      try {
        salvo = await put(CATALOGO, JSON.stringify(produtos), {
          ...PRIVADO,
          contentType: "application/json",
          cacheControlMaxAge: 60,
          // ifMatch impede que um aparelho apague o que outro acabou de salvar
          ...(versao ? { allowOverwrite: true, ifMatch: versao } : {}),
        });
      } catch (erro) {
        if (/precondition|already exists/i.test(`${erro.name} ${erro.message}`)) {
          return json({ erro: "A lista mudou em outro aparelho. Atualize a página e tente de novo." }, 409);
        }
        throw erro;
      }
      return json({ ok: true, versao: salvo.etag });
    }
    return json({ erro: "Ação desconhecida." }, 400);
  } catch (erro) {
    console.error(erro);
    return json({ erro: "Não foi possível salvar. Confira se o Blob está conectado ao projeto." }, 500);
  }
}
