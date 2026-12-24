import Peer from 'peerjs';
import * as THREE from 'three';
import { sfx } from '../audio/Sfx';
import { Storage } from '../systems/Storage';
import { Rank } from '../systems/Rank';
import { ICE, peerOptions } from '../systems/Net';

type Mark = 'ok' | 'warn' | 'bad';
interface Line { mark: Mark; title: string; text: string }
type Quality = 'low' | 'med' | 'high';
const Q: Record<Quality, string> = { low: 'Baixo', med: 'Médio', high: 'Alto' };

/** desenha uma cena parecida com uma batalha por ~1,5 s e mede o custo real de cada quadro */
async function bench(): Promise<{ ms: number; gpu: string; soft: boolean } | null> {
  let r: THREE.WebGLRenderer;
  try { r = new THREE.WebGLRenderer({ antialias: false, powerPreference: 'high-performance' }); } catch { return null; }
  r.setSize(960, 540, false); r.shadowMap.enabled = true;
  const gl = r.getContext(), dbg = gl.getExtension('WEBGL_debug_renderer_info'), gpu = String(dbg ? gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL) : '');
  const sc = new THREE.Scene(), cam = new THREE.PerspectiveCamera(45, 16 / 9, 1, 400); cam.position.set(0, 90, 90); cam.lookAt(0, 0, 0);
  const sun = new THREE.DirectionalLight(0xffffff, 2); sun.position.set(40, 80, 20); sun.castShadow = true; sun.shadow.mapSize.set(1024, 1024);
  Object.assign(sun.shadow.camera, { left: -90, right: 90, top: 90, bottom: -90 }); sc.add(sun, new THREE.AmbientLight(0xffffff, 0.6));
  const m = new THREE.MeshStandardMaterial({ color: 0x66704a, roughness: 0.8 }), g = new THREE.TorusKnotGeometry(1.6, 0.5, 48, 8), p = new THREE.PlaneGeometry(220, 220);
  const ground = new THREE.Mesh(p, m); ground.rotation.x = -Math.PI / 2; ground.receiveShadow = true; sc.add(ground);
  const all: THREE.Mesh[] = [];
  for (let i = 0; i < 260; i++) { const o = new THREE.Mesh(g, m); o.position.set((i % 20) * 7 - 66, 3, Math.floor(i / 20) * 9 - 54); o.castShadow = o.receiveShadow = true; all.push(o); sc.add(o); }
  const px = new Uint8Array(4), ts: number[] = [], end = performance.now() + 1500;
  while (performance.now() < end && ts.length < 90) {
    const t = performance.now(); for (const o of all) o.rotation.y += 0.05;
    r.render(sc, cam); gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px); // espera a placa terminar de verdade
    ts.push(performance.now() - t); await new Promise(f => setTimeout(f, 0));
  }
  g.dispose(); m.dispose(); p.dispose(); r.dispose(); r.forceContextLoss();
  ts.sort((a, b) => a - b);
  return { ms: ts[ts.length >> 1], gpu, soft: /swiftshader|llvmpipe|software|basic render/i.test(gpu) };
}

async function device(): Promise<{ lines: Line[]; q: Quality | null }> {
  const b = await bench(), n = navigator as Navigator & { deviceMemory?: number }, lines: Line[] = [];
  if (!b) return { q: null, lines: [{ mark: 'bad', title: 'Gráficos 3D', text: 'Este aparelho ou navegador não abre gráficos 3D (WebGL 2). O jogo não vai funcionar aqui.' }] };
  const q: Quality = b.ms < 9 ? 'high' : b.ms < 20 ? 'med' : 'low', bad = b.ms > 55;
  lines.push({ mark: bad ? 'bad' : q === 'low' ? 'warn' : 'ok', title: 'Gráficos 3D', text: b.soft ? 'A placa de vídeo está desligada neste navegador. Ative a aceleração de hardware nas configurações dele.'
    : bad ? 'Abaixo do mínimo: o jogo abre, mas vai travar em batalhas grandes.' : q === 'low' ? 'Atende o mínimo. Jogue com gráficos no Baixo.' : q === 'med' ? 'Bom para jogar com gráficos no Médio.' : 'Ótimo: aguenta gráficos no Alto.' });
  if (n.deviceMemory) lines.push({ mark: n.deviceMemory >= 4 ? 'ok' : n.deviceMemory >= 2 ? 'warn' : 'bad', title: 'Memória', text: n.deviceMemory >= 4 ? 'Suficiente para todos os mapas.' : n.deviceMemory >= 2 ? 'No limite. Evite o mapa Enorme e feche outros aplicativos.' : 'Abaixo do mínimo de 2 GB.' });
  if (n.hardwareConcurrency) lines.push({ mark: n.hardwareConcurrency >= 4 ? 'ok' : 'warn', title: 'Processador', text: n.hardwareConcurrency >= 4 ? 'Suficiente para partidas com 4 exércitos.' : 'Prefira partidas de 1 contra 1.' });
  return { lines, q };
}

