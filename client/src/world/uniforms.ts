import { SAKURA } from '@reincarnate/shared';
import { Color, ShaderChunk, Vector2, Vector3, type Material, type Texture, type WebGLProgramParametersWithUniforms } from 'three';

/** Uniform objects shared by reference across every world material. */
export const G = {
  uTime: { value: 0 },
  uPlayer: { value: new Vector3() },
  uSunDir: { value: new Vector3(0, 1, 0) },
  uSunColor: { value: new Color() },
  uZenith: { value: new Color() },
  uFogColor: { value: new Color() },
  uGlow: { value: new Color() },
  /** x: density per metre, y: height falloff per metre. */
  uFogP: { value: new Vector2(0.0011, 0.018) },
  /** 0..1 daylight, used by unlit shaders. */
  uDay: { value: 1 },
  uCloud: { value: 0.35 },
  uWet: { value: 0 },
  uWind: { value: 1 },
  uNoise: { value: null as Texture | null },
  /** Surface textures: RG normal, B brightness around 0.5. */
  uCliff: { value: null as Texture | null },
  uMoss: { value: null as Texture | null },
  uPebbles: { value: null as Texture | null },
  /** Planar reflection of the water level, and how much of it to use. */
  uMirror: { value: null as Texture | null },
  uMirrorOn: { value: 0 },
  /** World position and reach of the cherry gardens. */
  uGarden: { value: new Vector3(SAKURA.x, SAKURA.z, SAKURA.radius) },
  uScreen: { value: new Vector2(1, 1) },
};

/** Layered height fog with a warm glow towards the sun. Cheap stand-in for scattering. */
export const FOG_GLSL = /* glsl */ `
  uniform vec3 uFogColor, uGlow, uSunDir;
  uniform vec2 uFogP;
  vec4 atmosphere(vec3 wp) {
    vec3 v = wp - cameraPosition;
    float d = length(v);
    vec3 dir = v / max(d, 1e-3);
    float k = clamp(dir.y * d * uFogP.y, -6.0, 40.0);
    float low = exp(-max(cameraPosition.y + 3.0, 0.0) * uFogP.y);
    low *= abs(k) > 1e-3 ? (1.0 - exp(-k)) / k : 1.0;
    // Clear nearby, then thickening quickly: ridges stack up in separate layers.
    float a = 1.0 - exp(-pow(d * uFogP.x * (0.3 + low), 1.45));
    return vec4(uFogColor + uGlow * pow(max(dot(dir, uSunDir), 0.0), 6.0), a);
  }`;

/**
 * Textured stone, moss and pebbles for terrain and boulders. Each call returns brightness and
 * adds its surface normal to `gBump`, in world axes.
 */
export const SURFACE_GLSL = /* glsl */ `
  uniform sampler2D uCliff, uMoss, uPebbles;
  vec3 gBump = vec3(0.0);
  float flatTex(sampler2D map, vec2 uv, float weight, float strength) {
    vec3 t = texture2D(map, uv).rgb;
    gBump += vec3(t.r - 0.5, 0.0, t.g - 0.5) * 2.0 * weight * strength;
    return t.b * 2.0;
  }
  float triTex(sampler2D map, vec3 p, vec3 n, float weight, float strength) {
    vec3 w = pow(abs(n), vec3(5.0));
    w /= w.x + w.y + w.z;
    float tone = 0.0;
    vec3 b = vec3(0.0);
    if (w.x > 0.04) { vec3 t = texture2D(map, p.zy).rgb; tone += t.b * w.x; b += vec3(0.0, t.g - 0.5, t.r - 0.5) * w.x; }
    if (w.z > 0.04) { vec3 t = texture2D(map, p.xy).rgb; tone += t.b * w.z; b += vec3(t.r - 0.5, t.g - 0.5, 0.0) * w.z; }
    if (w.y > 0.04) { vec3 t = texture2D(map, p.xz).rgb; tone += t.b * w.y; b += vec3(t.r - 0.5, 0.0, t.g - 0.5) * w.y; }
    gBump += b * 2.0 * weight * strength;
    return tone * 2.0 / max(w.x * step(0.04, w.x) + w.y * step(0.04, w.y) + w.z * step(0.04, w.z), 0.5);
  }`;

