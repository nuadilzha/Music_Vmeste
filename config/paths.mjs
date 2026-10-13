import { fileURLToPath } from 'node:url';

// Resolve paths from this file, independently of the terminal's working directory.
export const projectRoot = fileURLToPath(new URL('../', import.meta.url));
export const projectPath = (relativePath) =>
  fileURLToPath(new URL(relativePath, new URL('../', import.meta.url)));
export const dataDir = projectPath('data/');
export const uploadDir = projectPath('uploads/');
export const distDir = projectPath('dist/');
