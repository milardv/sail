// Plusieurs captures dans le même navigateur : node tools/shots.mjs "nom|requête|script|attente" ...   (W, H, OUT par variables d'environnement)
import puppeteer from 'puppeteer-core';
const W = +(process.env.W ?? 1280), H = +(process.env.H ?? 720), OUT = process.env.OUT ?? 'raw/shots', port = process.env.PORT ?? 5198;
const b = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', headless: 'new', args: ['--use-angle=vulkan', '--enable-features=Vulkan', '--disable-vulkan-surface', '--enable-gpu', '--ignore-gpu-blocklist', '--no-sandbox', `--window-size=${W},${H}`, '--autoplay-policy=no-user-gesture-required'] });
const seen = new Set(); const p = await b.newPage(); await p.setViewport({ width: W, height: H, hasTouch: !!process.env.TOUCH, isMobile: !!process.env.TOUCH });
p.on('console', m => { const t = m.text().slice(0, 1800); if (['error', 'warn'].includes(m.type()) && !t.includes('GPU stall') && !seen.has(t)) { seen.add(t); console.log(m.type(), t); } }); p.on('pageerror', e => console.log('ERREUR', e.message, e.stack?.split('\n').slice(1, 4).join(' ')));
for (const a of process.argv.slice(2)) { const [name, query, script, wait = 900] = a.split('|');
  try { if (query !== '=') { await p.goto(`http://localhost:${port}/?${query}`); await p.waitForFunction('window.ready', { timeout: 25000 }); }
    if (script) { const v = await p.evaluate(script); if (v !== undefined) console.log(name, JSON.stringify(v)); } await new Promise(r => setTimeout(r, +wait)); await p.screenshot({ path: `${OUT}/${name}.png` }); } catch (e) { console.log(name, 'ECHEC', e.message.slice(0, 300)); } }
await b.close();
