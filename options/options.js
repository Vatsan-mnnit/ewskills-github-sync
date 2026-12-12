import { DEFAULT_SETTINGS, MESSAGE_TYPES, STORAGE_KEYS } from '../shared/constants.js';

const el = {
  openRepoHeader: document.getElementById('open-repo-header'),
  tokenInput: document.getElementById('github-token'),
  toggleTokenBtn: document.getElementById('toggle-token-btn'),
  verifyTokenBtn: document.getElementById('verify-token-btn'),
  userBadge: document.getElementById('user-badge'),
  userAvatar: document.getElementById('user-avatar'),
  userName: document.getElementById('user-name'),
  authStatus: document.getElementById('auth-status'),
  repoSelect: document.getElementById('repo-select'),
  repoNameInput: document.getElementById('repo-name'),
  newRepoPrivate: document.getElementById('new-repo-private'),
  createRepoBtn: document.getElementById('create-repo-btn'),
  branchInput: document.getElementById('branch-name'),
  repoStatus: document.getElementById('repo-status'),
  autoSync: document.getElementById('auto-sync'),
  includeReadme: document.getElementById('include-readme'),
  includeTestbench: document.getElementById('include-testbench'),
  folderLayout: document.getElementById('folder-layout'),
  commitTemplate: document.getElementById('commit-template'),
  saveSettingsBtn: document.getElementById('save-settings-btn'),
  saveStatus: document.getElementById('save-status'),
  rebuildReadmeBtn: document.getElementById('rebuild-readme-btn'),
  clearCacheBtn: document.getElementById('clear-cache-btn'),
  maintStatus: document.getElementById('maint-status')
};

let verifiedUser = null;

function setStatus(node, text, variant = 'info') {
  node.textContent = text;
  node.className = `status-msg ${node.classList.contains('inline') ? 'inline ' : ''}${variant}`;
  node.hidden = !text;
}

el.toggleTokenBtn.addEventListener('click', () => {
  const isPassword = el.tokenInput.type === 'password';
  el.tokenInput.type = isPassword ? 'text' : 'password';
  el.toggleTokenBtn.textContent = isPassword ? 'Hide' : 'Show';
});

async function loadRepositories(token, selectedRepoName = '') {
  const res = await chrome.runtime.sendMessage({
    type: MESSAGE_TYPES.LIST_REPOS,
    payload: { token }
  });
  if (!res?.ok) throw new Error(res?.error || 'Could not load repositories.');

  el.repoSelect.innerHTML = '<option value="">-- Select a repository --</option>';
  for (const repo of res.repos || []) {
    const opt = document.createElement('option');
    opt.value = repo.name;
    opt.dataset.branch = repo.defaultBranch || 'main';
    opt.textContent = `${repo.fullName}${repo.private ? ' (Private)' : ' (Public)'}`;
    if (repo.name === selectedRepoName) opt.selected = true;
    el.repoSelect.appendChild(opt);
  }
}

el.repoSelect.addEventListener('change', () => {
  const selectedOption = el.repoSelect.selectedOptions[0];
  if (!selectedOption?.value) return;
  el.repoNameInput.value = selectedOption.value;
  if (selectedOption.dataset.branch) {
    el.branchInput.value = selectedOption.dataset.branch;
  }
});

async function verifyAndLoadRepos(silent = false) {
  const token = el.tokenInput.value.trim();
  if (!token) {
    if (!silent) setStatus(el.authStatus, 'Enter your GitHub Personal Access Token first.', 'error');
    return;
  }

  el.verifyTokenBtn.disabled = true;
  el.verifyTokenBtn.textContent = 'Verifying...';
  if (!silent) setStatus(el.authStatus, '', 'info');

  try {
    const res = await chrome.runtime.sendMessage({
      type: MESSAGE_TYPES.VERIFY_GITHUB,
      payload: { token }
    });
    if (!res?.ok) throw new Error(res?.error || 'Token verification failed.');

    verifiedUser = res.user;
    el.userAvatar.src = verifiedUser.avatarUrl;
    el.userName.textContent = `@${verifiedUser.login}`;
    el.userBadge.hidden = false;

    await loadRepositories(token, el.repoNameInput.value.trim());

    if (!silent) {
      setStatus(el.authStatus, `Verified GitHub account @${verifiedUser.login}.`, 'success');
    }
    updateHeaderRepoLink();
  } catch (err) {
    verifiedUser = null;
    el.userBadge.hidden = true;
    setStatus(el.authStatus, err.message || 'Verification failed.', 'error');
  } finally {
    el.verifyTokenBtn.disabled = false;
    el.verifyTokenBtn.textContent = 'Verify Token';
  }
}

el.verifyTokenBtn.addEventListener('click', () => verifyAndLoadRepos(false));

