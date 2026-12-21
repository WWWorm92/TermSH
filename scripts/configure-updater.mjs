import { readFileSync, writeFileSync } from 'node:fs';
const pubkey = process.env.TERM_SH_PUBLIC_KEY?.trim();
if (!pubkey || !process.env.TAURI_SIGNING_PRIVATE_KEY) throw new Error('Configure repository signing key and public key before publishing.');
for (const [name, value] of [['public key', pubkey], ['private key', process.env.TAURI_SIGNING_PRIVATE_KEY.trim()]]) {
  if (!/^[A-Za-z0-9+/]+={0,2}$/.test(value) || value.length % 4 !== 0) {
    throw new Error('Invalid base64 signing ' + name + '; copy the original key file without terminal prompt characters.');
  }
}
const path = 'src-tauri/tauri.conf.json';
const config = JSON.parse(readFileSync(path, 'utf8'));
config.bundle.createUpdaterArtifacts = true;
config.plugins = {...config.plugins, updater: {pubkey, endpoints: ['https://github.com/WWWorm92/TermSH/releases/latest/download/latest.json']}};
writeFileSync(path, JSON.stringify(config, null, 2));
