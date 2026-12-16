import { FileNotFoundError, openLocalFile } from './file-response.js';

const maxMetadataBytes = 16 * 1024;

function text(value: unknown): string | undefined {
  return typeof value === 'string' ? value.trim() || undefined : undefined;
}

function publishedDate(value: string | undefined): string | undefined {
  if (!value) return undefined;
  const day = /^(\d{4}-\d{2}-\d{2})(?:T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2}))?$/.exec(
    value,
  )?.[1];
  if (!day || !Number.isFinite(Date.parse(value))) return undefined;
  return new Date(`${day}T00:00:00Z`).toISOString().slice(0, 10) === day ? value : undefined;
}

export async function readVideoMetadata(root: string, metadataPath: string, videoUrl: string) {
  let file: Awaited<ReturnType<typeof openLocalFile>> | undefined;
  try {
    file = await openLocalFile(metadataPath, root);
    if (!file.size || file.size > maxMetadataBytes) return undefined;

    const bytes = Buffer.alloc(file.size + 1);
    const { bytesRead } = await file.handle.read(bytes, 0, bytes.length, 0);
    if (bytesRead !== file.size) return undefined;
    const value: unknown = JSON.parse(bytes.toString('utf8', 0, bytesRead));
    if (!value || typeof value !== 'object') return undefined;

    const data = value as Record<string, unknown>;
    const thumbnail = text(data['thumbnailUrl']);
    const url = thumbnail && URL.parse(thumbnail, URL.canParse(videoUrl) ? videoUrl : undefined);
    const thumbnailUrl =
      url && /^(http|https):$/.test(url.protocol) && !url.username && !url.password
        ? url.href
        : undefined;
    return {
      title: text(data['title']),
      description: text(data['description']),
      thumbnailUrl,
      uploadDate: publishedDate(text(data['uploadDate'])),
    };
  } catch (error) {
    const code = (error as NodeJS.ErrnoException)?.code;
    if (
      error instanceof FileNotFoundError ||
      error instanceof SyntaxError ||
      code === 'EACCES' ||
      code === 'EPERM'
    ) {
      return undefined;
    }
    throw error;
  } finally {
    await file?.handle.close();
  }
}
