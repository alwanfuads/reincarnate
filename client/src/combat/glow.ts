import {
  AddEquation, BufferAttribute, BufferGeometry, Color, CustomBlending, DynamicDrawUsage, Mesh, OneFactor, OneMinusSrcAlphaFactor, ShaderMaterial,
  Vector3, type ColorRepresentation, DoubleSide, type PerspectiveCamera,
} from 'three';

const QUADS = 2600;

/** Light drawn by hand: every trail, ring, arrow and spark of a frame goes into one mesh, one draw call. */
export class Glow {
  readonly mesh: Mesh;
  readonly right = new Vector3();
  readonly up = new Vector3();
  private readonly at: BufferAttribute;
  private readonly tint: BufferAttribute;
  private readonly shape: BufferAttribute;
  private count = 0;

  constructor() {
    const g = new BufferGeometry();
    const make = (name: string, size: number) => {
      const a = new BufferAttribute(new Float32Array(QUADS * 4 * size), size);
      a.setUsage(DynamicDrawUsage);
      g.setAttribute(name, a);
      return a;
    };
    this.at = make('position', 3);
    this.tint = make('aTint', 4);
    this.shape = make('aShape', 2);
    const index = new Uint16Array(QUADS * 6);
    for (let i = 0; i < QUADS; i++) index.set([0, 1, 2, 2, 1, 3].map((k) => k + i * 4), i * 6);
    g.setIndex(new BufferAttribute(index, 1));
    this.mesh = new Mesh(g, new ShaderMaterial({
      transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -60, side: DoubleSide, premultipliedAlpha: true,
      blending: CustomBlending, blendEquation: AddEquation, blendSrc: OneFactor, blendDst: OneMinusSrcAlphaFactor,
      vertexShader: /* glsl */ `
        attribute vec4 aTint; attribute vec2 aShape;
        varying vec4 vTint; varying vec2 vShape;
        void main() { vTint = aTint; vShape = aShape; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
      // Bright at the heart, coloured at the rim. A little cover keeps it visible against a bright sky.
      fragmentShader: /* glsl */ `
        varying vec4 vTint; varying vec2 vShape;
        void main() {
          float d = clamp(1.0 - length(vShape), 0.0, 1.0);
          float a = d * (0.35 + 0.65 * d) * vTint.a;
          vec3 c = mix(vTint.rgb, vec3(1.0), smoothstep(0.55, 1.0, d) * 0.85);
          gl_FragColor = vec4(c * 1.35, 1.0);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
          gl_FragColor = vec4(gl_FragColor.rgb * a, a * 0.78);
        }`,
    }));
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 20;
    this.mesh.visible = false;
  }

  begin(cam: PerspectiveCamera): void {
    this.count = 0;
    this.right.setFromMatrixColumn(cam.matrixWorld, 0);
    this.up.setFromMatrixColumn(cam.matrixWorld, 1);
  }

  private corner(k: number, p: Vector3, u: number, v: number, c: Color, a: number): void {
    const i = this.count * 4 + k;
    this.at.setXYZ(i, p.x, p.y, p.z);
    this.tint.setXYZW(i, c.r, c.g, c.b, a);
    this.shape.setXY(i, u, v);
  }

  /** A strip from edge `a0`-`a1` to edge `b0`-`b1`; the second number of each edge point is its distance from the light's core, 0..1. */
  strip(a0: Vector3, a1: Vector3, b0: Vector3, b1: Vector3, near: number, far: number, c: Color, fadeA: number, fadeB: number): void {
    if (this.count >= QUADS) return;
    this.corner(0, a0, 0, near, c, fadeA);
    this.corner(1, a1, 0, far, c, fadeA);
    this.corner(2, b0, 0, near, c, fadeB);
    this.corner(3, b1, 0, far, c, fadeB);
    this.count++;
  }

  /** A round spark that faces the camera. */
  spark(p: Vector3, size: number, c: Color, alpha: number): void {
    if (this.count >= QUADS) return;
    for (let k = 0; k < 4; k++) {
      const [u, v] = [k & 1 ? 1 : -1, k & 2 ? 1 : -1];
      this.corner(k, P.copy(p).addScaledVector(this.right, u * size).addScaledVector(this.up, v * size), u, v, c, alpha);
    }
    this.count++;
  }

  /** A beam between two points, turned to the camera. */
  beam(a: Vector3, b: Vector3, width: number, c: Color, fadeA: number, fadeB: number, eye: Vector3): void {
    if (this.count >= QUADS) return;
    SIDE.subVectors(b, a).cross(P.subVectors(eye, a)).normalize().multiplyScalar(width);
    this.corner(0, P.copy(a).sub(SIDE), 0, -1, c, fadeA);
    this.corner(1, P.copy(a).add(SIDE), 0, 1, c, fadeA);
    this.corner(2, P.copy(b).sub(SIDE), 0, -1, c, fadeB);
    this.corner(3, P.copy(b).add(SIDE), 0, 1, c, fadeB);
    this.count++;
  }

  end(): void {
    this.mesh.visible = this.count > 0;
    if (!this.count) return;
    this.mesh.geometry.setDrawRange(0, this.count * 6);
    for (const a of [this.at, this.tint, this.shape]) {
      a.clearUpdateRanges();
      a.addUpdateRange(0, this.count * 4 * a.itemSize);
      a.needsUpdate = true;
    }
  }

  dispose(): void {
    this.mesh.removeFromParent();
    this.mesh.geometry.dispose();
    (this.mesh.material as ShaderMaterial).dispose();
  }
}
const P = new Vector3();
const SIDE = new Vector3();
export const tint = (c: ColorRepresentation): Color => new Color(c);
