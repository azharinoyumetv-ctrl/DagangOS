import { cpSync, mkdirSync, rmSync, existsSync, readFileSync, writeFileSync, readdirSync } from 'fs';
import { resolve } from 'path';

// NOTE: deploy.yml only triggers on a push to THIS (portal) repo. When it
// runs, it checks out GerainaOS and DapurOS fresh from their main branch at
// that exact moment. Always push GerainaOS -> DapurOS -> portal, in that
// order, and make sure the first two pushes have fully landed before
// pushing this repo -- otherwise the deploy will build from their
// second-to-last commit instead of their latest one.

const GERAINA = existsSync('gerainaos/frontend') ? resolve('gerainaos/frontend') : resolve('gerainaos');
const DAPUROS = existsSync('dapuros/frontend') ? resolve('dapuros/frontend') : resolve('dapuros');
const PUBLIC_DIR = resolve('public');
const OUT = resolve('dist');

console.log('=== BUILD DIAGNOSTICS ===');
console.log('GERAINA path resolved:', GERAINA);
if (existsSync(GERAINA)) {
  console.log('GERAINA contents:', readdirSync(GERAINA));
} else {
  console.error(`CRITICAL ERROR: GerainaOS repository path does not exist at ${GERAINA}`);
  process.exit(1);
}

console.log('DAPUROS path resolved:', DAPUROS);
if (existsSync(DAPUROS)) {
  console.log('DAPUROS contents:', readdirSync(DAPUROS));
}

rmSync(OUT, { recursive: true, force: true });
mkdirSync(`${OUT}/geraina`, { recursive: true });
mkdirSync(`${OUT}/dapuros`, { recursive: true });

// Detect build folder for GerainaOS
let gerainaBuildDir = null;
if (existsSync(`${GERAINA}/dist`)) gerainaBuildDir = `${GERAINA}/dist`;
else if (existsSync(`${GERAINA}/build`)) gerainaBuildDir = `${GERAINA}/build`;
else if (existsSync(`${GERAINA}/out`)) gerainaBuildDir = `${GERAINA}/out`;

console.log(`GERAINA detected build directory: ${gerainaBuildDir}`);
if (gerainaBuildDir && existsSync(gerainaBuildDir)) {
  console.log(`Contents of ${gerainaBuildDir}:`, readdirSync(gerainaBuildDir));
  cpSync(gerainaBuildDir, `${OUT}/geraina`, { recursive: true });
  
  // Post-process Geraina index.html
  const gerainaIndex = resolve(`${OUT}/geraina/index.html`);
  if (existsSync(gerainaIndex)) {
    let html = readFileSync(gerainaIndex, 'utf8');
    html = html.replace(/src="\/static\//g, 'src="/geraina/static/');
    html = html.replace(/href="\/static\//g, 'href="/geraina/static/');
    html = html.replace(/src="\/assets\//g, 'src="/geraina/assets/');
    html = html.replace(/href="\/assets\//g, 'href="/geraina/assets/');
    writeFileSync(gerainaIndex, html);
    console.log('Successfully rewrote asset paths in Geraina index.html!');
  } else {
    console.error('CRITICAL ERROR: Geraina index.html NOT found in build dir!');
    process.exit(1);
  }
} else {
  console.error(`CRITICAL ERROR: No build/dist/out directory found in GerainaOS at ${GERAINA}`);
  process.exit(1);
}

// Detect build folder for DapurOS
const dapurosBuildDir = existsSync(`${DAPUROS}/dist`) ? `${DAPUROS}/dist` : `${DAPUROS}/build`;
console.log(`Copying DapurOS build from ${dapurosBuildDir}...`);
if (existsSync(dapurosBuildDir)) {
  cpSync(dapurosBuildDir, `${OUT}/dapuros`, { recursive: true });

  // Post-process DapurOS index.html
  const dapurosIndex = resolve(`${OUT}/dapuros/index.html`);
  if (existsSync(dapurosIndex)) {
    let html = readFileSync(dapurosIndex, 'utf8');
    html = html.replace(/src="\/static\//g, 'src="/dapuros/static/');
    html = html.replace(/href="\/static\//g, 'href="/dapuros/static/');
    html = html.replace(/src="\/assets\//g, 'src="/dapuros/assets/');
    html = html.replace(/href="\/assets\//g, 'href="/dapuros/assets/');
    writeFileSync(dapurosIndex, html);
    console.log('Successfully rewrote asset paths in DapurOS index.html!');
  } else {
    console.error('CRITICAL ERROR: DapurOS index.html NOT found in build dir!');
    process.exit(1);
  }
} else {
  console.error(`Neither build nor dist directory found in DapurOS at ${DAPUROS}`);
  process.exit(1);
}

if (existsSync(PUBLIC_DIR)) {
  console.log('Copying DagangOS portal public/ (index.html + shared favicon/manifest icons)...');
  cpSync(PUBLIC_DIR, OUT, { recursive: true });
}

// The independently built free-tools bundle is required for the public navigation.
const freeToolsBuild = resolve('free-tools/dist');
if (!existsSync(resolve(freeToolsBuild, 'index.html'))) {
  throw new Error('Build free-tools first: npm install --prefix free-tools && npm run build --prefix free-tools');
}
cpSync(freeToolsBuild, resolve(OUT, 'alat-gratis'), { recursive: true });
writeFileSync(resolve(OUT, 'alat-gratis/app.html'), readFileSync(resolve(OUT, 'alat-gratis/index.html')));

// Inject legal business name into all HTML outputs for Meta verification
const legal = 'PT DagangOS Digital Indonesia';
const replacement = `<div class="text-center text-xs py-2" style="color:#f5f5f5">© 2026 ${legal}. Platform SaaS Terpadu Indonesia.</div>`;
for (const file of [resolve(`${OUT}/index.html`), resolve(`${OUT}/geraina/index.html`), resolve(`${OUT}/dapuros/index.html`)]) {
  if (existsSync(file)) {
    let html = readFileSync(file, 'utf8');
    if (!html.includes(legal) && html.includes('</footer>')) {
      html = html.replace(/<div class="text-center text-xs py-2" style="color:#f5f5f5">© 2026 DagangOS\. Platform SaaS Terpadu Indonesia\.<\/div>/, replacement).replace('</footer>', replacement + '</footer>');
      writeFileSync(file, html);
      console.log(`Injected legal name into ${file}`);
    }
  }
}

console.log('=== BUILD COMPLETE === Output in ./dist');
