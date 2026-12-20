export const DEFAULT_WORK_ITEM_PROMPTS = [
  {
    name: '分析 Work Item',
    template: '請幫我查看 Azure Board Issue [[issue]]，請查看現有程式還有這個問題嗎?是資料面的問題嗎? 請評估程式修改範圍，請解釋的能夠讓剛進入專案工程師也能聽懂',
  },
];
export const DEFAULT_AGENT_PROFILES = {
  claude: { model_flag: '--model', prompt_flag: '' },
  codex: { model_flag: '--model', prompt_flag: '' },
  agy: { model_flag: '--model', prompt_flag: '-i' },
  copilot: { model_flag: '--model', prompt_flag: '-i' },
};
export const DEFAULT_CONFIG = {
  refresh_seconds: 120,
  merge_method: 'merge',
  delete_source_branch: false,
  run_limit: 20,
  log_tail_lines: 300,
  security_tab: false,
  work_item_hidden_states: ['Closed', 'Done', 'Removed', 'Completed', 'Cut'],
  work_item_prompts: DEFAULT_WORK_ITEM_PROMPTS,
  agent_models: {},
  agent_profiles: DEFAULT_AGENT_PROFILES,
};
const MERGE_METHODS = ['merge', 'squash', 'rebase', 'rebaseMerge'];
const MIN_REFRESH_SECONDS = 30;
const MAX_RUN_LIMIT = 100;
export function validateConfig(input = {}) {
  const config = { ...DEFAULT_CONFIG, ...input };
  if (!MERGE_METHODS.includes(config.merge_method)) {
    throw new Error(`merge_method must be one of ${MERGE_METHODS.join(', ')}`);
  }
  const runLimit = Number(config.run_limit);
  if (!Number.isInteger(runLimit) || runLimit < 1 || runLimit > MAX_RUN_LIMIT) {
    throw new Error(`run_limit must be a whole number from 1 to ${MAX_RUN_LIMIT}`);
  }
  if (!Number.isInteger(config.log_tail_lines) || config.log_tail_lines < 50 || config.log_tail_lines > 5000)
    throw new Error('log_tail_lines must be a whole number from 50 to 5000');
  const validPrompts = Array.isArray(config.work_item_prompts) && config.work_item_prompts.length > 0 &&
    config.work_item_prompts.every((p) => p && typeof p.name === 'string' && typeof p.template === 'string');
  const validModels = config.agent_models && typeof config.agent_models === 'object' && !Array.isArray(config.agent_models) &&
    Object.values(config.agent_models).every((list) => Array.isArray(list) && list.every((m) => typeof m === 'string'));
  const agentProfiles = { ...DEFAULT_AGENT_PROFILES, ...(config.agent_profiles || {}) };
  const validProfiles = typeof agentProfiles === 'object' && !Array.isArray(agentProfiles) &&
    Object.values(agentProfiles).every((p) => p && typeof p === 'object' &&
      (p.model_flag == null || typeof p.model_flag === 'string') &&
      (p.prompt_flag == null || typeof p.prompt_flag === 'string'));
  if (
    typeof config.security_tab !== 'boolean' ||
    typeof config.delete_source_branch !== 'boolean' ||
    !Array.isArray(config.work_item_hidden_states) ||
    !config.work_item_hidden_states.every((s) => typeof s === 'string') ||
    !config.work_item_hidden_states.length ||
    !validPrompts ||
    !validModels ||
    !validProfiles
  )
    throw new Error('invalid config values');
  return {
    ...config,
    agent_profiles: agentProfiles,
    run_limit: runLimit,
    refresh_seconds: Math.max(MIN_REFRESH_SECONDS, Number(config.refresh_seconds) || 0),
  };
}
