import fs from 'node:fs';
import { projectPath } from '../config/paths.mjs';
const data = await import('../server/fixtures/demoData.ts');
fs.writeFileSync(
  projectPath('server/seed.json'),
  JSON.stringify(
    {
      profiles: [...data.demoProfiles, ...data.demoSpecialists],
      groups: data.demoGroups,
      listings: data.listingsSeed,
      posts: data.demoMessages.map((m) => ({
        id: m.id,
        author: m.author,
        text: m.text,
        tags: m.tags,
        createdAt: '2026-01-01T10:00:00.000Z',
        ownerId: null,
      })),
    },
    null,
    2,
  ),
);
