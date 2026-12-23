// Fotografa as cenas do menu com o próprio jogo. Uso: npx vite (porta 5173), depois node tools/arte/cenas.mjs <cena> 1600 900 e python3 tools/arte/cenas.py /tmp/cenas src/assets
import { chromium } from 'playwright-core';
import fs from 'fs';
const [,, only='', W='960', H='540'] = process.argv; const S = JSON.parse(fs.readFileSync('tools/arte/cenas.json', 'utf8'));
const b = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox','--use-gl=swiftshader','--enable-unsafe-swiftshader'] });
for (const [name, o] of Object.entries(S)) { o.W = +W; o.H = +H; if (only && !only.split(',').includes(name)) continue;
  const p = await b.newPage({ viewport: { width: 320, height: 180 } }); const errs=[]; p.on('pageerror', e=>errs.push(e.message));
  await p.goto('http://127.0.0.1:5173/'); await p.waitForTimeout(1500);
  await p.evaluate(async o => { const { Storage } = await import('/src/systems/Storage.ts'); Object.assign(Storage.data, { wins: 99, mapId: o.map, dusk: !!o.dusk, quality: 'high', players: 2, mapSize: 128, prologue: true, muted: true, faction: o.fac ?? 'solar', enemy: 'ferro' }); Storage.save(); }, o); await p.reload(); await p.waitForSelector('#m-skirmish'); await p.waitForTimeout(500);
  await p.evaluate(() => { document.querySelector('#m-skirmish').click(); document.querySelector('#m-play').click(); }); await p.waitForFunction(() => window.__ffr?.land); await p.evaluate(() => { const g = window.__ffr; cancelAnimationFrame(g.raf); g.frame = () => {}; }); await p.waitForTimeout(3500);
  const r = await p.evaluate(async o => {
    const T = await import('/node_modules/.vite/deps/three.js').catch(() => null); const g = window.__ffr, w = g.world, E = w.entities[0].constructor; g.paused = true; g.teamMarks = false;
    document.querySelectorAll('#sidebar, .hud, .hud *, #hud').forEach(e => e.style.display = 'none'); for (const c of [...g.host.children]) if (c !== g.renderer.domElement) c.style.display = 'none';
    g.host.style.cssText = `position:fixed;left:0;top:0;width:${o.W}px;height:${o.H}px;z-index:99`; document.body.append(g.host); g.resize(); g.ov.style.display = 'none';
    const { roadPoints } = await import('/src/ui/sprites.ts'); const by = w.entities.filter(e => e.kind === 'conyard').sort((a, b) => a.team - b.team).map(e => ({ x: e.x, y: e.y }));
    const pts = roadPoints(by), P = pts[Math.round(o.t * 80)], Q = pts[Math.round(o.t * 80) + 1], dir = Math.atan2(Q.y - P.y, Q.x - P.x);
    w.entities.length = 0;
    const at = (f, s) => ({ x: P.x + Math.cos(dir) * f - Math.sin(dir) * s, y: P.y + Math.sin(dir) * f + Math.cos(dir) * s }); // f: ao longo da estrada; s: para o lado
    for (const u of o.units) { const q = at(u[1], u[2]), e = new E(u[0], u[4] ?? 0, q.x, q.y, u[5] ?? o.fac ?? 'solar'); e.angle = dir + (u[3] ?? 0); if ('turret' in e) e.turret = e.angle + (u[6] ?? 0); e.hp = e.maxHp ?? e.hp; w.entities.push(e); }
    w.explored.fill(1); w.visible.fill(1); w.updateFog = () => {}; g.drawFog = () => {}; g.fow.presence = () => {}; g.fow.tick = () => {}; g.fow.dispose();
    // limpa vegetação do corredor da câmera
    const Cc = at(o.cam[0], o.cam[1]), im = [], M4 = g.cam.matrixWorld.constructor, mm = new M4(), z0 = new M4().makeScale(0, 0, 0); g.scene.traverse(x => { if (x.isInstancedMesh && !x.material.transparent) im.push(x); });
    const segs = [...o.units.map(u => [at(u[1], u[2]), 34]), ...(o.clear ?? []).map(c => [at(c[0], c[1]), c[2]])], near = o.near ?? 95;
    const lookP = at(o.look[0], o.look[1]), ux = lookP.x - Cc.x, uy = lookP.y - Cc.y, ul = Math.hypot(ux, uy);
    for (const x of im) { let hit = false; const cells = x.count; for (let i = 0; i < cells; i++) { x.getMatrixAt(i, mm); const X = mm.elements[12], Y = mm.elements[14]; const dx = X - Cc.x, dy = Y - Cc.y; if (Math.hypot(dx, dy) < near || segs.some(([q, r]) => Math.hypot(q.x - X, q.y - Y) < r)) { x.setMatrixAt(i, z0); hit = true; } } if (hit) x.instanceMatrix.needsUpdate = true; }
    const C = at(o.cam[0], o.cam[1]), L = at(o.look[0], o.look[1]);
    const cam = g.cam; cam.fov = o.fov ?? 30; cam.near = 2; cam.far = 9000; cam.aspect = o.W / o.H; cam.updateProjectionMatrix();
    const f = at(o.focus?.[0] ?? 0, o.focus?.[1] ?? 0);
    g.applyCam = () => { cam.position.set(C.x, o.cam[2], C.y); cam.lookAt(L.x, o.look[2], L.y); cam.updateMatrixWorld(); const s = o.shadow ?? 420, sh = g.sun.shadow.camera; sh.left = -s; sh.right = s; sh.top = s; sh.bottom = -s; sh.updateProjectionMatrix(); g.sun.target.position.set(f.x, 0, f.y); g.sun.target.updateMatrixWorld(); g.sun.position.set(f.x + g.sunOff.x, g.sunOff.y, f.y + g.sunOff.z); };
    if (o.sun) { const az = dir + o.sun[0]; g.sunOff.set(Math.cos(az) * 900, o.sun[1], Math.sin(az) * 900); if (o.sun[2]) g.sun.color.set(o.sun[2]); if (o.sun[3]) g.sun.intensity *= o.sun[3]; }
    const c = document.createElement('canvas'); c.width = 64; c.height = 512; const x = c.getContext('2d'), gr = x.createLinearGradient(0, 0, 0, 512); o.sky.forEach(([k, col]) => gr.addColorStop(k, col)); x.fillStyle = gr; x.fillRect(0, 0, 64, 512);
    const CT = g.land.mesh.material.map.constructor, t = new CT(c); t.colorSpace = 'srgb'; g.scene.background = t; g.scene.fog.color.set(o.haze); g.scene.fog.density = o.fog; if (o.exp) g.renderer.toneMappingExposure *= o.exp;
    g.renderer.setPixelRatio(1); g.autoQuality = () => {}; g.clock = 20; g.scene.traverse(x => { if (/Ring|Torus/.test(x.geometry?.type ?? '') && x.material?.transparent) x.visible = false; }); for (let i = 0; i < 4; i++) g.update(0.05); g.scene.traverse(x => { if (x.isLine || /Ring|Torus|Circle/.test(x.geometry?.type ?? '')) x.visible = false; if (x.material?.color && x.isMesh && x.material.color.b > .75 && x.material.color.r < .5) { x.visible = false; window.__hid = (window.__hid ?? '') + x.geometry.type; } }); g.applyCam(); const t0 = performance.now(); if (g.composer) { g.composer.setPixelRatio(1); g.composer.render(); } else g.renderer.render(g.scene, cam); window.__img = g.renderer.domElement.toDataURL('image/png'); return [Math.round(performance.now() - t0), w.entities.length, dir, P, g.q, !!g.composer];
  }, o);
  fs.writeFileSync(`/tmp/cenas/art_${name}.png`, Buffer.from((await p.evaluate(() => window.__img)).split(',')[1], 'base64')); console.log(name, JSON.stringify(r), errs.slice(0,3)); await p.close(); }
await b.close();
