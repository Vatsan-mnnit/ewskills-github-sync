(() => {
  if (window.__ewskillsContentLoaded) return;
  window.__ewskillsContentLoaded = true;

  const CHANNEL = '__EWSKILLS_SYNC_BRIDGE__';
  const WIDGET_ID = 'ewskills-sync-floating-widget';

  let currentTaskKey = null;
  let lastAutoSyncSignature = null;
  let lastObservedVerification = null;
  let recentRunClickAt = 0;
  let outputObserver = null;
  let syncState = {
    configured: false,
    autoSync: true,
    syncedTasks: {}
  };
  let isSyncing = false;

  // --- Bridge communication with MAIN world ---
  function requestEditorCodeFromBridge(timeoutMs = 1200) {
    return new Promise((resolve) => {
      const requestId = `${Date.now()}-${Math.random().toString(36).slice(2)}`;
      let settled = false;

      const timer = setTimeout(() => {
        if (!settled) {
          settled = true;
          window.removeEventListener('message', onMessage);
          resolve({ available: false, code: null, languageId: null });
        }
      }, timeoutMs);

      function onMessage(event) {
        if (event.source !== window || event.data?.source !== CHANNEL) return;
        if (event.data.type !== 'EDITOR_CODE_RESPONSE') return;
        if (event.data.payload?.requestId !== requestId) return;
        settled = true;
        clearTimeout(timer);
        window.removeEventListener('message', onMessage);
        resolve(event.data.payload);
      }

      window.addEventListener('message', onMessage);
      window.postMessage(
        { source: CHANNEL, type: 'REQUEST_EDITOR_CODE', payload: { requestId } },
        window.location.origin
      );
    });
  }

  // --- URL & Metadata Parsing ---
  function parseTaskUrl(href = window.location.href) {
    try {
      const url = new URL(href);
      const match = url.pathname.match(/^\/task\/([^/]+)\/(\d+)(?:\/(discussion|submissions|solution))?\/?$/i);
      if (!match) return null;
      return {
        slug: match[1],
        id: match[2],
        subtab: match[3] || 'task',
        canonicalUrl: `${url.origin}/task/${match[1]}/${match[2]}`
      };
    } catch {
      return null;
    }
  }

  function getFreshInertiaProps(expectedTaskId) {
    // Check history.state first (Inertia updates history.state on SPA navigation), then #app[data-page]
    const candidates = [];
    try {
      if (window.history.state && typeof window.history.state === 'object') {
        candidates.push(window.history.state);
      }
    } catch {
      // Ignore
    }
    const appEl = document.getElementById('app');
    const rawAttr = appEl?.getAttribute('data-page');
    if (rawAttr) {
      try {
        candidates.push(JSON.parse(rawAttr));
      } catch {
        // Ignore
      }
    }

    for (const candidate of candidates) {
      const props = candidate?.props;
      if (props?.task && String(props.task.id) === String(expectedTaskId)) {
        return props;
      }
    }
    return null;
  }

  function getJsonLdInfo() {
    const scripts = document.querySelectorAll('script[type="application/ld+json"]');
    const info = { trackName: null, trackSlug: null, difficulty: null };

    for (const script of scripts) {
      try {
        const data = JSON.parse(script.textContent || '{}');
        const items = Array.isArray(data) ? data : [data];
        for (const item of items) {
          if (item['@type'] === 'Question') {
            if (item.about?.name) info.trackName = item.about.name;
            if (item.educationalAlignment?.targetName) {
              info.difficulty = String(item.educationalAlignment.targetName).toLowerCase();
            }
          }
          if (item['@type'] === 'BreadcrumbList' && Array.isArray(item.itemListElement)) {
            for (const crumb of item.itemListElement) {
              const itemUrl = crumb.item?.['@id'] || crumb.item || '';
              if (typeof itemUrl === 'string' && !itemUrl.includes('/task/')) {
                const pathMatch = itemUrl.match(/ewskills\.com\/([a-z0-9-]+)\/?$/i);
                if (pathMatch && pathMatch[1]) {
                  info.trackSlug = pathMatch[1].toLowerCase();
                  if (!info.trackName && crumb.name) info.trackName = crumb.name;
                }
              }
            }
          }
        }
      } catch {
        // Ignore invalid JSON-LD
      }
    }
    return info;
  }

  function slugifyTrack(name) {
    if (!name) return 'general';
    const lower = name.toLowerCase();
    if (lower.includes('embedded c') && !lower.includes('c++')) return 'embedded-c';
    if (lower.includes('c++')) return 'cpp';
    if (lower.includes('verilog')) return 'verilog';
    if (lower.includes('arduino uno')) return 'arduino-uno';
    if (lower.includes('arduino') || lower.includes('microcontroller')) return 'arduino';
    if (lower.includes('esp32') && lower.includes('adv')) return 'esp32-advance';
    if (lower.includes('esp32')) return 'esp32';
    return lower
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '') || 'general';
  }

  function htmlNodeToMarkdown(node) {
    if (!node) return '';
    if (node.nodeType === Node.TEXT_NODE) {
      return node.textContent || '';
    }
    if (node.nodeType !== Node.ELEMENT_NODE) return '';

    const tag = node.tagName.toLowerCase();
    const childrenMd = () => Array.from(node.childNodes).map(htmlNodeToMarkdown).join('');

    switch (tag) {
      case 'h1':
      case 'h2':
      case 'h3':
      case 'h4': {
        const level = '#'.repeat(Math.min(4, Number(tag[1]) + 1));
        return `\n${level} ${childrenMd().trim()}\n\n`;
      }
      case 'p': {
        const text = childrenMd().trim();
        return text ? `${text}\n\n` : '';
      }
      case 'br':
        return '\n';
      case 'strong':
      case 'b': {
        const text = childrenMd().trim();
        return text ? `**${text}**` : '';
      }
      case 'em':
      case 'i': {
        const text = childrenMd().trim();
        return text ? `*${text}*` : '';
      }
      case 'code': {
        if (node.parentElement?.tagName.toLowerCase() === 'pre') {
          return node.textContent || '';
        }
        const text = (node.textContent || '').trim();
        return text ? `\`${text}\`` : '';
      }
      case 'pre': {
        const codeEl = node.querySelector('code');
        const langClass = codeEl?.className || node.className || '';
        const langMatch = langClass.match(/language-([a-z0-9+#-]+)/i);
        const lang = langMatch && langMatch[1] !== 'plain' ? langMatch[1] : '';
        const codeText = (codeEl ? codeEl.textContent : node.textContent) || '';
        return `\n\`\`\`${lang}\n${codeText.replace(/\n$/, '')}\n\`\`\`\n\n`;
      }
      case 'ul': {
        const items = Array.from(node.children)
          .filter((c) => c.tagName.toLowerCase() === 'li')
          .map((li) => `- ${htmlNodeToMarkdown(li).trim().replace(/\n+/g, '\n  ')}`)
          .join('\n');
        return items ? `\n${items}\n\n` : '';
      }
      case 'ol': {
        const items = Array.from(node.children)
          .filter((c) => c.tagName.toLowerCase() === 'li')
          .map((li, idx) => `${idx + 1}. ${htmlNodeToMarkdown(li).trim().replace(/\n+/g, '\n   ')}`)
          .join('\n');
        return items ? `\n${items}\n\n` : '';
      }
      case 'li':
        return childrenMd();
      case 'blockquote': {
        const text = childrenMd().trim().split('\n').map((l) => `> ${l}`).join('\n');
        return text ? `\n${text}\n\n` : '';
      }
      case 'a': {
        const href = node.getAttribute('href') || '';
        const text = childrenMd().trim();
        return href ? `[${text || href}](${href})` : text;
      }
      case 'table': {
        const rows = Array.from(node.querySelectorAll('tr'));
        if (rows.length === 0) return '';
        const matrix = rows.map((r) =>
          Array.from(r.querySelectorAll('th, td')).map((cell) =>
            htmlNodeToMarkdown(cell).replace(/\s+/g, ' ').trim()
          )
        );
        const colCount = Math.max(...matrix.map((r) => r.length));
        const padRow = (r) => `| ${Array.from({ length: colCount }, (_, i) => r[i] || '').join(' | ')} |`;
        const sep = `| ${Array.from({ length: colCount }, () => '---').join(' | ')} |`;
        const out = [padRow(matrix[0]), sep, ...matrix.slice(1).map(padRow)].join('\n');
        return `\n${out}\n\n`;
      }
      default:
        return childrenMd();
    }
  }

  function extractDomDescriptionMarkdown() {
    const container =
      document.querySelector('.task-left-section .ck-content-viewer .ck-content-block .ck-content') ||
      document.querySelector('.task-left-section .ck-content') ||
      document.querySelector('[dusk="task-container"] .ck-content');
    if (!container) return '';
    return htmlNodeToMarkdown(container).replace(/\n{3,}/g, '\n\n').trim();
  }

  function extractDomMonacoFallback() {
    const editors = Array.from(
      document.querySelectorAll('[dusk="task-code-editor"] .monaco-editor, .monaco-editor')
    ).filter((el) => el.isConnected);
    const editorRoot = editors[0];
    if (!editorRoot) return '';
    const lineNodes = editorRoot.querySelectorAll('.view-lines .view-line');
    if (!lineNodes.length) return '';
    // Sort by CSS top value because Monaco orders .view-line nodes non-sequentially
    const lines = Array.from(lineNodes)
      .map((el) => ({
        top: parseFloat(el.style.top || '0') || 0,
        text: (el.textContent || '').replace(/\u00a0/g, ' ').replace(/\u200b/g, '')
      }))
      .sort((a, b) => a.top - b.top)
      .map((item) => item.text);
    return lines.join('\n').trimEnd();
  }

  function extractLanguageInfo(bridgeLangId) {
    const modeEl =
      document.querySelector('[dusk="task-code-editor"] [data-mode-id]') ||
      document.querySelector('[data-mode-id]');
    const domMode = modeEl?.getAttribute('data-mode-id')?.toLowerCase() || null;

    const stdBtn = document.querySelector('button[aria-label="Language standard"]');
    const standard = stdBtn?.textContent?.trim() || null;

    let language = (bridgeLangId || domMode || '').toLowerCase();
    if (!language && standard) {
      if (standard.toLowerCase().startsWith('c++')) language = 'cpp';
      else if (standard.toLowerCase().startsWith('c')) language = 'c';
    }
    if (!language && document.querySelector('div[dusk="task-verilog"]')) {
      language = 'verilog';
    }
    if (!language) language = 'c';

    return { language, standard };
  }

  function extractVerilogTestbench() {
    const tbEl = document.querySelector('[dusk="verilog-testbench"]');
    if (!tbEl) return null;
    const text = (tbEl.textContent || '').replace(/\u00a0/g, ' ').trim();
    return text || null;
  }

  async function collectCurrentTaskData(overrideCode = null, overrideVerification = null) {
    const urlInfo = parseTaskUrl();
    if (!urlInfo) return null;

    const inertiaProps = getFreshInertiaProps(urlInfo.id);
    const jsonLd = getJsonLdInfo();

    const domTitleRaw = document.querySelector('h1[dusk="task-title"]')?.textContent?.trim() || '';
    const cleanDomTitle = domTitleRaw.replace(/^\d+\.\s*/, '').trim();

    const title = inertiaProps?.task?.name || cleanDomTitle || urlInfo.slug.replace(/-/g, ' ');
    const trackName =
      inertiaProps?.topic?.name ||
      jsonLd.trackName ||
      'Embedded Systems';
    const trackSlug =
      jsonLd.trackSlug ||
      inertiaProps?.topic?.slug ||
      slugifyTrack(trackName);
    const difficulty = (
      inertiaProps?.task?.level ||
      jsonLd.difficulty ||
      'medium'
    ).toLowerCase();
    const subtopic =
      inertiaProps?.task?.subtopics?.[0]?.subtopicname ||
      null;

    const bridgeState = await requestEditorCodeFromBridge();
    const { language, standard } = extractLanguageInfo(bridgeState.languageId);

    const code =
      (typeof overrideCode === 'string' && overrideCode.trim().length > 0 ? overrideCode : null) ||
      bridgeState.code ||
      extractDomMonacoFallback() ||
      '';

    const descriptionMarkdown = extractDomDescriptionMarkdown();
    const testbench = language === 'verilog' ? extractVerilogTestbench() : null;
    const verification =
      overrideVerification ||
      (lastObservedVerification?.taskId === String(urlInfo.id) ? lastObservedVerification : null) ||
      extractVerificationFromDom();

    return {
      id: String(urlInfo.id),
      slug: urlInfo.slug,
      title,
      displayTitle: domTitleRaw || title,
      url: urlInfo.canonicalUrl,
      trackName,
      trackSlug,
      subtopic,
      difficulty,
      language,
      standard,
      code,
      descriptionMarkdown,
      testbench,
      verification,
      capturedAt: new Date().toISOString()
    };
  }

  // --- Pass / Acceptance Detection ---
  function analyzeSubmissionResponse(responseData) {
    const failResult = { passed: false, summary: null, passedCount: null, totalCount: null };
    if (!responseData || typeof responseData !== 'object') return failResult;

    const serialized = JSON.stringify(responseData).toLowerCase();
    if (!serialized) return failResult;

    // Explicit failure tokens outweigh generic success HTTP 200 wrappers
    const failureTokens = [
      '"passed":false',
      '"all_passed":false',
      '"accepted":false',
      '"status":"failed"',
      '"status":"wrong',
      '"status":"error"',
      '"verdict":"wrong',
      '"verdict":"fail',
      'compilation error',
      'compile error',
      'runtime error',
      'time limit exceeded',
      'segmentation fault'
    ];
    if (failureTokens.some((tok) => serialized.includes(tok))) {
      return failResult;
    }

    const isCasePass = (tc) =>
      tc?.passed === true ||
      tc?.status === 'passed' ||
      tc?.status === 'accepted' ||
      tc?.result === 'pass';

    // Check array of test case objects (e.g., results / testcases / cases)
    const caseArrays = [
      responseData.results,
      responseData.test_cases,
      responseData.testcases,
      responseData.cases,
      responseData.data?.results,
      responseData.data?.test_cases
    ].filter(Array.isArray);

    for (const arr of caseArrays) {
      if (arr.length > 0) {
        const passedCount = arr.filter(isCasePass).length;
        if (passedCount === arr.length) {
          return {
            passed: true,
            passedCount,
            totalCount: arr.length,
            summary: `Passed ${passedCount}/${arr.length} test cases`
          };
        }
      }
    }

    // Check explicit numeric counters on response or response.data
    const containers = [responseData, responseData.data].filter((c) => c && typeof c === 'object');
    for (const obj of containers) {
      const passedCount = obj.passed_count ?? obj.passed_cases ?? obj.passed_tests ?? null;
      const totalCount = obj.total_count ?? obj.total_cases ?? obj.total_tests ?? null;
      if (
        typeof passedCount === 'number' &&
        typeof totalCount === 'number' &&
        totalCount > 0 &&
        passedCount === totalCount
      ) {
        return {
          passed: true,
          passedCount,
          totalCount,
          summary: `Passed ${passedCount}/${totalCount} test cases`
        };
      }
    }

    const passTokens = [
      '"passed":true',
      '"all_passed":true',
      '"accepted":true',
      '"is_passed":true',
      '"is_accepted":true',
      '"status":"accepted"',
      '"status":"passed"',
      '"status":"pass"',
      '"verdict":"accepted"',
      '"verdict":"passed"'
    ];
    if (passTokens.some((tok) => serialized.includes(tok))) {
      return {
        passed: true,
        passedCount: null,
        totalCount: null,
        summary: 'Accepted (All test cases passed)'
      };
    }

    return failResult;
  }

  function extractVerificationFromDom() {
    const outputContainer = document.querySelector('div[dusk="task-code-output"]');
    if (!outputContainer) return null;

    const rawText = (outputContainer.textContent || '').replace(/\s+/g, ' ').trim();
    if (!rawText) return null;
    const lower = rawText.toLowerCase();

    const failMarkers = [
      'failed',
      'compilation error',
      'compile error',
      'runtime error',
      'wrong answer',
      '0 passed',
      'time limit exceeded'
    ];
    if (failMarkers.some((m) => lower.includes(m))) {
      return null;
    }

    const ratioMatch =
      lower.match(/(\d+)\s*\/\s*(\d+)\s*(?:test\s*)?cases?\s*passed/) ||
      lower.match(/passed\s*(\d+)\s*(?:of|\/)\s*(\d+)/);
    if (ratioMatch) {
      const passedCount = Number(ratioMatch[1]);
      const totalCount = Number(ratioMatch[2]);
      if (totalCount > 0 && passedCount === totalCount) {
        return {
          status: 'passed',
          passedCount,
          totalCount,
          summary: `Passed ${passedCount}/${totalCount} test cases`,
          verifiedAt: new Date().toISOString()
        };
      }
      return null;
    }

    const hasPassPhrase =
      lower.includes('all test cases passed') ||
      lower.includes('accepted') ||
      lower.includes('100% passed') ||
      lower.includes('passed');
    if (hasPassPhrase) {
      return {
        status: 'passed',
        passedCount: null,
        totalCount: null,
        summary: 'Accepted (All test cases passed)',
        verifiedAt: new Date().toISOString()
      };
    }

    return null;
  }

  function extractCodeFromRequestPayload(payload) {
    if (!payload || typeof payload !== 'object') return null;
    for (const key of ['code', 'source_code', 'solution', 'source', 'content', 'verilog_code']) {
      if (typeof payload[key] === 'string' && payload[key].trim().length > 0) {
        return payload[key];
      }
    }
    return null;
  }

  // --- Syncing ---
  async function performSync({ manual = false, overrideCode = null, overrideVerification = null } = {}) {
    if (isSyncing) return { ok: false, error: 'Sync already in progress.' };
    const urlInfo = parseTaskUrl();
    if (!urlInfo) return { ok: false, error: 'Open an EWskills problem page (/task/...) first.' };

    isSyncing = true;
    renderWidget();

    try {
      const taskData = await collectCurrentTaskData(overrideCode, overrideVerification);
      if (!taskData || !taskData.code.trim()) {
        throw new Error('Could not read solution code from the editor. Make sure the task tab is open.');
      }

      if (!manual) {
        const sig = `${taskData.id}:${taskData.code}`;
        if (sig === lastAutoSyncSignature) {
          isSyncing = false;
          renderWidget();
          return { ok: true, skipped: true };
        }
        lastAutoSyncSignature = sig;
      }

      const response = await chrome.runtime.sendMessage({
        type: 'SYNC_SOLUTION',
        payload: { taskData, manual }
      });

      if (!response?.ok) {
        throw new Error(response?.error || 'GitHub sync failed.');
      }

      await refreshStateFromBackground();
      showToast(
        response.alreadyUpToDate
          ? 'Already up to date on GitHub.'
          : `Committed "${taskData.title}" to GitHub!`,
        'success'
      );
      return response;
    } catch (err) {
      showToast(err.message || 'Failed to sync to GitHub.', 'error');
      return { ok: false, error: err.message };
    } finally {
      isSyncing = false;
      renderWidget();
    }
  }

  // --- Floating Overlay Widget ---
  function ensureWidget() {
    let widget = document.getElementById(WIDGET_ID);
    if (!widget) {
      widget = document.createElement('div');
      widget.id = WIDGET_ID;
      document.body.appendChild(widget);
    }
    return widget;
  }

  function removeWidget() {
    document.getElementById(WIDGET_ID)?.remove();
  }

  function showToast(message, variant = 'info') {
    const widget = document.getElementById(WIDGET_ID);
    if (!widget) return;
    let toast = widget.querySelector('.ewsync-toast');
    if (!toast) {
      toast = document.createElement('div');
      toast.className = 'ewsync-toast';
      widget.appendChild(toast);
    }
    toast.textContent = message;
    toast.dataset.variant = variant;
    toast.classList.add('visible');
    clearTimeout(toast.__timer);
    toast.__timer = setTimeout(() => toast.classList.remove('visible'), 4200);
  }

  function renderWidget() {
    const urlInfo = parseTaskUrl();
    if (!urlInfo) {
      removeWidget();
      return;
    }

    const widget = ensureWidget();
    const isCollapsed = widget.dataset.collapsed === 'true';
    const syncedRecord = syncState.syncedTasks?.[urlInfo.id];

    let badgeText = 'Not Synced';
    let badgeClass = 'idle';
    if (!syncState.configured) {
      badgeText = 'Setup GitHub';
      badgeClass = 'warn';
    } else if (isSyncing) {
      badgeText = 'Committing...';
      badgeClass = 'busy';
    } else if (syncedRecord) {
      badgeText = 'Synced';
      badgeClass = 'synced';
    }

    widget.innerHTML = `
      <div class="ewsync-card ${isCollapsed ? 'collapsed' : ''}">
        <div class="ewsync-header">
          <div class="ewsync-brand">
            <span class="ewsync-dot ${badgeClass}"></span>
            <span class="ewsync-title">EWSkills Sync</span>
          </div>
          <div class="ewsync-header-actions">
            <span class="ewsync-badge ${badgeClass}">${badgeText}</span>
            <button type="button" class="ewsync-icon-btn" data-action="toggle-collapse" title="${isCollapsed ? 'Expand' : 'Minimize'}">
              ${isCollapsed ? '+' : '–'}
            </button>
          </div>
        </div>
        ${
          isCollapsed
            ? ''
            : `
          <div class="ewsync-body">
            ${
              syncState.configured
                ? `
              <button type="button" class="ewsync-primary-btn" data-action="push" ${isSyncing ? 'disabled' : ''}>
                ${isSyncing ? 'Pushing to GitHub...' : syncedRecord ? 'Re-Commit Solution' : 'Push to GitHub'}
              </button>
              <div class="ewsync-meta-row">
                <span>${syncState.autoSync ? 'Auto-sync on pass: ON' : 'Auto-sync: OFF'}</span>
                ${
                  syncedRecord?.githubUrl
                    ? `<a href="${syncedRecord.githubUrl}" target="_blank" rel="noopener noreferrer" class="ewsync-link">View on GitHub ↗</a>`
                    : ''
                }
              </div>
            `
                : `
              <p class="ewsync-hint">Connect your GitHub account to commit EWskills solutions for interviewers.</p>
              <button type="button" class="ewsync-primary-btn" data-action="open-options">
                Connect GitHub
              </button>
            `
            }
          </div>
        `
        }
        <div class="ewsync-toast"></div>
      </div>
    `;

    widget.querySelector('[data-action="toggle-collapse"]')?.addEventListener('click', () => {
      widget.dataset.collapsed = isCollapsed ? 'false' : 'true';
      renderWidget();
    });

    widget.querySelector('[data-action="push"]')?.addEventListener('click', () => {
      performSync({ manual: true });
    });

    widget.querySelector('[data-action="open-options"]')?.addEventListener('click', () => {
      chrome.runtime.sendMessage({ type: 'OPEN_OPTIONS' });
    });
  }

  // --- Observers & Listeners ---
  function attachOutputObserver() {
    if (outputObserver) {
      outputObserver.disconnect();
      outputObserver = null;
    }

    const outputContainer = document.querySelector('div[dusk="task-code-output"]');
    if (!outputContainer) return;

    outputObserver = new MutationObserver(() => {
      if (!syncState.autoSync || !syncState.configured) return;
      // Only consider DOM output fallback within 25s of clicking Run/Submit
      if (Date.now() - recentRunClickAt > 25000) return;

      const domVerification = extractVerificationFromDom();
      if (domVerification) {
        const urlInfo = parseTaskUrl();
        if (urlInfo) {
          lastObservedVerification = { ...domVerification, taskId: urlInfo.id };
        }
        recentRunClickAt = 0;
        setTimeout(() => performSync({ manual: false, overrideVerification: domVerification }), 500);
      }
    });

    outputObserver.observe(outputContainer, { childList: true, subtree: true, characterData: true });
  }

  document.addEventListener(
    'click',
    (event) => {
      const target = event.target instanceof Element ? event.target : null;
      if (!target) return;
      if (target.closest('button[dusk="task-code-run"]') || target.closest('button[dusk*="submit"]')) {
        recentRunClickAt = Date.now();
      }
    },
    true
  );

  window.addEventListener('message', (event) => {
    if (event.source !== window || event.data?.source !== CHANNEL) return;

    if (event.data.type === 'ROUTE_CHANGED') {
      handleRouteCheck(true);
      return;
    }

    if (event.data.type === 'NETWORK_SUBMISSION_EVENT') {
      const { status, requestPayload, responseData, editorState } = event.data.payload || {};
      const analysis = status >= 200 && status < 300 ? analyzeSubmissionResponse(responseData) : null;
      if (analysis?.passed) {
        const urlInfo = parseTaskUrl();
        const verification = {
          status: 'passed',
          passedCount: analysis.passedCount,
          totalCount: analysis.totalCount,
          summary: analysis.summary,
          verifiedAt: new Date().toISOString()
        };
        if (urlInfo) {
          lastObservedVerification = { ...verification, taskId: urlInfo.id };
        }
        if (syncState.autoSync && syncState.configured) {
          const overrideCode =
            editorState?.code || extractCodeFromRequestPayload(requestPayload) || null;
          performSync({ manual: false, overrideCode, overrideVerification: verification });
        }
      }
    }
  });

  chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
    if (message?.type === 'GET_CURRENT_TASK') {
      collectCurrentTaskData()
        .then((taskData) => sendResponse({ ok: true, taskData }))
        .catch((err) => sendResponse({ ok: false, error: err.message }));
      return true;
    }

    if (message?.type === 'TRIGGER_MANUAL_SYNC') {
      performSync({ manual: true })
        .then((result) => sendResponse(result))
        .catch((err) => sendResponse({ ok: false, error: err.message }));
      return true;
    }
    return false;
  });

  async function refreshStateFromBackground() {
    try {
      const res = await chrome.runtime.sendMessage({ type: 'GET_STATE' });
      if (res?.ok) {
        syncState = {
          configured: Boolean(res.configured),
          autoSync: res.settings?.autoSync !== false,
          syncedTasks: res.syncedTasks || {}
        };
      }
    } catch {
      // Extension context may reload during development
    }
  }

  async function handleRouteCheck(forceReattach = false) {
    const urlInfo = parseTaskUrl();
    const nextKey = urlInfo ? `${urlInfo.id}:${urlInfo.subtab}` : null;
    if (!forceReattach && nextKey === currentTaskKey) return;
    currentTaskKey = nextKey;

    await refreshStateFromBackground();
    if (urlInfo) {
      // Allow Inertia async navigation and Monaco mounting to complete
      const attachWithRetry = (attempt = 0) => {
        if (!parseTaskUrl()) return;
        renderWidget();
        attachOutputObserver();
        if (!outputObserver && attempt < 6) {
          setTimeout(() => attachWithRetry(attempt + 1), 400);
        }
      };
      setTimeout(() => attachWithRetry(0), 250);
    } else {
      removeWidget();
    }
  }

  // Fallback URL watcher for any router edge cases
  let lastSeenHref = window.location.href;
  setInterval(() => {
    if (window.location.href !== lastSeenHref) {
      lastSeenHref = window.location.href;
      handleRouteCheck();
    }
  }, 800);

  handleRouteCheck();
})();
