import { Minahasa } from 'minahasa';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

export const generateOpenapi = async (app: Minahasa) => {
  const docs = app.generateOpenapiDocuments();

  if (docs.length <= 0) return;
  const openapiDirPath = join(import.meta.dirname, '..', 'openapi');
  await mkdir(openapiDirPath, { recursive: true });

  for (const doc of docs) {
    const hosts = doc.host.hostMetadata ? doc.host.hostMetadata.hosts.join('__') : 'default';

    await writeFile(
      join(openapiDirPath, `${hosts}.openapi.json`),
      JSON.stringify(doc.document, null, 2),
      'utf-8',
    );
  }
};
