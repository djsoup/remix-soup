import { execFileSync } from 'node:child_process';
import fs from 'node:fs';

const repo = process.env.GITHUB_REPOSITORY ?? '';
const token = process.env.GH_TOKEN ?? process.env.GITHUB_TOKEN ?? '';
const outputPath = process.env.GITHUB_OUTPUT;

if (!outputPath) {
  console.error('GITHUB_OUTPUT is not set.');
  process.exit(1);
}

const tags = [];

try {
  const gitTags = execFileSync('git', ['tag', '--list', 'v1.0.*'], {
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'ignore'],
  });
  for (const line of gitTags.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (trimmed) tags.push(trimmed);
  }
} catch {
  // Ignore if no local tags are available
}

if (repo) {
  try {
    for (let page = 1; page <= 50; page++) {
      const headers = {
        Accept: 'application/vnd.github+json',
        'X-GitHub-Api-Version': '2022-11-28',
        'User-Agent': 'remix-soup-ci',
      };
      if (token) {
        headers.Authorization = `Bearer ${token}`;
      }
      const res = await fetch(
        `https://api.github.com/repos/${repo}/releases?per_page=100&page=${page}`,
        { headers }
      );
      if (res.status === 404 || !res.ok) {
        if (res.status !== 404) {
          console.warn(`Warning: GitHub releases API returned HTTP ${res.status}; using git tags only.`);
        }
        break;
      }
      const releases = await res.json();
      if (!Array.isArray(releases) || releases.length === 0) break;
      for (const rel of releases) {
        if (rel && typeof rel.tag_name === 'string') {
          tags.push(rel.tag_name.trim());
        }
      }
      if (releases.length < 100) break;
    }
  } catch (err) {
    console.warn(`Warning: could not fetch GitHub releases (${err?.message ?? err}); using git tags only.`);
  }
}

let maxN = 0;
for (const tag of tags) {
  const m = tag.match(/^v1\.0\.(\d+)$/);
  if (m) {
    const num = Number(m[1]);
    if (Number.isInteger(num) && num > maxN) {
      maxN = num;
    }
  }
}

const nextN = maxN + 1;
const version = `1.0.${nextN}`;
const tag = `v${version}`;

const lines = [
  `release_num=${nextN}`,
  `version=${version}`,
  `tag=${tag}`,
  `win_filename=Remix-Soup-Setup-${tag}.exe`,
  `macos_dmg_filename=Remix-Soup-macOS-Universal-${tag}.dmg`,
  `macos_updater_filename=Remix-Soup-macOS-Universal-${tag}.app.tar.gz`,
  `linux_appimage_filename=Remix-Soup-Linux-x64-${tag}.AppImage`,
  `linux_deb_filename=Remix-Soup-Linux-x64-${tag}.deb`,
  `sha_filename=SHA256SUMS-${tag}.txt`,
];

fs.appendFileSync(outputPath, `${lines.join('\n')}\n`, 'utf8');
console.log(`Computed next version: ${tag} (build #${nextN})`);
