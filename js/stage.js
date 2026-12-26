// Renderer, light and lens. One warm lamp, real penumbras, bounce from the felt, a baked room behind, gentle depth of field.
import * as THREE from 'three';
import { N8AOPostPass } from 'n8ao';
import { FullScreenQuad } from 'three/addons/postprocessing/Pass.js';
import { T } from './layout.js';

// Soft shadows that sharpen where objects touch (blocker search + variable filter), instead of one blur for all.
const PCSS = /* glsl */`
float ign( vec2 p ) { return fract( 52.9829189 * fract( dot( p, vec2( 0.06711056, 0.00583715 ) ) ) ); }
vec2 vog( int i, int n, float phi ) { float r = sqrt( ( float( i ) + 0.5 ) / float( n ) ), t = float( i ) * 2.399963 + phi; return vec2( cos( t ), sin( t ) ) * r; }
float getShadow( sampler2D shadowMap, vec2 shadowMapSize, float shadowIntensity, float shadowBias, float shadowRadius, vec4 shadowCoord ) {
  vec3 c = shadowCoord.xyz / shadowCoord.w; if ( c.x < 0.0 || c.x > 1.0 || c.y < 0.0 || c.y > 1.0 || c.z > 1.0 ) return 1.0;
  const float zn = SHADOW_NEAR, zf = SHADOW_FAR; float dr = zn * zf / ( zf - c.z * ( zf - zn ) ), phi = ign( gl_FragCoord.xy ) * 6.2831853;
  float search = shadowRadius * ( dr - zn ) / dr * 0.5, sum = 0.0, cnt = 0.0; // shadowRadius = lamp size in shadow-map uv at 1 m
  for ( int i = 0; i < PCSS_B; i ++ ) { float d = textureLod( shadowMap, c.xy + vog( i, PCSS_B, 0.6 ) * search, 0. ).r, ld = zn * zf / ( zf - d * ( zf - zn ) ); float o = smoothstep( 0.0006, 0.0022, dr - ld ); sum += ld * o; cnt += o; }
  if ( cnt < 0.05 ) return 1.0; float db = sum / cnt, pen = clamp( shadowRadius * ( dr - db ) / db / dr, 0.9 / shadowMapSize.x, 0.09 ), s = 0.0, bias = 0.0007 + pen * 0.018 * dr;
  for ( int i = 0; i < PCSS_F; i ++ ) { float d = textureLod( shadowMap, c.xy + vog( i, PCSS_F, phi ) * pen, 0. ).r, ld = zn * zf / ( zf - d * ( zf - zn ) ); s += step( dr - bias, ld ); }
  return mix( 1.0, s / float( PCSS_F ), shadowIntensity * smoothstep( 0.05, 1.2, cnt ) );
}`;
export const LAMP = new THREE.Vector3(0, 1.95, -0.02), NEAR = 0.6, FAR = 4;
// px: share of the screen's own resolution (above 1 = extra sharp), cap: most megapixels drawn, ao: soft contact shading samples
export const QUALITY = { low: { px: .8, cap: 2.1, msaa: 2, sm: 2048, ao: 0 }, medium: { px: 1, cap: 3.7, msaa: 4, sm: 4096, ao: 8 }, high: { px: 1.25, cap: 5.8, msaa: 4, sm: 4096, ao: 12 }, ultra: { px: 1.6, cap: 9, msaa: 4, sm: 4096, ao: 16 } };
import { view, PHONE } from './view.js';
const chunk0 = THREE.ShaderChunk.shadowmap_pars_fragment;
export function patchShadows(q) {
  const i = chunk0.lastIndexOf('float getShadow( sampler2D shadowMap'), k = chunk0.indexOf('return mix( 1.0, shadow, shadowIntensity );', i), j = chunk0.indexOf('}', k) + 1; if (i < 0 || k < 0) throw new Error('shadow chunk changed');
  THREE.ShaderChunk.shadowmap_pars_fragment = chunk0.slice(0, i) + '\n' + PCSS.replace(/PCSS_B/g, PHONE ? 12 : 24).replace(/PCSS_F/g, PHONE ? 20 : 44).replace('SHADOW_NEAR', NEAR.toFixed(3)).replace('SHADOW_FAR', FAR.toFixed(3)) + '\n' + chunk0.slice(j);
}
const quadV = 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4( position.xy, 0.0, 1.0 ); }';
const mat = (f, u, d = {}) => new THREE.ShaderMaterial({ vertexShader: quadV, fragmentShader: f, uniforms: u, defines: d, depthTest: false, depthWrite: false, toneMapped: false });
const HDR = (w, h, o = {}) => new THREE.WebGLRenderTarget(w, h, { type: THREE.HalfFloatType, depthBuffer: false, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, ...o });

