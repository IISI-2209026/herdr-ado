

// Plain-text views for the pager.
import { sanitize, age } from '../terminal/text.js';
const cleanLines = (s) =>
  String(s ?? '')
    .split(/\r?\n/)
    .map(sanitize)
    .join('\n');
function htmlText(html) {
  return cleanLines(
    String(html ?? '')
      .replace(/<(?:br\b[^>]*|\/?(?:p|div|li)\b[^>]*)>/gi, '\n')
      .replace(/<[^>]*>/g, '')
      .replace(/&(#x[\da-f]+|#\d+|amp|lt|gt|quot|apos|nbsp);/gi, (m, e) => {
        const names = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' };
        if (e[0] !== '#') return names[e.toLowerCase()] || m;
        const n = e[1].toLowerCase() === 'x' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
        try {
          return String.fromCodePoint(n);
        } catch {
          return '';
        }
      }),
  );
}
const vote = (v) =>
  ({ 10: 'approved', 5: 'approved with suggestions', 0: 'no vote', '-5': 'waiting for author', '-10': 'rejected' })[
    v
  ] || 'no vote';
function prText(pr, threads) {
  const lines = [
    `#${pr.pullRequestId} ${pr.title}`,
    `${pr.sourceRefName} → ${pr.targetRefName}`,
    `Author: ${pr.createdBy?.displayName || ''}`,
    `Status: ${pr.status || ''}${pr.isDraft ? ' (draft)' : ''}`,
    `Merge status: ${pr.mergeStatus || ''}`,
    '',
    pr.description || '',
    '',
    'Reviewers:',
    ...(pr.reviewers || []).map((r) => `  ${r.displayName}: ${vote(r.vote)}`),
  ];
  for (const thread of threads.filter((entry) => !entry.isDeleted)) {
    const context = thread.threadContext;
    const line = context?.rightFileStart?.line || context?.leftFileStart?.line || '';
    const location = context?.filePath ? ` · ${context.filePath}:${line}` : '';
    lines.push('', `Thread: ${thread.status || ''}${location}`);
    for (const comment of thread.comments || []) {
      if (!comment.isDeleted && comment.commentType === 'text') {
        lines.push(
          `  ${comment.author?.displayName || ''} · ${age(comment.publishedDate)}`,
          ...String(comment.content || '')
            .split('\n')
            .map((text) => `    ${text}`),
        );
      }
    }
  }
  return cleanLines(lines.join('\n'));
}
function policiesText(pr, policies) {
  const lines = policies.map((policy) => {
    const name =
      policy.configuration?.settings?.displayName ||
      policy.context?.buildDefinitionName ||
      policy.configuration?.settings?.statusName ||
      policy.configuration?.type?.displayName ||
      '?';
    const blocking = policy.configuration?.isBlocking ? 'blocking' : 'optional';
    const build = policy.context?.buildId ? ` · build ${policy.context.buildId}` : '';
    return `${policy.status} · ${blocking} · ${name}${build}`;
  });
  return cleanLines([`#${pr.id} ${pr.title}`, '', ...lines].join('\n'));
}

function runText(run, records) {
  const jobs = records.filter((record) => record.type === 'Job');
  // The default stage and sole default job are implementation details of single-stage YAML.
  const visible = records.filter(
    (record) =>
      ['Stage', 'Job'].includes(record.type) &&
      !(record.type === 'Stage' && record.name === '__default') &&
      !(record.type === 'Job' && record.name === 'Job' && jobs.length === 1),
  );
  const lines = visible.map((record) => {
    const indent = record.type === 'Job' ? '  ' : '';
    const icon = record.result === 'succeeded' ? '✓' : record.result === 'failed' ? '✗' : '●';
    const seconds = Math.max(0, Math.round((Date.parse(record.finishTime) - Date.parse(record.startTime)) / 1000));
    const duration = record.startTime && record.finishTime ? `· ${seconds}s` : '';
    return `${indent}${icon} ${record.name} · ${record.result || record.state || ''} ${duration}`;
  });
  const heading = [`${run.pipeline} #${run.number}`, `${run.branch} · ${run.status} · ${run.result || ''}`];
  return cleanLines([...heading, '', ...lines].join('\n'));
}