/** Fallen petals: coverage of a point in 0..1. Cells fade to an even tint before they shimmer. */
export const PETAL_GLSL = /* glsl */ `
  float petals(vec2 p, float amount, float dist) {
    float near = smoothstep(46.0, 14.0, dist);
    float sum = amount * 0.1 * (1.0 - near);
    if (near <= 0.0) return sum;
    vec2 q = p * 3.6;
    vec2 id = floor(q);
    float h = fract(sin(dot(id, vec2(127.1, 311.7))) * 43758.5);
    vec2 o = fract(vec2(h * 57.3, h * 91.7)) * 0.5 - 0.25;
    vec2 f = fract(q) - 0.5 - o;
    float a = h * 40.0;
    f = vec2(cos(a) * f.x + sin(a) * f.y, cos(a) * f.y - sin(a) * f.x);
    float d = length(f * vec2(4.6, 7.4 + f.x * 5.0));
    return sum + near * step(1.0 - amount * 0.5, fract(h * 13.7)) * smoothstep(1.0, 0.72, d);
  }
  const vec3 PETAL = vec3(0.86, 0.5, 0.58);`;

export const WIND_GLSL = /* glsl */ `
  uniform float uTime, uWind;
  vec2 windAt(vec2 p) {
    float gust = 0.55 + 0.45 * sin(uTime * 0.7 + p.x * 0.045 + p.y * 0.03);
    return vec2(sin(uTime * 1.9 + p.x * 0.35 + p.y * 0.21), cos(uTime * 1.5 + p.y * 0.33)) * vec2(1.0, 0.6) * gust * uWind;
  }`;

// Fog runs before tone mapping here, so distant hills match the sky dome exactly.
ShaderChunk.fog_pars_vertex = 'varying vec3 vWorld;';
ShaderChunk.fog_vertex = 'vWorld = cameraPosition + mvPosition.xyz * mat3(viewMatrix);';
ShaderChunk.fog_pars_fragment = `varying vec3 vWorld;\n${FOG_GLSL}`;
ShaderChunk.fog_fragment = '';
ShaderChunk.opaque_fragment += `
  vec4 air = atmosphere(vWorld);
  gl_FragColor.rgb = mix(gl_FragColor.rgb, air.rgb, air.a);`;

export interface Patch {
  key: string;
  uniforms?: Record<string, { value: unknown }>;
  vertexPars?: string;
  /** Replaces the normal set-up; must define `objectNormal`. */
  normal?: string;
  /** Runs after `transformed` is declared. */
  position?: string;
  fragmentPars?: string;
  /** Runs once `diffuseColor` holds the vertex colour. */
  color?: string;
  /** The colour code fills `gBump`; tilt the lighting normal by it. */
  bumpy?: boolean;
  /** Adds to `outgoingLight`, for glow and gloss. */
  glow?: string;
  /** Keep authored normals on back faces and let sunlight shine through. */
  leafy?: boolean;
}

/** Connects a built-in material to the shared atmosphere, plus optional shader edits. */
export function patchMaterial<T extends Material>(mat: T, p: Patch = { key: 'plain' }): T {
  mat.onBeforeCompile = (s: WebGLProgramParametersWithUniforms) => {
    Object.assign(s.uniforms, G, p.uniforms);
    s.vertexShader = `${p.vertexPars ?? ''}\n${s.vertexShader}`;
    if (p.normal) s.vertexShader = s.vertexShader.replace('#include <beginnormal_vertex>', p.normal);
    if (p.position) {
      s.vertexShader = s.vertexShader.replace('#include <begin_vertex>', `#include <begin_vertex>\n${p.position}`);
    }
    s.fragmentShader = `${p.fragmentPars ?? ''}\n${s.fragmentShader}`;
    if (p.color) {
      s.fragmentShader = s.fragmentShader.replace('#include <color_fragment>', `#include <color_fragment>\n${p.color}`);
    }
    if (p.bumpy) {
      s.fragmentShader = s.fragmentShader.replace('#include <normal_fragment_maps>',
        'normal = normalize(normal + mat3(viewMatrix) * gBump);');
    }
    if (p.glow) s.fragmentShader = s.fragmentShader.replace('#include <opaque_fragment>', `${p.glow}\n#include <opaque_fragment>`);
    if (p.leafy) {
      s.fragmentShader = `uniform vec3 uSunColor;\n${s.fragmentShader
        .replace('#include <normal_fragment_begin>', 'float faceDirection = 1.0; vec3 normal = normalize(vNormal); vec3 nonPerturbedNormal = normal;')
        .replace('#include <opaque_fragment>', `
          float through = pow(max(dot(normalize(vWorld - cameraPosition), uSunDir), 0.0), 3.0);
          outgoingLight += diffuseColor.rgb * uSunColor * through * 0.2;
          #include <opaque_fragment>`)}`;
    }
  };
  mat.customProgramCacheKey = () => p.key;
  return mat;
}
