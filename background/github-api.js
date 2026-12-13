import { LANGUAGE_EXTENSIONS, LANGUAGE_LABELS, TRACK_LABELS } from '../shared/constants.js';

const GITHUB_API = 'https://api.github.com';

function toBase64Utf8(str) {
  const bytes = new TextEncoder().encode(str);
  let binary = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
  }
  return btoa(binary);
}

function fromBase64Utf8(b64) {
  const clean = String(b64 || '').replace(/\s+/g, '');
  const binary = atob(clean);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return new TextDecoder().decode(bytes);
}

async function githubFetch(token, path, options = {}) {
  const res = await fetch(`${GITHUB_API}${path}`, {
    cache: 'no-store',
    ...options,
    headers: {
      Accept: 'application/vnd.github+json',
      Authorization: `Bearer ${token}`,
      'X-GitHub-Api-Version': '2022-11-28',
      ...(options.body ? { 'Content-Type': 'application/json' } : {}),
      ...(options.headers || {})
    }
  });

  if (res.status === 204) return null;

  const text = await res.text();
  let data = null;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    data = { message: text };
  }

  if (!res.ok) {
    const err = new Error(data?.message || `GitHub API error (${res.status})`);
    err.status = res.status;
    err.data = data;
    throw err;
  }

  return data;
}

export async function verifyToken(token) {
  if (!token?.trim()) throw new Error('GitHub token is required.');
  const user = await githubFetch(token.trim(), '/user');
  return {
    login: user.login,
    name: user.name || user.login,
    avatarUrl: user.avatar_url,
    htmlUrl: user.html_url
  };
}

export async function listUserRepos(token) {
  const repos = await githubFetch(
    token.trim(),
    '/user/repos?sort=updated&per_page=100&affiliation=owner'
  );
  return (repos || []).map((r) => ({
    name: r.name,
    fullName: r.full_name,
    private: r.private,
    defaultBranch: r.default_branch || 'main',
    htmlUrl: r.html_url
  }));
}

export async function createRepo(token, { name, description, isPrivate = false }) {
  const cleanName = String(name || '').trim();
  if (!cleanName) throw new Error('Repository name is required.');

  const repo = await githubFetch(token.trim(), '/user/repos', {
    method: 'POST',
    body: JSON.stringify({
      name: cleanName,
      description:
        description ||
        'Embedded Systems, Firmware & Verilog Solutions from EWskills (auto-synced portfolio)',
      private: Boolean(isPrivate),
      auto_init: true
    })
  });

  return {
    name: repo.name,
    fullName: repo.full_name,
    private: repo.private,
    defaultBranch: repo.default_branch || 'main',
    htmlUrl: repo.html_url
  };
}

export function getExtensionForLanguage(language) {
  const key = String(language || 'c').toLowerCase();
  return LANGUAGE_EXTENSIONS[key] || 'txt';
}

export function buildProblemPaths(taskData, settings) {
  const paddedId = String(taskData.id).padStart(4, '0');
  const folderName = `${paddedId}-${taskData.slug}`;
  const trackSlug = taskData.trackSlug || 'general';
  const baseDir =
    settings.folderLayout === 'flat' ? folderName : `${trackSlug}/${folderName}`;

  const ext = getExtensionForLanguage(taskData.language);
  return {
    baseDir,
    solutionPath: `${baseDir}/solution.${ext}`,
    readmePath: `${baseDir}/README.md`,
    testbenchPath: `${baseDir}/testbench.v`
  };
}

function formatDifficultyBadge(difficulty) {
  const d = String(difficulty || 'medium').toLowerCase();
  if (d === 'easy') return 'Easy';
  if (d === 'hard') return 'Hard';
  return 'Medium';
}

function encodeShieldSegment(text) {
  return encodeURIComponent(
    String(text ?? '')
      .replace(/-/g, '--')
      .replace(/_/g, '__')
  );
}

