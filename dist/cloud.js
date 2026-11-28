const retryDelay = 15_000;
const terminal = new Set(['completed', 'failed', 'timed_out', 'interrupted', 'idle', 'canceled']);

export function bindAgentPanel(dialog, opener, selectedCase) {
  const start = dialog.querySelector('#start-h');
  const stop = dialog.querySelector('#stop-h');
  const watch = dialog.querySelector('#h-view');
  const answer = dialog.querySelector('#h-answer');
  const status = dialog.querySelector('#h-status');
  const handoff = dialog.querySelector('#h-handoff');
  const result = dialog.querySelector('#h-result');
  const counts = dialog.querySelector('#h-counts');
  const summary = dialog.querySelector('#h-summary');
  const reviewStatus = dialog.querySelector('#h-review-status');
  const review = dialog.querySelector('#review-h');
  const setupButton = dialog.querySelector('#check-h-setup');
  const setupResults = dialog.querySelector('#h-setup-results');
  const evidence = dialog.querySelector('#h-run-evidence');
  const actionList = dialog.querySelector('#h-actions');
  const recordStatus = dialog.querySelector('#h-record-status');
  const commandList = dialog.querySelector('#h-record-commands');
  const caseLabel = dialog.querySelector('#agent-case');
  const readiness = document.getElementById('h-readiness');
  let configured = false;
  let busy = false;
  let current = null;
  let timer;

  async function api(path, method = 'GET') {
    const response = await fetch('/api/' + path, { method, headers: { 'X-Cortex-Relay': '1' } });
    if (!response.headers.get('content-type')?.includes('application/json')) {
      throw new Error('Open the local server to connect H Company.');
    }
    const data = await response.json();
    if (!response.ok) throw new Error(data.error ?? 'The H Company request failed.');
    return data;
  }

  function updateControls() {
    const active = current && !terminal.has(current.status);
    start.disabled = busy || !configured || Boolean(active);
    stop.hidden = !active;
    stop.disabled = busy;
    review.disabled = busy || !current?.report?.matchesCase || current.evidence?.state !== 'verified' || Boolean(current?.reviewedAt);
  }

  function renderList(list, messages) {
    list.replaceChildren(...messages.map((message) => {
      const item = document.createElement('li');
      item.textContent = message;
      return item;
    }));
    list.hidden = messages.length === 0;
  }

  function show(run) {
    current = run;
    watch.hidden = !run.viewUrl;
    if (run.viewUrl) watch.href = run.viewUrl;
    const steps = typeof run.steps === 'number' ? ' · ' + run.steps + ' steps' : '';
    const outcome = run.outcome ? ' · ' + run.outcome : '';
    status.textContent = (run.caseId ? run.caseId + ' · ' : '') + 'H session ' + run.status.replaceAll('_', ' ') + outcome + steps;
    status.dataset.tone = run.outcome === 'success' ? 'success' : run.status === 'failed' ? 'alert' : '';
    answer.hidden = !run.answer;
    answer.textContent = run.answer ?? '';
    evidence.hidden = !run.evidence;
    if (run.evidence) {
      const recordMessages = {
        collecting: 'Waiting for the record exported by the Workstation browser.',
        verified: 'The exported simulator record matches this session and case.',
        missing: 'The Workstation did not attach its simulator record. Open Agent View for the browser replay.',
        mismatch: 'The exported record does not match the case or expected arm sequence.',
        unavailable: 'Could not retrieve the simulator record. Open Agent View for the browser replay.',
      };
      renderList(actionList, (run.actions ?? []).slice(-5));
      recordStatus.textContent = recordMessages[run.evidence.state];
      recordStatus.dataset.tone = run.evidence.state === 'verified' ? 'success' : run.evidence.state === 'collecting' ? '' : 'alert';
      renderList(commandList, run.evidence.commands ?? []);
    }
    handoff.hidden = !run.report;
    if (run.report) {
      const labels = { ready_for_review: 'Ready for review', blocked: 'Rehearsal blocked', incomplete: 'Incomplete run' };
      result.textContent = 'Agent reported ' + labels[run.report.result].toLowerCase();
      counts.textContent = run.report.caseId + ' · Lead A ' + run.report.routeA + ' · '
        + run.report.clearLeads + '/2 clear · ' + run.report.targetsReached + '/2 targets · Arm A '
        + run.report.arms.a + ' · Arm B ' + run.report.arms.b;
      summary.textContent = run.report.summary;
      reviewStatus.textContent = run.reviewedAt ? 'Cloud report reviewed.' : run.report.matchesCase
        ? run.evidence?.state === 'verified' ? 'Report and simulator record agree. Ready for review.'
          : 'Reported result matches the case checks. Review requires the simulator record.'
        : 'Reported result needs investigation. Open Agent View to inspect the run.';
      reviewStatus.dataset.tone = run.report.matchesCase ? 'success' : 'alert';
    }
    updateControls();
  }

  function report(error) {
    status.textContent = error.message;
    status.dataset.tone = 'alert';
  }

  function needsPoll() {
    return current && (!terminal.has(current.status) || current.evidence?.state === 'collecting');
  }

  function schedulePoll() {
    clearTimeout(timer);
    if (!busy && needsPoll()) timer = setTimeout(poll, retryDelay);
  }

  async function poll() {
    if (busy || !needsPoll()) return;
    const id = current.id;
    try {
      const run = await api('session');
      if (!busy && current?.id === id && run?.id === id) show(run);
    } catch (error) {
      if (!busy) report(error);
    } finally {
      if (current?.id === id) schedulePoll();
    }
  }

  async function refreshConfig() {
    if (busy) return;
    try {
      const config = await api('config');
      configured = config.configured;
      readiness.textContent = configured ? 'H configured' : 'H setup required';
      if (config.session) {
        show(config.session);
        schedulePoll();
      } else {
        current = null;
        handoff.hidden = true;
        watch.hidden = true;
        answer.hidden = true;
        evidence.hidden = true;
        status.textContent = configured ? 'Ready to start a Workstation session.' : config.message;
        status.dataset.tone = '';
      }
    } catch (error) {
      configured = false;
      readiness.textContent = 'H setup unavailable';
      report(error);
    }
    readiness.hidden = false;
    readiness.dataset.ready = String(configured);
    updateControls();
  }

  opener.addEventListener('click', () => {
    if (caseLabel.textContent !== selectedCase()) setupResults.hidden = true;
    caseLabel.textContent = selectedCase();
    dialog.showModal();
    refreshConfig();
  });

  setupButton.addEventListener('click', async () => {
    const caseId = selectedCase();
    setupButton.disabled = true;
    setupButton.textContent = 'Checking H setup…';
    setupResults.hidden = true;
    try {
      const checks = await api('readiness?case=' + encodeURIComponent(caseId));
      if (selectedCase() !== caseId) return;
      setupResults.replaceChildren(...[['H Agents API', checks.agent], ['Simulator bundle', checks.bundle]].map(([label, check]) => {
        const item = document.createElement('li');
        item.dataset.state = check.state;
        item.textContent = label + ' · ' + check.message;
        return item;
      }));
      setupResults.hidden = false;
    } catch (error) {
      report(error);
    } finally {
      setupButton.textContent = 'Check H setup';
      setupButton.disabled = false;
    }
  });

  start.addEventListener('click', async () => {
    busy = true;
    clearTimeout(timer);
    updateControls();
    status.dataset.tone = '';
    status.textContent = 'Sending the simulator files and starting H Workstation…';
    try {
      show(await api('session?case=' + encodeURIComponent(selectedCase()), 'POST'));
    } catch (error) {
      report(error);
    } finally {
      busy = false;
      updateControls();
      schedulePoll();
    }
  });

  stop.addEventListener('click', async () => {
    busy = true;
    clearTimeout(timer);
    updateControls();
    try {
      show(await api('session', 'DELETE'));
    } catch (error) {
      report(error);
    } finally {
      busy = false;
      updateControls();
      schedulePoll();
    }
  });

  review.addEventListener('click', async () => {
    if (!current) return;
    busy = true;
    updateControls();
    try {
      show(await api('session/review?id=' + encodeURIComponent(current.id), 'POST'));
    } catch (error) {
      report(error);
    } finally {
      busy = false;
      updateControls();
    }
  });

  refreshConfig();
}
