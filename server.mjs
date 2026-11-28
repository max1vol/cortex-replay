import { createServer } from 'node:http';
import { createAgentService } from './agent.mjs';
import { assets, readAsset } from './simulator-assets.mjs';

const port = Number(process.env.PORT ?? 4173);
const host = '127.0.0.1';
const allowedHosts = new Set([host + ':' + port, 'localhost:' + port]);
const agent = createAgentService({ key: process.env.HAI_API_KEY });

const routes = new Map([
  ['GET /api/config', agent.config],
  ['GET /api/readiness', (params) => agent.readiness(params.get('case'))],
  ['POST /api/session', (params) => agent.start(params.get('case'))],
  ['GET /api/session', agent.get],
  ['DELETE /api/session', agent.stop],
  ['POST /api/session/review', (params) => agent.review(params.get('id'))],
]);

function json(response, code, body) {
  response.writeHead(code, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
  response.end(JSON.stringify(body));
}

const server = createServer(async (request, response) => {
  if (!allowedHosts.has(request.headers.host)) {
    json(response, 403, { error: 'Open the simulator on its loopback address.' });
    return;
  }

  try {
    const { pathname, searchParams } = new URL(request.url, 'http://' + request.headers.host);
    if (pathname.startsWith('/api/')) {
      const origin = request.headers.origin;
      if (request.headers['x-cortex-relay'] !== '1' || (origin && origin !== 'http://' + request.headers.host)) {
        json(response, 403, { error: 'Open the agent controls on this local server.' });
        return;
      }
      const action = routes.get(request.method + ' ' + pathname);
      if (!action) {
        json(response, 404, { error: 'Unknown agent endpoint.' });
        return;
      }
      json(response, request.method === 'POST' && pathname === '/api/session' ? 201 : 200, await action(searchParams));
      return;
    }

    const name = pathname === '/' ? 'index.html' : pathname.slice(1);
    const mimeType = assets.get(name);
    if (!mimeType || !['GET', 'HEAD'].includes(request.method)) {
      response.writeHead(404).end();
      return;
    }
    const body = await readAsset(name);
    response.writeHead(200, {
      'Content-Type': mimeType.startsWith('text/') ? mimeType + '; charset=utf-8' : mimeType,
      'Content-Length': body.length,
      'X-Content-Type-Options': 'nosniff',
      'Cache-Control': 'no-cache',
    });
    response.end(request.method === 'HEAD' ? undefined : body);
  } catch (error) {
    const status = error.status ?? 500;
    if (status === 500) console.error(error);
    json(response, status, { error: status === 500 ? 'The simulator server encountered an error.' : error.message });
  }
});

server.listen(port, host, () => console.log('Cortex Relay is ready at http://' + host + ':' + port));
