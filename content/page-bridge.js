(() => {
  if (window.__ewskillsSyncBridgeLoaded) return;
  window.__ewskillsSyncBridgeLoaded = true;

  const CHANNEL = '__EWSKILLS_SYNC_BRIDGE__';
  const SUBMISSION_URL_HINTS = [
    '/task/submission',
    '/submission/store',
    '/task/run',
    '/compile',
    '/execute',
    '/evaluate'
  ];

  function postToContent(type, payload = {}) {
    window.postMessage({ source: CHANNEL, type, payload }, window.location.origin);
  }

  function safeSerialize(value) {
    try {
      return JSON.parse(JSON.stringify(value));
    } catch {
      return null;
    }
  }

  function extractMonacoState() {
    const monacoRef = window.monaco;
    if (!monacoRef?.editor) {
      return { available: false, code: null, languageId: null };
    }

    try {
      const models = monacoRef.editor.getModels?.() || [];
      const editors = monacoRef.editor.getEditors?.() || [];

      let primaryModel = null;
      if (editors.length > 0) {
        // Prefer an editable model or the first model attached to the main task code editor
        for (const ed of editors) {
          const dom = ed.getDomNode?.();
          const model = ed.getModel?.();
          if (!model) continue;
          const inCodeEditor = dom?.closest?.('[dusk="task-code-editor"]');
          if (inCodeEditor) {
            primaryModel = model;
            break;
          }
        }
        if (!primaryModel) {
          primaryModel = editors[0]?.getModel?.() || null;
        }
      }

      if (!primaryModel && models.length > 0) {
        primaryModel = models.find((m) => !String(m.uri || '').includes('testbench')) || models[0];
      }

      if (!primaryModel) {
        return { available: true, code: null, languageId: null };
      }

      return {
        available: true,
        code: primaryModel.getValue?.() ?? null,
        languageId: primaryModel.getLanguageId?.() ?? null
      };
    } catch {
      return { available: false, code: null, languageId: null };
    }
  }

  function isRelevantSubmissionUrl(urlString) {
    if (!urlString) return false;
    const lower = String(urlString).toLowerCase();
    return SUBMISSION_URL_HINTS.some((hint) => lower.includes(hint));
  }

  function parseBodySafely(body) {
    if (!body) return null;
    if (typeof body === 'string') {
      try {
        return JSON.parse(body);
      } catch {
        return { raw: body.slice(0, 4000) };
      }
    }
    if (body instanceof FormData) {
      const out = {};
      for (const [k, v] of body.entries()) {
        if (typeof v === 'string') out[k] = v;
      }
      return out;
    }
    return null;
  }

  // Listen for requests from the isolated content script
  window.addEventListener('message', (event) => {
    if (event.source !== window || event.data?.source !== CHANNEL) return;
    if (event.data.type === 'REQUEST_EDITOR_CODE') {
      const state = extractMonacoState();
      postToContent('EDITOR_CODE_RESPONSE', {
        requestId: event.data.payload?.requestId,
        ...state
      });
    }
  });

  // Hook fetch for submission/run detection
  const originalFetch = window.fetch;
  if (typeof originalFetch === 'function') {
    window.fetch = async function (...args) {
      const [resource, init] = args;
      const url = typeof resource === 'string' ? resource : resource?.url || '';
      const method = (init?.method || resource?.method || 'GET').toUpperCase();
      const response = await originalFetch.apply(this, args);

      if (method === 'POST' && isRelevantSubmissionUrl(url)) {
        try {
          const clone = response.clone();
          const contentType = clone.headers.get('content-type') || '';
          let responseData = null;
          if (contentType.includes('application/json')) {
            responseData = await clone.json();
          } else {
            const text = await clone.text();
            try {
              responseData = JSON.parse(text);
            } catch {
              responseData = { rawText: text.slice(0, 4000) };
            }
          }

          postToContent('NETWORK_SUBMISSION_EVENT', {
            url,
            method,
            status: response.status,
            requestPayload: safeSerialize(parseBodySafely(init?.body)),
            responseData: safeSerialize(responseData),
            editorState: extractMonacoState()
          });
        } catch {
          // Never interfere with host page network calls
        }
      }

      return response;
    };
  }

  // Hook XMLHttpRequest (used by Axios / Inertia)
  const origOpen = XMLHttpRequest.prototype.open;
  const origSend = XMLHttpRequest.prototype.send;

  XMLHttpRequest.prototype.open = function (method, url, ...rest) {
    this.__ewskillsMeta = { method: String(method || 'GET').toUpperCase(), url: String(url || '') };
    return origOpen.apply(this, [method, url, ...rest]);
  };

  XMLHttpRequest.prototype.send = function (body) {
    const meta = this.__ewskillsMeta;
    if (meta && meta.method === 'POST' && isRelevantSubmissionUrl(meta.url)) {
      const requestPayload = safeSerialize(parseBodySafely(body));
      this.addEventListener('load', () => {
        try {
          let responseData = null;
          if (this.responseType === '' || this.responseType === 'text') {
            try {
              responseData = JSON.parse(this.responseText);
            } catch {
              responseData = { rawText: String(this.responseText || '').slice(0, 4000) };
            }
          } else if (this.responseType === 'json') {
            responseData = this.response;
          }

          postToContent('NETWORK_SUBMISSION_EVENT', {
            url: meta.url,
            method: meta.method,
            status: this.status,
            requestPayload,
            responseData: safeSerialize(responseData),
            editorState: extractMonacoState()
          });
        } catch {
          // Ignore parse errors
        }
      });
    }
    return origSend.apply(this, [body]);
  };

  // Notify isolated script on SPA route transitions
  const wrapHistory = (fnName) => {
    const original = history[fnName];
    if (typeof original !== 'function') return;
    history[fnName] = function (...args) {
      const result = original.apply(this, args);
      setTimeout(() => postToContent('ROUTE_CHANGED', { href: window.location.href }), 80);
      return result;
    };
  };

  wrapHistory('pushState');
  wrapHistory('replaceState');
  window.addEventListener('popstate', () => {
    setTimeout(() => postToContent('ROUTE_CHANGED', { href: window.location.href }), 80);
  });
  document.addEventListener('inertia:finish', () => {
    setTimeout(() => postToContent('ROUTE_CHANGED', { href: window.location.href }), 80);
  });
})();
