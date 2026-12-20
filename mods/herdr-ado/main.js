import { View } from 'gpui-kit';
import { EditorState, InputState, ScrollHandle } from 'gpui-base';
import {
  appHome, checking, closeOverlay, exec, focused, hc, knownAgents, nextCommand, notify, openOverlay,
  panes, props, readTextFile, run, setShared, shared, spaces, window as herdrWindow, writeTextFile,
} from 'herdr';
import { mkdir, readdir, writeFile, unlink } from 'fs/promises';
import { randomUUID } from 'crypto';
import { createAz } from './core/az.js';
import { isWebUrl, opener } from './core/browser.js';
import { DEFAULT_CONFIG, validateConfig } from './core/config.js';
import { resolveRemote } from './core/remote.js';
import {
  adoPaneIds, ASSIGN_ME, buildAgentArgv, chooseCwd, DEFAULT_WORK_FILTER, existingPanel, filtered, formatBytes,
  keyAction, newPaneId, pruneRegistry, renderPromptTemplate, select, tabs, terminalName, terminalPlan,
  usesAllWorkItems, viewTitle, WORK_SORT_OPTIONS,
} from './ui/logic.js';
import { actions } from './ui/actions.js';
import { cards } from './ui/cards.js';
import { detail } from './ui/detail.js';
import { panel } from './ui/panel.js';
import { modal } from './ui/modal.js';

async function tempFile(text) {
  const dir = `${appHome()}/mods/herdr-ado/.tmp`;
  await mkdir(dir, { recursive: true });
  const path = `${dir}/${randomUUID()}.json`;
  await writeFile(path, text);
  return { path, remove: () => unlink(path) };
}
const PANE_POLL_MS = 50;
const PANE_POLL_TICKS = 100;
const repoKey = (repo) => `${repo.org}/${repo.project}/${repo.repo}`;
const spaceKey = (space, cwd) => JSON.stringify([space?.id, cwd, space?.machine]);

