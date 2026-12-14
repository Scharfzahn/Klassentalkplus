// Gemeinsame Helfer für Edge Functions: CORS und JSON-Antworten.
// SPDX-License-Identifier: AGPL-3.0-or-later

/** Erlaubte Herkunft(en) der Web-App, kommagetrennt in ALLOWED_ORIGINS. */
function erlaubteHerkuenfte(): string[] {
  return (Deno.env.get('ALLOWED_ORIGINS') ?? 'https://scharfzahn.github.io')
    .split(',').map((s) => s.trim()).filter(Boolean);
}

export function herkunftOk(req: Request): boolean {
  const o = req.headers.get('origin');
  return !!o && erlaubteHerkuenfte().includes(o);
}

export function corsHeaders(req: Request): Record<string, string> {
  const o = req.headers.get('origin') ?? '';
  return {
    'Access-Control-Allow-Origin': herkunftOk(req) ? o : 'null',
    'Access-Control-Allow-Headers': 'authorization, apikey, content-type',
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
    'Access-Control-Max-Age': '600',
    'Vary': 'Origin',
  };
}

export function json(req: Request, status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders(req), 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' },
  });
}

/** Liest einen kleinen JSON-Body (höchstens 8 KB). */
export async function kleinesJson(req: Request): Promise<Record<string, unknown> | null> {
  const text = await req.text();
  if (text.length > 8192) return null;
  try {
    const v = JSON.parse(text);
    return typeof v === 'object' && v !== null && !Array.isArray(v) ? v : null;
  } catch {
    return null;
  }
}
