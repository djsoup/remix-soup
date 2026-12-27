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
  WIN_INSTALLER_FILE: winInstallerFile = '',
  WIN_PORTABLE_FILE: winPortableFile = '',
  SHA_FILE: shaFile = '',
  IS_PRERELEASE: isPrerelease = 'false',
} = process.env;

if (!GH_TOKEN || !repo || !sha || !tag || !version || !winInstallerFile || !winPortableFile || !shaFile) {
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

requireAsset(winInstallerFile);
requireAsset(winPortableFile);

const shaTargets = [winInstallerFile, winPortableFile];
const shaLines = shaTargets.map((fileName) => {
  const data = fs.readFileSync(path.join(assetsDir, fileName));
  const digest = crypto.createHash('sha256').update(data).digest('hex');
  return `${digest}  ${fileName}`;
});
fs.writeFileSync(path.join(assetsDir, shaFile), `${shaLines.join('\n')}\n`, 'utf8');

const releaseBody = [
  `### Downloads — \`${tag}\` (Blood Edition, Build #${releaseNum})`,
  '',
  '| Platform | Asset |',
  '| :--- | :--- |',
  `| Windows Installer (x64) | \`${winInstallerFile}\` |`,
  `| Windows Portable (x64) | \`${winPortableFile}\` |`,
  `| Checksums | \`${shaFile}\` |`,
  '',
].join('\n');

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
    name: `Remix Soup ${tag} (Blood Edition)`,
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
  if (fileName.endsWith('.zip')) return 'application/zip';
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
