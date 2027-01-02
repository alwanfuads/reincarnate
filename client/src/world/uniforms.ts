import { SAKURA } from '@reincarnate/shared';
import {
  Color, Mesh, MeshLambertMaterial, MeshStandardMaterial, ShaderChunk, Vector2, Vector3, Vector4, type Material, type MeshLambertMaterialParameters, type Object3D, type Texture, type WebGLProgramParametersWithUniforms,
} from 'three';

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
  /** x: how deep in the land of demons the player is, y: strength of the aurora. */
  uRealm: { value: new Vector2() },
  uWind: { value: 1 },
  uNoise: { value: null as Texture | null },
  /** Surface textures: RG normal, B brightness around 0.5. */
  uCliff: { value: null as Texture | null },
  uMoss: { value: null as Texture | null },
  uPebbles: { value: null as Texture | null },
  /** Fitted flagstones of the garden walks. */
  uPaving: { value: null as Texture | null },
  /** Planar reflection of the water level, and how much of it to use. */
  uMirror: { value: null as Texture | null },
  uMirrorOn: { value: 0 },
  /** World position and reach of the cherry gardens. */
  uGarden: { value: new Vector3(SAKURA.x, SAKURA.z, SAKURA.radius) },
  /** Where cherry petals have fallen in the gardens. */
  uPetals: { value: null as Texture | null },
  uScreen: { value: new Vector2(1, 1) },
  /** Direction of the sun or moon as it lights the scene. */
  uLightDir: { value: new Vector3(0, 1, 0) },
  /** Baked light: R openness to the sky, G sunlight, B ground height. */
  uBaked: { value: null as Texture | null },
  /** Centre of that map, its strength, and the distance covered by real-time shadows. */
  uBakedAt: { value: new Vector4(0, 0, 0, 30) },
  uFoot: { value: new Vector3() },
  /** The tree being felled: x, z, direction and angle of its fall. */
  uFall: { value: new Vector4() },
  /** Share of sunlight left in full shade. */
  uShade: { value: 0 },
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
    // Under water there is no fall-off: light comes from above, and the deep is dark.
    vec3 tone = uFogP.y > 0.0 ? uFogColor : uFogColor * mix(0.45, 1.5, smoothstep(-0.55, 0.75, dir.y));
    return vec4(tone + uGlow * pow(max(dot(dir, uSunDir), 0.0), 6.0), a);
  }`;

/**
 * Textured stone, moss and pebbles for terrain and boulders. Each call returns brightness and
 * adds its surface normal to `gBump`, in world axes.
 */
export const SURFACE_GLSL = /* glsl */ `
  uniform sampler2D uCliff, uMoss, uPebbles;
  vec3 gBump = vec3(0.0);
  float gRough = 0.9;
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
    float near = smoothstep(30.0, 9.0, dist);
    float sum = amount * 0.24 * (1.0 - near);
    if (near <= 0.0) return sum;
    vec2 q = p * 6.5;
    vec2 id = floor(q);
    float h = fract(sin(dot(id, vec2(127.1, 311.7))) * 43758.5);
    vec2 o = fract(vec2(h * 57.3, h * 91.7)) * 0.5 - 0.25;
    vec2 f = fract(q) - 0.5 - o;
    float a = h * 40.0;
    f = vec2(cos(a) * f.x + sin(a) * f.y, cos(a) * f.y - sin(a) * f.x);
    float d = length(f * vec2(4.6, 7.4 + f.x * 5.0));
    return sum + near * step(1.0 - amount * 0.5, fract(h * 13.7)) * smoothstep(1.0, 0.72, d);
  }
  const vec3 PETAL = vec3(0.86, 0.5, 0.58);
  uniform sampler2D uPetals;
  uniform vec3 uGarden;
  /** How thickly petals lie at a place: deep under the crowns and downwind of them, hardly any elsewhere. */
  float petalBed(vec2 p) { return texture2D(uPetals, (p - uGarden.xy) / (uGarden.z * 2.0) + 0.5).r; }`;

export const WIND_GLSL = /* glsl */ `
  uniform float uTime, uWind;
  vec2 windAt(vec2 p) {
    float gust = 0.55 + 0.45 * sin(uTime * 0.7 + p.x * 0.045 + p.y * 0.03);
    return vec2(sin(uTime * 1.9 + p.x * 0.35 + p.y * 0.21), cos(uTime * 1.5 + p.y * 0.33)) * vec2(1.0, 0.6) * gust * uWind;
  }`;

// Fog runs before tone mapping here, so distant hills match the sky dome exactly.
ShaderChunk.fog_pars_vertex = 'varying vec3 vWorld;';
ShaderChunk.fog_vertex = 'vWorld = cameraPosition + mvPosition.xyz * mat3(viewMatrix);';
ShaderChunk.fog_pars_fragment = `varying vec3 vWorld;
  uniform sampler2D uBaked; uniform vec4 uBakedAt; uniform vec3 uFoot; uniform float uShade;
