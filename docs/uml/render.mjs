import { spawnSync } from 'node:child_process';
import { readFileSync, writeFileSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = dirname(fileURLToPath(import.meta.url));
const args = process.argv.slice(2);
const option = (name) => args.includes(name) ? args[args.indexOf(name) + 1] : undefined;
const cli = option('--cli');
const browser = option('--browser');
const diagrams = [
  ['use-cases', 'Возможности участников', 'От поиска музыкантов до совместных проектов и общения'],
  ['components', 'Архитектура приложения', 'React-клиент → Node.js API → данные и медиа'],
  ['deployment', 'Развёртывание', 'Локальная разработка и конфигурация Docker Compose'],
  ['domain-model', 'Музыка и проекты', 'Предметная модель · аккаунт, профиль, группа, объявление и событие'],
  ['domain-social', 'Общение и сообщество', 'Предметная модель · личные сообщения, чаты, публикации и реакции'],
  ['sequence-auth', 'Регистрация и вход', 'Проверка аккаунта → сессия → загрузка приложения'],
  ['sequence-messaging', 'Личная переписка', 'Сохранение сообщения → SSE-сигнал → обновление истории'],
  ['sequence-media', 'Медиа и портфолио', 'Загрузка файла → сохранение профиля → воспроизведение'],
];
const escape = (value) => value.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');
const temp = mkdtempSync(join(tmpdir(), 'music-uml-'));
try {
  const config = join(temp, 'puppeteer.json');
  writeFileSync(config, JSON.stringify({
    ...(browser ? { executablePath: browser } : {}),
    args: ['--no-sandbox', '--disable-gpu'],
  }));
  for (const [index, [name, title, subtitle]] of diagrams.entries()) {
    const rawPath = join(temp, `${name}.svg`);
    const cliArgs = ['-i', join(root, `${name}.mmd`), '-o', rawPath,
      '-b', '#101214', '-w', '2400', '-p', config];
    const result = cli
      ? spawnSync(process.execPath, [cli, ...cliArgs], { encoding: 'utf8', windowsHide: true })
      : spawnSync(process.platform === 'win32' ? 'mmdc.cmd' : 'mmdc', cliArgs,
        { encoding: 'utf8', windowsHide: true, shell: process.platform === 'win32' });
    if (result.error || result.status !== 0)
      throw new Error(`${name}: ${result.error?.message || result.stderr || result.stdout}`);
    let raw = readFileSync(rawPath, 'utf8').replace(/<\?xml[^>]*\?>\s*/, '');
    const viewBox = /viewBox="([^"]+)"/.exec(raw);
    if (!viewBox) throw new Error(`${name}: missing viewBox`);
    const [, , width, height] = viewBox[1].split(/\s+/).map(Number);
    const canvasWidth = Math.max(1100, Math.ceil(width + 96));
    const canvasHeight = Math.ceil(height + 226);
    raw = raw.replace(/<svg\b[^>]*>/, (tag) => tag
      .replace(/\s(?:width|height|style)="[^"]*"/g, '')
      .replace('<svg ', `<svg x="${(canvasWidth - width) / 2}" y="152" width="${width}" height="${height}" `));
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${canvasWidth}" height="${canvasHeight}" viewBox="0 0 ${canvasWidth} ${canvasHeight}" role="img" aria-labelledby="title desc">
<title id="title">Музыка вместе · ${escape(title)}</title>
<desc id="desc">${escape(subtitle)}. Исходник: ${name}.mmd.</desc>
<rect width="100%" height="100%" fill="#101214"/>
<g font-family="Segoe UI,Arial,sans-serif">
<rect x="40" y="30" width="42" height="42" rx="12" fill="#c6f36a"/>
<text x="61" y="60" text-anchor="middle" font-size="27" fill="#101214">♫</text>
<text x="98" y="46" fill="#c6f36a" font-size="14" font-weight="700" letter-spacing="2">МУЗЫКА ВМЕСТЕ / UML</text>
<text x="98" y="81" fill="#eeeef0" font-size="30" font-weight="700">${escape(title)}</text>
<text x="98" y="112" fill="#a3adb8" font-size="17">${escape(subtitle)}</text>
<text x="${canvasWidth - 44}" y="66" text-anchor="end" fill="#c6f36a" font-size="24" font-weight="700">${String(index + 1).padStart(2, '0')} / 08</text>
<line x1="40" y1="134" x2="${canvasWidth - 40}" y2="134" stroke="#30363e"/>
</g>
${raw}
<g font-family="Segoe UI,Arial,sans-serif" font-size="13" fill="#92969c">
<line x1="40" y1="${canvasHeight - 50}" x2="${canvasWidth - 40}" y2="${canvasHeight - 50}" stroke="#30363e"/>
<text x="44" y="${canvasHeight - 25}">Текущая реализация · src / server / compose.yaml</text>
<text x="${canvasWidth - 44}" y="${canvasHeight - 25}" text-anchor="end">${name}.mmd → SVG · Mermaid 11.15.0</text>
</g>
</svg>\n`;
    writeFileSync(join(root, `${name}.svg`), svg);
    console.log(`${name}.svg: ${canvasWidth} × ${canvasHeight}`);
  }
} finally {
  rmSync(temp, { recursive: true, force: true });
}
