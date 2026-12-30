// gets the car models and engine recordings, which aren't committed here (third
// party, see CREDITS.md), from the personal-portfolio repo at a pinned commit:
// about 145 MB, once.
//
//   npm run fetch:assets
//   npm run fetch:assets -- --from ../personal-portfolio   (a local checkout)
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const REPO = 'https://github.com/yassinsolim/personal-portfolio.git';
const COMMIT = '3b771c4ec633fd00edcc89de5506e2dff9e2c0ea';
const DIRS = ['static/models/Cars', 'static/sounds/race'];

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const at = process.argv.indexOf('--from');
const local = at >= 0 ? process.argv[at + 1] : null;
if (at >= 0 && !local) throw new Error('--from needs the path of a checkout');

const copyFrom = (source) => {
    for (const dir of DIRS) {
        fs.cpSync(path.join(source, dir), path.join(root, dir), { recursive: true });
        console.log(`[assets] ${dir}`);
    }
};

if (local) {
    copyFrom(path.resolve(local));
} else {
    const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'nordschleife-assets-'));
    const git = (...args) => execFileSync('git', ['-C', temp, ...args], { stdio: 'inherit' });
    try {
        // only the commit's two folders, not the repo's history
        git('init', '-q');
        git('remote', 'add', 'origin', REPO);
        git('sparse-checkout', 'set', '--no-cone', ...DIRS.map((dir) => `/${dir}/`));
        git('fetch', '-q', '--depth', '1', '--filter=blob:none', 'origin', COMMIT);
        git('checkout', '-q', 'FETCH_HEAD');
        copyFrom(temp);
    } finally {
        fs.rmSync(temp, { recursive: true, force: true });
    }
}