${FOG_GLSL}`;
ShaderChunk.aomap_fragment += `
  #if defined( LAMBERT ) || defined( STANDARD )
  {
    // Walls look a step outwards, or they would find themselves in their own shade.
    vec3 outward = inverseTransformDirection(normal, viewMatrix);
    vec3 spot = vWorld + outward * (1.1 - abs(outward.y));
    vec3 baked = texture2D(uBaked, spot.xz / 256.0).rgb;
    vec2 off = abs(vWorld.xz - uBakedAt.xy);
    float held = uBakedAt.z * smoothstep(124.0, 100.0, max(off.x, off.y));
    // The map knows the light at the ground; it fades for whatever rises above.
    float height = vWorld.y - baked.b;
    float open = mix(1.0, mix(0.66, 1.0, baked.r), held * smoothstep(6.0, 1.0, height));
    float away = distance(vWorld.xz, uFoot.xz);
    float lit = mix(1.0, mix(uShade, 1.0, baked.g), held * smoothstep(5.0, 1.5, height) * smoothstep(uBakedAt.w * 0.78, uBakedAt.w * 0.96, away));
    // Without real-time shadows a soft spot keeps the player on the ground.
    if (uBakedAt.w < 1.0) open *= 1.0 - 0.6 * smoothstep(0.6, 0.12, away) * smoothstep(0.25, 0.05, abs(vWorld.y - uFoot.y)) * uBakedAt.z;
    reflectedLight.indirectDiffuse *= open;
    reflectedLight.indirectSpecular *= open;
    reflectedLight.directDiffuse *= lit;
    reflectedLight.directSpecular *= lit;
  }
  #endif`;
ShaderChunk.fog_fragment = '';
// The hemisphere light already stands for most of the sky's diffuse light; the baked sky adds colour from all sides.
ShaderChunk.lights_fragment_maps = ShaderChunk.lights_fragment_maps.replace('irradiance += getIBLIrradiance( geometryNormal );', 'irradiance += getIBLIrradiance( geometryNormal ) * 0.3;');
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
  /** The colour code fills `gRough`, used where the material is physically based. */
  rough?: boolean;
  /** Adds to `outgoingLight`, for glow and gloss. */
  glow?: string;
  /** Keep authored normals on back faces and let sunlight shine through. */
  leafy?: boolean;
}

/**
 * People and animals keep their faces in the shade: light bounced from ground and sky fills in what the
 * sun does not reach, a little more on the side one looks at, and less on pale cloth, which would seem to glow. What stands in the sun stays as it is.
 */
export const FIGURE: Pick<Patch, 'fragmentPars' | 'glow'> = {
  fragmentPars: 'uniform float uDay;',
  glow: /* glsl */ `
    float own = dot(diffuseColor.rgb, vec3(0.3, 0.59, 0.11));
    float has = dot(outgoingLight, vec3(0.3, 0.59, 0.11)) / max(own, 0.02);
    float faced = max(dot(normal, normalize(vViewPosition)), 0.0);
    outgoingLight += diffuseColor.rgb * mix(vec3(0.1, 0.12, 0.17), vec3(0.52, 0.53, 0.52), uDay) * (0.55 + 0.45 * faced) * smoothstep(1.05, 0.2, has) * mix(1.0, 0.42, smoothstep(0.22, 0.6, own));
    // Blue cloth under a blue sky keeps its own hue instead of turning electric.
    outgoingLight.b -= 0.34 * max(outgoingLight.b - max(outgoingLight.r, outgoingLight.g), 0.0);`,
};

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
    if (p.rough) s.fragmentShader = s.fragmentShader.replace('#include <roughnessmap_fragment>', 'float roughnessFactor = clamp(gRough, 0.12, 1.0);');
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

/** Every physically based material; they mirror the baked sky. */
const physical = new Set<MeshStandardMaterial>();
export const reflectsSky = (m: MeshStandardMaterial, intensity = 1): void => {
  m.envMapIntensity = intensity;
  physical.add(m);
};
export function setSkyLight(map: Texture | null): void {
  for (const m of physical) m.envMap = map;
}

/**
 * A surface in two versions that share their shader code: a cheap matte one, and a physically based
 * one with roughness, normal detail and sky reflections. `setRich` switches between them.
 */
