import { checkRoute, entryFor, leads, mountScene } from './scene.js';
import { bindAgentPanel } from './cloud.js';
import { cases, defaultCase, isCase } from './cases.js';

const byId = (id) => document.getElementById(id);
const params = new URLSearchParams(location.search);
const cloudMode = params.get('mode') === 'agent';
const cloudRun = cloudMode && /^[a-f0-9-]{36}$/u.test(params.get('run') ?? '') ? params.get('run') : null;
const initialCase = isCase(params.get('case')) ? params.get('case') : defaultCase;
const casePicker = byId('case-select');
for (const [id, scenario] of Object.entries(cases)) {
  casePicker.add(new Option(id + ' · ' + scenario.name, id));
}
casePicker.value = initialCase;
const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');
const cursor = byId('controller-cursor');
const buttons = Object.fromEntries(
  ['alternate', 'checks', 'preview', 'move-a', 'move-b', 'hold', 'review', 'reset', 'export', 'open-agent', 'start-local']
    .map((id) => [id, byId(id)]),
);
const armIds = leads.map((lead) => lead.id);
const armOutputs = Object.fromEntries(armIds.map((id) => [id, byId('arm-' + id + '-state')]));
const armProgress = Object.fromEntries(armIds.map((id) => [id, byId('arm-' + id + '-progress')]));
const armPercent = Object.fromEntries(armIds.map((id) => [id, byId('arm-' + id + '-percent')]));
const routeLabels = { clear: 'Clear', blocked: 'Blocked', unchecked: 'Unchecked' };
const armLabels = { parked: 'Parked', moving: 'Moving', held: 'Held', reached: 'Target reached' };
const state = {
  caseId: initialCase,
  obstacle: cases[initialCase].obstacle,
  alternate: false,
  checked: {},
  get route() { return this.alternate ? 'alternate' : 'direct'; },
  get results() { return this.checked[this.route] ?? null; },
  motion: { a: 0, b: 0 },
  activeArms: [],
  heldArms: [],
  get reachedCount() { return armIds.filter((id) => this.motion[id] === 1).length; },
  phase: 'parked',
  view: 'top',
  events: [],
  controller: null,
};

const draw = mountScene(byId('phantom'), () => state);
let frame = 0;

function noClearRoute() {
  return state.checked.direct?.a === 'blocked' && state.checked.alternate?.a === 'blocked';
}

function note(message, source = state.controller ? 'Local controller' : cloudMode ? 'Cloud browser' : 'Console', action) {
  const at = new Date();
  state.events.push({ at: at.toISOString(), source, message, ...(action && { action }) });

  const row = document.createElement('li');
  const time = document.createElement('time');
  time.dateTime = at.toISOString();
  time.textContent = at.toLocaleTimeString('en-GB', { hour12: false });
  const tag = document.createElement('strong');
  tag.className = 'event-source';
  tag.textContent = source;
  const description = document.createElement('span');
  description.textContent = message;
  row.append(time, tag, description);
  byId('events').prepend(row);
}

function armStatus(id) {
  if (state.activeArms.includes(id)) return 'moving';
  if (state.heldArms.includes(id)) return 'held';
  return state.motion[id] === 1 ? 'reached' : 'parked';
}

function availableArms() {
  if (state.activeArms.length || !armIds.every((id) => state.results?.[id] === 'clear')) return [];
  return state.heldArms.length ? state.heldArms : armIds.filter((id) => state.motion[id] < 1);
}

function updateProgress() {
  for (const id of armIds) {
    armProgress[id].value = state.motion[id];
    const percent = Math.floor(state.motion[id] * 100) + '%';
    if (armPercent[id].textContent !== percent) armPercent[id].textContent = percent;
  }
}

