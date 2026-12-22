/**
 * MOVIMENTO DA CÂMERA — zoom suave, inércia ao soltar o dedo, viagem suave até um ponto e rolagem nas bordas com aceleração.
 * Só calcula; quem guarda a posição é a GameView (interface CamHost).
 */
export const CAMERA = {
  /** velocidade da rolagem por tecla/borda (fração da altura da câmera por segundo) */ speed: 1.35,
  /** segundos até a velocidade cheia, e até parar */ accel: 0.16, brake: 0.12,
  /** faixa sensível nas bordas da tela (px) */ edge: 14,
  /** rapidez do zoom e das viagens (maior = mais seco) */ zoomEase: 12, travelEase: 9,
  /** inércia do arrasto: atrito por segundo e velocidade máxima (px do mundo/s) */ friction: 4.2, maxFling: 2600,
  /** zoom mínimo e máximo */ near: 230, far: 1250,
};
export interface CamHost { target: { x: number; z: number }; camDist: number; setDistAt(d: number, sx: number, sy: number): void }

export class CameraMotion {
  private goal: number | null = null; private zx = 0; private zy = 0;
  private to: { x: number; z: number } | null = null;
  private vx = 0; private vz = 0;           // teclas e bordas
  private fx = 0; private fz = 0; private fling = false; // arrasto
  constructor(private h: CamHost) {}

  zoom(f: number, sx: number, sy: number) { this.goal = Math.max(CAMERA.near, Math.min(CAMERA.far, (this.goal ?? this.h.camDist) * f)); this.zx = sx; this.zy = sy; }
  travel(x: number, z: number) { this.to = { x, z }; this.fling = false; this.fx = this.fz = 0; }
  /** arrasto em andamento: mede a velocidade do dedo */
  drag(dx: number, dz: number, dt: number) {
    this.to = null; this.fling = false; const k = 0.35, d = Math.max(0.004, dt);
    this.fx += (dx / d - this.fx) * k; this.fz += (dz / d - this.fz) * k;
  }
  release(idleMs: number) {
    const v = Math.hypot(this.fx, this.fz); this.fling = idleMs < 70 && v > 60;
    if (this.fling && v > CAMERA.maxFling) { this.fx *= CAMERA.maxFling / v; this.fz *= CAMERA.maxFling / v; }
    if (!this.fling) this.fx = this.fz = 0;
  }
  halt() { this.goal = null; this.to = null; this.fling = false; this.fx = this.fz = 0; }

  /** `dx`, `dz` em −1..1: direção pedida por teclas e bordas */
  update(dt: number, dx: number, dz: number) {
    const h = this.h, sp = h.camDist * CAMERA.speed, ease = (tau: number) => 1 - Math.exp(-dt / tau * 2.3);
    if (dx || dz) { this.to = null; this.fling = false; }
    this.vx += (dx * sp - this.vx) * ease(dx ? CAMERA.accel : CAMERA.brake); this.vz += (dz * sp * 1.15 - this.vz) * ease(dz ? CAMERA.accel : CAMERA.brake);
    if (Math.abs(this.vx) + Math.abs(this.vz) > 2) { h.target.x += this.vx * dt; h.target.z += this.vz * dt; }
    if (this.fling) { h.target.x += this.fx * dt; h.target.z += this.fz * dt; const k = Math.exp(-CAMERA.friction * dt); this.fx *= k; this.fz *= k; if (Math.hypot(this.fx, this.fz) < 25) this.fling = false; }
    if (this.to) {
      const k = 1 - Math.exp(-CAMERA.travelEase * dt), ex = this.to.x - h.target.x, ez = this.to.z - h.target.z;
      h.target.x += ex * k; h.target.z += ez * k; if (Math.hypot(ex, ez) < 3) this.to = null;
    }
    if (this.goal !== null) {
      const d = h.camDist + (this.goal - h.camDist) * (1 - Math.exp(-CAMERA.zoomEase * dt));
      h.setDistAt(Math.abs(this.goal - d) < 1 ? this.goal : d, this.zx, this.zy); if (Math.abs(this.goal - h.camDist) < 1) this.goal = null;
    }
  }
}