el.createRepoBtn.addEventListener('click', async () => {
  const token = el.tokenInput.value.trim();
  const name = el.repoNameInput.value.trim() || 'ewskills-solutions';
  if (!token) {
    setStatus(el.repoStatus, 'Enter and verify your GitHub token before creating a repository.', 'error');
    return;
  }

  el.createRepoBtn.disabled = true;
  el.createRepoBtn.textContent = 'Creating...';
  setStatus(el.repoStatus, '', 'info');

  try {
    const res = await chrome.runtime.sendMessage({
      type: MESSAGE_TYPES.CREATE_REPO,
      payload: {
        token,
        name,
        isPrivate: el.newRepoPrivate.checked
      }
    });
    if (!res?.ok) throw new Error(res?.error || 'Could not create repository.');

    el.repoNameInput.value = res.repo.name;
    el.branchInput.value = res.repo.defaultBranch || 'main';
    await loadRepositories(token, res.repo.name);
    await saveCurrentSettings(true);
    setStatus(
      el.repoStatus,
      `Created repository ${res.repo.fullName} and selected it!`,
      'success'
    );
  } catch (err) {
    setStatus(el.repoStatus, err.message || 'Failed to create repository.', 'error');
  } finally {
    el.createRepoBtn.disabled = false;
    el.createRepoBtn.textContent = 'Create New Repository';
  }
});

function updateHeaderRepoLink() {
  const owner = verifiedUser?.login;
  const repo = el.repoNameInput.value.trim();
  if (owner && repo) {
    el.openRepoHeader.href = `https://github.com/${owner}/${repo}`;
    el.openRepoHeader.hidden = false;
  } else {
    el.openRepoHeader.hidden = true;
  }
}

async function saveCurrentSettings(quiet = false) {
  const token = el.tokenInput.value.trim();
  if (token && !verifiedUser) {
    await verifyAndLoadRepos(true);
  }

  const payload = {
    githubToken: token,
    githubOwner: verifiedUser?.login || '',
    githubAvatarUrl: verifiedUser?.avatarUrl || '',
    repoName: el.repoNameInput.value.trim() || DEFAULT_SETTINGS.repoName,
    branch: el.branchInput.value.trim() || DEFAULT_SETTINGS.branch,
    autoSync: el.autoSync.checked,
    includeProblemReadme: el.includeReadme.checked,
    includeTestbench: el.includeTestbench.checked,
    folderLayout: el.folderLayout.value,
    commitTemplate: el.commitTemplate.value.trim() || DEFAULT_SETTINGS.commitTemplate
  };

  const res = await chrome.runtime.sendMessage({
    type: MESSAGE_TYPES.SAVE_SETTINGS,
    payload
  });

  if (!res?.ok) {
    if (!quiet) setStatus(el.saveStatus, res?.error || 'Failed to save settings.', 'error');
    return;
  }

  updateHeaderRepoLink();
  if (!quiet) {
    setStatus(el.saveStatus, 'Settings saved!', 'success');
    setTimeout(() => setStatus(el.saveStatus, '', 'info'), 3000);
  }
}

el.saveSettingsBtn.addEventListener('click', () => saveCurrentSettings(false));

el.rebuildReadmeBtn.addEventListener('click', async () => {
  el.rebuildReadmeBtn.disabled = true;
  setStatus(el.maintStatus, 'Rebuilding portfolio README.md on GitHub...', 'info');
  try {
    const res = await chrome.runtime.sendMessage({ type: MESSAGE_TYPES.REBUILD_README });
    if (!res?.ok) throw new Error(res?.error || 'Failed to rebuild README.');
    setStatus(el.maintStatus, 'Portfolio README.md rebuilt on GitHub!', 'success');
  } catch (err) {
    setStatus(el.maintStatus, err.message || 'Rebuild failed.', 'error');
  } finally {
    el.rebuildReadmeBtn.disabled = false;
  }
});

el.clearCacheBtn.addEventListener('click', async () => {
  await chrome.storage.local.remove([STORAGE_KEYS.SYNCED_TASKS, STORAGE_KEYS.SYNC_HISTORY]);
  setStatus(el.maintStatus, 'Local sync cache cleared (GitHub repository files unchanged).', 'success');
});

async function init() {
  const res = await chrome.runtime.sendMessage({ type: MESSAGE_TYPES.GET_STATE });
  if (!res?.ok) return;

  const s = { ...DEFAULT_SETTINGS, ...(res.settings || {}) };
  el.tokenInput.value = s.githubToken || '';
  el.repoNameInput.value = s.repoName || DEFAULT_SETTINGS.repoName;
  el.branchInput.value = s.branch || DEFAULT_SETTINGS.branch;
  el.autoSync.checked = s.autoSync !== false;
  el.includeReadme.checked = s.includeProblemReadme !== false;
  el.includeTestbench.checked = s.includeTestbench !== false;
  el.folderLayout.value = s.folderLayout || DEFAULT_SETTINGS.folderLayout;
  el.commitTemplate.value = s.commitTemplate || DEFAULT_SETTINGS.commitTemplate;

  if (s.githubToken) {
    await verifyAndLoadRepos(true);
  }
}

init();
