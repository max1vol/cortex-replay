import { randomUUID } from 'node:crypto';
import { cases, isCase } from './dist/cases.js';
import { captureBrowserEvents, checkRunRecord, expectedCase, recordLimit } from './agent-evidence.mjs';
import { loadSimulatorFiles } from './simulator-assets.mjs';

const baseUrl = 'https://agp.eu.hcompany.ai/api/v2';
const terminal = new Set(['completed', 'failed', 'timed_out', 'interrupted', 'idle', 'canceled']);

class RequestError extends Error {
  constructor(status, message, retryStart = false) {
    super(message);
    this.status = status;
    this.retryStart = retryStart;
  }
}

const answerFormat = {
  type: 'object',
  additionalProperties: false,
  properties: {
    case_id: { type: 'string', enum: Object.keys(cases) },
    result: { type: 'string', enum: ['ready_for_review', 'blocked', 'incomplete'] },
    lead_a_route: { type: 'string', enum: ['direct', 'alternate', 'unchecked'] },
    clear_leads: { type: 'integer', enum: [0, 1, 2] },
    targets_reached: { type: 'integer', enum: [0, 1, 2] },
    arm_a_state: { type: 'string', enum: ['parked', 'reached', 'held', 'unknown'] },
    arm_b_state: { type: 'string', enum: ['parked', 'reached', 'held', 'unknown'] },
    summary: { type: 'string' },
  },
};
answerFormat.required = Object.keys(answerFormat.properties);

function readReport(value, caseId) {
  if (typeof value === 'string') {
    try { value = JSON.parse(value); } catch { return null; }
  }
  if (!value || typeof value.summary !== 'string') return null;
  value = { ...value };
  for (const field of ['clear_leads', 'targets_reached']) {
    // H can serialize numeric enum values as strings in a completed answer.
    if (typeof value[field] === 'string' && /^[012]$/u.test(value[field])) value[field] = Number(value[field]);
  }
  if (Object.entries(answerFormat.properties).some(([name, property]) => property.enum && !property.enum.includes(value[name]))) {
    return null;
  }
  const expected = expectedCase(caseId);
  const arm = expected.reachesTargets ? 'reached' : 'parked';
  const targets = expected.reachesTargets ? 2 : 0;
  return {
    caseId: value.case_id,
    result: value.result,
    routeA: value.lead_a_route,
    clearLeads: value.clear_leads,
    targetsReached: value.targets_reached,
    arms: { a: value.arm_a_state, b: value.arm_b_state },
    summary: value.summary.slice(0, 900),
    matchesCase: value.case_id === caseId && value.result === (expected.reachesTargets ? 'ready_for_review' : 'blocked')
      && value.lead_a_route === expected.routeA && value.clear_leads === expected.clearLeads && value.targets_reached === targets
      && value.arm_a_state === arm && value.arm_b_state === arm,
  };
}

function sessionResult(previous, status, answer, error, outcome, steps) {
  const report = status === 'completed' ? readReport(answer, previous.caseId) ?? previous.report : null;
  const detail = typeof error === 'string' && error ? error
    : !report && terminal.has(status) && typeof answer === 'string' ? answer : '';
  return { ...previous, status, report, answer: detail.slice(0, 1200), outcome: outcome ?? previous.outcome, steps: steps ?? previous.steps };
}

function newSession(data, caseId) {
  if (typeof data?.id !== 'string' || typeof data.status?.status !== 'string') {
    throw new RequestError(502, 'H Company returned an incomplete session response.', true);
  }
  const link = typeof data.agent_view_url === 'string' && URL.canParse(data.agent_view_url)
    ? new URL(data.agent_view_url) : null;
  return sessionResult({
    id: data.id,
    caseId,
    report: null,
    outcome: null,
    actions: [],
    evidence: { state: 'collecting' },
    viewUrl: link?.origin === 'https://platform.hcompany.ai' ? link.href
      : 'https://platform.hcompany.ai/agents/sessions/' + encodeURIComponent(data.id),
  }, data.status.status, data.latest_answer, data.status.error, data.status.outcome, data.status.steps);
}

