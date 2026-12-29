// Captures : node tools/shot.mjs sortie.png "requête" [largeur hauteur] [attente ms] [script à évaluer]
import puppeteer from 'puppeteer-core';
const [out, query = '', w = 1600, h = 900, wait = 3000, script = ''] = process.argv.slice(2);
const b = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', headless: 'new', args: ['--use-angle=vulkan', '--enable-features=Vulkan', '--disable-vulkan-surface', '--enable-gpu', '--ignore-gpu-blocklist', '--no-sandbox', `--window-size=${w},${h}`, '--autoplay-policy=no-user-gesture-required'] });
const p = await b.newPage(); await p.setViewport({ width: +w, height: +h }); const seen = new Set();
p.on('console', m => { const t = m.text().slice(0, 1500); if (['error', 'warn'].includes(m.type()) && !seen.has(t)) { seen.add(t); console.log(m.type(), t); } }); p.on('pageerror', e => console.log('ERREUR', e.message, e.stack?.split('\n')[1]));
await p.goto(`http://localhost:${process.env.PORT ?? 5198}/?${query}`); try { await p.waitForFunction('window.ready', { timeout: 25000 }); } catch { console.log('pas prêt'); await b.close(); process.exit(1); }
if (script) console.log(JSON.stringify(await p.evaluate(script))); await new Promise(r => setTimeout(r, +wait)); await p.screenshot({ path: out }); console.log(await p.evaluate(`(()=>{const g=document.createElement('canvas').getContext('webgl2');return g.getParameter(g.getExtension('WEBGL_debug_renderer_info')?.UNMASKED_RENDERER_WEBGL)})()`)); await b.close();
