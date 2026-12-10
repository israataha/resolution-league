import { execFileSync } from 'node:child_process';
import { appendFileSync } from 'node:fs';

const [base, head] = process.argv.slice(2);
const manual = process.env.GITHUB_EVENT_NAME === 'workflow_dispatch';
const paths = manual ? [] : execFileSync('git', ['diff', '--no-renames', '--name-only', '-z', base, head], {encoding:'utf8'}).split('\0');
const workflow = paths.includes('.github/workflows/api.yml') || paths.includes('scripts/release/targets.mjs');
const api = manual || workflow || paths.some(path => path.startsWith('api/') && !path.startsWith('api/marketing/'));
const web = manual || workflow || paths.some(path =>
  /^(src|assets|public|scripts\/release)\//.test(path) ||
  /^(package(-lock)?\.json|app\.json|app\.config\..+|metro\.config\..+|babel\.config\..+|tsconfig\.json|wrangler\.web\.json)$/.test(path) ||
  /^api\/src\/(contract\.ts|league-[^/]+\.ts|theme-goals\.ts|rounds\/)/.test(path)
);
const output = `api=${api}\nweb=${web}\n`;
process.stdout.write(output);
if (process.env.GITHUB_OUTPUT) appendFileSync(process.env.GITHUB_OUTPUT, output);
