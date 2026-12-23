// Sync the desktop icon and Chinese README media, including a still of the final Git review frame.
import { createHash } from 'node:crypto';
import { readFile, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const siteRoot = fileURLToPath(new URL('../', import.meta.url));
const appRoot = resolve(process.env.JANUSX_APP_ROOT || resolve(siteRoot, '../JanusX'));
const require = createRequire(join(appRoot, 'package.json'));
const { chromium } = require(process.env.JANUSX_PLAYWRIGHT || 'playwright');
const icon = await readFile(join(appRoot, 'resources/icon.png'));
const iconVersion = createHash('sha256').update(icon).digest('hex').slice(0, 12);
const indexPath = join(siteRoot, 'index.html');
const html = await readFile(indexPath, 'utf8');
const directory = 'docs/assets/readme/zh-CN';
const assets = [];
for (const file of ['workbench.png', 'git-review.gif', 'roundtable.png']) {
  const source = directory + '/' + file;
  const bytes = await readFile(join(appRoot, source));
  assets.push({ file, source, bytes });
}

const browser = await chromium.launch();
try {
  const page = await browser.newPage();
  const gif = assets.find(asset => asset.file === 'git-review.gif');
  await page.goto(pathToFileURL(join(appRoot, gif.source)).href);
  const png = await page.evaluate(async encoded => {
    const data = Uint8Array.from(atob(encoded), c => c.charCodeAt(0));
    const decoder = new ImageDecoder({ type: 'image/gif', data });
    await decoder.tracks.ready;
    const { image } = await decoder.decode({ frameIndex: decoder.tracks.selectedTrack.frameCount - 1 });
    const canvas = document.createElement('canvas');
    canvas.width = image.displayWidth;
    canvas.height = image.displayHeight;
    canvas.getContext('2d').drawImage(image, 0, 0);
    image.close();
    decoder.close();
    return canvas.toDataURL('image/png').split(',')[1];
  }, gif.bytes.toString('base64'));
  assets.push({ file: 'git-review.png', source: gif.source, frame: 'last', bytes: Buffer.from(png, 'base64') });
} finally {
  await browser.close();
}

const manifest = assets.map(({ file, source, frame, bytes }) => {
  const gif = file.endsWith('.gif');
  if (gif ? !['GIF87a', 'GIF89a'].includes(bytes.toString('ascii', 0, 6))
    : bytes.subarray(0, 8).toString('hex') !== '89504e470d0a1a0a') throw new Error('Invalid image: ' + file);
  return { file, source, frame, sha256: createHash('sha256').update(bytes).digest('hex'),
    width: gif ? bytes.readUInt16LE(6) : bytes.readUInt32BE(16),
    height: gif ? bytes.readUInt16LE(8) : bytes.readUInt32BE(20) };
});
const destination = join(siteRoot, 'assets/workspace');
await writeFile(join(siteRoot, 'icon.png'), icon);
await writeFile(indexPath, html.replaceAll(/"icon\.png(?:\?v=[a-f0-9]+)?"/g, `"icon.png?v=${iconVersion}"`));
for (const { file, bytes } of assets) await writeFile(join(destination, file), bytes);
await writeFile(join(destination, 'current-ui.json'), JSON.stringify({
  sourceNote: '.agents/notes/desktop/readme-showcase.md',
  project: 'Fieldnotes', language: 'zh-CN', assets: manifest
}, null, 2) + '\n');
