import { readdir, readFile, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { basename, dirname, extname, relative, resolve } from 'node:path';

const [tooling, model, stage, output, report] = process.argv.slice(2);
const require = createRequire(resolve(tooling, 'package.json'));
const assimp = await require('assimpjs')();
const fileList = new assimp.FileList();
const companions = new Set(['.mtl', '.png', '.jpg', '.jpeg', '.tga', '.webp']);
const files = [model];
for (const path of await readdir(stage, { recursive: true, withFileTypes: true })) {
  if (path.isFile() && companions.has(extname(path.name).toLowerCase())) {
    files.push(resolve(path.parentPath, path.name));
  }
}
const identifier = file => relative(dirname(model), file).replaceAll('\\', '/');
for (const file of files) fileList.AddFile(identifier(file), await readFile(file));
const result = assimp.ConvertFileList(fileList, 'glb2');
if (!result.IsSuccess() || result.FileCount() !== 1) {
  throw new Error(`Assimp failed to export a GLB: ${result.GetErrorCode()}`);
}
await writeFile(output, Buffer.from(result.GetFile(0).GetContent()));
await writeFile(report, JSON.stringify({
  source: basename(model), importer: 'assimpjs', stagedCompanions: files.slice(1).map(identifier),
  linkedImages: [], unresolvedImages: [],
}, null, 2) + '\n');
