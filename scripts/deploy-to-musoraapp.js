#!/usr/bin/env node
// Copies the built dist bundle into MusoraApp's asset folders (root + Android) in one step.

const fs = require('fs');
const path = require('path');

const musoraAppPath =
  process.env.MUSORAAPP_PATH || path.join(__dirname, '..', '..', 'railenvironment', 'applications', 'MusoraApp');

const sourceJs = path.join(__dirname, '..', 'dist', 'js', 'bitmovinplayer-ui.min.js');
const sourceCss = path.join(__dirname, '..', 'dist', 'css', 'bitmovinplayer-ui.min.css');
const targetDir = path.join(musoraAppPath, 'assets', 'bitmovin');

if (!fs.existsSync(musoraAppPath)) {
  console.error(`MusoraApp not found at ${musoraAppPath}`);
  console.error('Set MUSORAAPP_PATH to override, e.g. MUSORAAPP_PATH=/path/to/MusoraApp npm run deploy:musoraapp');
  process.exit(1);
}

if (!fs.existsSync(sourceJs) || !fs.existsSync(sourceCss)) {
  console.error('dist/js or dist/css not found — run the build before deploying.');
  process.exit(1);
}

fs.copyFileSync(sourceJs, path.join(targetDir, 'bitmovinplayer-ui.min.js'));
fs.copyFileSync(sourceCss, path.join(targetDir, 'bitmovinplayer-ui.min.css'));
console.log(`Copied bitmovinplayer-ui.min.js/.css into ${targetDir}`);

const { execSync } = require('child_process');
execSync('npm run android:setup', { cwd: musoraAppPath, stdio: 'inherit' });
