export const directoryAssetParam = '__minahasa_listing';

export function listingStart(title: string, mediaPlayback: boolean): string {
  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>${title}</title>
  <link rel="stylesheet" href="?${directoryAssetParam}=style">
  ${mediaPlayback ? `<script src="?${directoryAssetParam}=player" defer></script>` : ''}
</head>
<body>
  <main class="listing">
    <h1>${title}</h1>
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
      <form method="dialog"><button class="close" aria-label="Close preview" autofocus>Close</button></form>
    </header>
    <div class="preview-body">
      <div class="preview-player"></div>
      <p class="preview-error" role="status" hidden>This browser couldn’t play the file. <a download>Download file</a></p>
    </div>
  </dialog>`;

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
.preview-header form { flex: none; }
.close {
  padding: .5rem 1rem;
  border: 1px solid #617d87;
  border-radius: .4rem;
  color: #e6f0f3;
  background: #19343f;
  font: inherit;
  cursor: pointer;
}
.close:hover { background: #284957; }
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
.preview-error a { font-weight: 650; }
@media (max-width: 28rem) {
  .listing { width: calc(100% - 1rem); }
  .entry { gap: .55rem; }
  .preview-header { gap: .6rem; }
  .close { padding-inline: .7rem; }
}
`;

export const directoryPlayerScript = `
const dialog = document.querySelector('.preview');
const title = dialog.querySelector('#preview-title');
const stage = dialog.querySelector('.preview-player');
const error = dialog.querySelector('.preview-error');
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

  const media = document.createElement(kind);
  media.controls = true;
  media.preload = 'metadata';
  if (kind === 'video') media.playsInline = true;
  media.addEventListener('error', () => {
    if (player !== media) return;
    error.querySelector('a').href = link.href;
    error.hidden = false;
  });
  player = media;
  stage.replaceChildren(media);
  dialog.showModal();
  document.documentElement.classList.add('preview-open');
  media.src = link.href;
  media.play().catch(() => {});
});

dialog.addEventListener('close', () => {
  document.documentElement.classList.remove('preview-open');
  const media = player;
  player = undefined;
  if (!media) return;
  media.pause();
  media.removeAttribute('src');
  media.load();
  media.remove();
});
`;