function taskFor(caseId, runId) {
  const url = 'http://127.0.0.1:4173/?mode=agent&case=' + caseId + '&run=' + runId;
  return [
    'Operate the two virtual arms in the attached Cortex Relay synthetic simulator for case ' + caseId + '.',
    'The seven simulator files are already in /workspace/files. Launch this loopback-only static server on the Workstation once:',
    'nohup python3 -m http.server 4173 --bind 127.0.0.1 --directory /workspace/files </dev/null >/tmp/cortex-relay-http.log 2>&1 &',
    'Open this address in the Workstation Chrome browser: ' + url,
    'Identify the page as Cortex Relay, Simulation only, and verify the shown case. Work only on that local page.',
    'After launching it, use Chrome screenshots and ordinary visible clicks for the rehearsal. Use browser controls rather than code, DevTools evaluation, or direct state manipulation.',
    'Inspect and check the routes. Keep the direct route when it clears. If the direct route is blocked, try the available alternate and recheck.',
    'When both leads show clear, command Arm A with its individual button. Wait until it shows Target reached, then command Arm B and observe its target status.',
    'If the available routes are blocked, leave both arms parked. Stop at review in either case.',
    'When the case is ready for review or both routes have been tested and it is blocked, click Export record in the simulator.',
    'Use the Workstation share_files tool to attach the browser-downloaded cortex-relay-' + caseId + '.json. Share the actual download unchanged.',
    'Return the observed case, route, clear leads, target count and both arm states in the requested format. Use incomplete if you could not establish their result.',
  ].join('\n');
}

async function readSmallRecord(response) {
  if (!response.ok || !response.body) throw new Error('H did not return the simulator record.');
  const reader = response.body.getReader();
  const parts = [];
  let bytes = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      bytes += value.byteLength;
      if (bytes > recordLimit) throw new Error('The simulator record exceeded the expected size.');
      parts.push(value);
    }
    return JSON.parse(Buffer.concat(parts).toString('utf8'));
  } finally {
    await reader.cancel().catch(() => {});
  }
}