/** o servidor que apresenta os jogadores responde? */
const signal = () => new Promise<number | null>(res => {
  const t = performance.now(); let p: Peer | null = null, end = false;
  const fin = (v: number | null) => { if (end) return; end = true; try { p?.destroy(); } catch { /* ignora */ } res(v); };
  try { p = new Peer(peerOptions()); p.on('open', () => fin(Math.round(performance.now() - t))); p.on('error', () => fin(null)); } catch { fin(null); }
  setTimeout(() => fin(null), 9000);
});
/** a rede deixa dois aparelhos conversarem direto? Portas públicas diferentes por destino = roteador que costuma bloquear */
async function direct(): Promise<'ok' | 'strict' | 'none'> {
  if (typeof RTCPeerConnection === 'undefined') return 'none';
  const pc = new RTCPeerConnection({ iceServers: ICE }), pub = new Map<string, Set<string>>();
  pc.onicecandidate = e => { const c = e.candidate; if (c?.type === 'srflx' && c.protocol === 'udp') { const k = String(c.relatedPort); if (!pub.has(k)) pub.set(k, new Set()); pub.get(k)!.add(`${c.address}:${c.port}`); } };
  try {
    pc.createDataChannel('t'); await pc.setLocalDescription(await pc.createOffer());
    await new Promise<void>(f => { const t = setTimeout(f, 6000); pc.onicegatheringstatechange = () => { if (pc.iceGatheringState === 'complete') { clearTimeout(t); f(); } }; });
  } catch { /* sem rede */ }
  pc.close();
  return !pub.size ? 'none' : [...pub.values()].some(s => s.size > 1) ? 'strict' : 'ok';
}
async function connection(): Promise<Line[]> {
  if (!navigator.onLine) return [{ mark: 'bad', title: 'Internet', text: 'Você está sem internet. Campanha e escaramuça funcionam mesmo assim.' }];
  const [s, d, r] = await Promise.all([signal(), direct(), Rank.on ? Rank.ping() : null]);
  const lines: Line[] = [
    { mark: s === null ? 'bad' : s > 2500 ? 'warn' : 'ok', title: 'Salas online', text: s === null ? 'O servidor de salas não respondeu. Confira a internet e tente de novo.' : s > 2500 ? 'Responde, mas devagar. A partida pode demorar a abrir.' : 'Servidor de salas respondendo.' },
    { mark: d === 'ok' ? 'ok' : d === 'strict' ? 'warn' : 'bad', title: 'Conexão entre jogadores', text: d === 'ok' ? 'Sua rede aceita ligação direta com amigos.' : d === 'strict' ? 'Sua rede é restrita. Se a sala não conectar, troque entre Wi-Fi e dados móveis.' : 'Sua rede bloqueia a ligação direta. Tente outra rede para jogar online.' },
  ];
  if (Rank.on) lines.push({ mark: r === null ? 'bad' : 'ok', title: 'Ranking', text: r === null ? 'O servidor do ranking não respondeu.' : 'Servidor do ranking respondendo.' });
  return lines;
}

/** "Meu aparelho roda?" e "Minha internet serve?" numa tela só */
export function openCheck(host: HTMLElement, done: () => void) {
  host.querySelector('.check-wrap')?.remove();
  const w = document.createElement('div'); w.className = 'audio-modal check-wrap'; host.append(w);
  let dev: Line[] | null = null, net: Line[] | null = null, q: Quality | null = null;
  const word: Record<Mark, string> = { ok: 'Bom', warn: 'Atenção', bad: 'Problema' };
  const block = (t: string, l: Line[] | null) => `<h3 class="ck-h">${t}</h3>${l ? `<ul class="ck">${l.map(x => `<li class="${x.mark}"><b>${word[x.mark]}</b><div><strong>${x.title}</strong><span>${x.text}</span></div></li>`).join('')}</ul>` : '<p class="hint">Testando…</p>'}`;
  const draw = () => {
    if (!w.isConnected) return;
    w.innerHTML = `<div class="panel sheet"><h2>Teste do aparelho e da conexão</h2>${block('Aparelho', dev)}${block('Conexão', net)}
      <div class="btns"><button id="ck-ok" class="go">Pronto</button>${dev && net ? '<button id="ck-again">Testar de novo</button>' : ''}${q && Storage.data.quality !== q ? `<button id="ck-q">Usar gráficos no ${Q[q]}</button>` : ''}</div></div>`;
    const on = (s: string, f: () => void) => w.querySelector(s)?.addEventListener('click', () => { sfx.click(); f(); });
    on('#ck-ok', () => { w.remove(); done(); }); on('#ck-again', () => void run()); on('#ck-q', () => { Storage.data.quality = q!; Storage.save(); draw(); });
  };
  const run = async () => { dev = net = null; q = null; draw(); await new Promise(f => setTimeout(f, 120)); void connection().then(l => { net = l; draw(); }); const d = await device(); dev = d.lines; q = d.q; draw(); };
  void run();
}