export function surface(params: MeshLambertMaterialParameters, p: Patch, sky = 0.5): MeshLambertMaterial {
  const plain = patchMaterial(new MeshLambertMaterial(params), p);
  const rich = patchMaterial(new MeshStandardMaterial({ ...params, metalness: 0 } as object), { ...p, key: `${p.key}-pbr`, rough: true });
  reflectsSky(rich, sky);
  plain.userData.twin = rich;
  rich.userData.twin = plain;
  return plain;
}
export function setRich(root: Object3D, on: boolean): void {
  root.traverse((o) => {
    if (!(o instanceof Mesh)) return;
    const twin = (o.material as Material).userData?.twin as Material | undefined;
    if (twin && o.material instanceof MeshStandardMaterial !== on) o.material = twin;
  });
}

/** Timber, plaster, stone and roof tiles of hand-built things; geometry needs `color` and `aRoof`. */
/** `turn` holds cosine and sine of the building's own direction, which its tiles and boards follow. */
export const crafted = (params: MeshLambertMaterialParameters = {}, turn = new Vector2(1, 0)): MeshLambertMaterial => surface({ vertexColors: true, ...params }, {
  key: 'crafted',
  uniforms: { uTurn: { value: turn } },
  vertexPars: 'attribute float aRoof; varying float vRoof;',
  position: 'vRoof = aRoof;',
  fragmentPars: `varying float vRoof; uniform vec2 uTurn; uniform sampler2D uNoise; uniform float uWet; ${SURFACE_GLSL}`,
  bumpy: true,
  color: /* glsl */ `
    vec3 wn = inverseTransformDirection(normalize(vNormal), viewMatrix);
    if (!gl_FrontFacing) wn = -wn;
    wn.xz = vec2(uTurn.x * wn.x - uTurn.y * wn.z, uTurn.y * wn.x + uTurn.x * wn.z);
    vec3 spot = vec3(uTurn.x * vWorld.x - uTurn.y * vWorld.z, vWorld.y, uTurn.y * vWorld.x + uTurn.x * vWorld.z);
    float mid = texture2D(uNoise, spot.xz * 0.09 + spot.y * 0.07).g;
    if (vRoof > 0.5) {
      // Rows of half-round tiles running down whichever way the roof falls.
      bool ew = abs(wn.x) > abs(wn.z);
      vec2 q = ew ? spot.zx : spot.xz;
      float texel = max(fwidth(q.x), fwidth(q.y));
      float fade = smoothstep(0.1, 0.025, texel);
      float fx = fract(q.x / 0.24) - 0.5;
      if (wn.y > 0.02) {
        float roll = smoothstep(0.36, 0.2, abs(fx));
        float fy = fract(q.y / 0.32);
        gBump += (ew ? vec3(0.0, 0.0, 1.0) : vec3(1.0, 0.0, 0.0)) * clamp(fx * 3.2, -1.0, 1.0) * roll * fade;
        diffuseColor.rgb *= mix(0.86, mix(0.45, 1.12, roll) * mix(0.62, 1.0, smoothstep(0.0, 0.16, fy)), fade) * (0.75 + mid * 0.5);
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.05, 0.068, 0.025), smoothstep(0.5, 0.72, mid + (1.0 - roll) * 0.06) * 0.55 * step(vRoof, 1.5));
        // Over 2 it tells how deep the snow lies: it fills the furrows first, and thins out where the wind gets at it.
        float snow = max(vRoof - 2.0, 0.0);
        if (snow > 0.0) {
          float drift = texture2D(uNoise, spot.xz * 0.035 + spot.y * 0.03).r * 0.6 + mid * 0.4;
          float lies = smoothstep(0.62 - snow * 0.3, 0.72 - snow * 0.3, drift + (1.0 - roll) * 0.1 * fade);
          diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.66, 0.73, 0.8), lies * 0.92);
          gBump *= 1.0 - lies * 0.8;
        }
      } else diffuseColor.rgb *= mix(0.6, mix(0.45, 1.0, smoothstep(0.3, 0.34, abs(fx))), fade);
      gRough = mix(0.62, 0.3, uWet);
    } else {
      float grain = triTex(uCliff, spot * vec3(1.1, 0.22, 1.1), wn, 1.0, 0.22);
      float wear = texture2D(uNoise, vec2(spot.x + spot.z, spot.y * 0.5) * 0.37).r;
      diffuseColor.rgb *= mix(1.0, grain, 0.4) * (0.78 + wear * 0.42);
      gRough = mix(0.5 + wear * 0.4, 0.3, uWet * max(wn.y, 0.0));
    }
    gBump.xz = vec2(uTurn.x * gBump.x + uTurn.y * gBump.z, uTurn.x * gBump.z - uTurn.y * gBump.x);`,
});
