'use strict';

const fs = require('node:fs');
const path = require('node:path');

if (process.env.CAPACITOR_PLATFORM_NAME && process.env.CAPACITOR_PLATFORM_NAME !== 'android') {
  process.exit(0);
}

const mobile = path.resolve(__dirname, '..');
const android = path.join(mobile, 'android');
const release = require('../release-version.json');
if (!Number.isSafeInteger(release.versionCode) || release.versionCode < 1 ||
    !/^\d+\.\d+\.\d+\.\d+$/.test(release.version)) {
  throw new Error('Invalid mobile/release-version.json');
}

function update(file, transform) {
  const target = path.join(android, file);
  const current = fs.readFileSync(target, 'utf8');
  const next = transform(current);
  if (next !== current) fs.writeFileSync(target, next);
}

// Capacitor 6 scaffolds API 34, but Capgo's WorkManager now requires API 35.
update('variables.gradle', text => text
  .replace(/(\bcompileSdkVersion\s*=\s*)34\b/, (_, setting) => setting + '35')
  .replace(/(\bminSdkVersion\s*=\s*)22\b/, (_, setting) => setting + '23'));
update('build.gradle', text => text.replace('com.android.tools.build:gradle:8.2.1', 'com.android.tools.build:gradle:8.7.3'));
update('gradle/wrapper/gradle-wrapper.properties', text => text.replace('gradle-8.2.1-all.zip', 'gradle-8.9-bin.zip'));
update('app/build.gradle', text => {
  const code = /^(\s*versionCode\s+)\d+\b/m;
  const name = /^(\s*versionName\s+)["'][^"']*["']/m;
  if (!code.test(text) || !name.test(text)) throw new Error('Could not find Android version fields');
  return text.replace(code, (_, prefix) => prefix + release.versionCode)
    .replace(name, (_, prefix) => prefix + JSON.stringify(release.version))
    // Keep both dot-prefixed release manifests in the APK.
    .replace(':!*.scc:.*:!CVS:', ':!*.scc:.gitignore:.gitkeep:.nojekyll:!CVS:');
});