function buildShieldBadge(label, value, color, style = 'for-the-badge') {
  const url = `https://img.shields.io/badge/${encodeShieldSegment(label)}-${encodeShieldSegment(value)}-${color}?style=${style}`;
  return `![${label}: ${value}](${url})`;
}

function toGitHubAnchor(headingText) {
  return String(headingText || '')
    .toLowerCase()
    .replace(/[^\w\s-]/g, '')
    .trim()
    .replace(/\s+/g, '-');
}

export function buildProblemReadme(taskData, solutionFileName) {
  const trackDisplay = TRACK_LABELS[taskData.trackSlug] || taskData.trackName || 'Embedded Systems';
  const langDisplay =
    LANGUAGE_LABELS[String(taskData.language || '').toLowerCase()] ||
    String(taskData.language || 'C').toUpperCase();
  const stdText = taskData.standard ? ` (${taskData.standard})` : '';
  const subtopicRow = taskData.subtopic ? `| **Topic** | ${taskData.subtopic} |\n` : '';
  const verificationText = taskData.verification?.summary
    ? `✅ ${taskData.verification.summary}`
    : 'Manual commit';
  const statement = taskData.descriptionMarkdown?.trim()
    ? taskData.descriptionMarkdown.trim()
    : '_Problem statement available on EWskills._';

  return `# ${taskData.id}. ${taskData.title}

| Attribute | Value |
| --- | --- |
| **Track** | ${trackDisplay} |
${subtopicRow}| **Difficulty** | ${formatDifficultyBadge(taskData.difficulty)} |
| **Language** | ${langDisplay}${stdText} |
| **Verification** | ${verificationText} |
| **Source** | [View on EWskills](${taskData.url}) |
| **Solution** | [\`${solutionFileName}\`](./${solutionFileName}) |

---

## Problem Description

${statement}
`;
}