function render() {
  const motionLocked = state.phase !== 'parked';
  const clearCount = Object.values(state.results ?? {}).filter((status) => status === 'clear').length;
  byId('check-count').textContent = clearCount + ' / 2 clear';
  byId('route-name-a').textContent = state.alternate ? 'Alternate route' : 'Direct route';

  for (const lead of leads) {
    const status = state.results?.[lead.id] ?? 'unchecked';
    const output = byId('status-' + lead.id);
    output.textContent = routeLabels[status];
    output.dataset.status = status;
  }

  buttons.alternate.textContent = state.alternate ? 'Restore direct for Lead A' : 'Select alternate for Lead A';
  buttons.alternate.disabled = motionLocked;
  buttons.checks.disabled = motionLocked;
  const runInProgress = Boolean(state.controller) || state.phase === 'moving';
  casePicker.disabled = runInProgress;
  buttons['open-agent'].disabled = runInProgress;
  buttons['start-local'].disabled = runInProgress;
  const available = availableArms();
  buttons.preview.disabled = !available.length;
  buttons.preview.hidden = cloudMode || state.phase !== 'parked';
  buttons.hold.hidden = state.phase !== 'moving';
  buttons.review.hidden = cloudMode || state.phase !== 'complete';
  buttons.export.disabled = state.phase !== 'complete' && state.phase !== 'signed-off' && !noClearRoute();
  updateProgress();

  for (const id of armIds) {
    const status = armStatus(id);
    const output = armOutputs[id];
    if (output.dataset.status !== status) {
      output.dataset.status = status;
      output.textContent = armLabels[status];
    }
    buttons['move-' + id].disabled = !available.includes(id);
  }

  byId('target-count').textContent = state.reachedCount + ' / 2 targets';
  const stageState = byId('stage-state');
  stageState.dataset.state = state.phase;
  const stageMessage = ({
    parked: 'ARMS PARKED',
    moving: state.activeArms.length === 1 ? 'ARM ' + state.activeArms[0].toUpperCase() + ' IN MOTION' : 'ARMS IN MOTION',
    held: state.heldArms.length === 1 ? 'ARM ' + state.heldArms[0].toUpperCase() + ' HELD' : 'MOTION HELD',
    partial: 'ONE TARGET REACHED', complete: 'TARGETS REACHED', 'signed-off': 'REHEARSAL SIGNED OFF',
  })[state.phase];
  if (stageState.textContent !== stageMessage) stageState.textContent = stageMessage;

  const feedback = byId('feedback');
  if (!state.results) {
    feedback.textContent = Object.keys(state.checked).length ? 'Route changed. Check both leads again.' : 'Check both routes before previewing motion.';
    feedback.dataset.tone = '';
  } else if (clearCount !== leads.length) {
    if (noClearRoute()) {
      feedback.textContent = 'Both Lead A routes intersect the obstacle. Review the blocked rehearsal.';
    } else {
      feedback.textContent = state.alternate
        ? 'Lead A alternate intersects the obstacle. Try its direct route.'
        : 'Lead A direct intersects the obstacle. Try its alternate route.';
    }
    feedback.dataset.tone = 'alert';
  } else {
    feedback.textContent = 'Both routes clear the simulation obstacle.';
    feedback.dataset.tone = 'success';
  }

  byId('trial-description').textContent = ({
    parked: noClearRoute() ? 'Rehearsal blocked. Both virtual arms remain parked.'
      : clearCount === 2 ? 'Both routes are clear. Command either virtual arm.' : 'A clean route check unlocks the arm controls.',
    moving: state.activeArms.length === 1 ? 'Arm ' + state.activeArms[0].toUpperCase() + ' is following its checked route.'
      : 'Both virtual arms are following their checked routes.',
    held: 'Motion held. Command the held arm to resume.',
    partial: 'One arm reached its target. Command the remaining arm.',
    complete: 'Ready for review. Both virtual targets reached.',
    'signed-off': 'Rehearsal signed off by the operator.',
  })[state.phase];
  draw();
}

