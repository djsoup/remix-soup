import fs from 'node:fs';

const ver = (process.env.VER ?? '').trim();
if (!ver) {
  console.error('VER environment variable is required.');
  process.exit(1);
}

const escapedVer = ver.replace(/\./g, '\\.');

const replaceRequired = (filePath, pattern, replacement, alreadyMatches) => {
  const raw = fs.readFileSync(filePath, 'utf8');
  const next = raw.replace(pattern, () => replacement);
  if (next === raw && !alreadyMatches.test(raw)) {
    console.error(`Could not update version in ${filePath}.`);
    process.exit(1);
  }
  fs.writeFileSync(filePath, next, 'utf8');
};

// package.json
const pkgPath = 'package.json';
const pkg = JSON.parse(fs.readFileSync(pkgPath, 'utf8'));
pkg.version = ver;
fs.writeFileSync(pkgPath, `${JSON.stringify(pkg, null, 2)}\n`, 'utf8');

// Blood Edition version constants & package manifests
replaceRequired(
  'blood/core/src/lib.blood',
  /^pub const APP_VERSION:\s*str\s*=\s*"[^"]+"/m,
  `pub const APP_VERSION: str = "${ver}-blood"`,
  new RegExp(`^pub const APP_VERSION:\\s*str\\s*=\\s*"${escapedVer}-blood"`, 'm')
);

for (const bloodPkg of ['blood/core/package.blood', 'blood/server/package.blood']) {
  replaceRequired(
    bloodPkg,
    /^(\s*)version:\s*"[^"]+"/m,
    `    version: "${ver}"`,
    new RegExp(`^\\s*version:\\s*"${escapedVer}"`, 'm')
  );
}

// Keep Tauri files aligned if present
const stamped = [pkgPath, 'blood/core/src/lib.blood', 'blood/core/package.blood', 'blood/server/package.blood'];

if (fs.existsSync('src-tauri/tauri.conf.json')) {
  const tauriConf = JSON.parse(fs.readFileSync('src-tauri/tauri.conf.json', 'utf8'));
  tauriConf.version = ver;
  fs.writeFileSync('src-tauri/tauri.conf.json', `${JSON.stringify(tauriConf, null, 2)}\n`, 'utf8');
  stamped.push('src-tauri/tauri.conf.json');
}

if (fs.existsSync('src-tauri/Cargo.toml')) {
  replaceRequired(
    'src-tauri/Cargo.toml',
    /^version\s*=\s*"[^"]+"/m,
    `version = "${ver}"`,
    new RegExp(`^version\\s*=\\s*"${escapedVer}"`, 'm')
  );
  stamped.push('src-tauri/Cargo.toml');
}

console.log(`Stamped version ${ver} (${ver}-blood) into ${stamped.join(', ')}`);
