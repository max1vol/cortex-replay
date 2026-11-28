import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createAgentService } from '../agent.mjs';
import { expectedCase } from '../agent-evidence.mjs';

const hApi = 'https://agp.eu.hcompany.ai/api/v2';
const receiptUrl = 'https://fixture.s3.eu-west-1.amazonaws.com/record?signature=fixture';
const files = ['index.html', 'styles.css', 'app.js', 'scene.js', 'cases.js', 'cloud.js', 'phantom.webp'];

function reportFor(id) {
  const expected = expectedCase(id);
  const count = id === 'SIM-014' ? String : Number;
  return {
    case_id: id,
    result: expected.reachesTargets ? 'ready_for_review' : 'blocked',
    lead_a_route: expected.routeA,
    clear_leads: count(expected.clearLeads),
    targets_reached: count(expected.reachesTargets ? 2 : 0),
    arm_a_state: expected.reachesTargets ? 'reached' : 'parked',
    arm_b_state: expected.reachesTargets ? 'reached' : 'parked',
    summary: 'Fixture report for ' + id,
  };
}

function recordFor(id, runId, reverse) {
  const expected = expectedCase(id);
  const arm = expected.reachesTargets ? 'reached' : 'parked';
  const events = (expected.reachesTargets ? (reverse ? ['b', 'a'] : ['a', 'b']) : []).flatMap((id) => [
    { source: 'Cloud browser', action: { type: 'arm-command', arm: id } },
    { source: 'Simulator', action: { type: 'arm-reached', arm: id } },
  ]);
  return {
    case: id,
    cloudRun: runId,
    simulation: true,
    operatorSignedOff: false,
    result: expected.reachesTargets ? 'previewed' : 'blocked',
    routeA: expected.routeA,
    checks: expected.checks,
    attempts: { direct: expected.direct, alternate: expected.alternate },
    targetsReached: expected.reachesTargets ? 2 : 0,
    arms: { a: arm, b: arm },
    events,
  };
}

function fixture(id, { reverse = false, retry = false } = {}) {
  let record;
  const launchIds = [];
  const requestedIndexes = [];
  const request = async (address, options) => {
    const url = new URL(address);
    if (address === hApi + '/agents?size=1') return Response.json({ items: [] });
    if (address === hApi + '/sessions') {
      assert.equal(options.method, 'POST');
      const body = JSON.parse(options.body);
      const message = body.messages[0];
      assert.deepEqual(body.agent.environments, [{ id: 'ws', kind: 'workstation', storage: { ephemeral: true } }]);
      assert(body.agent.answer_format.required.includes('arm_a_state'));
      assert.deepEqual(message.files.map((file) => file.name), files);
      assert(message.files.every((file) => file.type === 'base64' && file.source.length > 0));
      assert.match(message.message, /use Chrome screenshots and ordinary visible clicks/);
      const run = message.message.match(/\?mode=agent&case=(SIM-\d+)&run=([a-f0-9-]{36})/u);
      assert.equal(run[1], id);
      assert.equal(run[2], options.headers['Idempotency-Key']);
      launchIds.push(run[2]);
      if (retry && launchIds.length === 1) throw new Error('Connection interrupted');
      record = recordFor(id, run[2], reverse);
      return Response.json({ id: 'fixture-run', status: { status: 'pending' } }, { status: 201 });
    }
    if (url.pathname === '/api/v2/sessions/fixture-run/changes') {
      const index = Number(url.searchParams.get('from_index'));
      requestedIndexes.push(index);
      if (index === 0) return Response.json({
        status: 'completed', answer: reportFor(id), first_index: 0, metrics: { steps: 9 },
        new_events: [{ type: 'AgentEvent', data: { kind: 'tool_result', tool_req: { tool_name: 'click_web' } } }],
      });
      if (index === 1) return Response.json({
        status: 'completed', answer: null, first_index: 1,
        new_events: [{ type: 'AttachmentEvent', data: {
          origin: 'agent', name: 'cortex-relay-' + id + '.json', file_id: 'record-file', size_bytes: 500,
        } }],
      });
      return new Response(null, { status: 204 });
    }
    if (address === hApi + '/files/record-file') {
      assert.equal(options.redirect, 'manual');
      assert.equal(options.headers.Authorization, 'Bearer fixture-key');
      return new Response(null, { status: 302, headers: { Location: receiptUrl } });
    }
    assert.equal(address, receiptUrl);
    assert.equal(options.headers, undefined);
    return Response.json(record);
  };
  return { service: createAgentService({ key: 'fixture-key', request }), launchIds, requestedIndexes };
}

for (const id of ['SIM-014', 'SIM-015', 'SIM-016']) {
  test(id + ' uses Workstation and verifies the exported browser record', async () => {
    const { service, requestedIndexes } = fixture(id);
    const setup = await service.readiness(id);
    assert.equal(setup.agent.state, 'ready');
    assert.equal(setup.bundle.state, 'ready');
    assert.equal((await service.start(id)).status, 'pending');
    assert.equal((await service.get()).evidence.state, 'collecting');
    assert.throws(() => service.review('fixture-run'), { status: 409 });
    assert.equal((await service.get()).evidence.state, 'collecting');
    const complete = await service.get();
    assert.deepEqual(requestedIndexes, [0, 1, 2]);
    assert(complete.report.matchesCase);
    assert.equal(typeof complete.report.targetsReached, 'number');
    assert.deepEqual(complete.actions, ['Clicked in the browser', 'Received the simulator record']);
    assert.equal(complete.evidence.state, 'verified');
    assert.equal(complete.evidence.commands.length, id === 'SIM-016' ? 0 : 4);
    assert(service.review('fixture-run').reviewedAt);
  });
}

test('a launch retry keeps its run association and a contradictory sequence cannot be reviewed', async () => {
  const { service, launchIds } = fixture('SIM-015', { reverse: true, retry: true });
  await assert.rejects(service.start('SIM-015'), { status: 502 });
  await assert.rejects(service.start('SIM-014'), { status: 409 });
  await service.start('SIM-015');
  assert.equal(launchIds.length, 2);
  assert.equal(launchIds[0], launchIds[1]);
  await service.get();
  await service.get();
  assert.equal((await service.get()).evidence.state, 'mismatch');
  assert.throws(() => service.review('fixture-run'), { status: 409 });
});

test('without a key, setup checks the local bundle and sends no H request', async () => {
  const service = createAgentService({ request: () => assert.fail('unexpected H request') });
  const setup = await service.readiness('SIM-014');
  assert.equal(setup.agent.state, 'missing');
  assert.equal(setup.bundle.state, 'ready');
  await assert.rejects(service.start('SIM-014'), { status: 503 });
});
