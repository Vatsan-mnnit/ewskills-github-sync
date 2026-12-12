import { LANGUAGE_LABELS, MESSAGE_TYPES, TRACK_LABELS } from '../shared/constants.js';

const el = {
  copyRepoBtn: document.getElementById('copy-repo-btn'),
  openOptionsBtn: document.getElementById('open-options-btn'),
  setupBanner: document.getElementById('setup-banner'),
  setupNowBtn: document.getElementById('setup-now-btn'),
  repoBar: document.getElementById('repo-bar'),
  repoLink: document.getElementById('repo-link'),
  repoLabel: document.getElementById('repo-label'),
  autosyncToggle: document.getElementById('autosync-toggle'),
  activeTaskCard: document.getElementById('active-task-card'),
  nonTaskCard: document.getElementById('non-task-card'),
  taskSyncBadge: document.getElementById('task-sync-badge'),
  taskTitle: document.getElementById('task-title'),
  taskTrack: document.getElementById('task-track'),
  taskDifficulty: document.getElementById('task-difficulty'),
  taskLanguage: document.getElementById('task-language'),
  commitNowBtn: document.getElementById('commit-now-btn'),
  taskGithubLink: document.getElementById('task-github-link'),
  taskFeedback: document.getElementById('task-feedback'),
  totalSolved: document.getElementById('total-solved'),
  easyCount: document.getElementById('easy-count'),
  mediumCount: document.getElementById('medium-count'),
  hardCount: document.getElementById('hard-count'),
  trackChips: document.getElementById('track-chips'),
  historyList: document.getElementById('history-list'),
  emptyHistory: document.getElementById('empty-history')
};

let currentTabId = null;
let currentRepoUrl = '';

function openOptions() {
  chrome.runtime.openOptionsPage();
}

el.openOptionsBtn.addEventListener('click', openOptions);
el.setupNowBtn.addEventListener('click', openOptions);

el.copyRepoBtn.addEventListener('click', async () => {
  if (!currentRepoUrl) return;
  try {
    await navigator.clipboard.writeText(currentRepoUrl);
    el.copyRepoBtn.textContent = 'Copied!';
    setTimeout(() => {
      el.copyRepoBtn.textContent = 'Copy URL';
    }, 1800);
  } catch {
    el.copyRepoBtn.textContent = 'Failed';
  }
});

el.autosyncToggle.addEventListener('change', async () => {
  await chrome.runtime.sendMessage({
    type: MESSAGE_TYPES.SAVE_SETTINGS,
    payload: { autoSync: el.autosyncToggle.checked }
  });
});

function setFeedback(text, variant) {
  el.taskFeedback.textContent = text;
  el.taskFeedback.className = `feedback ${variant}`;
  el.taskFeedback.hidden = !text;
}

function renderStats(syncedTasks) {
  const items = Object.values(syncedTasks || {});
  el.totalSolved.textContent = String(items.length);

  let easy = 0;
  let medium = 0;
  let hard = 0;
  const trackCounts = {};

  for (const item of items) {
    const d = String(item.difficulty || 'medium').toLowerCase();
    if (d === 'easy') easy += 1;
    else if (d === 'hard') hard += 1;
    else medium += 1;

    const label = TRACK_LABELS[item.trackSlug] || item.trackName || item.trackSlug || 'General';
    trackCounts[label] = (trackCounts[label] || 0) + 1;
  }

  el.easyCount.textContent = String(easy);
  el.mediumCount.textContent = String(medium);
  el.hardCount.textContent = String(hard);

  el.trackChips.innerHTML = '';
  for (const [track, count] of Object.entries(trackCounts).sort((a, b) => b[1] - a[1])) {
    const chip = document.createElement('span');
    chip.className = 'track-chip';
    chip.textContent = `${track}: ${count}`;
    el.trackChips.appendChild(chip);
  }
}

