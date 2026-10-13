import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { pathToFileURL } from 'node:url';
import { projectPath } from '../config/paths.mjs';

test('server launched from another directory keeps its database, uploads and SPA in the project', async () => {
  const temp = await fs.mkdtemp(path.join(os.tmpdir(), 'music-paths-'));
  const project = path.join(temp, 'project');
  const foreignCwd = path.join(temp, 'terminal');
  try {
    await fs.mkdir(foreignCwd);
    for (const file of [
      'config/paths.mjs',
      'server/app.mjs',
      'server/chats.mjs',
      'server/seo.mjs',
      'src/shared/seo.ts',
      'server/seed.json',
      'server/database.mjs',
      'server/catalog.mjs',
      'server/live.mjs',
      'server/social.mjs',
      'src/shared/music.ts',
    ]) {
      const target = path.join(project, file);
      await fs.mkdir(path.dirname(target), { recursive: true });
      await fs.copyFile(projectPath(file), target);
    }
    await fs.mkdir(path.join(project, 'dist'));
    await fs.writeFile(path.join(project, 'dist/index.html'), '<main>isolated client</main>');
    const appUrl = pathToFileURL(path.join(project, 'server/app.mjs')).href;
    const script = `
      import { createApplication } from ${JSON.stringify(appUrl)};
      const app = await createApplication();
      try {
        await new Promise(resolve => app.server.listen(0, '127.0.0.1', resolve));
        const origin = 'http://127.0.0.1:' + app.server.address().port;
        const bootstrap = await fetch(origin + '/api/bootstrap').then(r => r.json());
        const page = await fetch(origin + '/profile/m1').then(r => r.text());
        console.log(JSON.stringify({ profiles: bootstrap.profiles.length, page }));
      } finally {
        await app.close();
      }
    `;
    const { stdout } = await promisify(execFile)(
      process.execPath,
      ['--input-type=module', '-e', script],
      { cwd: foreignCwd },
    );
    const result = JSON.parse(stdout);
    assert(result.profiles > 0);
    assert.equal(result.page, '<main>isolated client</main>');
    assert((await fs.stat(path.join(project, 'data/music.sqlite'))).size > 0);
    assert((await fs.stat(path.join(project, 'uploads'))).isDirectory());
    assert.deepEqual(await fs.readdir(foreignCwd), []);
  } finally {
    assert(path.resolve(temp).startsWith(path.resolve(os.tmpdir()) + path.sep));
    await fs.rm(temp, { recursive: true, force: true });
  }
});