function logsText(logs) {
  return logs.map((l) => `=== ${sanitize(l.name)}\n${l.lines.map(sanitize).join('\n')}`).join('\n\n');
}
function workItemText(item, comments) {
  const f = item.fields || {};
  return cleanLines(
    [
      `#${item.id} ${f['System.Title'] || ''}`,
      `${f['System.WorkItemType'] || ''} · ${f['System.State'] || ''}`,
      '',
      htmlText(f['System.Description']),
      '',
      'Comments:',
      ...comments.map((comment) => {
        const author = sanitize(comment.createdBy?.displayName);
        return `${author} · ${sanitize(comment.createdDate)}\n${htmlText(comment.text)}`;
      }),
    ].join('\n'),
  );
}
export { htmlText, prText, policiesText, runText, logsText, workItemText };

const markdownValue = (value) => sanitize(value)
  .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
  .replace(/([\\`*_{}\[\]()#+.!|~-])/g, '\\$1');
const markdownLines = (value) => cleanLines(value);
const quote = (text) => markdownLines(text).split('\n').map((line) => `> ${line}`).join('\n');

export function prMarkdown(pr, threads = []) {
  const lines = [
    `# #${markdownValue(pr.pullRequestId)} ${markdownValue(pr.title)}`,
    // A list, because markdown joins consecutive plain lines into one paragraph.
    `- ${markdownValue(pr.sourceRefName)} → ${markdownValue(pr.targetRefName)}`,
    `- Author: ${markdownValue(pr.createdBy?.displayName)}`,
    `- Status: ${markdownValue(pr.status)}${pr.isDraft ? ' (draft)' : ''}`,
    `- Merge status: ${markdownValue(pr.mergeStatus)}`,
    '', markdownLines(pr.description), '', '## Reviewers',
    ...(pr.reviewers || []).map((reviewer) =>
      `- ${markdownValue(reviewer.displayName)}: ${markdownValue(vote(reviewer.vote))}`),
  ];
  for (const thread of threads.filter((entry) => !entry.isDeleted)) {
    const context = thread.threadContext;
    const line = context?.rightFileStart?.line || context?.leftFileStart?.line || '';
    const location = context?.filePath ? ` · ${markdownValue(context.filePath)}:${markdownValue(line)}` : '';
    lines.push('', `### Thread: ${markdownValue(thread.status)}${location}`);
    for (const comment of thread.comments || []) {
      if (comment.isDeleted || comment.commentType !== 'text') continue;
      lines.push('', `${markdownValue(comment.author?.displayName)} · ${markdownValue(age(comment.publishedDate))}`,
        quote(comment.content));
    }
  }
  return lines.join('\n');
}

function decodeEntities(text) {
  return String(text ?? '').replace(/&(#x[\da-f]+|#\d+|amp|lt|gt|quot|apos|nbsp);/gi, (m, e) => {
    const names = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' };
    if (e[0] !== '#') return names[e.toLowerCase()] || m;
    const n = e[1].toLowerCase() === 'x' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
    try {
      return String.fromCodePoint(n);
    } catch {
      return '';
    }
  });
}

// Converts ADO HTML bodies/comments to readable Markdown so TextView.markdown keeps structure and links.
function htmlToMarkdown(html) {
  let text = String(html ?? '');
  if (!text.trim()) return '';
  text = text.replace(/<pre\b[^>]*>\s*<code\b[^>]*>([\s\S]*?)<\/code>\s*<\/pre>/gi, (_m, code) =>
    `\n\`\`\`\n${decodeEntities(code.replace(/<br\s*\/?>/gi, '\n').replace(/<[^>]*>/g, '')).trimEnd()}\n\`\`\`\n`);
  text = text.replace(/<pre\b[^>]*>([\s\S]*?)<\/pre>/gi, (_m, code) =>
    `\n\`\`\`\n${decodeEntities(code.replace(/<br\s*\/?>/gi, '\n').replace(/<[^>]*>/g, '')).trimEnd()}\n\`\`\`\n`);
  text = text.replace(/<code\b[^>]*>([\s\S]*?)<\/code>/gi, (_m, code) =>
    `\`${decodeEntities(code.replace(/<[^>]*>/g, ''))}\``);
  text = text.replace(/<img\b([^>]*)>/gi, (_m, attrs) => {
    const srcMatch = attrs.match(/src=["']([^"']+)["']/i);
    const altMatch = attrs.match(/alt=["']([^"']*)["']/i);
    const src = srcMatch ? decodeEntities(srcMatch[1]).trim() : '';
    const alt = altMatch ? decodeEntities(altMatch[1]).trim() : 'image';
    return src ? `\n![${alt}](${src})\n` : `\n[${alt}]\n`;
  });
  text = text.replace(/<a\b[^>]*href=["']([^"']*)["'][^>]*>([\s\S]*?)<\/a>/gi, (_m, href, label) => {
    const cleanLabel = decodeEntities(label.replace(/<[^>]*>/g, '')).trim();
    const url = decodeEntities(href).trim();
    if (!url || url === '#' || /^javascript:/i.test(url)) return cleanLabel;
    return `[${cleanLabel || url}](${url})`;
  });
  text = text.replace(/<(?:strong|b)\b[^>]*>([\s\S]*?)<\/(?:strong|b)>/gi, (_m, inner) => `**${inner.trim()}**`);
  text = text.replace(/<(?:em|i)\b[^>]*>([\s\S]*?)<\/(?:em|i)>/gi, (_m, inner) => `*${inner.trim()}*`);
  text = text.replace(/<h[1-6]\b[^>]*>([\s\S]*?)<\/h[1-6]>/gi, (_m, inner) => `\n#### ${inner.trim()}\n`);
  text = text.replace(/<li\b[^>]*>([\s\S]*?)<\/li>/gi, (_m, inner) => `\n- ${inner.replace(/\n+/g, ' ').trim()}`);
  text = text.replace(/<blockquote\b[^>]*>([\s\S]*?)<\/blockquote>/gi, (_m, inner) =>
    `\n${inner.split(/\r?\n/).map((line) => `> ${line}`).join('\n')}\n`);
  text = text.replace(/<br\s*\/?>/gi, '\n');
  text = text.replace(/<\/(?:p|div|ul|ol|tr|table)>/gi, '\n\n');
  text = text.replace(/<(?:p|div|ul|ol|tr|table)\b[^>]*>/gi, '\n');
  text = text.replace(/<[^>]*>/g, '');
  text = decodeEntities(text).replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim();
  return cleanLines(text);
}

function richFieldToMarkdown(value, isMarkdown = false) {
  if (!value) return '';
  return isMarkdown ? cleanLines(value).trim() : htmlToMarkdown(value);
}

const IMAGE_EXT_RE = /\.(png|jpe?g|gif|webp|bmp|svg)$/i;
const ATTACHMENT_URL_RE = /https?:\/\/[^/\s"'<>]+\/[^/\s"'<>]+\/([^/\s"'<>]+)\/_apis\/wit\/attachments\/([0-9a-f-]{36})(?:\?[^)\s"'<>]*)?/gi;

export function extractWorkItemAttachments(item) {
  const rels = item?.relations || [];
  const out = [];
  for (const rel of rels) {
    if (rel.rel !== 'AttachedFile' || !rel.url) continue;
    const match = String(rel.url).match(/\/([^/]+)\/_apis\/wit\/attachments\/([0-9a-f-]{36})/i);
    const name = rel.attributes?.name || (match ? match[2] : 'attachment');
    out.push({
      id: match?.[2] || '',
      projectId: match?.[1] || '',
      name,
      url: rel.url,
      size: rel.attributes?.resourceSize || null,
      isImage: IMAGE_EXT_RE.test(name),
    });
  }
  return out;
}

export function extractWorkItemImageRefs(item, comments = []) {
  const refs = new Map();
  const addRef = (projectId, id, name, url) => {
    if (!id || refs.has(id)) return;
    const safeName = name || `${id}.png`;
    const ext = (safeName.match(IMAGE_EXT_RE)?.[0] || '.png').toLowerCase();
    refs.set(id, { id, projectId, name: safeName, ext, url });
  };
  for (const att of extractWorkItemAttachments(item)) {
    if (att.isImage && att.id) addRef(att.projectId, att.id, att.name, att.url);
  }
  const fields = item?.fields || {};
  const texts = [
    fields['System.Description'],
    fields['Microsoft.VSTS.TCM.ReproSteps'],
    fields['Microsoft.VSTS.Common.AcceptanceCriteria'],
    ...comments.map((c) => c.text),
  ];
  for (const raw of texts) {
    if (!raw) continue;
    const str = String(raw);
    ATTACHMENT_URL_RE.lastIndex = 0;
    let match;
    while ((match = ATTACHMENT_URL_RE.exec(str)) !== null) {
      const fullUrl = match[0];
      const fileNameMatch = fullUrl.match(/[?&]fileName=([^&#\s"'<>]+)/i);
      const name = fileNameMatch ? decodeURIComponent(fileNameMatch[1]) : `${match[2]}.png`;
      if (IMAGE_EXT_RE.test(name)) addRef(match[1], match[2], name, fullUrl);
    }
  }
  return [...refs.values()];
}

function formatSize(bytes) {
  if (!bytes || bytes < 0) return '';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function closeUnclosedFences(text) {
  const fences = String(text || '').match(/^\s*```/gm);
  if (fences && fences.length % 2 === 1) return `${text}\n\`\`\``;
  return text;
}

const MD_IMAGE_RE = /!\[([^\]]*)\]\((https?:\/\/[^)\s]+)\)/g;

function splitMarkdownSegments(markdown) {
  const text = closeUnclosedFences(markdown);
  const segments = [];
  let lastIndex = 0;
  MD_IMAGE_RE.lastIndex = 0;
  let match;
  while ((match = MD_IMAGE_RE.exec(text)) !== null) {
    const before = text.slice(lastIndex, match.index).trim();
    if (before) segments.push({ kind: 'md', text: before });
    const alt = match[1] || '';
    const url = match[2];
    const attMatch = url.match(/\/([^/]+)\/_apis\/wit\/attachments\/([0-9a-f-]{36})/i);
    if (attMatch) {
      const fileNameMatch = url.match(/[?&]fileName=([^&#\s"'<>]+)/i);
      const name = fileNameMatch ? decodeURIComponent(fileNameMatch[1]) : (alt || `${attMatch[2]}.png`);
      const ext = (name.match(IMAGE_EXT_RE)?.[0] || '.png').toLowerCase();
      segments.push({ kind: 'image', id: attMatch[2], projectId: attMatch[1], name, ext, url });
    } else {
      segments.push({ kind: 'md', text: match[0] });
    }
    lastIndex = match.index + match[0].length;
  }
  const rest = text.slice(lastIndex).trim();
  if (rest) segments.push({ kind: 'md', text: rest });
  return segments;
}

function formatCustomValue(raw) {
  if (raw == null || raw === '') return '';
  if (typeof raw === 'object') return raw.displayName || raw.name || '';
  const text = String(raw).trim();
  const isoDate = text.match(/^(\d{4}-\d{2}-\d{2})T\d{2}:\d{2}:\d{2}/);
  return isoDate ? isoDate[1] : text;
}

function extractCustomFields(fields = {}, customDefs = []) {
  const nameByRef = new Map(customDefs.map((def) => [def.ref, def.name]));
  const result = [];
  for (const [ref, raw] of Object.entries(fields)) {
    if (!ref.startsWith('Custom.')) continue;
    const value = formatCustomValue(raw);
    if (!value) continue;
    result.push({ ref, name: nameByRef.get(ref) || ref.slice('Custom.'.length), value });
  }
  return result.sort((a, b) => a.name.localeCompare(b.name));
}

export function buildWorkItemBlocks(item, comments = [], customDefs = []) {
  const fields = item.fields || {};
  const assignedTo = fields['System.AssignedTo']?.displayName || 'Unassigned';
  const createdBy = fields['System.CreatedBy']?.displayName || '';
  const priority = fields['Microsoft.VSTS.Common.Priority'];
  const iteration = String(fields['System.IterationPath'] || '').split('\\').pop();
  const tags = String(fields['System.Tags'] || '').split(';').map((t) => t.trim()).filter(Boolean);
  const parentId = fields['System.Parent'];
  const custom = extractCustomFields(fields, customDefs);
  const header = {
    id: item.id,
    title: String(fields['System.Title'] || ''),
    type: String(fields['System.WorkItemType'] || ''),
    state: String(fields['System.State'] || ''),
    priority,
    assignedTo,
    createdBy,
    iteration,
    tags,
    parentId: parentId || null,
    custom,
    updated: fields['System.ChangedDate'] ? age(fields['System.ChangedDate']) : '',
  };

  const inlineImageIds = new Set();
  const trackImages = (segments) => {
    for (const seg of segments) {
      if (seg.kind === 'image' && seg.id) inlineImageIds.add(seg.id);
    }
    return segments;
  };

  const blocks = [];
  const formats = item.multilineFieldsFormat || {};
  const sections = [
    ['Description', 'System.Description'],
    ['Repro Steps', 'Microsoft.VSTS.TCM.ReproSteps'],
    ['Acceptance Criteria', 'Microsoft.VSTS.Common.AcceptanceCriteria'],
  ];
  let hasContent = false;
  for (const [heading, fieldName] of sections) {
    const body = richFieldToMarkdown(fields[fieldName], formats[fieldName] === 'markdown');
    if (body) {
      hasContent = true;
      blocks.push({ kind: 'heading', text: heading });
      blocks.push(...trackImages(splitMarkdownSegments(body)));
    }
  }
  if (!hasContent) {
    blocks.push({ kind: 'md', text: '_（此項目無內文說明）_' });
  }

  const commentCards = comments.map((comment) => {
    const isMd = String(comment.format || '').toLowerCase() === 'markdown';
    const body = richFieldToMarkdown(comment.text, isMd);
    const segments = body ? trackImages(splitMarkdownSegments(body)) : [{ kind: 'md', text: '_（空白留言）_' }];
    return {
      author: sanitize(comment.createdBy?.displayName || ''),
      when: sanitize(age(comment.createdDate)),
      segments,
    };
  });

  const extraImages = extractWorkItemAttachments(item)
    .filter((att) => att.isImage && att.id && !inlineImageIds.has(att.id))
    .map((att) => ({
      kind: 'image',
      id: att.id,
      projectId: att.projectId,
      name: att.name,
      ext: (att.name.match(IMAGE_EXT_RE)?.[0] || '.png').toLowerCase(),
      url: att.url,
    }));

  return { header, blocks, commentCards, extraImages };
}

export function workItemMarkdown(item, comments = [], customDefs = []) {
  const fields = item.fields || {};
  const assignedTo = fields['System.AssignedTo']?.displayName || 'Unassigned';
  const createdBy = fields['System.CreatedBy']?.displayName || '';
  const priority = fields['Microsoft.VSTS.Common.Priority'];
  const iteration = String(fields['System.IterationPath'] || '').split('\\').pop();
  const tags = String(fields['System.Tags'] || '').split(';').map((t) => t.trim()).filter(Boolean);
  const parentId = fields['System.Parent'];
  const custom = extractCustomFields(fields, customDefs);
  const meta = [
    `${markdownValue(fields['System.WorkItemType'])} · ${markdownValue(fields['System.State'])}` +
      (priority != null ? ` · P${markdownValue(priority)}` : ''),
    `- Assign To: ${markdownValue(assignedTo)}` + (createdBy ? ` · Create By: ${markdownValue(createdBy)}` : ''),
    iteration ? `- Iteration: ${markdownValue(iteration)}` : '',
    tags.length ? `- Tags: ${tags.map((t) => `\`${t}\``).join(' ')}` : '',
    parentId ? `- Parent: #${markdownValue(parentId)}` : '',
    ...custom.map((entry) => `- ${markdownValue(entry.name)}: ${markdownValue(entry.value)}`),
    fields['System.ChangedDate'] ? `- Updated: ${markdownValue(age(fields['System.ChangedDate']))}` : '',
  ].filter(Boolean);

  const lines = [
    `# #${markdownValue(item.id)} ${markdownValue(fields['System.Title'])}`,
    ...meta,
  ];

  const formats = item.multilineFieldsFormat || {};
  const sections = [
    ['Description', 'System.Description'],
    ['Repro Steps', 'Microsoft.VSTS.TCM.ReproSteps'],
    ['Acceptance Criteria', 'Microsoft.VSTS.Common.AcceptanceCriteria'],
  ];
  let hasContent = false;
  for (const [heading, fieldName] of sections) {
    const body = richFieldToMarkdown(fields[fieldName], formats[fieldName] === 'markdown');
    if (body) {
      hasContent = true;
      lines.push('', `## ${heading}`, '', body);
    }
  }
  if (!hasContent) {
    lines.push('', '_（此項目無內文說明）_');
  }

  const attachments = extractWorkItemAttachments(item);
  if (attachments.length) {
    lines.push('', `## Attachments (${attachments.length})`, '');
    for (const att of attachments) {
      const size = formatSize(att.size);
      lines.push(`- [${markdownValue(att.name)}](${att.url})${size ? ` (${size})` : ''}`);
    }
  }

  lines.push('', `## Comments (${comments.length})`);
  if (!comments.length) {
    lines.push('', '_（尚無留言）_');
  }
  for (const comment of comments) {
    const isMd = String(comment.format || '').toLowerCase() === 'markdown';
    const body = closeUnclosedFences(richFieldToMarkdown(comment.text, isMd));
    lines.push(
      '',
      '---',
      '',
      `### ${markdownValue(comment.createdBy?.displayName)} · ${markdownValue(age(comment.createdDate))}`,
      '',
      body || '_（空白留言）_',
    );
  }
  return lines.join('\n');
}