function renderHistory(history) {
  const items = Array.isArray(history) ? history.slice(0, 12) : [];
  el.historyList.innerHTML = '';
  el.emptyHistory.hidden = items.length > 0;

  for (const item of items) {
    const li = document.createElement('li');
    li.className = 'history-item';

    const info = document.createElement('div');
    info.className = 'history-info';

    const title = document.createElement('span');
    title.className = 'history-title';
    title.textContent = `#${item.id} ${item.title}`;

    const sub = document.createElement('span');
    sub.className = 'history-sub';
    const dateStr = item.committedAt ? new Date(item.committedAt).toLocaleDateString() : '';
    const trackLabel = TRACK_LABELS[item.trackSlug] || item.trackName || item.trackSlug;
    sub.textContent = `${trackLabel} • ${dateStr}`;

    info.append(title, sub);

    const link = document.createElement('a');
    link.className = 'history-link';
    link.href = item.githubUrl || item.commitUrl || '#';
    link.target = '_blank';
    link.rel = 'noopener noreferrer';
    link.textContent = 'View ↗';

    li.append(info, link);
    el.historyList.appendChild(li);
  }
}

async function loadPopup() {
  const stateRes = await chrome.runtime.sendMessage({ type: MESSAGE_TYPES.GET_STATE });
  if (!stateRes?.ok) return;

  const { configured, settings, syncedTasks, history } = stateRes;

  el.setupBanner.hidden = configured;
  el.repoBar.hidden = !configured;
  el.copyRepoBtn.hidden = !configured;

  if (configured) {
    currentRepoUrl = `https://github.com/${settings.githubOwner}/${settings.repoName}`;
    el.repoLink.href = currentRepoUrl;
    el.repoLabel.textContent = `${settings.githubOwner}/${settings.repoName}`;
    el.autosyncToggle.checked = settings.autoSync !== false;
  }

  renderStats(syncedTasks);
  renderHistory(history);

  // Inspect active tab for an EWskills task
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  if (!tab?.id || !tab.url || !/^https:\/\/(www\.)?ewskills\.com\/task\//i.test(tab.url)) {
    el.activeTaskCard.hidden = true;
    el.nonTaskCard.hidden = false;
    return;
  }

  currentTabId = tab.id;
  try {
    const taskRes = await chrome.tabs.sendMessage(tab.id, { type: MESSAGE_TYPES.GET_CURRENT_TASK });
    if (!taskRes?.ok || !taskRes.taskData) {
      el.activeTaskCard.hidden = true;
      el.nonTaskCard.hidden = false;
      return;
    }

    const task = taskRes.taskData;
    const synced = syncedTasks?.[task.id];

    el.activeTaskCard.hidden = false;
    el.nonTaskCard.hidden = true;

    el.taskTitle.textContent = `${task.id}. ${task.title}`;
    el.taskTrack.textContent = TRACK_LABELS[task.trackSlug] || task.trackName;
    el.taskDifficulty.textContent =
      task.difficulty.charAt(0).toUpperCase() + task.difficulty.slice(1);
    const langLabel =
      LANGUAGE_LABELS[task.language] || String(task.language || 'C').toUpperCase();
    el.taskLanguage.textContent = task.standard ? `${langLabel} (${task.standard})` : langLabel;

    if (synced) {
      el.taskSyncBadge.textContent = 'Synced';
      el.taskSyncBadge.className = 'pill pill-synced';
      el.commitNowBtn.textContent = 'Re-Commit Solution';
      el.taskGithubLink.href = synced.githubUrl;
      el.taskGithubLink.hidden = false;
    } else {
      el.taskSyncBadge.textContent = 'Not Synced';
      el.taskSyncBadge.className = 'pill pill-idle';
      el.commitNowBtn.textContent = 'Commit Solution to GitHub';
      el.taskGithubLink.hidden = true;
    }

    el.commitNowBtn.disabled = !configured;
  } catch {
    el.activeTaskCard.hidden = true;
    el.nonTaskCard.hidden = false;
  }
}

el.commitNowBtn.addEventListener('click', async () => {
  if (!currentTabId) return;
  el.commitNowBtn.disabled = true;
  el.commitNowBtn.textContent = 'Committing...';
  setFeedback('', '');

  try {
    const res = await chrome.tabs.sendMessage(currentTabId, {
      type: MESSAGE_TYPES.TRIGGER_MANUAL_SYNC
    });
    if (!res?.ok) {
      throw new Error(res?.error || 'Failed to commit solution.');
    }
    setFeedback(
      res.alreadyUpToDate ? 'Already up to date on GitHub.' : 'Committed cleanly to GitHub!',
      'success'
    );
    await loadPopup();
  } catch (err) {
    setFeedback(err.message || 'Commit failed.', 'error');
    el.commitNowBtn.disabled = false;
    el.commitNowBtn.textContent = 'Commit Solution to GitHub';
  }
});

loadPopup();