function stopController() {
  state.controller?.abort();
  state.controller = null;
  cursor.hidden = true;
}

function resetCase(caseId = state.caseId) {
  cancelAnimationFrame(frame);
  Object.assign(state, {
    caseId, obstacle: cases[caseId].obstacle, alternate: false,
    checked: {}, motion: { a: 0, b: 0 }, activeArms: [], heldArms: [], phase: 'parked', events: [],
  });
  byId('events').replaceChildren();
  note(caseId + ' loaded. Both arms parked.', 'Simulator');
  render();
}

function changeRoute() {
  if (buttons.alternate.disabled) return;
  state.alternate = !state.alternate;
  note(state.alternate ? 'Selected the alternate route for Lead A.' : 'Restored the direct route for Lead A.');
  render();
}

function checkRoutes() {
  if (buttons.checks.disabled) return;
  state.checked[state.route] = Object.fromEntries(leads.map((lead) => [
    lead.id,
    checkRoute(entryFor(lead, state.alternate), lead.target, state.obstacle) ? 'clear' : 'blocked',
  ]));
  note('Checked routes. Lead A ' + state.route + ' ' + state.results.a + '. Lead B ' + state.results.b + '.');
  if (noClearRoute()) note('Rehearsal blocked. Both arms remain parked.', 'Simulator');
  render();
}

function commandArms(requested) {
  const available = availableArms();
  const active = requested.filter((id) => available.includes(id));
  if (!active.length) return;
  const initial = { ...state.motion };
  state.activeArms = active;
  state.heldArms = state.heldArms.filter((id) => !active.includes(id));
  state.phase = 'moving';
  for (const id of active) {
    note('Commanded Arm ' + id.toUpperCase() + ' to its target.', undefined, { type: 'arm-command', arm: id });
  }
  render();

  const start = performance.now();
  const duration = reducedMotion.matches ? 160 : 2450;
  function advance(now) {
    const elapsed = Math.min(1, Math.max(0, (now - start) / duration));
    for (const id of active) state.motion[id] = initial[id] + (1 - initial[id]) * elapsed;
    updateProgress();
    if (elapsed < 1) {
      draw();
      frame = requestAnimationFrame(advance);
      return;
    }
    state.activeArms = [];
    state.phase = state.reachedCount === armIds.length ? 'complete' : state.heldArms.length ? 'held' : 'partial';
    for (const id of active) {
      note('Arm ' + id.toUpperCase() + ' reached its virtual target.', 'Simulator', { type: 'arm-reached', arm: id });
    }
    if (state.phase === 'complete') note('Both virtual targets reached. Ready for operator review.', 'Simulator');
    render();
  }
  frame = requestAnimationFrame(advance);
}

function holdMotion() {
  if (state.phase !== 'moving') return;
  cancelAnimationFrame(frame);
  const controllerWasRunning = Boolean(state.controller);
  stopController();
  state.heldArms.push(...state.activeArms);
  state.activeArms = [];
  state.phase = 'held';
  note(controllerWasRunning ? 'Operator held motion and stopped the local controller.' : 'Motion held.',
    undefined, { type: 'motion-held' });
  render();
}

function signOff() {
  if (cloudMode || state.phase !== 'complete') return;
  state.phase = 'signed-off';
  note('Operator signed off the synthetic rehearsal.');
  render();
}

