import { DEFAULT_SETTINGS, MESSAGE_TYPES, STORAGE_KEYS } from '../shared/constants.js';
import {
  commitSolutionBundle,
  createRepo,
  listUserRepos,
  rebuildRootReadme,
  verifyToken
} from './github-api.js';

const inFlightTaskSyncs = new Map();

async function getSettings() {
  const data = await chrome.storage.local.get(STORAGE_KEYS.SETTINGS);
  return { ...DEFAULT_SETTINGS, ...(data[STORAGE_KEYS.SETTINGS] || {}) };
}

async function saveSettings(partial) {
  const current = await getSettings();
  const next = { ...current, ...partial };
  await chrome.storage.local.set({ [STORAGE_KEYS.SETTINGS]: next });
  return next;
}

async function getSyncedTasks() {
  const data = await chrome.storage.local.get(STORAGE_KEYS.SYNCED_TASKS);
  return data[STORAGE_KEYS.SYNCED_TASKS] || {};
}

async function getSyncHistory() {
  const data = await chrome.storage.local.get(STORAGE_KEYS.SYNC_HISTORY);
  return Array.isArray(data[STORAGE_KEYS.SYNC_HISTORY]) ? data[STORAGE_KEYS.SYNC_HISTORY] : [];
}

async function computeSha256(text) {
  const bytes = new TextEncoder().encode(text);
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

function isConfigured(settings) {
  return Boolean(
    settings.githubToken?.trim() && settings.githubOwner?.trim() && settings.repoName?.trim()
  );
}

async function handleSyncSolution({ taskData, manual }) {
  if (!taskData?.id || !taskData?.code) {
    throw new Error('Missing problem ID or solution code.');
  }

  const settings = await getSettings();
  if (!isConfigured(settings)) {
    throw new Error('Please connect your GitHub token and repository in EWSkills Sync Settings.');
  }

  const lockKey = String(taskData.id);
  if (inFlightTaskSyncs.has(lockKey)) {
    return inFlightTaskSyncs.get(lockKey);
  }

  const promise = (async () => {
    const codeHash = await computeSha256(taskData.code.trim());
    const syncedTasks = await getSyncedTasks();
    const existing = syncedTasks[lockKey];

    if (!manual && existing && existing.codeHash === codeHash) {
      return {
        ok: true,
        alreadyUpToDate: true,
        githubUrl: existing.githubUrl,
        commitUrl: existing.commitUrl
      };
    }

    const result = await commitSolutionBundle(settings, taskData);

    const record = {
      ...result.manifestEntry,
      codeHash,
      githubUrl: result.githubUrl,
      commitUrl: result.commitUrl,
      commitSha: result.commitSha
    };

    syncedTasks[lockKey] = record;
    await chrome.storage.local.set({ [STORAGE_KEYS.SYNCED_TASKS]: syncedTasks });

    if (!result.alreadyUpToDate) {
      const history = await getSyncHistory();
      const entry = {
        id: record.id,
        title: record.title,
        trackSlug: record.trackSlug,
        trackName: record.trackName,
        difficulty: record.difficulty,
        language: record.language,
        githubUrl: result.githubUrl,
        commitUrl: result.commitUrl,
        committedAt: new Date().toISOString()
      };
      const updatedHistory = [entry, ...history].slice(0, 50);
      await chrome.storage.local.set({ [STORAGE_KEYS.SYNC_HISTORY]: updatedHistory });
    }

    return {
      ok: true,
      alreadyUpToDate: result.alreadyUpToDate,
      githubUrl: result.githubUrl,
      commitUrl: result.commitUrl,
      record
    };
  })();

  inFlightTaskSyncs.set(lockKey, promise);
  try {
    return await promise;
  } finally {
    inFlightTaskSyncs.delete(lockKey);
  }
}

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  const type = message?.type;

  if (type === 'OPEN_OPTIONS') {
    chrome.runtime.openOptionsPage();
    sendResponse({ ok: true });
    return false;
  }

  (async () => {
    try {
      switch (type) {
        case MESSAGE_TYPES.GET_STATE: {
          const [settings, syncedTasks, history] = await Promise.all([
            getSettings(),
            getSyncedTasks(),
            getSyncHistory()
          ]);
          const isExtensionPage = !sender?.tab;
          sendResponse({
            ok: true,
            configured: isConfigured(settings),
            settings: isExtensionPage
              ? settings
              : {
                  githubOwner: settings.githubOwner,
                  repoName: settings.repoName,
                  branch: settings.branch,
                  autoSync: settings.autoSync
                },
            syncedTasks,
            history
          });
          break;
        }

        case MESSAGE_TYPES.SAVE_SETTINGS: {
          const next = await saveSettings(message.payload || {});
          sendResponse({ ok: true, configured: isConfigured(next), settings: next });
          break;
        }

        case MESSAGE_TYPES.VERIFY_GITHUB: {
          const user = await verifyToken(message.payload?.token);
          sendResponse({ ok: true, user });
          break;
        }

        case MESSAGE_TYPES.LIST_REPOS: {
          const repos = await listUserRepos(message.payload?.token);
          sendResponse({ ok: true, repos });
          break;
        }

        case MESSAGE_TYPES.CREATE_REPO: {
          const repo = await createRepo(message.payload?.token, message.payload || {});
          sendResponse({ ok: true, repo });
          break;
        }

        case MESSAGE_TYPES.SYNC_SOLUTION: {
          const result = await handleSyncSolution(message.payload || {});
          sendResponse(result);
          break;
        }

        case MESSAGE_TYPES.REBUILD_README: {
          const settings = await getSettings();
          const result = await rebuildRootReadme(settings);
          sendResponse({ ok: true, result });
          break;
        }

        default:
          sendResponse({ ok: false, error: `Unknown message type: ${type}` });
      }
    } catch (err) {
      sendResponse({ ok: false, error: err?.message || 'Unexpected background error.' });
    }
  })();

  return true;
});
