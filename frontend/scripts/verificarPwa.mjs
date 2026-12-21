import fs from 'node:fs/promises';
import assert from 'node:assert/strict';
import sharp from 'sharp';
import {isPublicPwaAsset,normalizePwaUrl,pwaPrecacheEntries} from '../src/lib/pwaPolicy.js';
const root=new URL('../dist/',import.meta.url);
const manifest=JSON.parse(await fs.readFile(new URL('manifest.webmanifest',root),'utf8'));
assert.equal(manifest.name,'Documenta IA');assert.equal(manifest.display,'standalone');assert.equal(manifest.theme_color,'#000000');assert.equal(manifest.background_color,'#ffffff');
for(const icon of manifest.icons){const image=await sharp(await fs.readFile(new URL(icon.src.slice(1),root))).metadata();assert.equal(`${image.width}x${image.height}`,icon.sizes);}
assert.ok(manifest.icons.some(icon=>icon.purpose==='maskable'));
const sw=await fs.readFile(new URL('sw.js',root),'utf8');
const raw=[...sw.matchAll(/\burl:\s*([`"'])(.*?)\1/g)].map(match=>match[2]);
for(const url of raw)assert.ok(isPublicPwaAsset(normalizePwaUrl(url)),`Entrada de build inesperada: ${url}`);
const entries=pwaPrecacheEntries(raw).map(entry=>entry.url);
assert.ok(entries.length>10,'debe existir una lista real de precache');
for(const entry of entries){assert.ok(isPublicPwaAsset(entry),`No permitido en caché: ${entry}`);assert.ok(!entry.includes('?'));await fs.access(new URL(entry.replace(/^\//,''),root));}
assert.ok(entries.includes('offline/index.html'));assert.ok(entries.includes('offline-bear.png'));assert.ok(!sw.includes('__WB_MANIFEST'));
const offline=await fs.readFile(new URL('offline/index.html',root),'utf8');assert.ok(offline.includes('Sin conexión a internet'));assert.ok(offline.includes('/offline-bear.png'));
assert.ok(!/<(?:img|script)[^>]+src="https?:\/\//.test(offline),'la página offline no depende de recursos remotos');
await fs.mkdir(new URL('../.cache/',import.meta.url),{recursive:true});
await fs.writeFile(new URL('../.cache/pwa-audit.json',import.meta.url),JSON.stringify({manifest,precache:entries},null,2));
console.log(`PWA verificada: ${entries.length} entradas estáticas, iconos válidos y ninguna API/página privada/documento en precache.`);