function exportRecord() {
  const exportData = {
    case: state.caseId,
    simulation: true,
    ...(cloudRun && { cloudRun }),
    routeA: state.route,
    checks: state.results,
    attempts: state.checked,
    targetsReached: state.reachedCount,
    arms: Object.fromEntries(armIds.map((id) => [id, armStatus(id)])),
    result: noClearRoute() ? 'blocked' : 'previewed',
    operatorSignedOff: state.phase === 'signed-off',
    events: state.events,
  };
  const blob = new Blob([JSON.stringify(exportData, null, 2) + '\n'], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = 'cortex-relay-' + state.caseId + '.json';
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function waitForArrival(output, signal) {
  if (signal.aborted || output.dataset.status !== 'moving') {
    return Promise.resolve(!signal.aborted && output.dataset.status === 'reached');
  }

  return new Promise((resolve) => {
    const finish = () => {
      observer.disconnect();
      signal.removeEventListener('abort', finish);
      resolve(!signal.aborted && output.dataset.status === 'reached');
    };
    const observer = new MutationObserver(() => {
      if (output.dataset.status !== 'moving') finish();
    });
    observer.observe(output, { attributes: true, attributeFilter: ['data-status'] });
    signal.addEventListener('abort', finish, { once: true });
  });
}

async function runController() {
  if (state.controller || state.phase === 'moving') return;
  const controller = new AbortController();
  state.controller = controller;
  resetCase();
  note('Local controller started. Reading route checks and virtual arm states.');

  async function press(id) {
    const button = buttons[id];
    if (controller.signal.aborted || button.disabled) return false;
    button.scrollIntoView({ block: 'nearest', behavior: 'instant' });
    const bounds = button.getBoundingClientRect();
    cursor.hidden = false;
    cursor.style.transform = 'translate(' + (bounds.left + 16) + 'px, ' + (bounds.top + 12) + 'px)';
    await wait(650);
    if (controller.signal.aborted || button.disabled) return false;
    button.click();
    return true;
  }

  try {
    if (!await press('checks')) return;
    if (byId('status-a').dataset.status === 'blocked') {
      if (!await press('alternate') || !await press('checks')) return;
    }
    if (buttons['move-a'].disabled || buttons['move-b'].disabled) {
      note('Route checks did not clear both leads. No arm commands issued.');
      return;
    }

    for (const id of armIds) {
      if (!await press('move-' + id)) return;
      if (matchMedia('(max-width: 735px)').matches) {
        byId('phantom').scrollIntoView({ block: 'center', behavior: 'instant' });
      }
      if (!await waitForArrival(armOutputs[id], controller.signal)) return;
      note('Observed Arm ' + id.toUpperCase() + ' report target reached.', undefined, { type: 'arrival-observed', arm: id });
    }
  } finally {
    if (state.controller === controller) {
      stopController();
      render();
    }
  }
}

const actions = { alternate: changeRoute, checks: checkRoutes, preview: () => commandArms(armIds) };
for (const id of armIds) actions['move-' + id] = () => commandArms([id]);
for (const [id, action] of Object.entries(actions)) {
  buttons[id].addEventListener('click', (event) => {
    if (event.isTrusted && state.controller) {
      stopController();
      note('Operator took over the controls.');
    }
    action();
  });
}
buttons.reset.addEventListener('click', () => {
  stopController();
  resetCase();
});
casePicker.addEventListener('change', () => {
  if (!isCase(casePicker.value)) return;
  const url = new URL(location.href);
  url.searchParams.set('case', casePicker.value);
  history.replaceState(null, '', url);
  resetCase(casePicker.value);
});
buttons.hold.addEventListener('click', holdMotion);
buttons.review.addEventListener('click', signOff);
buttons.export.addEventListener('click', exportRecord);

for (const button of document.querySelectorAll('[data-view]')) {
  button.addEventListener('click', () => {
    state.view = button.dataset.view;
    for (const option of document.querySelectorAll('[data-view]')) {
      option.setAttribute('aria-pressed', String(option === button));
    }
    draw();
  });
}

if (cloudMode) {
  buttons['open-agent'].hidden = true;
  buttons['start-local'].hidden = true;
  buttons.reset.hidden = true;
  casePicker.hidden = true;
  byId('remote-case').textContent = initialCase;
  byId('remote-case').hidden = false;
} else {
  buttons['start-local'].addEventListener('click', runController);
  bindAgentPanel(byId('agent-dialog'), buttons['open-agent'], () => state.caseId);
}
resetCase();
