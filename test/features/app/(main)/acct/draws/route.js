export async function GET(request) { return new Response(String(globalThis.__draws?.[request.cookies.get('who')?.value] ?? 0)); }
