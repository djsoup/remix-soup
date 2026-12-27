import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

const {
  GH_TOKEN = '',
  GITHUB_REPOSITORY: repo = '',
  GITHUB_SHA: sha = '',
  TAG: tag = '',
  VERSION: version = '',
  RELEASE_NUM: releaseNum = '',
  WIN_FILE: winFile = '',
  MAC_DMG: macDmg = '',
  MAC_UPDATER: macUpdater = '',
  LINUX_APPIMAGE: linuxAppImage = '',
  LINUX_DEB: linuxDeb = '',
  SHA_FILE: shaFile = '',
  BUILD_MACOS: buildMacos = 'false',
  BUILD_LINUX: buildLinux = 'false',
  IS_PRERELEASE: isPrerelease = 'false',
} = process.env;

if (!GH_TOKEN || !repo || !sha || !tag || !version || !winFile || !shaFile) {
  console.error('Missing required environment variables for publish-release.mjs.');
  process.exit(1);
}

const assetsDir = 'release-assets';

const requireAsset = (fileName) => {
  const full = path.join(assetsDir, fileName);
  if (!fileName || !fs.existsSync(full)) {
    throw new Error(`Expected release asset missing: ${full}`);
  }
  return full;
};

const existsAsset = (fileName) => Boolean(fileName) && fs.existsSync(path.join(assetsDir, fileName));

requireAsset(winFile);
if (buildMacos === 'true') requireAsset(macDmg);
if (buildLinux === 'true') {
  requireAsset(linuxAppImage);
  requireAsset(linuxDeb);
}

const shaTargets = [winFile];
if (existsAsset(macDmg)) shaTargets.push(macDmg);
if (existsAsset(linuxAppImage)) shaTargets.push(linuxAppImage);
if (existsAsset(linuxDeb)) shaTargets.push(linuxDeb);

const shaLines = shaTargets.map((fileName) => {
  const data = fs.readFileSync(path.join(assetsDir, fileName));
  const digest = crypto.createHash('sha256').update(data).digest('hex');
  return `${digest}  ${fileName}`;
});
fs.writeFileSync(path.join(assetsDir, shaFile), `${shaLines.join('\n')}\n`, 'utf8');

const readSig = (fileName) => {
  if (!fileName) return null;
  const sigPath = path.join(assetsDir, `${fileName}.sig`);
  return fs.existsSync(sigPath) ? fs.readFileSync(sigPath, 'utf8').trim() : null;
};

const base = `https://github.com/${repo}/releases/download/${tag}/`;
const platforms = {};

const winSig = readSig(winFile);
if (winSig) {
  platforms['windows-x86_64'] = { signature: winSig, url: base + winFile };
  platforms['windows-x86_64-nsis'] = { signature: winSig, url: base + winFile };
}
const macSig = readSig(macUpdater);
if (macSig) {
  platforms['darwin-aarch64'] = { signature: macSig, url: base + macUpdater };
  platforms['darwin-x86_64'] = { signature: macSig, url: base + macUpdater };
  platforms['darwin-universal'] = { signature: macSig, url: base + macUpdater };
}
const linSig = readSig(linuxAppImage);
if (linSig) {
  platforms['linux-x86_64'] = { signature: linSig, url: base + linuxAppImage };
  platforms['linux-x86_64-appimage'] = { signature: linSig, url: base + linuxAppImage };
}

if (Object.keys(platforms).length > 0) {
  fs.writeFileSync(
    path.join(assetsDir, 'latest.json'),
    `${JSON.stringify(
      {
        version,
        notes: `Remix Soup ${tag}`,
        pub_date: new Date().toISOString(),
        platforms,
      },
      null,
      2
    )}\n`,
    'utf8'
  );
}

const noteLines = [
  `### Downloads — \`${tag}\` (Build #${releaseNum})`,
  '',
  '| Platform | Asset |',
  '| :--- | :--- |',
  `| Windows (x64) | \`${winFile}\` |`,
];
if (existsAsset(macDmg)) noteLines.push(`| macOS (Universal) | \`${macDmg}\` |`);
if (existsAsset(linuxAppImage)) noteLines.push(`| Linux (AppImage) | \`${linuxAppImage}\` |`);
if (existsAsset(linuxDeb)) noteLines.push(`| Linux (Debian/Ubuntu) | \`${linuxDeb}\` |`);
noteLines.push(`| Checksums | \`${shaFile}\` |`);
const releaseBody = `${noteLines.join('\n')}\n`;

const createRes = await fetch(`https://api.github.com/repos/${repo}/releases`, {
  method: 'POST',
  headers: {
    Authorization: `Bearer ${GH_TOKEN}`,
    Accept: 'application/vnd.github+json',
    'Content-Type': 'application/json',
    'X-GitHub-Api-Version': '2022-11-28',
    'User-Agent': 'remix-soup-ci',
  },
  body: JSON.stringify({
    tag_name: tag,
    target_commitish: sha,
    name: `Remix Soup ${tag}`,
    body: releaseBody,
    prerelease: isPrerelease === 'true',
    generate_release_notes: true,
  }),
});

if (!createRes.ok) {
  const errText = await createRes.text();
  throw new Error(`Failed to create GitHub release (HTTP ${createRes.status}): ${errText}`);
}

const created = await createRes.json();
const uploadBase = String(created.upload_url ?? '').replace(/\{[^}]*\}$/, '');
if (!uploadBase) {
  throw new Error('GitHub release response did not include upload_url.');
}

const assetFiles = fs
  .readdirSync(assetsDir, { withFileTypes: true })
  .filter((entry) => entry.isFile() && !entry.name.endsWith('.sig'))
  .map((entry) => entry.name)
  .sort();

const contentTypeFor = (fileName) => {
  if (fileName.endsWith('.json')) return 'application/json';
  if (fileName.endsWith('.txt')) return 'text/plain; charset=utf-8';
  return 'application/octet-stream';
};

for (const fileName of assetFiles) {
  const filePath = path.join(assetsDir, fileName);
  const bytes = fs.readFileSync(filePath);
  const uploadRes = await fetch(`${uploadBase}?name=${encodeURIComponent(fileName)}`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${GH_TOKEN}`,
      Accept: 'application/vnd.github+json',
      'Content-Type': contentTypeFor(fileName),
      'X-GitHub-Api-Version': '2022-11-28',
      'User-Agent': 'remix-soup-ci',
    },
    body: bytes,
  });
  if (!uploadRes.ok) {
    const errText = await uploadRes.text();
    throw new Error(`Failed to upload asset ${fileName} (HTTP ${uploadRes.status}): ${errText}`);
  }
  console.log(`Uploaded ${fileName} (${bytes.length} bytes)`);
}

console.log(`Published release ${created.html_url}`);
