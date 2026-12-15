import { createServer } from 'node:http';

const callbackPath = '/api/mobile/integrations/google/callback';
const port = Number(process.env.GOOGLE_CALLBACK_PROXY_PORT || 3005);
const backendPort = Number(process.env.GOOGLE_CALLBACK_BACKEND_PORT || 3000);
if (![port, backendPort].every(value => Number.isInteger(value) && value >= 1024 && value <= 65535)) {
  throw new Error('Callback proxy ports must be integers from 1024 to 65535.');
}

// A tunnel can target this loopback-only proxy instead of exposing the whole ERP backend.
createServer(async (request, response) => {
  let url;
  try { url = new URL(request.url || '/', 'http://127.0.0.1'); }
  catch { response.writeHead(400); response.end('Bad request'); return; }
  if (request.method !== 'GET' || url.pathname !== callbackPath) {
    response.writeHead(404, { 'Content-Type': 'text/plain', 'Cache-Control': 'no-store' });
    response.end('Not found'); return;
  }
  try {
    const upstream = await fetch(`http://127.0.0.1:${backendPort}${callbackPath}${url.search}`, {
      redirect: 'manual', signal: AbortSignal.timeout(30000),
    });
    const headers = {};
    for (const name of ['location', 'content-type', 'cache-control', 'referrer-policy']) {
      const value = upstream.headers.get(name); if (value) headers[name] = value;
    }
    response.writeHead(upstream.status, headers);
    response.end(Buffer.from(await upstream.arrayBuffer()));
  } catch {
    response.writeHead(502, { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' });
    response.end('Không thể kết nối backend. Hãy kiểm tra máy chủ và thử cấp quyền lại.');
  }
}).listen(port, '127.0.0.1', () => {
  console.info(`Google callback proxy: http://127.0.0.1:${port}${callbackPath}`);
});