export function buildPortfolioReadme(manifest, owner, repoName) {
  const entries = Object.values(manifest.tasks || {}).sort((a, b) => Number(a.id) - Number(b.id));

  const total = entries.length;
  const diffCounts = { easy: 0, medium: 0, hard: 0 };
  const trackGroups = new Map();

  for (const item of entries) {
    const diff = String(item.difficulty || 'medium').toLowerCase();
    if (diff in diffCounts) diffCounts[diff] += 1;

    const trackSlug = item.trackSlug || 'general';
    const trackLabel = TRACK_LABELS[trackSlug] || item.trackName || trackSlug || 'Other';
    if (!trackGroups.has(trackSlug)) {
      trackGroups.set(trackSlug, { slug: trackSlug, label: trackLabel, items: [] });
    }
    trackGroups.get(trackSlug).items.push(item);
  }

  const sortedTracks = Array.from(trackGroups.values()).sort(
    (a, b) => b.items.length - a.items.length || a.label.localeCompare(b.label)
  );

  // Build Shields.io badges row
  const coreBadges = [
    buildShieldBadge('Total Solved', total, '0ea5e9'),
    buildShieldBadge('Easy', diffCounts.easy, '22c55e'),
    buildShieldBadge('Medium', diffCounts.medium, 'f59e0b'),
    buildShieldBadge('Hard', diffCounts.hard, 'ef4444')
  ];

  const trackBadgeSpecs = [
    { slug: 'embedded-c', label: 'Embedded C', color: '0284c7' },
    { slug: 'cpp', label: 'C++', color: '6366f1' },
    { slug: 'verilog', label: 'Verilog', color: '10b981' }
  ];
  const seenBadgeSlugs = new Set();
  const trackBadges = [];
  for (const spec of trackBadgeSpecs) {
    const count = trackGroups.get(spec.slug)?.items.length || 0;
    trackBadges.push(buildShieldBadge(spec.label, count, spec.color, 'flat-square'));
    seenBadgeSlugs.add(spec.slug);
  }
  for (const tg of sortedTracks) {
    if (!seenBadgeSlugs.has(tg.slug)) {
      trackBadges.push(buildShieldBadge(tg.label, tg.items.length, '64748b', 'flat-square'));
    }
  }

  const trackSummaryRows = sortedTracks
    .map((tg) => {
      const heading = `${tg.label} (${tg.items.length})`;
      return `| [${tg.label}](#${toGitHubAnchor(heading)}) | ${tg.items.length} |`;
    })
    .join('\n');

  const formatChallengeRow = (item) => {
    const diff = formatDifficultyBadge(item.difficulty);
    const langLabel =
      LANGUAGE_LABELS[String(item.language || '').toLowerCase()] ||
      String(item.language || '').toUpperCase();
    const std = item.standard ? ` (${item.standard})` : '';
    const verif = item.verification?.summary ? `✅ ${item.verification.summary}` : '—';
    const dateStr = (item.updatedAt || item.solvedAt || '').slice(0, 10) || '-';
    const notesLink = item.readmePath ? `[Notes](./${item.readmePath})` : '-';
    return `| #${item.id} | [${item.title}](${item.url}) | ${diff} | ${langLabel}${std} | ${verif} | [Code](./${item.solutionPath}) · ${notesLink} | ${dateStr} |`;
  };

  const trackSections = sortedTracks
    .map((tg) => {
      const subtopicGroups = new Map();
      for (const item of tg.items) {
        const sub = item.subtopic?.trim() || 'General';
        if (!subtopicGroups.has(sub)) subtopicGroups.set(sub, []);
        subtopicGroups.get(sub).push(item);
      }

      const subtopicNames = Array.from(subtopicGroups.keys()).sort((a, b) => {
        if (a === 'General') return 1;
        if (b === 'General') return -1;
        return a.localeCompare(b);
      });

      const hasNamedSubtopics = subtopicNames.some((name) => name !== 'General');
      const tableHeader =
        '| ID | Challenge | Difficulty | Language | Verification | Files | Updated |\n| --- | --- | --- | --- | --- | --- | --- |';

      const subBlocks = subtopicNames
        .map((subName) => {
          const rows = subtopicGroups.get(subName).map(formatChallengeRow).join('\n');
          const prefix = hasNamedSubtopics ? `#### ${subName}\n\n` : '';
          return `${prefix}${tableHeader}\n${rows}`;
        })
        .join('\n\n');

      return `### ${tg.label} (${tg.items.length})\n\n${subBlocks}`;
    })
    .join('\n\n');

  const repoUrl = `https://github.com/${owner}/${repoName}`;

  return `# EWSkills Solutions Portfolio

${coreBadges.join(' ')}

${trackBadges.join(' ')}

Automated log of embedded systems, firmware, and hardware engineering challenges solved on [EWskills](https://www.ewskills.com/).

> Maintained with **EWSkills Sync** — structured by engineering track and topic for technical interviewers and hiring managers to review solutions directly in [${owner}/${repoName}](${repoUrl}).

## Progress Summary

| Metric | Count |
| --- | --- |
| **Total Problems Solved** | **${total}** |
| Easy | ${diffCounts.easy} |
| Medium | ${diffCounts.medium} |
| Hard | ${diffCounts.hard} |

${
  trackSummaryRows
    ? `### By Engineering Track

| Track | Solved |
| --- | --- |
${trackSummaryRows}
`
    : ''
}
## Solved Challenges by Track

${
  trackSections ||
  '_No challenges synced yet. Solve a problem on EWskills and click **Push to GitHub** or enable auto-sync!_'
}
`;
}

function formatCommitMessage(template, taskData) {
  const raw = template || 'feat({track}): solve "{title}" (#{id}) [{difficulty}]';
  return raw
    .replace(/\{track\}/g, taskData.trackSlug || 'embedded')
    .replace(/\{title\}/g, taskData.title || taskData.slug)
    .replace(/\{id\}/g, String(taskData.id))
    .replace(/\{difficulty\}/g, String(taskData.difficulty || 'medium').toLowerCase())
    .replace(/\{language\}/g, String(taskData.language || 'c').toLowerCase());
}