export function createAgentService({ key, request = fetch, loadFiles = loadSimulatorFiles }) {
  let session = null;
  let changing = false;
  let pendingStart = null;
  let stream;
  let reading;
  const configured = Boolean(key);
  const authHeaders = { Authorization: 'Bearer ' + key };

  async function call(path, method = 'GET', body, idempotency) {
    const headers = { ...authHeaders, Accept: 'application/json' };
    if (body) headers['Content-Type'] = 'application/json';
    if (idempotency) headers['Idempotency-Key'] = idempotency;
    let response;
    try {
      response = await request(baseUrl + path, {
        method, headers,
        body: body ? JSON.stringify(body) : undefined,
        redirect: 'error',
        signal: AbortSignal.timeout(20_000),
      });
    } catch {
      throw new RequestError(502, 'Could not reach H Company. Try again.', true);
    }
    if (response.status === 204) return null;
    if (response.ok) {
      try {
        return await response.json();
      } catch {
        throw new RequestError(502, 'H Company returned an unreadable response.', true);
      }
    }
    const messages = {
      401: 'H Company rejected the API key. Check HAI_API_KEY.',
      403: 'The H Company key or project cannot use this operation. Check Workstation access.',
      409: 'H Company is still processing this launch. Retry the same case in a moment.',
      422: 'H Company rejected the Workstation session settings. Check hackathon access to the Workstation preview.',
      429: 'H Company is at its rate or session limit. Retry shortly.',
    };
    throw new RequestError(response.status === 429 ? 429 : 502,
      messages[response.status] ?? 'H Company request failed (HTTP ' + response.status + ').',
      response.status >= 500 || (method === 'POST' && response.status === 409));
  }

  async function readiness(caseId) {
    if (!isCase(caseId)) throw new RequestError(400, 'Select a valid training case.');
    const [h, files] = await Promise.allSettled([configured ? call('/agents?size=1') : null, loadFiles()]);
    return {
      agent: !configured ? { state: 'missing', message: 'Set HAI_API_KEY in the local .env file.' }
        : h.status === 'fulfilled' ? { state: 'ready', message: 'The key can access the H Agents API.' }
          : { state: 'failed', message: h.reason.message },
      bundle: files.status === 'fulfilled' ? { state: 'ready', message: files.value.length + ' simulator files ready for Workstation.' }
        : { state: 'failed', message: 'Could not package the current simulator.' },
    };
  }

  function config() {
    return {
      configured,
      message: configured ? '' : 'Set HAI_API_KEY on the local server to launch H Workstation.',
      session,
    };
  }

  async function start(caseId) {
    if (!isCase(caseId)) throw new RequestError(400, 'Select a valid training case.');
    if (!configured) throw new RequestError(503, config().message);
    if (changing || (session && !terminal.has(session.status))) {
      throw new RequestError(409, 'A Workstation session is already active.');
    }
    if (pendingStart && pendingStart.caseId !== caseId) {
      throw new RequestError(409, 'Retry the H launch for ' + pendingStart.caseId + ' to recover its session.');
    }
    changing = true;
    try {
      if (!pendingStart) {
        const id = randomUUID();
        const files = await loadFiles();
        pendingStart = { caseId, id, files };
      }
      const data = await call('/sessions', 'POST', {
        agent: {
          name: 'cortex-relay-workstation',
          description: 'Controls a synthetic dual-arm training simulator through the Workstation browser.',
          environments: [{ id: 'ws', kind: 'workstation', storage: { ephemeral: true } }],
          answer_format: answerFormat,
        },
        messages: [{ type: 'user_message', message: taskFor(caseId, pendingStart.id), files: pendingStart.files }],
        max_steps: 34,
        max_time_s: 240,
        timezone: 'Europe/London',
        queue: false,
      }, pendingStart.id);
      session = newSession(data, caseId);
      stream = { next: 0, runId: pendingStart.id, fileId: null };
      pendingStart = null;
      return session;
    } catch (error) {
      if (!error.retryStart) pendingStart = null;
      throw error;
    } finally {
      changing = false;
    }
  }

  async function verifyReceipt(fileId, caseId, runId) {
    if (!fileId) return { state: 'missing' };
    try {
      const signal = AbortSignal.timeout(15_000);
      let response = await request(baseUrl + '/files/' + encodeURIComponent(fileId), {
        headers: authHeaders, redirect: 'manual', signal,
      });
      if (response.status === 302) {
        const address = response.headers.get('location');
        const destination = address && URL.canParse(address) ? new URL(address) : null;
        if (destination?.protocol !== 'https:' || !destination.hostname.endsWith('.amazonaws.com')
          || destination.username || destination.password) return { state: 'unavailable' };
        response = await request(destination.href, { redirect: 'error', signal });
      }
      if (response.status === 429) return { state: 'collecting' };
      const result = checkRunRecord(await readSmallRecord(response), caseId, runId);
      return result ? { state: 'verified', ...result } : { state: 'mismatch' };
    } catch {
      return { state: 'unavailable' };
    }
  }

  async function refresh(previous, cursor) {
    const path = '/sessions/' + encodeURIComponent(previous.id) + '/changes?from_index=' + cursor.next + '&limit=100';
    const change = await call(path);
    if (session !== previous || changing) return session;
    const events = change?.new_events ?? [];
    if (!Array.isArray(events) || (events.length && !Number.isInteger(change.first_index))) {
      throw new RequestError(502, 'H Company returned an unreadable activity page.');
    }
    const parsed = captureBrowserEvents(events, previous.caseId);
    const fileId = parsed.fileId ?? cursor.fileId;
    const updated = sessionResult(previous, change?.status ?? previous.status,
      change?.answer, change ? change.error : previous.answer, change?.outcome, change?.metrics?.steps);
    updated.actions = [...previous.actions, ...parsed.actions].slice(-24);
    if (terminal.has(updated.status) && events.length === 0) {
      updated.evidence = await verifyReceipt(fileId, updated.caseId, cursor.runId);
    }
    if (session === previous && !changing) {
      session = updated;
      stream = { runId: cursor.runId, fileId, next: events.length ? change.first_index + events.length : cursor.next };
    }
    return session;
  }

  async function get() {
    if (!session || changing || session.evidence.state !== 'collecting') return session;
    if (reading?.id === session.id) return reading.promise;
    const entry = { id: session.id, promise: refresh(session, stream) };
    reading = entry;
    try {
      return await entry.promise;
    } finally {
      if (reading === entry) reading = null;
    }
  }

  async function stop() {
    if (changing) throw new RequestError(409, 'A session change is already in progress.');
    if (!session || terminal.has(session.status)) return session;
    changing = true;
    try {
      await call('/sessions/' + encodeURIComponent(session.id), 'DELETE');
      session = { ...session, status: 'interrupted' };
      return session;
    } finally {
      changing = false;
    }
  }

  function review(id) {
    if (session?.id !== id || !session?.report?.matchesCase || session.evidence.state !== 'verified') {
      throw new RequestError(409, 'Wait for a matching H report and a verified simulator record.');
    }
    session = { ...session, reviewedAt: session.reviewedAt ?? new Date().toISOString() };
    return session;
  }

  return { config, readiness, start, get, stop, review };
}