const PITCH = 1.14; // camera angle: 90 degrees would be straight down
export class Stage {
  constructor(canvas, quality = 'high') {
    this.qn = quality; this.q = QUALITY[quality] || QUALITY.high; patchShadows(this.q);
    const r = this.r = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance', stencil: false, depth: false }); r.shadowMap.enabled = true; r.shadowMap.type = THREE.BasicShadowMap; r.toneMapping = THREE.NoToneMapping; r.info.autoReset = false; r.outputColorSpace = THREE.LinearSRGBColorSpace;
    this.scene = new THREE.Scene(); this.scene.background = new THREE.Color(0x020202); this.cam = new THREE.PerspectiveCamera(50, 1, .03, 30); this.cam.position.set(0, .52, 1.06); this.look = new THREE.Vector3(0, -.02, -.12);
    this.exposure = 1.15; this.focus = 1.05; this.aperture = 1; this.grain = .12; this.auto = 1; this.slow = 0; this.fade = 0; this.t = 0; this.fps = 60;
    const s = this.scene, k = this.key = new THREE.SpotLight(0xffefdf, 34, 8, .80, .75, 2); k.position.copy(LAMP); k.target.position.set(0, 0, -.02); k.castShadow = true; k.shadow.mapSize.setScalar(this.q.sm); k.shadow.camera.near = NEAR; k.shadow.camera.far = FAR; k.shadow.bias = 0; k.shadow.normalBias = .0008; k.shadow.radius = .10; s.add(k, k.target);
    // light the felt throws back up onto chins, hands and the underside of the brims
    const b = this.bounce = new THREE.PointLight(0x5f7a5a, .5, 2.6, 1.6); b.position.set(0, .16, -.02); s.add(b);
    const f1 = this.fill = new THREE.HemisphereLight(0x66635f, 0x24221f, .35); s.add(f1);
    const rim = this.rim = new THREE.PointLight(0xffc896, 1.5, 6, 1.8); rim.position.set(-2.4, .9, -1.6); const rim2 = this.rim2 = new THREE.PointLight(0xffc896, 1.2, 6, 1.8); rim2.position.set(2.4, .9, -1.4); s.add(rim, rim2);
    this.fsq = new FullScreenQuad(); this.makeEnv(); this.build(); addEventListener('resize', () => this.size()); this.size();
  }
  // what polished things reflect: a warm soft box over the table and two dim windows of light at the sides
  makeEnv() { const s = new THREE.Scene(), box = (w, h, d, x, y, z, r, g, b) => { const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), new THREE.MeshBasicMaterial({ side: THREE.DoubleSide })); m.material.color.setRGB(r, g, b); m.position.set(x, y, z); s.add(m); }; box(8, 5, 8, 0, 1, 0, .045, .043, .04); box(2.4, .02, .9, 0, 2.6, -.4, 9, 8.6, 8); box(.02, 1.2, 2.4, -3.4, 1.4, 0, 2.5, 2.3, 2.1); box(.02, 1.2, 2.4, 3.4, 1.4, 0, 2.5, 2.3, 2.1); box(3, .5, .02, 0, 1.6, -3.6, 2, 1.7, 1.4); const p = new THREE.PMREMGenerator(this.r); this.scene.environment = p.fromScene(s, .02).texture; this.scene.environmentIntensity = .42; p.dispose(); }
  // everything about quality can change while you play
  setQuality(n) { if (!QUALITY[n] || n === this.qn) return; this.qn = n; this.q = QUALITY[n]; this.auto = 1; this.slow = 0; const k = this.key.shadow; if (k.mapSize.x !== this.q.sm) { k.mapSize.setScalar(this.q.sm); k.map?.dispose(); k.map = null; } this.size(); }
  // too slow for this device: first drop the contact shading, then a little resolution, never below 60 %
  watch(dt) { if (document.hidden || dt > .2) return; this.avg = (this.avg || dt) * .97 + dt * .03; this.slow = this.avg > 1 / 47 ? this.slow + dt : Math.max(0, this.slow - dt * 2); if (this.slow > 2.2) { this.slow = -1.5; this.avg = 1 / 60; if (this.auto === 1 && this.q.ao) this.auto = .99; else if (this.auto > .62) this.auto = Math.max(.6, this.auto - .13); else return; this.size(); } }
  build() {
    const q = this.q; this.mBlurD = mat(`varying vec2 vUv; uniform sampler2D t; uniform vec2 px; void main(){ vec3 c = vec3(0.); for(int y=-1;y<=2;y++) for(int x=-1;x<=2;x++) c += min( texture2D( t, vUv + ( vec2( x, y ) - .5 ) * px ).rgb, vec3( 24. ) ); gl_FragColor = vec4( c / 16., 1. ); }`, { t: { value: null }, px: { value: new THREE.Vector2() } });
    this.mBlurU = mat(`varying vec2 vUv; uniform sampler2D t, u; uniform vec2 px; void main(){ vec3 c = vec3(0.); for(int i=0;i<8;i++){ float a = float(i) * .7853982; c += texture2D( t, vUv + vec2( cos(a), sin(a) ) * px * 1.4 ).rgb; } gl_FragColor = vec4( c / 8. * .62 + texture2D( u, vUv ).rgb * .38, 1. ); }`, { t: { value: null }, u: { value: null }, px: { value: new THREE.Vector2() } });
    const coc = `uniform sampler2D tD; uniform float near, far, focus, ap; float lin( float d ) { return near * far / ( far - d * ( far - near ) ); } float cocAt( vec2 p ) { float z = lin( texture2D( tD, p ).r ); return clamp( ( z - focus - .32 ) / z * ap, 0., 1. ); }`;
    this.mDof = mat(`varying vec2 vUv; uniform sampler2D t; uniform vec2 asp; ${coc} void main(){ float c0 = cocAt( vUv ); vec3 s = texture2D( t, vUv ).rgb; float w = 1.; if( c0 > .01 ) { float R = c0 * .0165; for( int i = 0; i < DOF; i ++ ) { float r = sqrt( ( float(i) + .5 ) / float( DOF ) ), a = float(i) * 2.399963; vec2 p = vUv + vec2( cos(a), sin(a) ) * r * R * asp; float c = cocAt( p ), k = smoothstep( r * c0 - .12, r * c0 + .02, c ); vec3 v = min( texture2D( t, p ).rgb, vec3( 9. ) ); k *= 1. + dot( v, vec3( .25 ) ); s += v * k; w += k; } } gl_FragColor = vec4( s / w, c0 ); }`, { t: { value: null }, tD: { value: null }, near: { value: .03 }, far: { value: 30 }, focus: { value: 1 }, ap: { value: 1 }, asp: { value: new THREE.Vector2(1, 1) } }, { DOF: 1 });
    this.mOut = mat(`varying vec2 vUv; uniform sampler2D t, tF, tB; uniform float exp_, time, grain, fade, bloom, desat; uniform vec2 res; ${coc}
      float h( vec2 p ) { vec3 q = fract( vec3( p.xyx ) * .1031 ); q += dot( q, q.yzx + 33.33 ); return fract( ( q.x + q.y ) * q.z ); }
      vec3 agx( vec3 c ) { const mat3 A = mat3( .842479062253094, .0423282422610123, .0423756549057051, .0784335999999992, .878468636469772, .0784336, .0792237451477643, .0791661274605434, .879142973793104 ); c = A * max( c, 1e-6 ); c = clamp( ( log2( c ) + 12.47393 ) / 16.5, 0., 1. ); vec3 x2 = c * c, x4 = x2 * x2; c = 15.5 * x4 * x2 - 40.14 * x4 * c + 31.96 * x4 - 6.868 * x2 * c + .4298 * x2 + .1191 * c - .00232;
        float l = dot( c, vec3( .2126, .7152, .0722 ) ); c = pow( max( c, 0. ), vec3( 1.16 ) ); c = l + ( c - l ) * 1.22; const mat3 B = mat3( 1.19687900512017, -.0528968517574562, -.0529716355144438, -.0980208811401368, 1.15190312990417, -.0980434501171241, -.0990297440797205, -.0989611768448433, 1.15107367264116 ); return clamp( B * c, 0., 1. ); }
      void main(){ vec4 f = texture2D( tF, vUv ); float c0 = cocAt( vUv ); vec3 c = mix( texture2D( t, vUv ).rgb, f.rgb, smoothstep( .015, .10, max( c0, f.a * .6 * step( .02, c0 ) ) ) ); vec2 o1 = 1. / res; vec3 nb = ( texture2D( t, vUv + vec2( o1.x, 0. ) ).rgb + texture2D( t, vUv - vec2( o1.x, 0. ) ).rgb + texture2D( t, vUv + vec2( 0., o1.y ) ).rgb + texture2D( t, vUv - vec2( 0., o1.y ) ).rgb ) * .25; c = max( c * .6, min( c * 1.5 + .01, c + ( c - nb ) * .55 ) ); c += ( texture2D( tB, vUv ).rgb - c ) * bloom; vec2 q = vUv - .5; float v = 1. - smoothstep( .22, .95, dot( q, q ) * 2.1 ) * .22; c = agx( c * exp_ * v ); c = mix( c, vec3( dot( c, vec3( .3, .6, .1 ) ) ), desat );
      float g = h( floor( gl_FragCoord.xy ) + fract( time ) * 517. ) - .5; c += g * grain * .022 * ( 1. - .6 * c.g ); c *= 1. - fade; gl_FragColor = vec4( c + ( h( gl_FragCoord.xy + 7. ) - .5 ) / 255., 1. ); }`, { t: { value: null }, tF: { value: null }, tB: { value: null }, tD: { value: null }, exp_: { value: 1 }, time: { value: 0 }, grain: { value: .5 }, fade: { value: 0 }, bloom: { value: .022 }, desat: { value: 0 }, near: { value: .03 }, far: { value: 30 }, focus: { value: 1 }, ap: { value: 1 }, res: { value: new THREE.Vector2() } });
  }
  size() {
    const w = Math.max(64, view.w), h = Math.max(64, view.h), px = Math.min(this.q.px * (window.devicePixelRatio || 1), Math.sqrt((PHONE ? Math.min(3.8, this.q.cap) : this.q.cap) * 1e6 / (w * h)), 3) * (this.auto > .98 ? 1 : this.auto), W = Math.round(w * px), H = Math.round(h * px); this.r.setPixelRatio(px); this.r.setSize(w, h, false); this.cam.aspect = w / h; this.fitFov(); [this.rt, this.ra, this.rd, ...(this.bl || []), ...(this.bu || [])].forEach((x) => x?.dispose()); this.rt?.depthTexture?.dispose();
    this.rt = HDR(W, H, { samples: this.q.msaa, depthBuffer: true, depthTexture: new THREE.DepthTexture(W, H, THREE.UnsignedIntType) }); this.ra = HDR(W, H); this.rd = HDR(W >> 1, H >> 1); this.bl = [2, 3, 4, 5, 6].map((n) => HDR(Math.max(2, W >> n), Math.max(2, H >> n))); this.bu = [2, 3, 4, 5].map((n) => HDR(Math.max(2, W >> n), Math.max(2, H >> n)));
    this.ao?.dispose?.(); this.useAO = this.q.ao && this.auto === 1; if (this.useAO) { const a = this.ao = new N8AOPostPass(this.scene, this.cam, W, H); a.setDepthTexture(this.rt.depthTexture); a.setSize(W, H); Object.assign(a.configuration, { aoRadius: .11, distanceFalloff: .6, intensity: 2.4, aoSamples: this.q.ao, denoiseSamples: 8, denoiseRadius: 8, gammaCorrection: false, halfRes: PHONE || this.qn === 'medium', transparencyAware: false }); a.autoDetectTransparency = false; } this.W = W; this.H = H;
  }
  fitFov() { this.cam.fov = 34; this.cam.updateProjectionMatrix(); this.fits = {}; }
  // the camera looks down on the table at a slight angle; distance and centre are solved so the given box always fills the picture
  fit(name, [x0, x1, z0, z1, yt = 0], top = .84, bot = -.80, side = .96) { if (this.fits[name]) return this.fits[name]; const c = new THREE.PerspectiveCamera(this.cam.fov, this.cam.aspect, .03, 30), dir = new THREE.Vector3(0, Math.sin(PITCH), Math.cos(PITCH)), v = new THREE.Vector3(), l = new THREE.Vector3(); const ext = (D, zc) => { l.set((x0 + x1) / 2, 0, zc); c.position.copy(l).addScaledVector(dir, D); c.lookAt(l); c.updateMatrixWorld(); let a = 0, hi = -9, lo = 9; for (const x of [x0, x1]) for (const [z, y] of [[z0, yt], [z1, 0]]) { v.set(x, y, z).project(c); a = Math.max(a, Math.abs(v.x)); hi = Math.max(hi, v.y); lo = Math.min(lo, v.y); } return [a, hi, lo]; }; let D = .5, zc = 0; for (let i = 0; i < 400; i++, D += .012) { let a, hi, lo; for (let k = 0; k < 14; k++) { [a, hi, lo] = ext(D, zc); zc -= ((hi + lo) / 2 - (top + bot) / 2) * D * .30; } [a, hi, lo] = ext(D, zc); if (a <= side && hi <= top + .01 && lo >= bot - .01) break; } return this.fits[name] = { p: new THREE.Vector3((x0 + x1) / 2, 0, zc).addScaledVector(dir, D), l: new THREE.Vector3((x0 + x1) / 2, 0, zc), D }; }
  pass(m, to) { this.fsq.material = m; this.r.setRenderTarget(to); this.fsq.render(this.r); }
  render(dt) {
    this.t += dt; const r = this.r, c = this.cam; r.info.reset(); r.setRenderTarget(this.rt); r.clear(); r.render(this.scene, c); this.calls = r.info.render.calls; this.tris = r.info.render.triangles; let src = this.rt;
    if (this.useAO) { this.ao.renderToScreen = false; this.ao.render(r, this.rt, this.ra); src = this.ra; }
    let p = src; for (const b of this.bl) { this.mBlurD.uniforms.t.value = p.texture; this.mBlurD.uniforms.px.value.set(1 / p.width, 1 / p.height); this.pass(this.mBlurD, b); p = b; } for (let i = 3; i >= 0; i--) { const u = this.mBlurU.uniforms; u.t.value = p.texture; u.u.value = this.bl[i].texture; u.px.value.set(1 / p.width, 1 / p.height); this.pass(this.mBlurU, this.bu[i]); p = this.bu[i]; }
    for (const m of [this.mDof, this.mOut]) Object.assign(m.uniforms.tD, { value: this.rt.depthTexture }), m.uniforms.near.value = c.near, m.uniforms.far.value = c.far, m.uniforms.focus.value = this.focus, m.uniforms.ap.value = this.aperture;
    this.mDof.uniforms.t.value = src.texture; this.mDof.uniforms.asp.value.set(1, c.aspect); this.mOut.uniforms.ap.value = 0; const o = this.mOut.uniforms; o.t.value = src.texture; o.tF.value = this.rd.texture; o.tB.value = p.texture; o.exp_.value = this.exposure; o.time.value = this.t; o.grain.value = this.grain; o.fade.value = this.fade; o.res.value.set(this.W, this.H); this.pass(this.mOut, null);
  }
}
