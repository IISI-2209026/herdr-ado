import { EditorState } from 'gpui-base';
import { appHome, exec, settings } from 'herdr';
import { mkdir, readdir } from 'fs/promises';
import * as views from '../core/views.js';
import { failed } from './logic.js';

const MAX_INLINE_IMAGES = 10;

async function imageDimensions(fullPath) {
  try {
    const result = await exec('sips', ['-g', 'pixelWidth', '-g', 'pixelHeight', fullPath]);
    if (result.code === 0) {
      const w = Number(result.stdout.match(/pixelWidth:\s*(\d+)/)?.[1]);
      const h = Number(result.stdout.match(/pixelHeight:\s*(\d+)/)?.[1]);
      if (w > 0 && h > 0) return { width: w, height: h };
    }
  } catch {
    // Non-macOS or unsupported format: fall back to a neutral landscape ratio.
  }
  return null;
}

export const detail = {
  loadDetail(cx) {
    if (!this.view) return;
    const detail = { ...this.view, token: ++this.viewToken };
    this.view = detail;
    const repo = this.viewRepo;
    this.detailLoading = true;
    this.detailError = false;
    this.detailText = null;
    this.detailImages = [];
    this.detailAttachments = [];
    this.detailWork = null;
    this.editor = null;
    this.detailUrl = null;
    cx.notify();
    cx.spawn(async (context) => {
      try {
        const { kind, id } = detail;
        let content;
        let url;
        let attachments = [];
        let images = [];
        let workDetail = null;
        if (kind === 'pr' || kind === 'policies') {
          const raw = await this.az.showPr(repo, { id });
          const pr = { id, title: raw.title, projectId: raw.repository?.project?.id, repoId: raw.repository?.id };
          url = `https://dev.azure.com/${encodeURIComponent(repo.org)}/${encodeURIComponent(repo.project)}` +
            `/_git/${encodeURIComponent(repo.repo)}/pullrequest/${id}`;
          content = kind === 'pr' ? views.prMarkdown(raw, await this.az.fetchThreads(repo, pr)) :
            views.policiesText(pr, await this.az.fetchPolicies(repo, pr));
        } else if (kind === 'workitem') {
          const [item, comments, customFields] = await Promise.all([
            this.az.showWorkItem(repo, { id }),
            this.az.workComments(repo, { id }),
            this.az.customFieldsForProject(repo),
          ]);
          content = views.workItemMarkdown(item, comments, customFields);
          attachments = views.extractWorkItemAttachments(item);
          url = `https://dev.azure.com/${encodeURIComponent(repo.org)}/` +
            `${encodeURIComponent(repo.project)}/_workitems/edit/${id}`;
          workDetail = views.buildWorkItemBlocks(item, comments, customFields);
          const imageRefs = views.extractWorkItemImageRefs(item, comments).slice(0, MAX_INLINE_IMAGES);
          const infoById = new Map();
          if (imageRefs.length) {
            const cacheDir = `${appHome()}/mods/herdr-ado/.cache`;
            await mkdir(cacheDir, { recursive: true });
            const cachedFiles = new Set(await readdir(cacheDir).catch(() => []));
            const downloaded = await Promise.allSettled(imageRefs.map(async (ref) => {
              const fileName = `${ref.id}${ref.ext}`;
              const fullPath = `${cacheDir}/${fileName}`;
              if (!cachedFiles.has(fileName)) {
                try {
                  await this.az.downloadAttachment(repo, ref.projectId, ref.id, fullPath);
                } catch (err) {
                  if (!/already exists/i.test(String(err?.stderr || err?.message || err))) throw err;
                }
              }
              const dims = await imageDimensions(fullPath);
              return { id: ref.id, path: `mods/herdr-ado/.cache/${fileName}`, dims };
            }));
            for (const entry of downloaded) {
              if (entry.status === 'fulfilled') infoById.set(entry.value.id, entry.value);
            }
          }
          const attachInfo = (seg) => {
            if (seg.kind !== 'image') return seg;
            const info = infoById.get(seg.id);
            return {
              ...seg,
              path: info?.path || null,
              width: info?.dims?.width || null,
              height: info?.dims?.height || null,
            };
          };
          workDetail = {
            header: workDetail.header,
            blocks: workDetail.blocks.map(attachInfo),
            commentCards: workDetail.commentCards.map((card) => ({
              ...card,
              segments: card.segments.map(attachInfo),
            })),
            extraImages: workDetail.extraImages.map(attachInfo),
          };
          images = workDetail.extraImages;
        } else {
          const item = (await this.az.fetchRuns(repo, this.config.run_limit)).find((entry) => entry.id === id);
          if (!item) throw new Error('Run no longer in the recent runs list');
          url = item.url;
          const records = await this.az.fetchTimeline(repo, item);
          content = failed(item) ? views.logsText(await this.az.fetchRunLogs(repo, item, records,
            this.config.log_tail_lines)) : views.runText(item, records);
        }
        if (this.view?.token !== detail.token) return;
        this.detailUrl = url;
        this.detailText = content;
        this.detailAttachments = attachments;
        this.detailImages = images;
        this.detailWork = workDetail;
        this.editor = EditorState.new({ readonly: true, value: content, font_family: settings().font_family });
      } catch (error) {
        if (this.view?.token !== detail.token) return;
        this.detailError = true;
        this.detailText = this.az.errorMessage(error);
      } finally {
        if (this.view?.token === detail.token) {
          this.detailLoading = false;
          context.notify();
        }
      }
    });
  }
};