async function getRemoteFileText(token, owner, repo, branch, filePath) {
  try {
    const encodedPath = filePath.split('/').map(encodeURIComponent).join('/');
    const data = await githubFetch(
      token,
      `/repos/${owner}/${repo}/contents/${encodedPath}?ref=${encodeURIComponent(branch)}`
    );
    if (data?.content) {
      return { text: fromBase64Utf8(data.content), sha: data.sha };
    }
    return null;
  } catch (err) {
    if (err.status === 404 || err.status === 409) return null;
    throw err;
  }
}

async function ensureBranchInitialized(token, owner, repo, branch) {
  try {
    return await githubFetch(
      token,
      `/repos/${owner}/${repo}/git/ref/heads/${encodeURIComponent(branch)}`
    );
  } catch (err) {
    if (err.status !== 404 && err.status !== 409) throw err;

    // Check if the repo exists and has a different default branch or is empty
    const repoMeta = await githubFetch(token, `/repos/${owner}/${repo}`);
    const defaultBranch = repoMeta.default_branch || 'main';

    if (defaultBranch !== branch) {
      try {
        return await githubFetch(
          token,
          `/repos/${owner}/${repo}/git/ref/heads/${encodeURIComponent(defaultBranch)}`
        );
      } catch (innerErr) {
        if (innerErr.status !== 404 && innerErr.status !== 409) throw innerErr;
      }
    }

    // Empty repository: bootstrap default branch with an initial README.md
    const bootstrapReadme = buildPortfolioReadme({ tasks: {} }, owner, repo);
    await githubFetch(token, `/repos/${owner}/${repo}/contents/README.md`, {
      method: 'PUT',
      body: JSON.stringify({
        message: 'chore: initialize EWSkills solutions portfolio',
        content: toBase64Utf8(bootstrapReadme),
        branch
      })
    });

    return await githubFetch(
      token,
      `/repos/${owner}/${repo}/git/ref/heads/${encodeURIComponent(branch)}`
    );
  }
}

