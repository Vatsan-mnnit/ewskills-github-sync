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

  function getMonacoRef() {
    if (window.monaco?.editor) return window.monaco;
    if (typeof window.require === 'function') {
      try {
        const mod = window.require('vs/editor/editor.api');
        if (mod?.editor) return mod;
      } catch {
        // Ignore AMD lookup failure
      }
    }
    return null;
  }

  function extractFromVueComponent(startEl) {
    let node = startEl;
    for (let depth = 0; node && depth < 10; depth += 1, node = node.parentElement) {
      const comp = node.__vueParentComponent;
      if (!comp) continue;

      const candidates = [comp.exposed, comp.setupState, comp.ctx, comp.props].filter(Boolean);
      for (const bag of candidates) {
        // Direct Monaco editor instance or ref to editor instance
        for (const key of ['editor', 'editorRef', 'monacoEditor', 'instance']) {
          const raw = bag[key];
          const ed = raw && typeof raw === 'object' && 'value' in raw ? raw.value : raw;
          if (ed && typeof ed.getValue === 'function') {
            const val = ed.getValue();
            if (typeof val === 'string') {
              return {
                available: true,
                code: val,
                languageId: ed.getModel?.()?.getLanguageId?.() ?? null,
                source: `vue-${key}`
              };
            }
          }
          if (ed && typeof ed.getModel === 'function') {
            const m = ed.getModel();
            if (m && typeof m.getValue === 'function') {
              return {
                available: true,
                code: m.getValue(),
                languageId: m.getLanguageId?.() ?? null,
                source: `vue-${key}-model`
              };
            }
          }
        }

        // Fallback to Vue modelValue / value prop or state
        for (const key of ['value', 'modelValue', 'code']) {
          const raw = bag[key];
          const val = raw && typeof raw === 'object' && 'value' in raw ? raw.value : raw;
          if (typeof val === 'string' && val.length > 0) {
            return {
              available: true,
              code: val,
              languageId: null,
              source: `vue-prop-${key}`
            };
          }
        }
      }
    }
    return null;
  }

  function extractMonacoState() {
    const liveEditorEl =
      document.querySelector('[dusk="task-code-editor"] .monaco-editor[data-uri]') ||
      document.querySelector('[dusk="task-code-editor"] .monaco-editor') ||
      document.querySelector('.monaco-editor[data-uri]');
    const liveUri = liveEditorEl?.getAttribute('data-uri') || null;

    const monacoRef = getMonacoRef();
    if (monacoRef?.editor) {
      try {
        const models = monacoRef.editor.getModels?.() || [];
        const editors = monacoRef.editor.getEditors?.() || [];

        let primaryModel = null;
        let source = null;

        // 1. Prefer a LIVE connected editor inside [dusk="task-code-editor"] matching liveUri
        for (const ed of editors) {
          const dom = ed.getDomNode?.();
          const model = ed.getModel?.();
          if (!dom?.isConnected || !model) continue;
          if (!dom.closest?.('[dusk="task-code-editor"]')) continue;
          if (!liveUri || model.uri?.toString?.() === liveUri) {
            primaryModel = model;
            source = 'monaco-connected-editor';
            break;
          }
        }

        // 2. Any live connected editor inside [dusk="task-code-editor"]
        if (!primaryModel) {
          for (const ed of editors) {
            const dom = ed.getDomNode?.();
            const model = ed.getModel?.();
            if (!dom?.isConnected || !model) continue;
            if (dom.closest?.('[dusk="task-code-editor"]')) {
              primaryModel = model;
              source = 'monaco-connected-task-editor';
              break;
            }
          }
        }

        // 3. Exact URI match in models list
        if (!primaryModel && liveUri) {
          primaryModel = models.find((m) => m.uri?.toString?.() === liveUri) || null;
          if (primaryModel) source = 'monaco-uri-model';
        }

        // 4. Newest non-testbench model (Monaco appends newer models at the end)
        if (!primaryModel && models.length > 0) {
          primaryModel =
            [...models].reverse().find((m) => !String(m.uri || '').includes('testbench')) ||
            models[models.length - 1];
          if (primaryModel) source = 'monaco-latest-model';
        }

        if (primaryModel) {
          return {
            available: true,
            code: primaryModel.getValue?.() ?? null,
            languageId: primaryModel.getLanguageId?.() ?? null,
            source
          };
        }
      } catch {
        // Fall through to Vue component extraction
      }
    }

    if (liveEditorEl) {
      const vueResult = extractFromVueComponent(liveEditorEl);
      if (vueResult) return vueResult;
    }

    return { available: false, code: null, languageId: null, source: 'unavailable' };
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
