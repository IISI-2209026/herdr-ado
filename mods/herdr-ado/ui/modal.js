import { div, svg } from 'gpui-kit';
import { Editor, h_flex, Input, v_flex } from 'gpui-base';
import { theme } from 'herdr';

export const modal = {
  closeModal(cx) {
    if (this.confirmation && this.busy) return;
    this.confirmation = null;
    this.picker = null;
    this.filterPicker = null;
    this.agentDialog = null;
    this.comment = null;
    this.editMenu = null;
    this.modelInputFocused = false;
    this.agentPromptFocused = false;
    this.handle.focus();
    cx.notify();
  },
  modalButton(id, label, primary, action, busy = false) {
    const color = theme();
    const background = primary ? color.solid : color.raised;
    return h_flex().id(id).h(30).px(12).gap(6).items_center().rounded(8).border_1()
      .border_color(primary ? color.solid : color.input).bg(background)
      .text_color(primary ? color.solid_foreground : color.foreground)
      .when(!busy, (element) => element.cursor_pointer().hover((item) => item.opacity(0.88)))
      .on_click((_event, cx) => {
        cx.stop_propagation();
        if (!busy) action(cx);
      })
      .when(busy && primary, (element) => element.child(svg('mods/workspace-chrome/spinner.svg')
        .size(12).text_color(color.solid_foreground).spin(900)))
      .child(busy && primary ? `${label}…` : label);
  },
  modal() {
    const confirmation = this.confirmation;
    const picker = this.picker;
    const filterPicker = this.filterPicker;
    const agentDialog = this.agentDialog;
    const comment = this.comment;
    if (!confirmation && !picker && !filterPicker && !agentDialog && !comment) return null;
    const color = theme();
    const title = confirmation?.title || (picker ? `Set state · #${picker.row.id}` :
      filterPicker ? filterPicker.title :
      agentDialog ? `Send #${agentDialog.item.id} to Agent` : `Comment on #${comment.id}`);
    const card = v_flex().w_full().max_w(380).p(16).gap(10).rounded(10).bg(color.popover)
      .border_1().border_color(color.border)
      .on_mouse_down('left', (_event, cx) => cx.stop_propagation())
      .on_click((_event, cx) => cx.stop_propagation())
      // min_w(0) lets a long title (a pipeline run name) wrap instead of pushing Esc out of the card.
      .child(h_flex().items_start().gap(8).child(div().flex_1().min_w(0).font_semibold().text_size(14).child(title))
        .child(div().id('modal-esc').flex_none().px(6).py(2).rounded(4).text_color(color.dim)
          .cursor_pointer().hover((element) => element.bg(color.hover).text_color(color.foreground))
          .on_mouse_down('left', (_event, cx) => cx.stop_propagation())
          .on_click((_event, cx) => {
            cx.stop_propagation();
            this.closeModal(cx);
          }).child('Esc')));
    if (confirmation) {
      card.child(div().text_color(color.muted).child(confirmation.text));
      if (confirmation.error) card.child(div().text_color(color.blocked).child(confirmation.error));
    } else if (picker) {
      card.child(v_flex().gap(4).children(picker.states.map((state, index) =>
        div().id(`state-${index}`).p(8).rounded(5).cursor_pointer()
          .bg(index === picker.index ? color.selected : color.popover)
          .hover((element) => element.bg(color.hover))
          .on_click((_event, cx) => {
            cx.stop_propagation();
            this.pickState(index, cx);
          }).child(state.name))));
    } else if (filterPicker) {
      const selected = new Set(filterPicker.selected || []);
      card.child(v_flex().max_h(320).overflow_y_scroll().gap(4).children(filterPicker.options.map((option, index) => {
        const isSelected = filterPicker.multi && selected.has(option.value);
        const label = filterPicker.multi ? `${isSelected ? '☑' : '☐'} ${option.label}` : option.label;
        return div().id(`filter-opt-${index}`).p(8).rounded(5).cursor_pointer()
          .bg(index === filterPicker.index ? color.selected : color.popover)
          .text_color(isSelected ? color.accent : color.foreground)
          .hover((element) => element.bg(color.hover))
          .on_click((_event, cx) => {
            cx.stop_propagation();
            this.pickFilterOption(index, cx);
          }).child(label);
      })));
    } else if (agentDialog) {
      const selectedAgent = agentDialog.agents[agentDialog.agentIndex];
      const agentKey = selectedAgent?.run?.[0] || selectedAgent?.id || '';
      const presets = this.config.agent_models?.[agentKey] || [];
      card.child(v_flex().gap(8)
        .child(div().text_size(11).text_color(color.muted).child('Agent'))
        .when(!agentDialog.agents.length, (element) =>
          element.child(div().text_color(color.blocked).child('No installed agents found')))
        .when(agentDialog.agents.length > 0, (element) =>
          element.child(h_flex().flex_wrap().gap(4).children(agentDialog.agents.map((agent, index) =>
            this.button(`agent-opt-${index}`, agent.name || agent.run?.[0] || 'Agent', (cx) => {
              this.selectAgentInDialog(index, cx);
            }, index === agentDialog.agentIndex)))))
        .child(div().text_size(11).text_color(color.muted).child('Model (optional; blank = default)'))
        .when(presets.length > 0, (element) =>
          element.child(h_flex().flex_wrap().gap(4)
            .child(this.button('model-default', 'Default', (cx) => {
              this.setAgentModel('', cx);
            }, !agentDialog.model))
            .children(presets.map((m, index) =>
              this.button(`model-opt-${index}`, m, (cx) => this.setAgentModel(m, cx), agentDialog.model === m)))))
        .child(Input.new(this.modelInput).w_full().h(30).px(6).rounded(5)
          .border_1().border_color(color.input).text_size(11).text_color(color.foreground))
        .child(div().id('agent-prompt-label').text_size(11).text_color(color.muted).cursor_pointer()
          .on_click((_event, cx) => {
            cx.stop_propagation();
            this.agentPromptEditor.focus();
            this.agentPromptFocused = true;
            cx.notify();
          })
          .child(`Prompt — ${agentDialog.promptName || '分析 Work Item'} (editable · tab: #${agentDialog.item.id} 分析)`))
        .child(div().id('agent-prompt-box').flex_none().w_full().rounded(6).bg(color.surface)
          .border_1().border_color(color.input).p(4).cursor_text()
          .on_mouse_down('left', (_event, cx) => {
            cx.stop_propagation();
            // Refocus only when coming from outside so dragging inside keeps native text selection.
            if (!this.agentPromptFocused) {
              this.agentPromptEditor.focus();
              this.agentPromptFocused = true;
              cx.notify();
            }
          })
          .on_mouse_down('right', (_event, cx) => {
            cx.stop_propagation();
            this.openEditMenu(this.agentPromptEditor, cx);
          })
          .child(Editor.new(this.agentPromptEditor).w_full().h(120)))
        .when(this.editMenu?.editor === this.agentPromptEditor, (element) =>
          element.child(h_flex().gap(4).flex_wrap().items_center().pt(2)
            .children([
              ['cut', 'Cut'],
              ['copy', 'Copy'],
              ['paste', 'Paste'],
              ['select_all', 'Select All'],
              ['clear', 'Clear'],
            ].map(([id, label]) => this.button(`em-${id}`, label, (cx) => this.runEditMenuAction(id, cx))))
            .child(this.button('em-close', '×', (cx) => this.closeEditMenu(cx)))))
        .when(Boolean(agentDialog.error), (element) =>
          element.child(div().text_size(11).text_color(color.blocked).child(agentDialog.error))));
    } else {
      card.child(Input.new(this.input).w_full().h(32).px(6).border_1().border_color(color.input)
        .text_color(color.foreground));
    }
    const buttons = h_flex().justify_end().gap(8);
    if (confirmation?.error) {
      buttons.child(this.modalButton('modal-close', 'Close', false, (cx) => this.closeModal(cx)));
    } else if (filterPicker?.multi) {
      buttons.child(this.modalButton('modal-all', 'All', false, (cx) => this.selectAllFilterPicker(cx)));
      buttons.child(this.modalButton('modal-clear', 'Clear', false, (cx) => this.clearFilterPicker(cx)));
      buttons.child(this.modalButton('modal-done', 'Done', true, (cx) => this.closeModal(cx)));
    } else if (agentDialog) {
      buttons.child(this.modalButton('modal-cancel', 'Cancel', false, (cx) => this.closeModal(cx)));
      if (agentDialog.agents.length) {
        buttons.child(this.modalButton('modal-launch', 'Launch', true, (cx) => this.launchAgent(cx)));
      }
    } else {
      buttons.child(this.modalButton('modal-cancel', 'Cancel', false, (cx) => this.closeModal(cx), this.busy));
      if (confirmation) buttons.child(this.modalButton('modal-confirm', confirmation.verb, true,
        (cx) => this.perform(cx), this.busy));
      if (comment) buttons.child(this.modalButton('modal-next', 'Next', true, (cx) => this.submitComment(cx)));
    }
    card.child(buttons);
    const backdrop = div().absolute().inset_0().bg(color.background).opacity(0.75)
      .on_mouse_down('left', (_event, cx) => cx.stop_propagation())
      .on_click((_event, cx) => {
        cx.stop_propagation();
        this.closeModal(cx);
      });
    return div().id('ado-modal').absolute().inset_0().flex().items_center().justify_center().p(16)
      .child(backdrop).child(card);
  }
};