async function createAtomicCommit(token, owner, repo, branch, commitMessage, files) {
  const refData = await ensureBranchInitialized(token, owner, repo, branch);
  const actualBranch = refData.ref.replace(/^refs\/heads\//, '');
  const baseCommitSha = refData.object.sha;

  const baseCommit = await githubFetch(
    token,
    `/repos/${owner}/${repo}/git/commits/${baseCommitSha}`
  );
  const baseTreeSha = baseCommit.tree.sha;

  const treeEntries = await Promise.all(
    files.map(async (file) => {
      const blob = await githubFetch(token, `/repos/${owner}/${repo}/git/blobs`, {
        method: 'POST',
        body: JSON.stringify({
          content: toBase64Utf8(file.content),
          encoding: 'base64'
        })
      });
      return {
        path: file.path,
        mode: '100644',
        type: 'blob',
        sha: blob.sha
      };
    })
  );

  const newTree = await githubFetch(token, `/repos/${owner}/${repo}/git/trees`, {
    method: 'POST',
    body: JSON.stringify({
      base_tree: baseTreeSha,
      tree: treeEntries
    })
  });

  if (newTree.sha === baseTreeSha) {
    return {
      alreadyUpToDate: true,
      commitSha: baseCommitSha,
      branch: actualBranch
    };
  }

  const newCommit = await githubFetch(token, `/repos/${owner}/${repo}/git/commits`, {
    method: 'POST',
    body: JSON.stringify({
      message: commitMessage,
      tree: newTree.sha,
      parents: [baseCommitSha]
    })
  });

  await githubFetch(
    token,
    `/repos/${owner}/${repo}/git/refs/heads/${encodeURIComponent(actualBranch)}`,
    {
      method: 'PATCH',
      body: JSON.stringify({ sha: newCommit.sha, force: false })
    }
  );

  return {
    alreadyUpToDate: false,
    commitSha: newCommit.sha,
    branch: actualBranch
  };
}

export async function commitSolutionBundle(settings, taskData) {
  const token = settings.githubToken?.trim();
  const owner = settings.githubOwner?.trim();
  const repo = settings.repoName?.trim();
  const branch = settings.branch?.trim() || 'main';

  if (!token || !owner || !repo) {
    throw new Error('GitHub token, username, and repository name must be configured in Settings.');
  }

  const paths = buildProblemPaths(taskData, settings);
  const solutionFileName = paths.solutionPath.split('/').pop();

  // Load remote manifest so portfolio table stays synced across devices
  let manifest = { version: 1, tasks: {} };
  const remoteManifest = await getRemoteFileText(
    token,
    owner,
    repo,
    branch,
    '.ewskills-manifest.json'
  );
  if (remoteManifest?.text) {
    try {
      const parsed = JSON.parse(remoteManifest.text);
      if (parsed && typeof parsed.tasks === 'object') {
        manifest = parsed;
      }
    } catch {
      // Fallback to fresh manifest if remote JSON is malformed
    }
  }

  const nowIso = new Date().toISOString();
  const prevEntry = manifest.tasks[taskData.id];

  manifest.tasks[taskData.id] = {
    id: String(taskData.id),
    slug: taskData.slug,
    title: taskData.title,
    trackName: taskData.trackName,
    trackSlug: taskData.trackSlug,
    subtopic: taskData.subtopic || null,
    difficulty: taskData.difficulty || 'medium',
    language: taskData.language || 'c',
    standard: taskData.standard || null,
    url: taskData.url,
    solutionPath: paths.solutionPath,
    readmePath: settings.includeProblemReadme !== false ? paths.readmePath : null,
    verification: taskData.verification || prevEntry?.verification || null,
    solvedAt: prevEntry?.solvedAt || nowIso,
    updatedAt: nowIso
  };

  const filesToCommit = [
    {
      path: paths.solutionPath,
      content: `${taskData.code.replace(/\s+$/, '')}\n`
    }
  ];

  if (settings.includeProblemReadme !== false) {
    filesToCommit.push({
      path: paths.readmePath,
      content: buildProblemReadme(taskData, solutionFileName)
    });
  }

  if (settings.includeTestbench !== false && taskData.testbench) {
    filesToCommit.push({
      path: paths.testbenchPath,
      content: `${taskData.testbench.replace(/\s+$/, '')}\n`
    });
  }

  filesToCommit.push({
    path: '.ewskills-manifest.json',
    content: `${JSON.stringify(manifest, null, 2)}\n`
  });

  filesToCommit.push({
    path: 'README.md',
    content: buildPortfolioReadme(manifest, owner, repo)
  });

  const commitMessage = formatCommitMessage(settings.commitTemplate, taskData);
  const result = await createAtomicCommit(
    token,
    owner,
    repo,
    branch,
    commitMessage,
    filesToCommit
  );

  const githubUrl = `https://github.com/${owner}/${repo}/blob/${result.branch}/${paths.solutionPath}`;
  const commitUrl = `https://github.com/${owner}/${repo}/commit/${result.commitSha}`;

  return {
    ...result,
    paths,
    githubUrl,
    commitUrl,
    manifestEntry: manifest.tasks[taskData.id]
  };
}

export async function rebuildRootReadme(settings) {
  const token = settings.githubToken?.trim();
  const owner = settings.githubOwner?.trim();
  const repo = settings.repoName?.trim();
  const branch = settings.branch?.trim() || 'main';

  if (!token || !owner || !repo) {
    throw new Error('GitHub settings are incomplete.');
  }

  const remoteManifest = await getRemoteFileText(
    token,
    owner,
    repo,
    branch,
    '.ewskills-manifest.json'
  );
  if (!remoteManifest?.text) {
    throw new Error('No .ewskills-manifest.json found in the repository yet.');
  }

  const manifest = JSON.parse(remoteManifest.text);
  const readmeContent = buildPortfolioReadme(manifest, owner, repo);

  return createAtomicCommit(token, owner, repo, branch, 'docs: rebuild EWSkills portfolio README', [
    { path: 'README.md', content: readmeContent }
  ]);
}
