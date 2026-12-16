export const directoryAssetParam = '__minahasa_listing';
export const videoWatchQuery = '?watch=1';

export function escapeHtml(value: string): string {
  return value
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;');
}

function documentStart(
  title: string,
  description: string,
  canonical: string,
  stylesheet: string,
  extra = '',
) {
  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>${escapeHtml(title)}</title>
  <meta name="description" content="${escapeHtml(description)}">
  <link rel="canonical" href="${escapeHtml(canonical)}">
  <link rel="stylesheet" href="${escapeHtml(stylesheet)}">
  ${extra}
</head>`;
}

export function listingStart(pathname: string, canonical: string, mediaPlayback: boolean): string {
  const title = `Index of ${pathname}`;
  const description = `Browse and download files in ${pathname}.`;
  const script = mediaPlayback
    ? `<script src="?${directoryAssetParam}=player" defer></script>`
    : '';
  return `${documentStart(title, description, canonical, `?${directoryAssetParam}=style`, script)}
<body>
  <main class="listing">
    <h1>${escapeHtml(title)}</h1>
    <ul class="entries">\n`;
}

export function listingEnd(mediaPlayback: boolean): string {
  return `    </ul>
  </main>
  ${mediaPlayback ? previewDialog : ''}
</body>
</html>`;
}

const previewDialog = `<dialog class="preview" aria-labelledby="preview-title">
    <header class="preview-header">
      <h2 id="preview-title"></h2>
      <div class="preview-actions">
        <a class="preview-button preview-download" download>Download</a>
        <form method="dialog"><button class="preview-button close" aria-label="Close preview" autofocus>Close</button></form>
      </div>
    </header>
    <div class="preview-body">
      <div class="preview-player"></div>
      <p class="preview-error" role="status" hidden>This browser couldn’t play the file.</p>
    </div>
  </dialog>`;

export function videoPage({
  title,
  description,
  source,
  contentUrl,
  thumbnailUrl,
  uploadDate,
}: {
  title: string;
  description: string;
  source: string;
  contentUrl: string;
  thumbnailUrl: string | undefined;
  uploadDate: string | undefined;
}): string {
  const canonical = `${contentUrl}${videoWatchQuery}`;
  const metadata = `<meta property="og:type" content="video.other">
  <meta property="og:title" content="${escapeHtml(title)}">
  <meta property="og:description" content="${escapeHtml(description)}">
  <meta property="og:url" content="${escapeHtml(canonical)}">
  ${thumbnailUrl ? `<meta property="og:image" content="${escapeHtml(thumbnailUrl)}">` : ''}`;
  const structuredData =
    thumbnailUrl && uploadDate && URL.canParse(contentUrl)
      ? JSON.stringify({
          '@context': 'https://schema.org',
          '@type': 'VideoObject',
          name: title,
          description,
          contentUrl,
          thumbnailUrl,
          uploadDate,
        }).replaceAll('<', '\\u003c')
      : '';
  const extra = structuredData
    ? `${metadata}\n  <script type="application/ld+json">${structuredData}</script>`
    : metadata;
  const stylesheet = `${source}${videoWatchQuery}&${directoryAssetParam}=style`;
  const poster = thumbnailUrl ? ` poster="${escapeHtml(thumbnailUrl)}"` : '';
  return `${documentStart(title, description, canonical, stylesheet, extra)}
<body class="watch-page">
  <main class="watch-content">
    <header class="preview-header">
      <h1>${escapeHtml(title)}</h1>
      <a class="preview-button preview-download" href="${escapeHtml(source)}" download>Download</a>
    </header>
    <video controls playsinline preload="metadata" src="${escapeHtml(source)}"${poster}></video>
    <p class="watch-description">${escapeHtml(description)}</p>
  </main>
</body>
</html>`;
}

export const directoryListingStyle = `
:root {
  color-scheme: light;
  font: 1rem/1.5 "Segoe UI Variable", "Segoe UI", system-ui, sans-serif;
  color: #172f3b;
  background: #eef3f6;
  --accent: #176878;
  --line: #dae4e9;
}
* { box-sizing: border-box; }
body { margin: 0; }
a { color: inherit; }
:focus-visible { outline: 2px solid #258695; outline-offset: 3px; }
.listing {
  width: min(61rem, calc(100% - 2rem));
  margin: clamp(1rem, 6vw, 4rem) auto;
  background: #fff;
  border: 1px solid var(--line);
  border-top: 3px solid var(--accent);
  border-radius: .6rem;
}
.listing h1 {
  margin: 0;
  padding: clamp(1rem, 3vw, 1.9rem);
  font-size: clamp(1.35rem, 3.5vw, 2rem);
  line-height: 1.2;
  font-weight: 650;
  letter-spacing: -.035em;
  overflow-wrap: anywhere;
}
.entries { list-style: none; padding: 0; margin: 0; }
.entry {
  display: grid;
  grid-template-columns: .75rem minmax(0, 1fr) auto;
  align-items: center;
  gap: .8rem;
  padding: .65rem clamp(.8rem, 3vw, 1.9rem);
  border-top: 1px solid var(--line);
  text-decoration: none;
}
.entry:hover, .entry:focus-visible { background: #f1f7f8; }
.entry:focus-visible { outline-offset: -3px; }
.entry::before {
  content: '';
  width: .65rem;
  height: .82rem;
  border: 1.5px solid #71929e;
  border-radius: 2px;
}
.entry.folder::before { height: .58rem; border-radius: 2px; background: #d6e8ea; }
.entry[data-media]::before { height: .65rem; border: 0; background: var(--accent); clip-path: polygon(14% 0, 100% 50%, 14% 100%); }
.entry-name { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.entry-action { font-size: .82rem; font-weight: 600; color: var(--accent); }

.preview-open { overflow: hidden; }
.preview {
  position: fixed;
  inset: 0;
  width: 100%;
  height: 100%;
  max-width: none;
  max-height: none;
  padding: 0;
  margin: 0;
  border: 0;
  color-scheme: dark;
  color: #e6f0f3;
  background: #10232c;
}
.preview[open] { display: grid; grid-template-rows: auto minmax(0, 1fr); }
.preview::backdrop { background: #10232c; }
.preview-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 1rem;
  padding: max(1rem, env(safe-area-inset-top)) clamp(1rem, 4vw, 2.5rem) 1rem;
  border-bottom: 1px solid #38525c;
}
.preview-header h2 {
  min-width: 0;
  margin: 0;
  font-size: clamp(1rem, 2.5vw, 1.4rem);
  font-weight: 600;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.preview-actions { display: flex; gap: .5rem; flex: none; }
.preview-button {
  padding: .5rem 1rem;
  border: 1px solid #617d87;
  border-radius: .4rem;
  color: #e6f0f3;
  background: #19343f;
  font: inherit;
  text-decoration: none;
  cursor: pointer;
}
.preview-button:hover { background: #284957; }
.preview-download { flex: none; color: #10232c; background: #a8e0da; border-color: #a8e0da; }
.preview-download:hover { background: #c6eee9; }
.preview :focus-visible { outline-color: #8edbd6; }
.preview-body {
  min-height: 0;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: .75rem;
  padding: clamp(.75rem, 4vw, 2.5rem);
}
.preview-player {
  min-height: 0;
  width: 100%;
  height: 100%;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
}
.preview-player video {
  width: 100%;
  height: 100%;
  max-width: 80rem;
  object-fit: contain;
  background: #061319;
  border: 1px solid #38525c;
  border-radius: .65rem;
}
.preview[data-kind="audio"] .preview-player {
  gap: clamp(.9rem, 4vh, 2rem);
  max-width: 33rem;
  max-height: 29rem;
  padding: clamp(1rem, 5vw, 2.5rem);
  border: 1px solid #46606a;
  border-radius: 1.2rem;
  background: #19343f;
}
.preview[data-kind="audio"] .preview-player::before {
  content: '';
  width: min(52%, 12rem, 29vh);
  aspect-ratio: 1;
  flex: none;
  border-radius: 50%;
  border: 1px solid #567c86;
  background: radial-gradient(circle, #153039 0 4%, #8bd4ce 5% 18%, #0e222b 19% 34%, #2b4b55 35% 36%, #102731 37% 54%, #284650 55% 56%, #0e232c 57% 71%);
}
.preview-player audio { width: 100%; }
.preview-error { margin: 0; color: #f6d3ba; }
.watch-page { min-height: 100vh; color-scheme: dark; color: #e6f0f3; background: #10232c; }
.watch-content { width: min(80rem, 100%); margin: auto; }
.watch-content h1 { margin: 0; font-size: clamp(1.25rem, 3vw, 2rem); overflow-wrap: anywhere; }
.watch-content video { display: block; width: 100%; max-height: 75vh; background: #061319; }
.watch-description { margin: 0; padding: 1rem clamp(1rem, 4vw, 2.5rem) 2rem; overflow-wrap: anywhere; }
@media (max-width: 28rem) {
  .listing { width: calc(100% - 1rem); }
  .entry { gap: .55rem; }
  .preview-header { gap: .6rem; }
  .preview-button { padding-inline: .65rem; }
}
`;

export const directoryPlayerScript = `
const dialog = document.querySelector('.preview');
const title = dialog.querySelector('#preview-title');
const stage = dialog.querySelector('.preview-player');
const error = dialog.querySelector('.preview-error');
const download = dialog.querySelector('.preview-download');
let player;

document.querySelector('.entries').addEventListener('click', (event) => {
  if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
  const link = event.target.closest('a[data-media]');
  if (!link || typeof dialog.showModal !== 'function') return;
  const kind = link.dataset.media;
  if (kind !== 'audio' && kind !== 'video') return;
  event.preventDefault();

  title.textContent = link.querySelector('.entry-name').textContent;
  title.title = title.textContent;
  dialog.dataset.kind = kind;
  error.hidden = true;
  const mediaUrl = link.dataset.mediaSrc || link.href;
  download.href = mediaUrl;

  const media = document.createElement(kind);
  media.controls = true;
  media.preload = 'metadata';
  if (kind === 'video') media.playsInline = true;
  media.addEventListener('error', () => {
    if (player !== media) return;
    error.hidden = false;
  });
  player = media;
  stage.replaceChildren(media);
  dialog.showModal();
  document.documentElement.classList.add('preview-open');
  media.src = mediaUrl;
  media.play().catch(() => {});
});

dialog.addEventListener('close', () => {
  document.documentElement.classList.remove('preview-open');
  download.removeAttribute('href');
  const media = player;
  player = undefined;
  if (!media) return;
  media.pause();
  media.removeAttribute('src');
  media.load();
  media.remove();
});
`;