export default class Ado extends View {
  init(_props, cx) {
    this.imageMode = props()?.mode === 'image';
    this.launcher = Boolean(props()?.overlay && props()?.mode !== 'window' && !this.imageMode);
    this.handle = cx.focus_handle();
    this.scroll = ScrollHandle.new();
    this.config = DEFAULT_CONFIG;
    if (this.imageMode) {
      this.viewerImage = props()?.img || null;
      this.imageZoom = this.initialImageZoom(this.viewerImage);
      this.imagePan = { x: 0, y: 0 };
      this.imageDrag = null;
      this.handle.focus();
      return;
    }
    this.az = createAz({ run: exec, tempFile });
    this.cache = new Map();
    this.workAllCache = new Map();
    this.lastCwd = new Map();
    this.rows = [[], [], [], []];
    this.workAllRows = null;
    this.workFilter = { ...DEFAULT_WORK_FILTER };
    this.workSort = 'changed_desc';
    this.index = 0;
    this.tab = 0;
    this.view = null;
    this.viewToken = 0;
    this.input = InputState.new({ placeholder: 'Comment…' });
    this.configInput = InputState.new({ placeholder: 'Config JSON' });
    this.modelInput = InputState.new({ placeholder: 'Model (blank = default)' });
    this.modelInputFocused = false;
    this.modelInput.on('focus', () => { this.modelInputFocused = true; });
    this.modelInput.on('blur', () => { this.modelInputFocused = false; });
    this.modelInput.on('change', (_event, context) => {
      if (this.agentDialog) {
        this.agentDialog = { ...this.agentDialog, model: this.modelInput.value() };
        context.notify();
      }
    });
    this.modelInput.on('submit', (_event, context) => {
      this.modelInputFocused = false;
      this.handle.focus();
      context.notify();
    });
    this.promptTitleInput = InputState.new({ placeholder: 'Prompt title…' });
    this.promptTitleFocused = false;
    this.promptTitleInput.on('focus', () => { this.promptTitleFocused = true; });
    this.promptTitleInput.on('blur', () => { this.promptTitleFocused = false; });
    this.promptEditor = EditorState.new({
      line_numbers: false,
      folding: false,
      soft_wrap: true,
      font_size: 12,
    });
    this.promptInputFocused = false;
    this.promptEditor.on('focus', () => { this.promptInputFocused = true; });
    this.promptEditor.on('blur', () => { this.promptInputFocused = false; });
    this.agentPromptEditor = EditorState.new({
      line_numbers: false,
      folding: false,
      soft_wrap: true,
      font_size: 12,
    });
    this.agentPromptFocused = false;
    this.agentPromptEditor.on('focus', () => { this.agentPromptFocused = true; });
    this.agentPromptEditor.on('blur', () => { this.agentPromptFocused = false; });
    this.workSearch = InputState.new({ placeholder: 'Filter title, #id, tag…' });
    this.workSearchFocused = false;
    this.workSearch.on('focus', () => {
      this.workSearchFocused = true;
    });
    this.workSearch.on('blur', () => {
      this.workSearchFocused = false;
    });
    this.workSearch.on('change', (_event, context) => {
      this.workFilter = { ...this.workFilter, keyword: this.workSearch.value() };
      this.index = 0;
      context.notify();
    });
    this.workSearch.on('submit', (_event, context) => {
      this.workSearchFocused = false;
      this.handle.focus();
      context.notify();
    });
    this.input.on('submit', (_event, context) => this.submitComment(context));
    if (checking()) return;
    if (this.launcher) {
      this.float();
      closeOverlay(props().overlay);
      return;
    }
    if (props()?.mode === 'pane') {
      const tab = focused()?.tab;
      const before = adoPaneIds(panes(), tab);
      const registry = shared('herdr-ado.panels') ?? [];
      // A registered panel already in this tab makes this copy a duplicate, unless it is that panel restored.
      const restored = before.length === 1 && registry.includes(before[0]);
      this.pending = Boolean(existingPanel(null, panes(), registry, tab)) && !restored;
      if (!this.pending) this.start(cx);
      this.claimPane(cx, tab, before);
      return;
    }
    if (props()?.mode === 'window') setShared('herdr-ado.window', props().overlay);
    this.start(cx);
  }
  // A split mod pane is not in panes() at init (it shows up ~1.5 s later) and gets no props().pane, so poll for
  // the new id: close it if the tab already has a panel, otherwise register it as the tab's panel.
  claimPane(cx, tab, before) {
    let ticks = 0;
    const task = cx.timer.every(PANE_POLL_MS, (context) => {
      const current = panes();
      const mine = newPaneId(before, current, tab);
      ticks += 1;
      if (!mine && ticks < PANE_POLL_TICKS) return;
      task.cancel();
      const registry = shared('herdr-ado.panels') ?? [];
      const existing = mine && existingPanel(mine, current, registry, tab);
      if (existing) {
        run('pane.close', { pane: mine });
        run('pane.focus', { pane: existing });
        this.closed = true;
        return;
      }
      // No new id means a restored copy; alone in its tab, the one ADO pane is this one.
      const own = mine || (before.length === 1 ? before[0] : null);
      if (own) setShared('herdr-ado.panels', pruneRegistry(registry, current, own));
      if (!this.pending) return;
      this.pending = false;
      this.start(context);
      context.notify();
    });
  }
  start(cx) {
    cx.spawn(async (context) => {
      try {
        const path = `${appHome()}/mods/herdr-ado/config.json`;
        let text = await readTextFile(path);
        if (text === null) {
          text = `${JSON.stringify(DEFAULT_CONFIG, null, 2)}\n`;
          try {
            await writeTextFile(path, text, null);
          } catch {
            text = await readTextFile(path);
          }
        }
        this.configText = text;
        this.config = validateConfig(JSON.parse(text));
        localStorage.setItem('config', JSON.stringify(this.config));
      } catch (error) {
        this.message = `Config: ${error.message}`;
      }
      context.timer.every(this.config.refresh_seconds * 1000, (timer) => this.refresh(timer));
      this.follow(context);
      context.notify();
    });
    cx.spawn(async (context) => {
      for (;;) {
        const command = await nextCommand();
        if (command === 'focus') this.handle.focus();
        if (command === 'float') this.float();
        context.notify();
      }
    });
  }
  follow(cx) {
    const all = spaces();
    const focus = focused();
    const space = all.find((item) => item.id === focus?.space) || all.find((item) => item.active);
    if (space && focus?.space === space.id && focus.terminal && focus.cwd) {
      this.lastCwd.set(space.id, focus.cwd);
    }
    const cwd = chooseCwd(space, focus, this.lastCwd.get(space?.id), panes());
    const key = spaceKey(space, cwd);
    if (key === this.spaceKey) return;
    this.spaceKey = key;
    this.space = space;
    this.cwd = cwd;
    this.message = null;
    this.repo = null;
    this.rows = [[], [], [], []];
    if (!space) return;
    this.loading = true;
    cx.spawn(async (context) => {
      try {
        const repo = await resolveRemote(exec, cwd, space.machine) ||
          (await this.az.findReposByName(space.name))[0];
        if (this.spaceKey !== key) return;
        if (this.view && (!repo || repoKey(repo) !== repoKey(this.viewRepo))) this.view = null;
        this.repo = repo && { ...repo, machine: space.machine };
        const keyForRepo = this.repo && repoKey(this.repo);
        this.rows = this.cache.get(keyForRepo) || [[], [], [], []];
        this.workAllRows = this.workAllCache.get(keyForRepo) || null;
        this.refresh(context);
      } catch (error) {
        if (this.spaceKey === key) this.message = this.az.errorMessage(error);
      } finally {
        if (this.spaceKey === key) this.loading = false;
        context.notify();
      }
    });
  }
  refresh(cx) {
    if (!this.repo || this.refreshing) return;
    const repo = this.repo;
    this.refreshing = true;
    cx.spawn(async (context) => {
      const needAllWork = usesAllWorkItems(this.workFilter);
      const jobs = [this.az.fetchPrs(repo), this.az.fetchRuns(repo, this.config.run_limit),
        this.az.fetchWorkItems(repo, this.config.work_item_hidden_states, { assignedToMe: true }),
        this.config.security_tab ? this.az.fetchAlerts(repo) : Promise.resolve([]),
        needAllWork ? this.az.fetchWorkItems(repo, this.config.work_item_hidden_states, { assignedToMe: false }) :
          Promise.resolve(null)];
      const result = await Promise.allSettled(jobs);
      const rows = result.slice(0, 4).map((entry, index) => entry.status === 'fulfilled' ? entry.value : this.rows[index]);
      this.cache.set(repoKey(repo), rows);
      if (needAllWork && result[4].status === 'fulfilled' && result[4].value) {
        this.workAllCache.set(repoKey(repo), result[4].value);
        if (this.repo === repo) this.workAllRows = result[4].value;
      }
      if (this.repo === repo) {
        this.rows = rows;
        this.message = result.filter((entry) => entry.status === 'rejected')
          .map((entry) => this.az.errorMessage(entry.reason)).join(' · ') || null;
        this.updated = new Date().toLocaleTimeString();
      }
      this.refreshing = false;
      if (this.repo && this.repo !== repo) this.refresh(context);
      context.notify();
    });
  }
  float() {
    const windowId = shared('herdr-ado.window');
    if (windowId) {
      closeOverlay(windowId);
      setShared('herdr-ado.window', null);
      return;
    }
    const id = openOverlay({
      kind: 'window', key: 'herdr-ado', keep: true, mod: 'herdr-ado',
      props: { mode: 'window' }, width: 440, height: 0.8,
    });
    setShared('herdr-ado.window', id);
  }
  initialImageZoom(img) {
    const w = img?.width || 900;
    return Math.max(0.1, Math.min(1, Math.round((900 / w) * 100) / 100));
  }
  openImageViewer(img) {
    if (!img?.path) return;
    openOverlay({
      kind: 'window', key: 'herdr-ado-image', keep: false, mod: 'herdr-ado',
      props: { mode: 'image', img }, width: 980, height: 0.85,
    });
  }
  setImageZoom(next, cx, resetPan = false) {
    this.imageZoom = Math.max(0.1, Math.min(4, Math.round(next * 100) / 100));
    if (resetPan) this.imagePan = { x: 0, y: 0 };
    cx.notify();
  }
  closeWindow() {
    setShared('herdr-ado.window', null);
    closeOverlay(props().overlay);
  }
  toPane() {
    run('pane.split', { direction: 'right', mod: 'herdr-ado', props: { mode: 'pane' } });
    this.closeWindow();
  }
  open(url, cx) {
    if (!url) return;
    if (!isWebUrl(url)) {
      this.message = 'Not opening a link that is not https://';
      cx.notify();
      return;
    }
    cx.spawn(async (context) => {
      try {
        const result = await exec(opener(herdrWindow()?.platform), [url]);
        if (result.code !== 0) throw new Error(result.stderr.trim() || `exit code ${result.code}`);
      } catch (error) {
        this.message = `Could not open browser: ${error.message || error}`;
      }
      context.notify();
    });
  }
  terminal(cx) {
    if (!this.repo || !this.space) return;
    if (this.space.machine) {
      this.message = 'terminal view needs a local space';
      cx.notify();
      return;
    }
    const repo = this.repo;
    const space = this.space;
    cx.spawn(async (context) => {
      try {
        const found = await hc(['get', terminalName(repo), '--json']);
        let existing = null;
        if (found.code === 0) existing = JSON.parse(found.stdout);
        let node = '';
        if (existing?.state !== 'live') {
          try {
            const result = await exec('node', ['-p', 'process.execPath']);
            if (result.code === 0 && result.stdout.trim()) node = result.stdout.trim();
          } catch {
            // Desktop GUI apps may not inherit nvm/fnm PATH; fall back to interactive shell lookup.
          }
          if (!node) {
            const shell = await exec('/bin/zsh', ['-ic', 'command -v node']);
            const lines = (shell.stdout || '').split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
            if (shell.code === 0 && lines.length) node = lines[lines.length - 1];
          }
          if (!node) throw new Error('Could not find node (checked PATH and zsh -ic)');
        }
        if (existing?.state === 'live' && existing.address) {
          // Check panes() directly: run('pane.focus') reports failure asynchronously via toast instead of throwing.
          const hasPane = panes().some((pane) => pane.terminal === existing.address);
          if (hasPane) run('pane.focus', { terminal: existing.address });
          else run('terminal.keep', { terminal: existing.address, place: 'down' });
          return;
        }
        let address;
        for (const call of terminalPlan(repo, space, node, appHome(), existing)) {
          if (call.type === 'hc') {
            const result = await hc(call.args);
            if (result.code !== 0) throw new Error(result.stderr);
            address = JSON.parse(result.stdout).address;
            if (!address) throw new Error('hc did not return a terminal address');
          } else {
            const args = { ...call.args, terminal: call.args.terminal === '$address' ? address : call.args.terminal };
            try { run(call.name, args); } catch (error) {
              if (!call.fallback) throw error;
              run(call.fallback.name, call.fallback.args);
            }
          }
        }
      } catch (error) {
        this.message = String(error);
      }
      context.notify();
    });
  }
  openEditMenu(editor, cx) {
    this.editMenu = { editor };
    cx.notify();
  }
  closeEditMenu(cx) {
    this.editMenu = null;
    cx.notify();
  }
  runEditMenuAction(action, cx) {
    const editor = this.editMenu?.editor;
    this.editMenu = null;
    if (!editor) {
      cx.notify();
      return;
    }
    const text = editor.value();
    const range = editor.selected_range();
    const start = Math.min(range.start, range.end);
    const end = Math.max(range.start, range.end);
    if (action === 'select_all') {
      editor.focus();
      editor.set_selected_range({ start: 0, end: text.length });
    } else if (action === 'copy') {
      const selected = end > start ? text.slice(start, end) : text;
      if (selected) cx.write_to_clipboard(selected);
    } else if (action === 'cut') {
      if (end > start) {
        cx.write_to_clipboard(text.slice(start, end));
        editor.replace('');
      } else if (text) {
        cx.write_to_clipboard(text);
        editor.set_value('');
      }
      editor.focus();
    } else if (action === 'paste') {
      const clip = cx.read_from_clipboard();
      if (clip != null) {
        editor.focus();
        editor.replace(clip);
      }
    } else if (action === 'clear') {
      editor.set_value('');
      editor.focus();
    }
    cx.notify();
  }
  savePrompt(cx) {
    const name = this.promptTitleInput.value().trim() || '分析 Work Item';
    const template = this.promptEditor.value().trim();
    if (!template) {
      this.message = 'Prompt template cannot be empty';
      cx.notify();
      return;
    }
    cx.spawn(async (context) => {
      try {
        const prompts = [...(this.config.work_item_prompts || [])];
        if (prompts.length) prompts[0] = { ...prompts[0], name, template };
        else prompts.push({ name, template });
        const config = validateConfig({ ...this.config, work_item_prompts: prompts });
        const nextText = `${JSON.stringify(config, null, 2)}\n`;
        await writeTextFile(`${appHome()}/mods/herdr-ado/config.json`, nextText, this.configText);
        this.configText = nextText;
        this.config = config;
        localStorage.setItem('config', JSON.stringify(config));
        this.editingPrompt = false;
        this.promptInputFocused = false;
        this.promptTitleFocused = false;
        this.message = 'Prompt saved';
        this.handle.focus();
      } catch (error) {
        this.message = `Prompt: ${error.message}`;
      }
      context.notify();
    });
  }
  openAgentDialog(cx) {
    if (!this.view || this.view.kind !== 'workitem' || !this.space) return;
    const header = this.detailWork?.header;
    const item = {
      id: this.view.id,
      title: header?.title || this.view.title || '',
      type: header?.type || '',
      state: header?.state || '',
      url: this.detailUrl || '',
    };
    const template = this.config.work_item_prompts?.[0]?.template || '';
    const preview = renderPromptTemplate(template, item);
    cx.spawn(async (context) => {
      try {
        const all = await knownAgents({ on: this.space?.machine });
        const agents = (all || []).filter((agent) => agent.installed && agent.run?.length);
        const lastAgent = localStorage.getItem('lastAgent') || '';
        const lastModel = localStorage.getItem('lastModel') || '';
        const agentIndex = Math.max(0, agents.findIndex((agent) => (agent.run?.[0] || agent.id) === lastAgent));
        this.modelInput.set_value(lastModel);
        this.agentPromptEditor.set_value(preview);
        this.agentDialog = {
          item,
          agents,
          agentIndex,
          model: lastModel,
          promptName: this.config.work_item_prompts?.[0]?.name || '分析 Work Item',
          error: null,
        };
        this.modelInputFocused = false;
        this.agentPromptFocused = true;
        this.agentPromptEditor.focus();
      } catch (error) {
        this.message = `Agents: ${error.message || error}`;
      }
      context.notify();
    });
  }
  selectAgentInDialog(index, cx) {
    if (!this.agentDialog) return;
    this.agentDialog = { ...this.agentDialog, agentIndex: index, error: null };
    cx.notify();
  }
  setAgentModel(model, cx) {
    if (!this.agentDialog) return;
    this.modelInput.set_value(model);
    this.agentDialog = { ...this.agentDialog, model, error: null };
    cx.notify();
  }
  launchAgent(cx) {
    const dialog = this.agentDialog;
    if (!dialog || !dialog.agents.length || !this.space) return;
    const agent = dialog.agents[dialog.agentIndex];
    const model = String(this.modelInput.value() || dialog.model || '').trim();
    const task = this.agentPromptEditor.value().trim();
    if (!task) {
      this.agentDialog = { ...dialog, error: 'Prompt cannot be empty' };
      cx.notify();
      return;
    }
    const agentKey = (agent.run?.[0] || agent.id || '').split('/').pop();
    const profile = this.config.agent_profiles?.[agentKey] || { model_flag: '--model', prompt_flag: '' };
    // Pass the prompt inside argv using each agent's own flag because tab.new's `task` is positional-only.
    const argv = buildAgentArgv(agent.run, model, task, profile);
    const tabName = `#${dialog.item.id} 分析`;
    const folder = this.cwd || this.space.folder || undefined;
    try {
      run('tab.new', {
        name: tabName,
        space: this.space.id,
        ...(folder ? { folder } : {}),
        argv,
      });
      localStorage.setItem('lastAgent', agent.run?.[0] || agent.id || '');
      localStorage.setItem('lastModel', model);
      this.agentDialog = null;
      this.modelInputFocused = false;
      this.agentPromptFocused = false;
      this.message = `Launched ${agent.name || agent.run?.[0]} for #${dialog.item.id}`;
      notify({ title: 'Azure DevOps', body: this.message, level: 'info' });
      this.handle.focus();
    } catch (error) {
      this.agentDialog = { ...dialog, error: String(error.message || error) };
    }
    cx.notify();
  }
  refreshCacheInfo(cx) {
    const cacheDir = `${appHome()}/mods/herdr-ado/.cache`;
    cx.spawn(async (context) => {
      try {
        const files = await readdir(cacheDir);
        this.cacheCount = files.length;
        if (!files.length) {
          this.cacheSize = '';
        } else {
          // Use du -sk instead of fs.stat because Herdr's fs/promises shim does not guarantee stat().
          const result = await exec('du', ['-sk', cacheDir]);
          const kb = result.code === 0 ? Number(result.stdout.trim().split(/\s+/)[0]) : 0;
          this.cacheSize = kb > 0 ? formatBytes(kb * 1024) : '';
        }
      } catch {
        this.cacheCount = 0;
        this.cacheSize = '';
      }
      context.notify();
    });
  }
  clearCache(cx) {
    const cacheDir = `${appHome()}/mods/herdr-ado/.cache`;
    cx.spawn(async (context) => {
      let removed = 0;
      try {
        const files = await readdir(cacheDir);
        for (const file of files) {
          try {
            await unlink(`${cacheDir}/${file}`);
            removed += 1;
          } catch {
            // Skip entries that cannot be removed.
          }
        }
        this.cacheCount = 0;
        this.cacheSize = '';
        this.message = `Cleared ${removed} cached file${removed === 1 ? '' : 's'}`;
      } catch {
        this.cacheCount = 0;
        this.cacheSize = '';
        this.message = 'Cache is already empty';
      }
      context.notify();
    });
  }
  workSource() {
    if (usesAllWorkItems(this.workFilter) && this.workAllRows) return this.workAllRows;
    return this.rows[2];
  }
  loadAllWorkItems(cx) {
    if (!this.repo || this.workAllLoading) return;
    const repo = this.repo;
    this.workAllLoading = true;
    this.message = 'Loading project work items…';
    cx.notify();
    cx.spawn(async (context) => {
      try {
        const items = await this.az.fetchWorkItems(repo, this.config.work_item_hidden_states, { assignedToMe: false });
        this.workAllCache.set(repoKey(repo), items);
        if (this.repo === repo) {
          this.workAllRows = items;
          this.message = null;
          if (this.filterPicker?.field === 'assignedTo') {
            const people = [...new Set(items.map((item) => item.assignedTo).filter(Boolean))]
              .sort((a, b) => a.localeCompare(b));
            const options = [
              { value: ASSIGN_ME, label: 'Me (@Me)' },
              ...people.map((value) => ({ value, label: value })),
            ];
            const index = Math.min(this.filterPicker.index, Math.max(0, options.length - 1));
            this.filterPicker = { ...this.filterPicker, options, index };
          }
        }
      } catch (error) {
        if (this.repo === repo) this.message = this.az.errorMessage(error);
      } finally {
        this.workAllLoading = false;
        context.notify();
      }
    });
  }
  openFilterPicker(field, cx) {
    const source = this.workSource();
    const unique = (values) => [...new Set(values.filter(Boolean))].sort((a, b) => a.localeCompare(b));
    let title;
    let options;
    let multi = true;
    let selected = [];
    let index = 0;
    if (field === 'types') {
      title = 'Filter by Type (multi)';
      options = unique(source.map((item) => item.type)).map((value) => ({ value, label: value }));
      selected = [...(this.workFilter.types || [])];
    } else if (field === 'states') {
      title = 'Filter by State (multi)';
      options = unique(source.map((item) => item.state)).map((value) => ({ value, label: value }));
      selected = [...(this.workFilter.states || [])];
    } else if (field === 'createdBy') {
      title = 'Filter by Create By (multi)';
      options = unique(source.map((item) => item.createdBy)).map((value) => ({ value, label: value }));
      selected = [...(this.workFilter.createdBy || [])];
    } else if (field === 'assignedTo') {
      title = 'Filter by Assign To (multi)';
      const people = unique([...(this.workAllRows || source).map((item) => item.assignedTo)]);
      options = [
        { value: ASSIGN_ME, label: 'Me (@Me)' },
        ...people.map((value) => ({ value, label: value })),
      ];
      selected = [...(this.workFilter.assignedTo || [])];
      if (!this.workAllRows) this.loadAllWorkItems(cx);
    } else {
      title = 'Sort Work Items';
      options = WORK_SORT_OPTIONS;
      multi = false;
      index = Math.max(0, options.findIndex((option) => option.value === this.workSort));
    }
    this.filterPicker = { field, title, options, multi, selected, index };
    this.workSearchFocused = false;
    this.handle.focus();
    cx.notify();
  }
  pickFilterOption(index, cx) {
    const picker = this.filterPicker;
    const option = picker?.options[index];
    if (!option) return;
    if (!picker.multi) {
      this.filterPicker = null;
      this.workSort = option.value;
      this.index = 0;
      this.handle.focus();
      cx.notify();
      return;
    }
    let next = [...(picker.selected || [])];
    if (picker.field === 'assignedTo' && option.value === ASSIGN_ME) {
      next = [ASSIGN_ME];
    } else {
      if (picker.field === 'assignedTo') next = next.filter((value) => value !== ASSIGN_ME);
      if (next.includes(option.value)) next = next.filter((value) => value !== option.value);
      else next.push(option.value);
    }
    this.filterPicker = { ...picker, selected: next, index };
    this.workFilter = { ...this.workFilter, [picker.field]: next };
    if (picker.field === 'assignedTo' && usesAllWorkItems(this.workFilter) && !this.workAllRows) {
      this.loadAllWorkItems(cx);
    }
    this.index = 0;
    cx.notify();
  }
  selectAllFilterPicker(cx) {
    const picker = this.filterPicker;
    if (!picker?.multi) return;
    const allValues = picker.options
      .map((option) => option.value)
      .filter((value) => picker.field !== 'assignedTo' || value !== ASSIGN_ME);
    this.filterPicker = { ...picker, selected: allValues };
    this.workFilter = { ...this.workFilter, [picker.field]: allValues };
    if (picker.field === 'assignedTo' && !this.workAllRows) this.loadAllWorkItems(cx);
    this.index = 0;
    this.handle.focus();
    cx.notify();
  }
  clearFilterPicker(cx) {
    const picker = this.filterPicker;
    if (!picker?.multi) return;
    this.filterPicker = { ...picker, selected: [] };
    this.workFilter = { ...this.workFilter, [picker.field]: [] };
    if (picker.field === 'assignedTo' && !this.workAllRows) this.loadAllWorkItems(cx);
    this.index = 0;
    cx.notify();
  }
  resetWorkFilter(cx) {
    this.workFilter = { ...DEFAULT_WORK_FILTER };
    this.workSort = 'changed_desc';
    this.workSearch.set_value('');
    this.index = 0;
    this.handle.focus();
    cx.notify();
  }
  visible() {
    const source = this.tab === 2 ? this.workSource() : this.rows[this.tab];
    return filtered(source, this.tab, this.voteOnly, this.failuresOnly, this.workFilter, this.workSort);
  }
  detail(kind, row, cx) {
    this.view = { kind, id: row.id, title: viewTitle(kind, row), token: ++this.viewToken };
    this.viewRepo = this.repo;
    this.detailText = null;
    this.editor = null;
    this.detailUrl = null;
    this.message = null;
    this.loadDetail(cx);
  }
  back(cx) {
    this.view = null;
    this.handle.focus();
    cx.notify();
  }
  key(event, cx) {
    const key = event.key === 'escape' ? 'escape' : (event.key_char || event.key);
    if (this.imageMode) {
      if (key === 'escape' || key === 'q') closeOverlay(props().overlay);
      else if (key === '+' || key === '=') this.setImageZoom(this.imageZoom * 1.25, cx);
      else if (key === '-' || key === '_') this.setImageZoom(this.imageZoom / 1.25, cx);
      else if (key === '0') this.setImageZoom(this.initialImageZoom(this.viewerImage), cx, true);
      else if (key === '1') this.setImageZoom(1, cx, true);
      else if (key === 'o') this.open(this.viewerImage?.url, cx);
      cx.stop_propagation();
      return;
    }
    if (this.confirmation) {
      if (!this.busy) {
        if (this.confirmation.error && ['enter', 'escape'].includes(key)) this.closeModal(cx);
        else if (!this.confirmation.error && (key === 'y' || key === 'enter')) this.perform(cx);
        else if (!this.confirmation.error && (key === 'n' || key === 'escape')) this.closeModal(cx);
      }
      cx.stop_propagation();
      return;
    }
    if (this.picker) {
      if (key === 'escape') this.closeModal(cx);
      else if (['j', 'down', 'k', 'up'].includes(key)) this.picker.index = select(this.picker.index,
        ['j', 'down'].includes(key) ? 1 : -1, this.picker.states.length);
      else if (key === 'enter') this.pickState(this.picker.index, cx);
      cx.stop_propagation();
      cx.notify();
      return;
    }
    if (this.filterPicker) {
      if (key === 'escape') this.closeModal(cx);
      else if (['j', 'down', 'k', 'up'].includes(key)) this.filterPicker.index = select(this.filterPicker.index,
        ['j', 'down'].includes(key) ? 1 : -1, this.filterPicker.options.length);
      else if (key === ' ' && this.filterPicker.multi) this.pickFilterOption(this.filterPicker.index, cx);
      else if (key === 'enter') {
        if (this.filterPicker.multi) this.closeModal(cx);
        else this.pickFilterOption(this.filterPicker.index, cx);
      }
      cx.stop_propagation();
      cx.notify();
      return;
    }
    if (this.agentDialog) {
      if (this.modelInputFocused || this.agentPromptFocused) {
        if (key === 'escape') {
          this.modelInputFocused = false;
          this.agentPromptFocused = false;
          this.handle.focus();
          cx.notify();
        }
        return;
      }
      if (key === 'escape') this.closeModal(cx);
      else if (key === 'enter') this.launchAgent(cx);
      cx.stop_propagation();
      cx.notify();
      return;
    }
    if (this.comment) {
      if (key === 'escape') this.closeModal(cx);
      cx.stop_propagation();
      return;
    }
    if (this.view) {
      if (key === 'escape' || key === 'backspace') this.back(cx);
      else if (key === 'o') this.open(this.detailUrl, cx);
      else if (key === 'r') this.loadDetail(cx);
      cx.stop_propagation();
      return;
    }
    if (this.tab === 2 && this.workSearchFocused) {
      if (key === 'escape') {
        this.workSearchFocused = false;
        this.handle.focus();
        cx.notify();
      }
      return;
    }
    if (this.editingPrompt && (this.promptInputFocused || this.promptTitleFocused)) {
      if (key === 'escape') {
        this.promptInputFocused = false;
        this.promptTitleFocused = false;
        this.handle.focus();
        cx.notify();
      }
      return;
    }
    if (this.editingConfig) {
      if (key === 'escape') {
        this.editingConfig = false;
        this.handle.focus();
        cx.notify();
      }
      return;
    }
    if (this.help && key === 'escape') {
      this.help = false;
      cx.notify();
      return;
    }
    if (['j', 'down', 'k', 'up', 'g', 'G'].includes(key)) {
      const delta = key === 'g' ? -Infinity : key === 'G' ? Infinity : ['j', 'down'].includes(key) ? 1 : -1;
      this.index = select(this.index, delta, this.visible().length);
      this.scroll.scroll_to_item(this.index);
    } else if (key === 'tab' || /^[1-4]$/.test(key)) {
      this.tab = key === 'tab' ? (this.tab + 1) % tabs(this.config).length :
        Math.min(Number(key) - 1, tabs(this.config).length - 1);
      this.index = 0;
    } else this.action(keyAction(key, this.tab), cx);
    cx.stop_propagation();
    cx.notify();
  }
}

Object.assign(Ado.prototype, actions, cards, detail, panel, modal);
