import { div, image, svg } from 'gpui-kit';
import { v_flex, h_flex, Input, TextView, Editor } from 'gpui-base';
import { appHome, checking, closeOverlay, props, theme, writeTextFile } from 'herdr';
import { validateConfig } from '../core/config.js';
import { ASSIGN_ME, failed, hasWorkFilter, select, tabs, usesAllWorkItems, WORK_SORT_OPTIONS } from './logic.js';

const names = ['PRs', 'CI', 'Work', 'Vulns'];

export const panel = {
  button(id, label, action, active = false) {
    const color = theme();
    return div().id(id).px(6).py(3).rounded(5).text_size(11).cursor_pointer()
      .bg(active ? color.selected : color.raised)
      .text_color(active ? color.accent : color.foreground)
      .hover((element) => element.bg(color.hover)).on_mouse_down('left', (_event, cx) => cx.stop_propagation())
      .on_click((_event, cx) => {
        cx.stop_propagation();
        action(cx);
      }).child(label);
  },
  workFilterBar() {
    const color = theme();
    const filter = this.workFilter;
    const sortLabel = WORK_SORT_OPTIONS.find((item) => item.value === this.workSort)?.label || 'Updated ↓';
    const multiLabel = (prefix, values) => {
      if (!values?.length) return prefix;
      if (values.length === 1) return `${prefix}: ${values[0]}`;
      return `${prefix} (${values.length})`;
    };
    const assigned = filter.assignedTo || [ASSIGN_ME];
    const assignLabel = !assigned.length ? 'Assign: All' :
      assigned.length === 1 && assigned[0] === ASSIGN_ME ? 'Assign: Me' :
      assigned.length === 1 ? `Assign: ${assigned[0]}` : `Assign (${assigned.length})`;
    return v_flex().px(6).pb(5).gap(4)
      .on_mouse_down('left', (_event, context) => context.stop_propagation())
      .child(Input.new(this.workSearch).w_full().h(28).px(6).rounded(5)
        .border_1().border_color(color.input).text_size(11).text_color(color.foreground))
      .child(h_flex().flex_wrap().gap(4)
        .child(this.button('wf-type', multiLabel('Type', filter.types), (cx) => this.openFilterPicker('types', cx),
          Boolean(filter.types?.length)))
        .child(this.button('wf-state', multiLabel('State', filter.states), (cx) => this.openFilterPicker('states', cx),
          Boolean(filter.states?.length)))
        .child(this.button('wf-assign', assignLabel, (cx) => this.openFilterPicker('assignedTo', cx),
          usesAllWorkItems(filter)))
        .child(this.button('wf-creator', multiLabel('By', filter.createdBy),
          (cx) => this.openFilterPicker('createdBy', cx), Boolean(filter.createdBy?.length)))
        .child(this.button('wf-sort', sortLabel, (cx) => this.openFilterPicker('sort', cx),
          this.workSort !== 'changed_desc'))
        .when(hasWorkFilter(filter, this.workSort), (element) =>
          element.child(this.button('wf-reset', 'Reset', (cx) => this.resetWorkFilter(cx)))));
  },
  saveConfig(cx) {
    const text = this.configInput.value();
    cx.spawn(async (context) => {
      try {
        const config = validateConfig(JSON.parse(text));
        await writeTextFile(`${appHome()}/mods/herdr-ado/config.json`, `${JSON.stringify(config, null, 2)}\n`,
          this.configText);
        this.configText = `${JSON.stringify(config, null, 2)}\n`;
        this.config = config;
        localStorage.setItem('config', JSON.stringify(config));
        this.editingConfig = false;
        this.message = 'Config saved; reload the mod to change the refresh interval';
        this.handle.focus();
      } catch (error) {
        this.message = `Config: ${error.message}`;
      }
      context.notify();
    });
  },
  renderImageViewer(cx) {
    const color = theme();
    const img = this.viewerImage;
    if (!img?.path) return div().p(12).child('Image not available');
    const naturalW = img.width || 900;
    const naturalH = img.height || 540;
    const renderW = Math.max(60, Math.round(naturalW * this.imageZoom));
    const renderH = Math.max(40, Math.round(naturalH * this.imageZoom));
    const pct = Math.round(this.imageZoom * 100);
    return v_flex().id('ado-image-viewer').size_full().min_h(0).bg(color.background)
      .text_color(color.foreground).text_size(12).track_focus(this.handle)
      .on_key_down((event, context) => this.key(event, context))
      .child(h_flex().h(42).flex_none().px(10).gap(6).items_center()
        .border_b(1).border_color(color.border).bg(color.surface)
        .child(div().flex_1().min_w(0).truncate().font_semibold().child(img.name || 'Image'))
        .child(div().text_size(11).text_color(color.dim).child(`${naturalW}×${naturalH}`))
        .child(this.button('img-zoom-out', '−', (context) => this.setImageZoom(this.imageZoom / 1.25, context)))
        .child(div().min_w(40).text_center().text_size(11).text_color(color.muted).child(`${pct}%`))
        .child(this.button('img-zoom-in', '+', (context) => this.setImageZoom(this.imageZoom * 1.25, context)))
        .child(this.button('img-fit', 'Fit', (context) => this.setImageZoom(this.initialImageZoom(img), context, true)))
        .child(this.button('img-100', '1:1', (context) => this.setImageZoom(1, context, true)))
        .when(Boolean(img.url), (element) =>
          element.child(this.button('img-open', 'Open', (context) => this.open(img.url, context))))
        .child(this.button('img-close', '×', () => closeOverlay(props().overlay))))
      .child(div().id('ado-image-canvas').relative().flex_1().min_h(0).overflow_hidden().bg(color.background)
        .cursor_pointer()
        .on_mouse_down('left', (event, context) => {
          context.stop_propagation();
          this.imageDrag = {
            startX: event.position.x,
            startY: event.position.y,
            originX: this.imagePan?.x || 0,
            originY: this.imagePan?.y || 0,
          };
        })
        .on_mouse_move((event, context) => {
          if (!this.imageDrag) return;
          if (!event.pressed_button) {
            this.imageDrag = null;
            return;
          }
          context.stop_propagation();
          this.imagePan = {
            x: this.imageDrag.originX + (event.position.x - this.imageDrag.startX),
            y: this.imageDrag.originY + (event.position.y - this.imageDrag.startY),
          };
          context.notify();
        })
        .on_mouse_up('left', (_event, context) => {
          context.stop_propagation();
          this.imageDrag = null;
        })
        .child(div().relative().left(this.imagePan?.x || 0).top(this.imagePan?.y || 0)
          .flex().w_full().justify_center().pt(12)
          .child(image(img.path).w(renderW).h(renderH).rounded(4))))
      .child(h_flex().flex_none().px(10).py(6).border_t(1).border_color(color.border)
        .on_mouse_down('left', (_event, context) => context.stop_propagation())
        .child(div().text_size(11).text_color(color.dim)
          .child('Drag to pan · +/− zoom · 0 fit & reset · 1 actual size · o open original · Esc close')));
  },
  renderWorkItemHeader(header) {
    const color = theme();
    if (!header) return null;
    const typeColor = ({
      Bug: color.blocked,
      Task: color.working,
      'User Story': color.accent,
      'Product Backlog Item': color.accent,
    })[header.type] || color.accent;
    const pri = header.priority != null && header.priority !== '' ? Number(header.priority) : null;
    const priColor = pri == null ? color.dim : pri <= 1 ? color.blocked : pri === 2 ? color.working : color.muted;
    const kv = (label, value) => h_flex().gap(6).items_baseline()
      .child(div().flex_none().text_size(11).text_color(color.dim).child(label))
      .child(div().min_w(0).text_size(11).text_color(color.foreground).child(value));
    return v_flex().p(10).gap(6).rounded(8).bg(color.surface).border_1().border_color(color.border)
      .border_l(3).border_color(typeColor)
      .child(h_flex().gap(5).items_center().flex_wrap()
        .child(div().px(6).py(1).rounded(4).bg(color.raised).text_size(10).font_semibold()
          .text_color(typeColor).child(header.type || 'Item'))
        .child(div().px(6).py(1).rounded(4).bg(color.raised).text_size(10).text_color(color.foreground)
          .child(header.state || ''))
        .when(pri != null, (element) =>
          element.child(div().px(6).py(1).rounded(4).bg(color.raised).text_size(10).font_semibold()
            .text_color(priColor).child(`P${header.priority}`)))
        .child(div().text_size(11).text_color(color.dim).child(`#${header.id}`)))
      .child(div().font_semibold().text_size(14).text_color(color.foreground).child(header.title))
      .child(v_flex().gap(3).pt(2)
        .child(h_flex().gap(10).flex_wrap()
          .child(kv('Assign', header.assignedTo || 'Unassigned'))
          .when(Boolean(header.createdBy), (element) => element.child(kv('By', header.createdBy))))
        .child(h_flex().gap(10).flex_wrap()
          .when(Boolean(header.iteration), (element) => element.child(kv('Iter', header.iteration)))
          .when(Boolean(header.updated), (element) => element.child(kv('Updated', header.updated))))
        .when(Boolean(header.parentId), (element) => element.child(kv('Parent', `#${header.parentId}`)))
        .when(Boolean(header.custom?.length), (element) =>
          element.child(h_flex().gap(10).flex_wrap()
            .children(header.custom.map((entry) => kv(entry.name, entry.value))))))
      .when(Boolean(header.tags?.length), (element) =>
        element.child(h_flex().gap(4).flex_wrap().pt(2).children(header.tags.map((tag) =>
          div().px(5).py(1).rounded(4).bg(color.raised).text_size(10).text_color(color.accent).child(tag)))));
  },
  hasModal() {
    return Boolean(this.confirmation || this.picker || this.filterPicker || this.agentDialog || this.comment);
  },
  renderSegment(seg, idPrefix) {
    const color = theme();
    if (seg.kind === 'heading') {
      return div().pt(4).font_semibold().text_size(13).text_color(color.accent).child(seg.text);
    }
    if (seg.kind === 'image') {
      if (!seg.path) {
        return this.button(`${idPrefix}-btn`, `🖼 ${seg.name}`, (context) => this.open(seg.url, context));
      }
      const maxW = 360;
      const natW = seg.width || 800;
      const natH = seg.height || 450;
      const dispW = Math.min(maxW, natW);
      const dispH = Math.max(48, Math.round(dispW * (natH / natW)));
      return v_flex().gap(3).py(2)
        .child(div().id(`${idPrefix}-img`).cursor_pointer().rounded(6).border_1().border_color(color.border)
          .hover((el) => el.border_color(color.accent))
          .on_click((_event, context) => {
            context.stop_propagation();
            this.openImageViewer(seg);
          })
          .child(image(seg.path).w(dispW).h(dispH).rounded(6)))
        .child(h_flex().gap(8).items_center()
          .child(div().id(`${idPrefix}-zoom`).text_size(10).text_color(color.muted).cursor_pointer()
            .hover((el) => el.text_color(color.accent))
            .on_click((_event, context) => {
              context.stop_propagation();
              this.openImageViewer(seg);
            }).child(`🔍 Zoom · ${seg.name}`))
          .child(div().id(`${idPrefix}-link`).text_size(10).text_color(color.dim).cursor_pointer()
            .hover((el) => el.text_color(color.accent))
            .on_click((_event, context) => {
              context.stop_propagation();
              this.open(seg.url, context);
            }).child('↗ Open')));
    }
    return TextView.markdown(idPrefix, seg.text || '').selectable(!this.hasModal());
  },
  renderWorkItemBody() {
    const color = theme();
    const work = this.detailWork;
    if (!work) return TextView.markdown('ado-detail', this.detailText || '').selectable(!this.hasModal());
    return v_flex().gap(10)
      .when(Boolean(work.header), (element) => element.child(this.renderWorkItemHeader(work.header)))
      .children(work.blocks.map((seg, i) => this.renderSegment(seg, `ado-wi-b-${i}`)))
      .child(v_flex().gap(8).pt(6).border_t(1).border_color(color.border)
        .child(h_flex().gap(6).items_center()
          .child(div().font_semibold().text_size(13).text_color(color.foreground)
            .child(`Comments (${work.commentCards.length})`)))
        .when(!work.commentCards.length, (element) =>
          element.child(div().text_color(color.dim).child('（尚無留言）')))
        .children(work.commentCards.map((card, ci) =>
          v_flex().rounded(8).bg(color.surface).border_1().border_color(color.border).overflow_hidden()
            .child(h_flex().px(10).py(6).gap(6).items_center().bg(color.raised)
              .border_b(1).border_color(color.border)
              .child(div().text_size(10).text_color(color.dim).child(`#${ci + 1}`))
              .child(div().flex_1().min_w(0).truncate().font_semibold().text_size(12)
                .text_color(color.accent).child(card.author || 'Unknown'))
              .child(div().flex_none().text_size(10).text_color(color.dim).child(card.when)))
            .child(v_flex().p(10).gap(6)
              .children(card.segments.map((seg, si) => this.renderSegment(seg, `ado-wi-c-${ci}-${si}`)))))))
      .when(Boolean(this.detailAttachments?.length), (element) =>
        element.child(v_flex().gap(4).pt(6).border_t(1).border_color(color.border)
          .child(div().font_semibold().text_size(12).text_color(color.muted)
            .child(`Attachments (${this.detailAttachments.length})`))
          .child(h_flex().flex_wrap().gap(4).children(this.detailAttachments.map((att, index) =>
            this.button(`att-${index}`, `📎 ${att.name}`, (context) => this.open(att.url, context)))))))
      .when(Boolean(work.extraImages?.length), (element) =>
        element.child(v_flex().gap(6).pt(6).border_t(1).border_color(color.border)
          .child(div().font_semibold().text_size(12).text_color(color.muted)
            .child(`Other Images (${work.extraImages.length})`))
          .children(work.extraImages.map((img, i) => this.renderSegment(img, `ado-wi-xi-${i}`)))));
  },
  footer() {
    const color = theme();
    return div().text_color(color.dim).child(this.message || 'j/k select · enter view · r refresh · ? help');
  },
  render(cx) {
    if (this.imageMode) return this.renderImageViewer(cx);
    if (this.launcher || this.closed || this.pending) return div();
    const color = theme();
    const detail = this.view;
    if (!checking()) this.follow(cx);
    const dialog = this.modal();
    const root = v_flex().id('ado').relative().size_full().min_h(0).bg(color.background)
      .text_color(color.foreground).text_size(12).track_focus(this.handle)
      .on_key_down((event, context) => this.key(event, context));
    const header = h_flex().h(42).flex_none().px(8).gap(5).items_center()
      .border_b(1).border_color(color.border)
      .when(Boolean(detail), (element) => element.child(this.button('back', '◀', (context) => this.back(context))))
      .child(div().flex_1().min_w(0).truncate().font_semibold().child(detail ? detail.title :
        this.repo ? `${this.repo.project}/${this.repo.repo}` : 'Azure DevOps'))
      .when(!detail && Boolean(this.repo), (element) => element.child(div().text_color(color.dim).child(this.repo.org)))
      .when(detail ? this.detailLoading : this.loading || this.refreshing, (element) =>
        element.child(svg('mods/workspace-chrome/spinner.svg').size(12).text_color(color.working).spin(900)))
      .child(this.button('refresh', '↻', (context) => detail ? this.loadDetail(context) : this.refresh(context)));
    if (detail) {
      if (detail.kind === 'workitem') {
        header.child(this.button('send-agent', 'Agent', (context) => this.openAgentDialog(context)));
      }
      header.child(this.button('browser', 'Open', (context) => this.open(this.detailUrl, context)));
      if (props()?.mode === 'window') header.child(this.button('close', '×', () => this.closeWindow()));
      root.child(header);
      const body = v_flex().flex_1().min_h(0)
        .on_mouse_down('left', (_event, context) => context.stop_propagation());
      if (this.detailLoading) body.child(div().p(12).child('Loading…'));
      else if (this.detailError) body.child(div().p(10).child(this.detailText || ''));
      else if (detail.kind === 'workitem') body.child(v_flex().flex_1().min_h(0)
        .overflow_y_scroll().p(10).child(this.renderWorkItemBody()));
      else if (detail.kind === 'pr') body.child(v_flex().flex_1().min_h(0)
        .overflow_y_scroll().p(10).child(TextView.markdown('ado-detail', this.detailText || '').selectable(!this.hasModal())));
      else body.child(this.editor ? Editor.new(this.editor).flex_1().min_h(0) : div().p(10));
      return root.child(body).child(v_flex().flex_none().p(8).border_t(1).border_color(color.border)
        .on_mouse_down('left', (_event, context) => context.stop_propagation())
        .child(div().text_color(color.dim).child(this.message || 'Esc back · o open')))
        .when(Boolean(dialog), (element) => element.child(dialog));
    }
    header.child(this.button('float', props()?.mode === 'window' ? 'To pane' : 'Pop out',
      () => props()?.mode === 'window' ? this.toPane() : this.float()))
      .child(this.button('terminal', 'Terminal', (context) => this.terminal(context)))
      .child(this.button('help', '?', (context) => this.action('help', context)));
    if (props()?.mode === 'window') header.child(this.button('close', '×', () => this.closeWindow()));
    root.child(header);
    if (this.help) return root.child(v_flex().p(12).gap(8)
      .child('j/k or arrows select · g/G first/last · 1–4 or Tab switch · r refresh · p float · t terminal')
      .child('PR: c policies · a approve · m complete · v needs vote')
      .child('CI: R retry · f failures · Work: s state · c comment · o open · Enter view')
      .child('Config: edit with the config button')
      .child(JSON.stringify(this.config))
      .when(this.editingConfig, (element) => element.child(Input.new(this.configInput).h(36).px(6)
        .border_1().border_color(color.input).text_color(color.foreground))
        .child(this.button('save-config', 'Save', (context) => this.saveConfig(context))))
      .when(this.editingPrompt, (element) => element.child(v_flex().gap(6).p(8).rounded(8)
        .bg(color.surface).border_1().border_color(color.border)
        .child(div().font_semibold().text_size(12).text_color(color.accent).child('Edit Prompt Template'))
        .child(div().text_size(11).text_color(color.muted).child('Title'))
        .child(Input.new(this.promptTitleInput).w_full().h(30).px(6).rounded(5)
          .border_1().border_color(color.input).text_size(11).text_color(color.foreground))
        .child(h_flex().justify_between().items_center()
          .child(div().text_size(11).text_color(color.muted).child('Prompt'))
          .child(div().text_size(10).text_color(color.dim)
            .child('[[issue]] [[title]] [[type]] [[state]] [[url]]')))
        .child(div().id('prompt-editor-box').flex_none().w_full().rounded(6).bg(color.background)
          .border_1().border_color(color.input).p(4).cursor_text()
          .on_mouse_down('left', (_event, context) => {
            context.stop_propagation();
            if (!this.promptInputFocused) {
              this.promptEditor.focus();
              this.promptInputFocused = true;
              context.notify();
            }
          })
          .on_mouse_down('right', (_event, context) => {
            context.stop_propagation();
            this.openEditMenu(this.promptEditor, context);
          })
          .child(Editor.new(this.promptEditor).w_full().h(140)))
        .when(this.editMenu?.editor === this.promptEditor, (element) =>
          element.child(h_flex().gap(4).flex_wrap().items_center().pt(2)
            .children([
              ['cut', 'Cut'],
              ['copy', 'Copy'],
              ['paste', 'Paste'],
              ['select_all', 'Select All'],
              ['clear', 'Clear'],
            ].map(([id, label]) => this.button(`pm-${id}`, label, (context) => this.runEditMenuAction(id, context))))
            .child(this.button('pm-close', '×', (context) => this.closeEditMenu(context)))))
        .child(h_flex().gap(6).justify_end()
          .child(this.button('cancel-prompt', 'Cancel', (context) => {
            this.editingPrompt = false;
            this.promptInputFocused = false;
            this.promptTitleFocused = false;
            this.handle.focus();
            context.notify();
          }))
          .child(this.button('save-prompt', 'Save prompt', (context) => this.savePrompt(context))))))
      .when(!this.editingConfig && !this.editingPrompt, (element) => element.child(h_flex().gap(6).items_center()
        .child(this.button('config', 'Config', (context) => {
          this.configInput.set_value(JSON.stringify(this.config));
          this.editingConfig = true;
          this.configInput.focus();
          context.notify();
        }))
        .child(this.button('edit-prompt', 'Prompts', (context) => {
          const entry = this.config.work_item_prompts?.[0] || { name: '分析 Work Item', template: '' };
          this.promptTitleInput.set_value(entry.name || '');
          this.promptEditor.set_value(entry.template || '');
          this.editingPrompt = true;
          this.promptEditor.focus();
          context.notify();
        }))
        .child(this.button('clear-cache',
          `Clear cache (${this.cacheCount ?? 0}${this.cacheSize ? ` · ${this.cacheSize}` : ''})`,
          (context) => this.clearCache(context)))))
      .when(Boolean(this.message), (element) => element.child(this.message)))
      .when(Boolean(dialog), (element) => element.child(dialog));
    root.child(h_flex().px(6).py(5).gap(4).children(tabs(this.config).map((name, index) =>
      this.button(`tab-${index}`, `${name} ${this.rows[index].length}${index === 1 ?
        ` · ${this.rows[index].filter(failed).length}✗` : ''}`, (context) => {
        this.tab = index;
        this.index = 0;
        context.notify();
      }, this.tab === index))));
    if (this.tab === 2) root.child(this.workFilterBar());
    const rows = this.visible();
    this.index = select(this.index, 0, rows.length);
    if (this.message && (this.repo || rows.length)) {
      root.child(div().px(8).text_color(color.blocked).child(this.message));
    }
    root.child(v_flex().id('ado-list').flex_1().min_h(0)
      .overflow_y_scroll().track_scroll(this.scroll).p(6).gap(5)
      .on_mouse_down('left', (_event, context) => context.stop_propagation())
      .children(rows.map((row, index) => this.card(row, index)))
      .when(!rows.length, (element) => element.child(div().p(8).text_color(color.dim)
        .child(this.loading ? 'Loading…' : this.repo ? `No ${names[this.tab]}` :
          this.message || `No Azure DevOps repository for ${this.cwd || this.space?.name || 'this space'}: ` +
            'cd into an ADO clone'))));
    root.child(v_flex().flex_none().p(8).gap(3).border_t(1).border_color(color.border)
      .on_mouse_down('left', (_event, context) => context.stop_propagation())
      .when(Boolean(this.updated), (element) => element.child(div().text_size(10).text_color(color.dim)
        .child(`Updated ${this.updated}`))).child(this.footer()));
    return root.when(Boolean(dialog), (element) => element.child(dialog));
  }
};
