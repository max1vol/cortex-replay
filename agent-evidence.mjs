import { cases } from './dist/cases.js';
import { checkRoute, leads } from './dist/scene.js';

export const simulatorVersion = 'h-control-evidence-v1';
export const recordLimit = 24_000;

const browserActions = Object.freeze({
  click_web: 'Clicked in the browser',
  wait_web: 'Waited for the simulator',
  scroll_web: 'Scrolled the browser',
  press_keys_web: 'Used a browser key',
  list_files_web: 'Checked browser downloads',
  share_files_web: 'Shared a browser download',
});

export function expectedCase(caseId) {
  const obstacle = cases[caseId].obstacle;
  const [leadA, leadB] = leads;
  const value = (entry, target) => checkRoute(entry, target, obstacle) ? 'clear' : 'blocked';
  const b = value(leadB.direct, leadB.target);
  const direct = { a: value(leadA.direct, leadA.target), b };
  const alternate = { a: value(leadA.alternate, leadA.target), b };
  const routeA = direct.a === 'clear' ? 'direct' : 'alternate';
  const checks = routeA === 'direct' ? direct : alternate;
  const clearLeads = Object.values(checks).filter((state) => state === 'clear').length;
  return { direct, alternate, routeA, checks, clearLeads, reachesTargets: clearLeads === leads.length };
}

export function captureBrowserEvents(events, caseId) {
  const actions = [];
  let fileId;
  for (const event of events) {
    const data = event?.data;
    const tool = data?.tool_req?.tool_name;
    if (event?.type === 'RunnerSessionEvent' && data?.kind === 'workstation') actions.push('Workstation connected');
    if (event?.type === 'AgentEvent' && data?.kind === 'observation_event' && data.type === 'web'
      && typeof data.metadata?.url === 'string' && data.metadata.url.startsWith('http://127.0.0.1:4173/')) {
      actions.push('Observed the simulator in Chrome');
    }
    if (event?.type === 'AgentEvent' && data?.kind === 'tool_result' && typeof tool === 'string' && Object.hasOwn(browserActions, tool)) {
      actions.push(browserActions[tool]);
    }
    if (event?.type === 'AttachmentEvent' && data?.origin === 'agent'
      && data.name === 'cortex-relay-' + caseId + '.json'
      && typeof data.file_id === 'string' && data.file_id.length > 0 && data.file_id.length <= 256
      && Number.isInteger(data.size_bytes) && data.size_bytes > 0 && data.size_bytes <= recordLimit) {
      fileId = data.file_id;
      actions.push('Received the simulator record');
    }
  }
  return { actions, fileId };
}

export function checkRunRecord(record, caseId, runId) {
  const expected = expectedCase(caseId);
  const status = expected.reachesTargets ? 'reached' : 'parked';
  const checksMatch = (candidate, planned) => candidate?.a === planned.a && candidate?.b === planned.b;
  if (record?.case !== caseId || record?.cloudRun !== runId || record?.simulation !== true
    || record?.operatorSignedOff !== false || record?.routeA !== expected.routeA
    || record.result !== (expected.reachesTargets ? 'previewed' : 'blocked')
    || record.targetsReached !== (expected.reachesTargets ? 2 : 0)
    || record.arms?.a !== status || record.arms?.b !== status
    || !checksMatch(record.checks, expected.checks) || !checksMatch(record.attempts?.direct, expected.direct)
    || (expected.routeA === 'alternate' && !checksMatch(record.attempts?.alternate, expected.alternate))
    || !Array.isArray(record.events)) return null;

  const moves = record.events.filter((event) => ['arm-command', 'arm-reached'].includes(event?.action?.type));
  const sequence = moves.map((event) => [event.source, event.action.type, event.action.arm].join('/'));
  const plannedSequence = expected.reachesTargets ? [
    'Cloud browser/arm-command/a', 'Simulator/arm-reached/a',
    'Cloud browser/arm-command/b', 'Simulator/arm-reached/b',
  ] : [];
  if (sequence.length !== plannedSequence.length || sequence.some((entry, i) => entry !== plannedSequence[i])) return null;

  return {
    commands: expected.reachesTargets ? ['Arm A commanded', 'Arm A reached its target', 'Arm B commanded', 'Arm B reached its target'] : [],
    targets: record.targetsReached,
  };
}
