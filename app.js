(() => {
  'use strict';

  const STORAGE_KEYS = {
    CONFIG: 'relay_config_v1',
    CONVERSATIONS: 'relay_conversations_v1',
    ACTIVE_ID: 'relay_active_conv_v1',
    APPEARANCE: 'relay_appearance_v1',
    SIDEBAR_COLLAPSED: 'relay_sidebar_collapsed_v1'
  };

  const PRESETS = {
    openrouter: 'https://openrouter.ai/api/v1',
    openai: 'https://api.openai.com/v1',
    ollama: 'http://localhost:11434/v1',
    lmstudio: 'http://localhost:1234/v1',
    custom: ''
  };

  const DEFAULT_CONFIG = {
    baseUrl: '',
    apiKey: '',
    model: '',
    systemPrompt: '',
    temperature: 0.7,
    maxTokens: '',
    stream: true
  };

  const DEFAULT_APPEARANCE = {
    themeMode: 'dark',
    accent: 'mono',
    customColor: '#6b7280'
  };

  // State
  let config = loadConfig();
  let appearance = loadAppearance();
  let conversations = loadConversations();
  let activeConversationId = localStorage.getItem(STORAGE_KEYS.ACTIVE_ID) || null;
  let sidebarCollapsed = localStorage.getItem(STORAGE_KEYS.SIDEBAR_COLLAPSED) === 'true';
  let activeAbortController = null;
  let deferredInstallPrompt = null;
  let isStreaming = false;
  let pendingAttachments = [];
  let editingMessageId = null;

  const systemDarkQuery = window.matchMedia('(prefers-color-scheme: dark)');

  const $ = (id) => document.getElementById(id);

  const els = {
    appShell: $('app-shell'),
    sidebar: $('sidebar'),
    sidebarBackdrop: $('sidebar-backdrop'),
    sidebarCollapseBtn: $('sidebar-collapse-btn'),
    sidebarToggleBtn: $('sidebar-toggle-btn'),
    newChatBtn: $('new-chat-btn'),
    topbarNewChatBtn: $('topbar-new-chat-btn'),
    conversationList: $('conversation-list'),
    sidebarSettingsBtn: $('sidebar-settings-btn'),
    configStatusDot: $('config-status-dot'),
    configPillModel: $('config-pill-model'),
    configPillHost: $('config-pill-host'),
    metaThemeColor: $('meta-theme-color'),

    mainColumn: $('main-column'),
    topbarStatusDot: $('topbar-status-dot'),
    topbarModelLabel: $('topbar-model-label'),
    activeModelBtn: $('active-model-btn'),
    installPwaBtn: $('install-pwa-btn'),
    openSettingsBtn: $('open-settings-btn'),

    chatScroll: $('chat-scroll'),
    emptyState: $('empty-state'),
    quickSetupCard: $('quick-setup-card'),
    quickSetupForm: $('quick-setup-form'),
    qsBaseUrl: $('qs-base-url'),
    qsEndpointPreview: $('qs-endpoint-preview'),
    qsApiKey: $('qs-api-key'),
    qsToggleKey: $('qs-toggle-key'),
    qsModel: $('qs-model'),
    qsFetchModelsBtn: $('qs-fetch-models-btn'),
    qsModelPicker: $('qs-model-picker'),
    qsStatus: $('qs-status'),

    readyState: $('ready-state'),
    readyModelName: $('ready-model-name'),
    readyHostName: $('ready-host-name'),

    messagesContainer: $('messages-container'),

    composerForm: $('composer-form'),
    attachmentList: $('attachment-list'),
    fileInput: $('file-input'),
    attachFileBtn: $('attach-file-btn'),
    promptInput: $('prompt-input'),
    sendBtn: $('send-btn'),
    stopBtn: $('stop-btn'),

    settingsModal: $('settings-modal'),
    closeSettingsBtn: $('close-settings-btn'),
    settingsForm: $('settings-form'),
    cfgBaseUrl: $('cfg-base-url'),
    cfgEndpointPreview: $('cfg-endpoint-preview'),
    cfgApiKey: $('cfg-api-key'),
    cfgToggleKey: $('cfg-toggle-key'),
    cfgModel: $('cfg-model'),
    cfgFetchModelsBtn: $('cfg-fetch-models-btn'),
    cfgModelPicker: $('cfg-model-picker'),
    themeSegmented: $('theme-segmented'),
    accentPicker: $('accent-picker'),
    cfgCustomColor: $('cfg-custom-color'),
    cfgSystemPrompt: $('cfg-system-prompt'),
    cfgTemperature: $('cfg-temperature'),
    cfgTempVal: $('cfg-temp-val'),
    cfgMaxTokens: $('cfg-max-tokens'),
    cfgStream: $('cfg-stream'),
    cfgTestStatus: $('cfg-test-status'),
    cfgTestBtn: $('cfg-test-btn'),
    cfgSaveBtn: $('cfg-save-btn'),
    exportChatBtn: $('export-chat-btn'),
    clearAllBtn: $('clear-all-btn')
  };

  // --- Initialization ---
  function init() {
    applyAppearance();
    applySidebarCollapsed(sidebarCollapsed, false);

    if (activeConversationId && !conversations.some((c) => c.id === activeConversationId)) {
      activeConversationId = conversations.length > 0 ? conversations[0].id : null;
    }

    syncFormInputsFromConfig();
    renderAll();
    bindEvents();
    registerServiceWorker();
    autoResizePrompt();
  }

  // --- Storage Helpers ---
  function loadConfig() {
    try {
      const raw = localStorage.getItem(STORAGE_KEYS.CONFIG);
      return raw ? { ...DEFAULT_CONFIG, ...JSON.parse(raw) } : { ...DEFAULT_CONFIG };
    } catch {
      return { ...DEFAULT_CONFIG };
    }
  }

  function saveConfig(next) {
    config = { ...DEFAULT_CONFIG, ...next };
    localStorage.setItem(STORAGE_KEYS.CONFIG, JSON.stringify(config));
  }

  function loadAppearance() {
    try {
      const raw = localStorage.getItem(STORAGE_KEYS.APPEARANCE);
      return raw ? { ...DEFAULT_APPEARANCE, ...JSON.parse(raw) } : { ...DEFAULT_APPEARANCE };
    } catch {
      return { ...DEFAULT_APPEARANCE };
    }
  }

  function saveAppearance() {
    localStorage.setItem(STORAGE_KEYS.APPEARANCE, JSON.stringify(appearance));
  }

  function loadConversations() {
    try {
      const raw = localStorage.getItem(STORAGE_KEYS.CONVERSATIONS);
      const parsed = raw ? JSON.parse(raw) : [];
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  }

  function saveConversations() {
    localStorage.setItem(STORAGE_KEYS.CONVERSATIONS, JSON.stringify(conversations));
    if (activeConversationId) {
      localStorage.setItem(STORAGE_KEYS.ACTIVE_ID, activeConversationId);
    } else {
      localStorage.removeItem(STORAGE_KEYS.ACTIVE_ID);
    }
  }

  // --- Appearance & Color Utilities ---
  function parseHex(hex) {
    const clean = (hex || '').replace('#', '').trim();
    if (!/^[0-9a-fA-F]{6}$/.test(clean)) return null;
    return {
      r: parseInt(clean.slice(0, 2), 16),
      g: parseInt(clean.slice(2, 4), 16),
      b: parseInt(clean.slice(4, 6), 16)
    };
  }

  function computeContrastFg(hex) {
    const rgb = parseHex(hex);
    if (!rgb) return '#ffffff';
    const lin = [rgb.r, rgb.g, rgb.b].map((v) => {
      const s = v / 255;
      return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
    });
    const lum = 0.2126 * lin[0] + 0.7152 * lin[1] + 0.0722 * lin[2];
    return lum > 0.42 ? '#0e0e10' : '#ffffff';
  }

  function adjustHex(hex, delta) {
    const rgb = parseHex(hex);
    if (!rgb) return hex;
    const clamp = (n) => Math.max(0, Math.min(255, n));
    const toHex = (n) => clamp(n).toString(16).padStart(2, '0');
    return `#${toHex(rgb.r + delta)}${toHex(rgb.g + delta)}${toHex(rgb.b + delta)}`;
  }

  function clearCustomAccentProps() {
    const rootStyle = document.documentElement.style;
    ['--accent', '--accent-hover', '--accent-fg', '--accent-soft', '--accent-ring', '--status-ready', '--status-ok', '--status-ok-border', '--status-ok-bg']
      .forEach((p) => rootStyle.removeProperty(p));
  }

  function applyAppearance() {
    const resolvedTheme =
      appearance.themeMode === 'system'
        ? (systemDarkQuery.matches ? 'dark' : 'light')
        : (appearance.themeMode === 'light' ? 'light' : 'dark');

    const root = document.documentElement;
    root.setAttribute('data-theme', resolvedTheme);
    root.setAttribute('data-accent', appearance.accent || 'mono');
    els.metaThemeColor.setAttribute('content', resolvedTheme === 'light' ? '#ffffff' : '#0e0e10');

    clearCustomAccentProps();
    if (appearance.accent === 'custom') {
      const rgb = parseHex(appearance.customColor) || { r: 107, g: 114, b: 128 };
      const hex = appearance.customColor || '#6b7280';
      const hover = resolvedTheme === 'dark' ? adjustHex(hex, 18) : adjustHex(hex, -18);
      const fg = computeContrastFg(hex);
      root.style.setProperty('--accent', hex);
      root.style.setProperty('--accent-hover', hover);
      root.style.setProperty('--accent-fg', fg);
      root.style.setProperty('--accent-soft', `rgba(${rgb.r}, ${rgb.g}, ${rgb.b}, 0.14)`);
      root.style.setProperty('--accent-ring', `rgba(${rgb.r}, ${rgb.g}, ${rgb.b}, 0.28)`);
      root.style.setProperty('--status-ready', hex);
      root.style.setProperty('--status-ok', hex);
      root.style.setProperty('--status-ok-border', `rgba(${rgb.r}, ${rgb.g}, ${rgb.b}, 0.36)`);
      root.style.setProperty('--status-ok-bg', `rgba(${rgb.r}, ${rgb.g}, ${rgb.b}, 0.10)`);
    }

    syncAppearanceControls();
  }

  function syncAppearanceControls() {
    els.themeSegmented.querySelectorAll('[data-theme-choice]').forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.themeChoice === appearance.themeMode);
    });
    els.accentPicker.querySelectorAll('[data-accent-choice]').forEach((el) => {
      el.classList.toggle('active', el.dataset.accentChoice === appearance.accent);
    });
    els.cfgCustomColor.value = appearance.customColor || '#6b7280';
  }

  // --- Sidebar State ---
  function applySidebarCollapsed(collapsed, persist = true) {
    sidebarCollapsed = Boolean(collapsed);
    els.appShell.classList.toggle('sidebar-collapsed', sidebarCollapsed);
    if (persist) {
      localStorage.setItem(STORAGE_KEYS.SIDEBAR_COLLAPSED, String(sidebarCollapsed));
    }
  }

  function isMobileViewport() {
    return window.innerWidth <= 768;
  }

  function openMobileSidebar() {
    els.sidebar.classList.add('open');
    els.sidebarBackdrop.classList.add('open');
  }

  function closeMobileSidebar() {
    els.sidebar.classList.remove('open');
    els.sidebarBackdrop.classList.remove('open');
  }

  // --- Endpoint Resolution ---
  function resolveEndpoints(rawUrl) {
    const clean = (rawUrl || '').trim().replace(/\/+$/, '');
    if (!clean) {
      return { chatUrl: '', modelsUrl: '', host: '', valid: false };
    }

    if (clean.endsWith('/chat/completions')) {
      const modelsUrl = clean.replace(/\/chat\/completions$/, '/models');
      let host = clean;
      try {
        host = new URL(clean).host;
      } catch {}
      return { chatUrl: clean, modelsUrl, host, valid: true };
    }

    try {
      const parsed = new URL(clean);
      const isRoot = parsed.pathname === '/' || parsed.pathname === '';
      const chatUrl = isRoot ? `${clean}/v1/chat/completions` : `${clean}/chat/completions`;
      const modelsUrl = isRoot ? `${clean}/v1/models` : `${clean}/models`;
      return { chatUrl, modelsUrl, host: parsed.host, valid: true };
    } catch {
      return { chatUrl: '', modelsUrl: '', host: '', valid: false };
    }
  }

  function isConfigured() {
    const ep = resolveEndpoints(config.baseUrl);
    return Boolean(ep.valid && (config.model || '').trim());
  }

  function updateEndpointPreview(inputEl, previewEl) {
    const val = inputEl.value.trim();
    if (!val) {
      previewEl.textContent = '';
      return;
    }
    const ep = resolveEndpoints(val);
    if (!ep.valid) {
      previewEl.textContent = 'URL invalide (ex: https://openrouter.ai/api/v1)';
      return;
    }
    previewEl.textContent = `Endpoint : ${ep.chatUrl}`;
  }

  function syncPresetHighlight(containerSelector, urlValue) {
    const clean = (urlValue || '').trim().replace(/\/+$/, '');
    document.querySelectorAll(containerSelector).forEach((group) => {
      let matched = false;
      group.querySelectorAll('.chip').forEach((btn) => {
        const presetKey = btn.dataset.preset;
        const presetUrl = PRESETS[presetKey];
        const isMatch = presetKey !== 'custom' && presetUrl === clean;
        if (isMatch) matched = true;
        btn.classList.toggle('active', isMatch);
      });
      const customBtn = group.querySelector('[data-preset="custom"]');
      if (customBtn) {
        customBtn.classList.toggle('active', Boolean(clean) && !matched);
      }
    });
  }

  // --- Models Fetch ---
  async function fetchModels(baseUrl, apiKey) {
    const ep = resolveEndpoints(baseUrl);
    if (!ep.valid) {
      throw new Error('Veuillez saisir une URL de source valide.');
    }

    const headers = {};
    if ((apiKey || '').trim()) {
      headers.Authorization = `Bearer ${apiKey.trim()}`;
    }

    const res = await fetch(ep.modelsUrl, { method: 'GET', headers });
    if (!res.ok) {
      throw new Error(await extractHttpError(res));
    }

    const data = await res.json();
    let list = [];
    if (Array.isArray(data?.data)) {
      list = data.data.map((m) => m.id || m.name).filter(Boolean);
    } else if (Array.isArray(data?.models)) {
      list = data.models.map((m) => (typeof m === 'string' ? m : m.id || m.name)).filter(Boolean);
    }

    list = [...new Set(list)].sort((a, b) => a.localeCompare(b));
    if (list.length === 0) {
      throw new Error('Aucun modèle retourné par cette source.');
    }
    return list;
  }

  function populateModelPicker(selectEl, inputEl, models) {
    selectEl.innerHTML = '';
    const placeholder = document.createElement('option');
    placeholder.value = '';
    placeholder.textContent = `Choisir parmi ${models.length} modèle(s)…`;
    selectEl.appendChild(placeholder);

    models.forEach((id) => {
      const opt = document.createElement('option');
      opt.value = id;
      opt.textContent = id;
      if (inputEl.value.trim() === id) opt.selected = true;
      selectEl.appendChild(opt);
    });

    selectEl.classList.remove('hidden');
    if (!inputEl.value.trim() && models.length > 0) {
      inputEl.value = models[0];
      selectEl.value = models[0];
    }
  }

  async function extractHttpError(response) {
    const status = response.status;
    let detail = '';
    try {
      const text = await response.text();
      if (text) {
        try {
          const json = JSON.parse(text);
          detail = json?.error?.message || json?.message || json?.detail || text;
        } catch {
          detail = text.slice(0, 220);
        }
      }
    } catch {}

    if (status === 401 || status === 403) {
      return `Clé API refusée ou manquante (${status})${detail ? ` : ${detail}` : ''}`;
    }
    if (status === 404) {
      return `Endpoint ou modèle introuvable (404)${detail ? ` : ${detail}` : ''}`;
    }
    if (status === 429) {
      return `Limite de requêtes atteinte (429)${detail ? ` : ${detail}` : ''}`;
    }
    return `Erreur serveur (${status})${detail ? ` : ${detail}` : ''}`;
  }

  function formatFetchException(err) {
    if (err instanceof TypeError) {
      return `Connexion impossible vers la source (vérifiez l'URL, le réseau ou les règles CORS du serveur).`;
    }
    return err?.message || 'Erreur inconnue.';
  }

  function setInlineStatus(el, type, message) {
    if (!message) {
      el.classList.add('hidden');
      el.textContent = '';
      el.classList.remove('ok', 'err');
      return;
    }
    el.textContent = message;
    el.classList.remove('hidden', 'ok', 'err');
    if (type === 'ok') el.classList.add('ok');
    if (type === 'err') el.classList.add('err');
  }

  // --- Conversations ---
  function getActiveConversation() {
    return conversations.find((c) => c.id === activeConversationId) || null;
  }

  function createConversation() {
    const conv = {
      id: `c_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
      title: 'Nouvelle discussion',
      createdAt: Date.now(),
      updatedAt: Date.now(),
      messages: []
    };
    conversations.unshift(conv);
    activeConversationId = conv.id;
    saveConversations();
    return conv;
  }

  function selectConversation(id) {
    if (isStreaming) return;
    editingMessageId = null;
    activeConversationId = id;
    saveConversations();
    closeMobileSidebar();
    renderAll();
  }

  function renameConversation(id, newTitle) {
    const trimmed = (newTitle || '').trim();
    if (!trimmed) return;
    const conv = conversations.find((c) => c.id === id);
    if (conv) {
      conv.title = trimmed;
      conv.updatedAt = Date.now();
      saveConversations();
    }
    renderConversationList();
  }

  function deleteConversation(id) {
    if (isStreaming) return;
    conversations = conversations.filter((c) => c.id !== id);
    if (activeConversationId === id) {
      activeConversationId = conversations.length > 0 ? conversations[0].id : null;
    }
    saveConversations();
    renderAll();
  }

  function startNewChat() {
    if (isStreaming) return;
    editingMessageId = null;
    activeConversationId = null;
    pendingAttachments = [];
    renderAttachmentStrip();
    saveConversations();
    closeMobileSidebar();
    renderAll();
    els.promptInput.focus();
  }

  function makeTitleFromText(text) {
    const cleaned = (text || '').replace(/\s+/g, ' ').trim();
    return cleaned.length > 46 ? `${cleaned.slice(0, 46)}…` : cleaned || 'Discussion';
  }

  // --- Attachments ---
  function handleFilesSelected(fileList) {
    const files = Array.from(fileList || []);
    files.forEach((file) => {
      if (pendingAttachments.length >= 6) return;
      const isImage = file.type.startsWith('image/');
      const reader = new FileReader();
      reader.onload = () => {
        if (isImage) {
          pendingAttachments.push({
            id: `att_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
            type: 'image',
            name: file.name,
            dataUrl: String(reader.result || '')
          });
        } else {
          const textContent = String(reader.result || '').slice(0, 80000);
          pendingAttachments.push({
            id: `att_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
            type: 'text',
            name: file.name,
            content: textContent
          });
        }
        renderAttachmentStrip();
      };
      if (isImage) {
        reader.readAsDataURL(file);
      } else {
        reader.readAsText(file);
      }
    });
    els.fileInput.value = '';
  }

  function renderAttachmentStrip() {
    els.attachmentList.innerHTML = '';
    if (pendingAttachments.length === 0) {
      els.attachmentList.classList.add('hidden');
      return;
    }
    els.attachmentList.classList.remove('hidden');
    pendingAttachments.forEach((att) => {
      const chip = document.createElement('span');
      chip.className = 'attachment-chip';

      const nameSpan = document.createElement('span');
      nameSpan.className = 'attachment-chip-name';
      nameSpan.textContent = att.type === 'image' ? `Img: ${att.name}` : att.name;

      const rmBtn = document.createElement('button');
      rmBtn.type = 'button';
      rmBtn.className = 'attachment-remove-btn';
      rmBtn.setAttribute('aria-label', `Retirer ${att.name}`);
      rmBtn.textContent = '×';
      rmBtn.addEventListener('click', () => {
        pendingAttachments = pendingAttachments.filter((a) => a.id !== att.id);
        renderAttachmentStrip();
      });

      chip.appendChild(nameSpan);
      chip.appendChild(rmBtn);
      els.attachmentList.appendChild(chip);
    });
  }

  // --- Rendering ---
  function renderAll() {
    renderConfigBadges();
    renderConversationList();
    renderChatArea();
  }

  function renderConfigBadges() {
    const ep = resolveEndpoints(config.baseUrl);
    const configured = isConfigured();

    els.configStatusDot.classList.toggle('ready', configured);
    els.topbarStatusDot.classList.toggle('ready', configured);

    if (configured) {
      els.configPillModel.textContent = config.model;
      els.configPillHost.textContent = ep.host || config.baseUrl;
      els.topbarModelLabel.textContent = config.model;
      els.readyModelName.textContent = config.model;
      els.readyHostName.textContent = ep.host || config.baseUrl;
    } else {
      els.configPillModel.textContent = 'Non configuré';
      els.configPillHost.textContent = 'Source & clé API';
      els.topbarModelLabel.textContent = 'Configurer l\'API';
    }
  }

  function renderConversationList() {
    els.conversationList.innerHTML = '';
    if (conversations.length === 0) {
      const empty = document.createElement('div');
      empty.className = 'conv-empty';
      empty.textContent = 'Aucune discussion.';
      els.conversationList.appendChild(empty);
      return;
    }

    conversations.forEach((conv) => {
      const item = document.createElement('div');
      item.className = `conv-item${conv.id === activeConversationId ? ' active' : ''}`;

      const selectBtn = document.createElement('button');
      selectBtn.type = 'button';
      selectBtn.className = 'conv-select-btn';
      selectBtn.textContent = conv.title;
      selectBtn.title = conv.title;
      selectBtn.addEventListener('click', () => selectConversation(conv.id));

      const actions = document.createElement('div');
      actions.className = 'conv-item-actions';

      const renameBtn = document.createElement('button');
      renameBtn.type = 'button';
      renameBtn.className = 'conv-action-btn';
      renameBtn.title = 'Renommer';
      renameBtn.setAttribute('aria-label', `Renommer ${conv.title}`);
      renameBtn.innerHTML = `<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 20h9"></path><path d="M16.5 3.5a2.121 2.121 0 0 1 3 3L7 19l-4 1 1-4L16.5 3.5z"></path></svg>`;
      renameBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        startInlineRename(item, conv);
      });

      const delBtn = document.createElement('button');
      delBtn.type = 'button';
      delBtn.className = 'conv-action-btn';
      delBtn.title = 'Supprimer';
      delBtn.setAttribute('aria-label', `Supprimer ${conv.title}`);
      delBtn.innerHTML = `<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="3 6 5 6 21 6"></polyline><path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6"></path></svg>`;
      delBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        deleteConversation(conv.id);
      });

      actions.appendChild(renameBtn);
      actions.appendChild(delBtn);

      item.appendChild(selectBtn);
      item.appendChild(actions);
      els.conversationList.appendChild(item);
    });
  }

  function startInlineRename(itemEl, conv) {
    if (isStreaming) return;
    const input = document.createElement('input');
    input.type = 'text';
    input.className = 'conv-rename-input';
    input.value = conv.title;
    itemEl.innerHTML = '';
    itemEl.appendChild(input);
    input.focus();
    input.select();

    let committed = false;
    const finish = (save) => {
      if (committed) return;
      committed = true;
      if (save) renameConversation(conv.id, input.value);
      else renderConversationList();
    };

    input.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        finish(true);
      } else if (e.key === 'Escape') {
        finish(false);
      }
    });
    input.addEventListener('blur', () => finish(true));
  }

  function renderChatArea() {
    const conv = getActiveConversation();
    const hasMessages = Boolean(conv && conv.messages.length > 0);
    const configured = isConfigured();

    els.mainColumn.classList.toggle('is-unconfigured', !hasMessages && !configured);
    els.mainColumn.classList.toggle('is-empty-chat', !hasMessages && configured);

    if (!hasMessages) {
      els.messagesContainer.classList.add('hidden');
      els.messagesContainer.innerHTML = '';
      els.emptyState.classList.remove('hidden');

      if (configured) {
        els.quickSetupCard.classList.add('hidden');
        els.readyState.classList.remove('hidden');
      } else {
        els.quickSetupCard.classList.remove('hidden');
        els.readyState.classList.add('hidden');
      }
      return;
    }

    els.emptyState.classList.add('hidden');
    els.messagesContainer.classList.remove('hidden');
    els.messagesContainer.innerHTML = '';

    conv.messages.forEach((msg, index) => {
      const isLastAssistant =
        msg.role === 'assistant' && index === conv.messages.length - 1;
      const node = createMessageElement(msg, index, { isLastAssistant, streaming: false });
      els.messagesContainer.appendChild(node);
    });

    scrollToBottom();
  }

  function createMessageElement(msg, msgIndex, { isLastAssistant = false, streaming = false } = {}) {
    const row = document.createElement('article');
    row.className = `message-row ${msg.role}`;
    if (msg.id) row.dataset.msgId = msg.id;

    const label = document.createElement('div');
    label.className = 'message-role-label';
    if (msg.role === 'assistant') {
      const dot = document.createElement('span');
      dot.className = 'assistant-badge-dot';
      dot.setAttribute('aria-hidden', 'true');
      label.appendChild(dot);
      label.appendChild(document.createTextNode(msg.model || config.model || 'Assistant'));
    } else {
      label.textContent = 'Vous';
    }
    row.appendChild(label);

    const bubble = document.createElement('div');
    bubble.className = 'message-bubble';

    if (msg.role === 'user') {
      if (editingMessageId && editingMessageId === msg.id) {
        renderInlineMessageEditor(bubble, msg, msgIndex);
      } else {
        if (Array.isArray(msg.attachments) && msg.attachments.length > 0) {
          const attWrap = document.createElement('div');
          attWrap.className = 'message-attachments-view';
          msg.attachments.forEach((att) => {
            if (att.type === 'image' && att.dataUrl) {
              const img = document.createElement('img');
              img.src = att.dataUrl;
              img.alt = att.name;
              img.className = 'msg-att-thumb';
              attWrap.appendChild(img);
            } else {
              const chip = document.createElement('span');
              chip.className = 'msg-att-chip';
              chip.textContent = att.name;
              attWrap.appendChild(chip);
            }
          });
          bubble.appendChild(attWrap);
        }
        const textSpan = document.createElement('span');
        textSpan.textContent = msg.content;
        bubble.appendChild(textSpan);
      }
    } else {
      updateAssistantBubble(bubble, msg, streaming);
    }

    row.appendChild(bubble);

    if (!streaming && editingMessageId !== msg.id) {
      const actions = document.createElement('div');
      actions.className = 'message-actions';

      const copyBtn = document.createElement('button');
      copyBtn.type = 'button';
      copyBtn.className = 'msg-action-btn';
      copyBtn.textContent = 'Copier';
      copyBtn.addEventListener('click', () => copyText(msg.content || '', copyBtn));
      actions.appendChild(copyBtn);

      if (msg.role === 'user' && !isStreaming) {
        const editBtn = document.createElement('button');
        editBtn.type = 'button';
        editBtn.className = 'msg-action-btn';
        editBtn.textContent = 'Modifier';
        editBtn.addEventListener('click', () => {
          editingMessageId = msg.id;
          renderChatArea();
        });
        actions.appendChild(editBtn);
      }

      if (isLastAssistant) {
        const regenBtn = document.createElement('button');
        regenBtn.type = 'button';
        regenBtn.className = 'msg-action-btn';
        regenBtn.textContent = 'Régénérer';
        regenBtn.addEventListener('click', () => regenerateLastAssistant());
        actions.appendChild(regenBtn);
      }

      row.appendChild(actions);
    }

    return row;
  }

  function renderInlineMessageEditor(bubble, msg, msgIndex) {
    const box = document.createElement('div');
    box.className = 'inline-edit-box';

    const ta = document.createElement('textarea');
    ta.className = 'inline-edit-textarea';
    ta.value = msg.content;

    const btnRow = document.createElement('div');
    btnRow.className = 'inline-edit-actions';

    const cancelBtn = document.createElement('button');
    cancelBtn.type = 'button';
    cancelBtn.className = 'btn btn-ghost btn-sm';
    cancelBtn.textContent = 'Annuler';
    cancelBtn.addEventListener('click', () => {
      editingMessageId = null;
      renderChatArea();
    });

    const saveBtn = document.createElement('button');
    saveBtn.type = 'button';
    saveBtn.className = 'btn btn-primary btn-sm';
    saveBtn.textContent = 'Envoyer';
    saveBtn.addEventListener('click', async () => {
      const nextText = ta.value.trim();
      if (!nextText || isStreaming) return;
      const conv = getActiveConversation();
      if (!conv) return;
      msg.content = nextText;
      conv.messages = conv.messages.slice(0, msgIndex + 1);
      editingMessageId = null;
      saveConversations();
      await runAssistantTurn(conv);
    });

    btnRow.appendChild(cancelBtn);
    btnRow.appendChild(saveBtn);
    box.appendChild(ta);
    box.appendChild(btnRow);
    bubble.appendChild(box);
    requestAnimationFrame(() => ta.focus());
  }

  function splitThinkTags(rawContent, explicitReasoning) {
    let content = rawContent || '';
    const extracted = [];

    if (explicitReasoning) {
      extracted.push(explicitReasoning.trim());
    }

    content = content.replace(/<think>([\s\S]*?)<\/think>/gi, (_, inner) => {
      if (inner.trim()) extracted.push(inner.trim());
      return '';
    });

    const openIdx = content.search(/<think>/i);
    if (openIdx !== -1) {
      const after = content.slice(openIdx + 7).trim();
      if (after) extracted.push(after);
      content = content.slice(0, openIdx);
    }

    return {
      reasoning: extracted.join('\n\n'),
      cleanContent: content.trimStart()
    };
  }

  function updateAssistantBubble(bubble, msg, streaming) {
    const { reasoning, cleanContent } = splitThinkTags(msg.content, msg.reasoning);
    bubble.innerHTML = '';

    if (reasoning) {
      const details = document.createElement('details');
      details.className = 'thinking-block';
      const summary = document.createElement('summary');
      summary.className = 'thinking-summary';
      summary.textContent = streaming && !cleanContent ? 'Réflexion en cours…' : 'Réflexion';
      const body = document.createElement('div');
      body.className = 'thinking-body';
      body.textContent = reasoning;
      details.appendChild(summary);
      details.appendChild(body);
      bubble.appendChild(details);
    }

    if (cleanContent) {
      const mdWrap = document.createElement('div');
      mdWrap.className = 'md-body';
      mdWrap.innerHTML = renderMarkdown(cleanContent);
      bindCodeCopyButtons(mdWrap);
      if (streaming) {
        const cursor = document.createElement('span');
        cursor.className = 'typing-cursor';
        cursor.setAttribute('aria-hidden', 'true');
        mdWrap.appendChild(cursor);
      }
      bubble.appendChild(mdWrap);
    } else if (streaming && !reasoning) {
      const mdWrap = document.createElement('div');
      mdWrap.className = 'md-body';
      const cursor = document.createElement('span');
      cursor.className = 'typing-cursor';
      cursor.setAttribute('aria-hidden', 'true');
      mdWrap.appendChild(cursor);
      bubble.appendChild(mdWrap);
    }

    if (msg.error) {
      const errEl = document.createElement('div');
      errEl.className = 'message-error-banner';
      errEl.textContent = msg.error;
      bubble.appendChild(errEl);
    }
  }

  function scrollToBottom() {
    requestAnimationFrame(() => {
      els.chatScroll.scrollTop = els.chatScroll.scrollHeight;
    });
  }

  // --- Safe Markdown Renderer (with GFM Tables) ---
  function escapeHtml(str) {
    return str
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function renderInline(escaped) {
    const inlineCodes = [];
    let out = escaped.replace(/`([^`\n]+)`/g, (_, code) => {
      const idx = inlineCodes.length;
      inlineCodes.push(`<code class="inline-code">${code}</code>`);
      return `@@INLINECODE_${idx}@@`;
    });

    out = out.replace(/\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)/g, (_, label, url) => {
      return `<a href="${url}" target="_blank" rel="noopener noreferrer">${label}</a>`;
    });

    out = out.replace(/\*\*([^*\n]+)\*\*/g, '<strong>$1</strong>');
    out = out.replace(/__([^_\n]+)__/g, '<strong>$1</strong>');
    out = out.replace(/(^|[^*])\*([^*\n]+)\*(?!\*)/g, '$1<em>$2</em>');

    inlineCodes.forEach((html, idx) => {
      out = out.replace(`@@INLINECODE_${idx}@@`, html);
    });

    return out;
  }

  function parseTableRow(line) {
    return line
      .trim()
      .replace(/^\|/, '')
      .replace(/\|$/, '')
      .split('|')
      .map((cell) => cell.trim());
  }

  function isTableDivider(line) {
    const trimmed = line.trim();
    if (!trimmed.includes('|')) return false;
    const cells = parseTableRow(trimmed);
    return cells.length > 0 && cells.every((c) => /^:?-{2,}:?$/.test(c));
  }

  function renderMarkdown(rawText) {
    if (!rawText) return '';

    const codeBlocks = [];
    const normalized = rawText.replace(/\r\n/g, '\n');
    const withPlaceholders = normalized.replace(/```([a-zA-Z0-9_+-]*)\n?([\s\S]*?)```/g, (_, lang, code) => {
      const idx = codeBlocks.length;
      const safeLang = escapeHtml((lang || 'code').trim() || 'code');
      const safeCode = escapeHtml(code.replace(/\n$/, ''));
      codeBlocks.push(
        `<div class="code-block">` +
          `<div class="code-header"><span>${safeLang}</span><button type="button" class="code-copy-btn">Copier</button></div>` +
          `<pre><code>${safeCode}</code></pre>` +
        `</div>`
      );
      return `\n@@CODEBLOCK_${idx}@@\n`;
    });

    const lines = escapeHtml(withPlaceholders).split('\n');
    const htmlParts = [];
    let i = 0;

    while (i < lines.length) {
      const line = lines[i];
      const trimmed = line.trim();

      if (!trimmed) {
        i++;
        continue;
      }

      const cbMatch = trimmed.match(/^@@CODEBLOCK_(\d+)@@$/);
      if (cbMatch) {
        htmlParts.push(codeBlocks[Number(cbMatch[1])]);
        i++;
        continue;
      }

      // GFM Table
      if (trimmed.includes('|') && i + 1 < lines.length && isTableDivider(lines[i + 1])) {
        const headers = parseTableRow(trimmed);
        i += 2;
        const bodyRows = [];
        while (i < lines.length && lines[i].trim().includes('|')) {
          bodyRows.push(parseTableRow(lines[i]));
          i++;
        }
        const thead = `<thead><tr>${headers.map((h) => `<th>${renderInline(h)}</th>`).join('')}</tr></thead>`;
        const tbody = bodyRows.length
          ? `<tbody>${bodyRows.map((r) => `<tr>${headers.map((_, idx) => `<td>${renderInline(r[idx] || '')}</td>`).join('')}</tr>`).join('')}</tbody>`
          : '';
        htmlParts.push(`<div class="table-wrap"><table>${thead}${tbody}</table></div>`);
        continue;
      }

      if (/^([-*_]){3,}$/.test(trimmed)) {
        htmlParts.push('<hr />');
        i++;
        continue;
      }

      const headingMatch = line.match(/^(#{1,4})\s+(.+)$/);
      if (headingMatch) {
        const level = headingMatch[1].length;
        htmlParts.push(`<h${level}>${renderInline(headingMatch[2])}</h${level}>`);
        i++;
        continue;
      }

      if (trimmed.startsWith('&gt;')) {
        const quoteLines = [];
        while (i < lines.length && lines[i].trim().startsWith('&gt;')) {
          quoteLines.push(renderInline(lines[i].trim().replace(/^&gt;\s?/, '')));
          i++;
        }
        htmlParts.push(`<blockquote>${quoteLines.join('<br />')}</blockquote>`);
        continue;
      }

      if (/^[-*+]\s+/.test(trimmed)) {
        const items = [];
        while (i < lines.length && /^[-*+]\s+/.test(lines[i].trim())) {
          items.push(`<li>${renderInline(lines[i].trim().replace(/^[-*+]\s+/, ''))}</li>`);
          i++;
        }
        htmlParts.push(`<ul>${items.join('')}</ul>`);
        continue;
      }

      if (/^\d+\.\s+/.test(trimmed)) {
        const items = [];
        while (i < lines.length && /^\d+\.\s+/.test(lines[i].trim())) {
          items.push(`<li>${renderInline(lines[i].trim().replace(/^\d+\.\s+/, ''))}</li>`);
          i++;
        }
        htmlParts.push(`<ol>${items.join('')}</ol>`);
        continue;
      }

      const paraLines = [];
      while (
        i < lines.length &&
        lines[i].trim() &&
        !/^@@CODEBLOCK_\d+@@$/.test(lines[i].trim()) &&
        !(lines[i].trim().includes('|') && i + 1 < lines.length && isTableDivider(lines[i + 1])) &&
        !/^(#{1,4})\s+/.test(lines[i]) &&
        !/^[-*+]\s+/.test(lines[i].trim()) &&
        !/^\d+\.\s+/.test(lines[i].trim()) &&
        !lines[i].trim().startsWith('&gt;') &&
        !/^([-*_]){3,}$/.test(lines[i].trim())
      ) {
        paraLines.push(renderInline(lines[i]));
        i++;
      }
      htmlParts.push(`<p>${paraLines.join('<br />')}</p>`);
    }

    return htmlParts.join('');
  }

  function bindCodeCopyButtons(container) {
    container.querySelectorAll('.code-copy-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        const codeEl = btn.closest('.code-block')?.querySelector('pre code');
        copyText(codeEl ? codeEl.textContent : '', btn);
      });
    });
  }

  async function copyText(text, btn) {
    try {
      await navigator.clipboard.writeText(text);
    } catch {
      const ta = document.createElement('textarea');
      ta.value = text;
      ta.style.position = 'fixed';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.select();
      document.execCommand('copy');
      ta.remove();
    }
    const prev = btn.textContent;
    btn.textContent = 'Copié';
    setTimeout(() => {
      btn.textContent = prev;
    }, 1400);
  }

  // --- Chat Submission & SSE Streaming ---
  function buildApiMessageContent(msg) {
    const atts = Array.isArray(msg.attachments) ? msg.attachments : [];
    if (atts.length === 0) return msg.content;

    const textAttachments = atts.filter((a) => a.type === 'text');
    const imageAttachments = atts.filter((a) => a.type === 'image' && a.dataUrl);

    let combinedText = msg.content || '';
    if (textAttachments.length > 0) {
      const fileContext = textAttachments
        .map((f) => `[Fichier joint : ${f.name}]\n\`\`\`\n${f.content}\n\`\`\``)
        .join('\n\n');
      combinedText = `${fileContext}\n\n${combinedText}`;
    }

    if (imageAttachments.length === 0) return combinedText;

    const parts = [{ type: 'text', text: combinedText }];
    imageAttachments.forEach((img) => {
      parts.push({ type: 'image_url', image_url: { url: img.dataUrl } });
    });
    return parts;
  }

  async function handleSendPrompt() {
    if (isStreaming) return;
    const text = els.promptInput.value.trim();
    if (!text && pendingAttachments.length === 0) return;

    if (!isConfigured()) {
      openSettingsModal();
      setInlineStatus(els.cfgTestStatus, 'err', 'Configurez d’abord votre source API et le modèle.');
      return;
    }

    let conv = getActiveConversation();
    if (!conv) {
      conv = createConversation();
    }

    if (conv.messages.length === 0) {
      conv.title = makeTitleFromText(text || pendingAttachments[0]?.name);
    }

    const userMsg = {
      id: `m_${Date.now()}_u`,
      role: 'user',
      content: text,
      attachments: pendingAttachments.map((a) => ({ ...a }))
    };
    conv.messages.push(userMsg);
    conv.updatedAt = Date.now();
    saveConversations();

    els.promptInput.value = '';
    pendingAttachments = [];
    renderAttachmentStrip();
    autoResizePrompt();
    renderConversationList();

    await runAssistantTurn(conv);
  }

  async function regenerateLastAssistant() {
    if (isStreaming) return;
    const conv = getActiveConversation();
    if (!conv || conv.messages.length === 0) return;

    if (conv.messages[conv.messages.length - 1].role === 'assistant') {
      conv.messages.pop();
    }
    if (conv.messages.length === 0) return;
    saveConversations();
    await runAssistantTurn(conv);
  }

  async function runAssistantTurn(conv) {
    const ep = resolveEndpoints(config.baseUrl);
    const assistantMsg = {
      id: `m_${Date.now()}_a`,
      role: 'assistant',
      model: config.model,
      content: '',
      reasoning: '',
      error: ''
    };
    conv.messages.push(assistantMsg);

    els.mainColumn.classList.remove('is-empty-chat', 'is-unconfigured');
    els.emptyState.classList.add('hidden');
    els.messagesContainer.classList.remove('hidden');
    els.messagesContainer.innerHTML = '';

    let assistantBubble = null;
    conv.messages.forEach((m, idx) => {
      const isLast = idx === conv.messages.length - 1;
      const node = createMessageElement(m, idx, {
        isLastAssistant: !isLast && m.role === 'assistant',
        streaming: isLast
      });
      if (isLast) {
        assistantBubble = node.querySelector('.message-bubble');
      }
      els.messagesContainer.appendChild(node);
    });
    scrollToBottom();

    const apiMessages = [];
    if ((config.systemPrompt || '').trim()) {
      apiMessages.push({ role: 'system', content: config.systemPrompt.trim() });
    }
    for (let i = 0; i < conv.messages.length - 1; i++) {
      const m = conv.messages[i];
      if (!m.error || m.content) {
        apiMessages.push({
          role: m.role,
          content: m.role === 'user' ? buildApiMessageContent(m) : m.content
        });
      }
    }

    const body = {
      model: config.model.trim(),
      messages: apiMessages,
      temperature: Number.isFinite(Number(config.temperature)) ? Number(config.temperature) : 0.7,
      stream: Boolean(config.stream)
    };
    const maxTok = parseInt(config.maxTokens, 10);
    if (Number.isFinite(maxTok) && maxTok > 0) {
      body.max_tokens = maxTok;
    }

    const headers = { 'Content-Type': 'application/json' };
    if ((config.apiKey || '').trim()) {
      headers.Authorization = `Bearer ${config.apiKey.trim()}`;
    }

    setStreamingState(true);
    activeAbortController = new AbortController();

    try {
      const res = await fetch(ep.chatUrl, {
        method: 'POST',
        headers,
        body: JSON.stringify(body),
        signal: activeAbortController.signal
      });

      if (!res.ok) {
        throw new Error(await extractHttpError(res));
      }

      const contentType = (res.headers.get('content-type') || '').toLowerCase();
      if (contentType.includes('application/json') && !contentType.includes('text/event-stream')) {
        const data = await res.json();
        const choice = data?.choices?.[0];
        const msgObj = choice?.message || {};
        assistantMsg.content = msgObj.content || choice?.text || '';
        assistantMsg.reasoning = msgObj.reasoning_content || msgObj.reasoning || '';
        if (assistantBubble) updateAssistantBubble(assistantBubble, assistantMsg, false);
      } else {
        await readSseStream(res, (deltaText, deltaReasoning) => {
          if (deltaText) assistantMsg.content += deltaText;
          if (deltaReasoning) assistantMsg.reasoning += deltaReasoning;
          if (assistantBubble) {
            updateAssistantBubble(assistantBubble, assistantMsg, true);
            scrollToBottom();
          }
        });
      }
    } catch (err) {
      if (err?.name !== 'AbortError') {
        assistantMsg.error = formatFetchException(err);
      }
    } finally {
      activeAbortController = null;
      setStreamingState(false);
      conv.updatedAt = Date.now();
      saveConversations();
      renderChatArea();
    }
  }

  async function readSseStream(response, onDelta) {
    if (!response.body) {
      throw new Error('Réponse stream vide.');
    }
    const reader = response.body.getReader();
    const decoder = new TextDecoder('utf-8');
    let buffer = '';

    while (true) {
      const { value, done } = await reader.read();
      if (done) break;

      buffer += decoder.decode(value, { stream: true });
      const lines = buffer.split(/\r?\n/);
      buffer = lines.pop() ?? '';

      for (const rawLine of lines) {
        const line = rawLine.trim();
        if (!line || line.startsWith(':')) continue;
        if (!line.startsWith('data:')) continue;

        const payload = line.slice(5).trim();
        if (!payload) continue;
        if (payload === '[DONE]') return;

        try {
          const parsed = JSON.parse(payload);
          const choice = parsed?.choices?.[0];
          const delta = choice?.delta || {};
          const textChunk = delta.content ?? choice?.text ?? '';
          const reasonChunk = delta.reasoning_content ?? delta.reasoning ?? '';
          if (textChunk || reasonChunk) {
            onDelta(textChunk, reasonChunk);
          }
        } catch {
          // Ignore non-JSON keepalive fragments
        }
      }
    }

    const trailing = (buffer + decoder.decode()).trim();
    if (trailing.startsWith('data:')) {
      const payload = trailing.slice(5).trim();
      if (payload && payload !== '[DONE]') {
        try {
          const parsed = JSON.parse(payload);
          const choice = parsed?.choices?.[0];
          const delta = choice?.delta || {};
          onDelta(delta.content ?? '', delta.reasoning_content ?? delta.reasoning ?? '');
        } catch {}
      }
    }
  }

  function setStreamingState(active) {
    isStreaming = active;
    els.sendBtn.classList.toggle('hidden', active);
    els.stopBtn.classList.toggle('hidden', !active);
    els.promptInput.disabled = active;
    els.attachFileBtn.disabled = active;
  }

  // --- Settings & Quick Setup ---
  function syncFormInputsFromConfig() {
    els.qsBaseUrl.value = config.baseUrl || '';
    els.qsApiKey.value = config.apiKey || '';
    els.qsModel.value = config.model || '';
    updateEndpointPreview(els.qsBaseUrl, els.qsEndpointPreview);
    syncPresetHighlight('.preset-chips[data-target="qs"]', els.qsBaseUrl.value);

    els.cfgBaseUrl.value = config.baseUrl || '';
    els.cfgApiKey.value = config.apiKey || '';
    els.cfgModel.value = config.model || '';
    els.cfgSystemPrompt.value = config.systemPrompt || '';
    els.cfgTemperature.value = String(config.temperature ?? 0.7);
    els.cfgTempVal.textContent = els.cfgTemperature.value;
    els.cfgMaxTokens.value = config.maxTokens || '';
    els.cfgStream.checked = config.stream !== false;
    updateEndpointPreview(els.cfgBaseUrl, els.cfgEndpointPreview);
    syncPresetHighlight('.preset-chips[data-target="cfg"]', els.cfgBaseUrl.value);
    syncAppearanceControls();
  }

  function openSettingsModal() {
    syncFormInputsFromConfig();
    setInlineStatus(els.cfgTestStatus, '', '');
    els.settingsModal.classList.remove('hidden');
  }

  function closeSettingsModal() {
    els.settingsModal.classList.add('hidden');
  }

  function exportActiveConversation() {
    const conv = getActiveConversation();
    if (!conv || conv.messages.length === 0) {
      setInlineStatus(els.cfgTestStatus, 'err', 'Aucune discussion active à exporter.');
      return;
    }

    const lines = [`# ${conv.title}\n`];
    conv.messages.forEach((m) => {
      const who = m.role === 'user' ? 'Vous' : (m.model || 'Assistant');
      lines.push(`## ${who}\n\n${m.content || ''}\n`);
    });

    const blob = new Blob([lines.join('\n')], { type: 'text/markdown;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${conv.title.toLowerCase().replace(/[^a-z0-9]+/gi, '-').slice(0, 40) || 'discussion'}.md`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
    setInlineStatus(els.cfgTestStatus, 'ok', 'Discussion exportée en Markdown.');
  }

  function autoResizePrompt() {
    const ta = els.promptInput;
    ta.style.height = 'auto';
    const next = Math.min(ta.scrollHeight, 180);
    ta.style.height = `${next}px`;
    ta.style.overflowY = ta.scrollHeight > 180 ? 'auto' : 'hidden';
  }

  // --- Events ---
  function bindEvents() {
    systemDarkQuery.addEventListener('change', () => {
      if (appearance.themeMode === 'system') applyAppearance();
    });

    els.sidebarCollapseBtn.addEventListener('click', () => {
      if (isMobileViewport()) {
        closeMobileSidebar();
      } else {
        applySidebarCollapsed(true);
      }
    });

    els.sidebarToggleBtn.addEventListener('click', () => {
      if (isMobileViewport()) {
        openMobileSidebar();
      } else {
        applySidebarCollapsed(false);
      }
    });

    els.sidebarBackdrop.addEventListener('click', closeMobileSidebar);

    els.newChatBtn.addEventListener('click', startNewChat);
    els.topbarNewChatBtn.addEventListener('click', startNewChat);
    els.sidebarSettingsBtn.addEventListener('click', () => {
      closeMobileSidebar();
      openSettingsModal();
    });
    els.activeModelBtn.addEventListener('click', openSettingsModal);
    els.openSettingsBtn.addEventListener('click', openSettingsModal);
    els.closeSettingsBtn.addEventListener('click', closeSettingsModal);
    els.settingsModal.addEventListener('click', (e) => {
      if (e.target === els.settingsModal) closeSettingsModal();
    });

    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && !els.settingsModal.classList.contains('hidden')) {
        closeSettingsModal();
      }
    });

    // Appearance controls (instant live preview + persistence)
    els.themeSegmented.querySelectorAll('[data-theme-choice]').forEach((btn) => {
      btn.addEventListener('click', () => {
        appearance.themeMode = btn.dataset.themeChoice;
        saveAppearance();
        applyAppearance();
      });
    });

    els.accentPicker.querySelectorAll('[data-accent-choice]').forEach((el) => {
      el.addEventListener('click', () => {
        const choice = el.dataset.accentChoice;
        if (!choice) return;
        appearance.accent = choice;
        saveAppearance();
        applyAppearance();
      });
    });

    els.cfgCustomColor.addEventListener('input', () => {
      appearance.accent = 'custom';
      appearance.customColor = els.cfgCustomColor.value;
      saveAppearance();
      applyAppearance();
    });

    // Preset chips
    document.querySelectorAll('.preset-chips').forEach((group) => {
      const target = group.dataset.target;
      const inputEl = target === 'qs' ? els.qsBaseUrl : els.cfgBaseUrl;
      const previewEl = target === 'qs' ? els.qsEndpointPreview : els.cfgEndpointPreview;

      group.querySelectorAll('.chip').forEach((btn) => {
        btn.addEventListener('click', () => {
          const preset = btn.dataset.preset;
          inputEl.value = PRESETS[preset] || '';
          updateEndpointPreview(inputEl, previewEl);
          syncPresetHighlight(`.preset-chips[data-target="${target}"]`, inputEl.value);
          if (preset === 'custom') inputEl.focus();
        });
      });
    });

    els.qsBaseUrl.addEventListener('input', () => {
      updateEndpointPreview(els.qsBaseUrl, els.qsEndpointPreview);
      syncPresetHighlight('.preset-chips[data-target="qs"]', els.qsBaseUrl.value);
    });
    els.cfgBaseUrl.addEventListener('input', () => {
      updateEndpointPreview(els.cfgBaseUrl, els.cfgEndpointPreview);
      syncPresetHighlight('.preset-chips[data-target="cfg"]', els.cfgBaseUrl.value);
    });

    els.qsToggleKey.addEventListener('click', () => {
      const show = els.qsApiKey.type === 'password';
      els.qsApiKey.type = show ? 'text' : 'password';
      els.qsToggleKey.textContent = show ? 'Masquer' : 'Afficher';
    });
    els.cfgToggleKey.addEventListener('click', () => {
      const show = els.cfgApiKey.type === 'password';
      els.cfgApiKey.type = show ? 'text' : 'password';
      els.cfgToggleKey.textContent = show ? 'Masquer' : 'Afficher';
    });

    els.qsFetchModelsBtn.addEventListener('click', async () => {
      els.qsFetchModelsBtn.disabled = true;
      setInlineStatus(els.qsStatus, '', 'Chargement des modèles…');
      try {
        const models = await fetchModels(els.qsBaseUrl.value, els.qsApiKey.value);
        populateModelPicker(els.qsModelPicker, els.qsModel, models);
        setInlineStatus(els.qsStatus, 'ok', `${models.length} modèle(s) chargé(s).`);
      } catch (err) {
        setInlineStatus(els.qsStatus, 'err', formatFetchException(err));
      } finally {
        els.qsFetchModelsBtn.disabled = false;
      }
    });

    els.cfgFetchModelsBtn.addEventListener('click', async () => {
      els.cfgFetchModelsBtn.disabled = true;
      setInlineStatus(els.cfgTestStatus, '', 'Chargement des modèles…');
      try {
        const models = await fetchModels(els.cfgBaseUrl.value, els.cfgApiKey.value);
        populateModelPicker(els.cfgModelPicker, els.cfgModel, models);
        setInlineStatus(els.cfgTestStatus, 'ok', `${models.length} modèle(s) disponible(s).`);
      } catch (err) {
        setInlineStatus(els.cfgTestStatus, 'err', formatFetchException(err));
      } finally {
        els.cfgFetchModelsBtn.disabled = false;
      }
    });

    els.qsModelPicker.addEventListener('change', () => {
      if (els.qsModelPicker.value) els.qsModel.value = els.qsModelPicker.value;
    });
    els.cfgModelPicker.addEventListener('change', () => {
      if (els.cfgModelPicker.value) els.cfgModel.value = els.cfgModelPicker.value;
    });

    els.quickSetupForm.addEventListener('submit', (e) => {
      e.preventDefault();
      const baseUrl = els.qsBaseUrl.value.trim();
      const model = els.qsModel.value.trim();
      const ep = resolveEndpoints(baseUrl);

      if (!ep.valid) {
        setInlineStatus(els.qsStatus, 'err', 'Veuillez entrer une URL de source valide.');
        els.qsBaseUrl.focus();
        return;
      }
      if (!model) {
        setInlineStatus(els.qsStatus, 'err', 'Veuillez entrer ou charger un nom de modèle.');
        els.qsModel.focus();
        return;
      }

      saveConfig({
        ...config,
        baseUrl,
        apiKey: els.qsApiKey.value.trim(),
        model
      });
      setInlineStatus(els.qsStatus, '', '');
      syncFormInputsFromConfig();
      renderAll();
      els.promptInput.focus();
    });

    els.cfgTemperature.addEventListener('input', () => {
      els.cfgTempVal.textContent = els.cfgTemperature.value;
    });

    els.cfgTestBtn.addEventListener('click', async () => {
      els.cfgTestBtn.disabled = true;
      setInlineStatus(els.cfgTestStatus, '', 'Test de connexion en cours…');
      try {
        const models = await fetchModels(els.cfgBaseUrl.value, els.cfgApiKey.value);
        populateModelPicker(els.cfgModelPicker, els.cfgModel, models);
        setInlineStatus(
          els.cfgTestStatus,
          'ok',
          `Connexion réussie (${models.length} modèle(s) détecté(s)).`
        );
      } catch (err) {
        setInlineStatus(els.cfgTestStatus, 'err', formatFetchException(err));
      } finally {
        els.cfgTestBtn.disabled = false;
      }
    });

    els.settingsForm.addEventListener('submit', (e) => {
      e.preventDefault();
      const baseUrl = els.cfgBaseUrl.value.trim();
      const model = els.cfgModel.value.trim();
      const ep = resolveEndpoints(baseUrl);

      if (!ep.valid) {
        setInlineStatus(els.cfgTestStatus, 'err', 'Veuillez entrer une URL de source valide.');
        els.cfgBaseUrl.focus();
        return;
      }
      if (!model) {
        setInlineStatus(els.cfgTestStatus, 'err', 'Veuillez préciser un nom de modèle.');
        els.cfgModel.focus();
        return;
      }

      saveConfig({
        baseUrl,
        apiKey: els.cfgApiKey.value.trim(),
        model,
        systemPrompt: els.cfgSystemPrompt.value,
        temperature: parseFloat(els.cfgTemperature.value) || 0.7,
        maxTokens: els.cfgMaxTokens.value.trim(),
        stream: els.cfgStream.checked
      });
      syncFormInputsFromConfig();
      renderAll();
      closeSettingsModal();
    });

    els.exportChatBtn.addEventListener('click', exportActiveConversation);
    els.clearAllBtn.addEventListener('click', () => {
      if (isStreaming) return;
      conversations = [];
      activeConversationId = null;
      saveConversations();
      renderAll();
      setInlineStatus(els.cfgTestStatus, 'ok', 'Historique local effacé.');
    });

    // Attachments
    els.attachFileBtn.addEventListener('click', () => els.fileInput.click());
    els.fileInput.addEventListener('change', (e) => handleFilesSelected(e.target.files));

    // Composer
    els.promptInput.addEventListener('input', autoResizePrompt);
    els.promptInput.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' && !e.shiftKey) {
        e.preventDefault();
        handleSendPrompt();
      }
    });
    els.composerForm.addEventListener('submit', (e) => {
      e.preventDefault();
      handleSendPrompt();
    });
    els.stopBtn.addEventListener('click', () => {
      if (activeAbortController) {
        activeAbortController.abort();
      }
    });

    // PWA Install Prompt
    window.addEventListener('beforeinstallprompt', (e) => {
      e.preventDefault();
      deferredInstallPrompt = e;
      els.installPwaBtn.classList.remove('hidden');
    });

    els.installPwaBtn.addEventListener('click', async () => {
      if (!deferredInstallPrompt) return;
      deferredInstallPrompt.prompt();
      await deferredInstallPrompt.userChoice;
      deferredInstallPrompt = null;
      els.installPwaBtn.classList.add('hidden');
    });

    window.addEventListener('appinstalled', () => {
      deferredInstallPrompt = null;
      els.installPwaBtn.classList.add('hidden');
    });
  }

  function registerServiceWorker() {
    if ('serviceWorker' in navigator) {
      navigator.serviceWorker.register('./sw.js').catch(() => {});
    }
  }

  init();
})();
