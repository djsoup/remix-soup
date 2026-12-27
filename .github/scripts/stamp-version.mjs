import fs from 'node:fs';

const ver = (process.env.VER ?? '').trim();
if (!ver) {
  console.error('VER environment variable is required.');
  process.exit(1);
}

for (const filePath of ['package.json', 'src-tauri/tauri.conf.json']) {
  const parsed = JSON.parse(fs.readFileSync(filePath, 'utf8'));
  parsed.version = ver;
  fs.writeFileSync(filePath, `${JSON.stringify(parsed, null, 2)}\n`, 'utf8');
}

const cargoPath = 'src-tauri/Cargo.toml';
const cargoRaw = fs.readFileSync(cargoPath, 'utf8');
const cargoNext = cargoRaw.replace(/^version\s*=\s*"[^"]+"/m, () => `version = "${ver}"`);
if (cargoNext === cargoRaw && !new RegExp(`^version\\s*=\\s*"${ver.replace(/\./g, '\\.')}"`, 'm').test(cargoRaw)) {
  console.error(`Could not update version in ${cargoPath}.`);
  process.exit(1);
}
fs.writeFileSync(cargoPath, cargoNext, 'utf8');

console.log(`Stamped version ${ver} into package.json, src-tauri/tauri.conf.json, and src-tauri/Cargo.toml`);
