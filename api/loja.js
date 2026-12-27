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
  const senha = process.env.ADMIN_SENHA || "";
  if (senha.length < 10) {
    return json({ erro: "Configure ADMIN_SENHA na Vercel (mínimo de 10 caracteres) e faça um Redeploy." }, 503);
  }
  const ok = request.headers.get("x-usuario") === USUARIO &&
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
      if
