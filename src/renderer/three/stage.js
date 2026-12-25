// The 3D stage: renderer, studio lighting built in code, soft contact shadow, shift-lens camera.
// Used by the overlay, the settings preview and the trial loader.
import * as THREE from 'three';
import { HorizontalBlurShader } from 'three/examples/jsm/shaders/HorizontalBlurShader.js';
import { VerticalBlurShader } from 'three/examples/jsm/shaders/VerticalBlurShader.js';
import { damp } from '../common/util.js';

export const LAYER_FX = 1;          // effects: drawn by the main camera, ignored by the contact shadow

const MOODS = {
  neutral: { rim: new THREE.Color(0xdfeaff), rimI: 2.6, key: new THREE.Color(0xfff1df), keyI: 2.5, glow: 0 },
  happy: { rim: new THREE.Color(0xffd68a), rimI: 3.4, key: new THREE.Color(0xfff3dc), keyI: 2.8, glow: 0 },
  angry1: { rim: new THREE.Color(0xc9cfe8), rimI: 2.4, key: new THREE.Color(0xf3f0ea), keyI: 2.3, glow: 0 },
  angry2: { rim: new THREE.Color(0xffb199), rimI: 2.8, key: new THREE.Color(0xfff1df), keyI: 2.4, glow: 0.12 },
  angry3: { rim: new THREE.Color(0xff8a6b), rimI: 3.2, key: new THREE.Color(0xfff1df), keyI: 2.4, glow: 0.3 },
  angry4: { rim: new THREE.Color(0xff553a), rimI: 4.2, key: new THREE.Color(0xffe9da), keyI: 2.3, glow: 0.6 },
  angry5: { rim: new THREE.Color(0xff3a26), rimI: 5.0, key: new THREE.Color(0xffe4d4), keyI: 2.25, glow: 0.82 },
  angry6: { rim: new THREE.Color(0xff2a1a), rimI: 5.6, key: new THREE.Color(0xffe0d0), keyI: 2.2, glow: 1 },
  relief: { rim: new THREE.Color(0xcfe9ff), rimI: 2.8, key: new THREE.Color(0xfff3dc), keyI: 2.6, glow: 0 },
  sad: { rim: new THREE.Color(0xa9c4ff), rimI: 2.2, key: new THREE.Color(0xeef2ff), keyI: 2.1, glow: 0 },
  calm: { rim: new THREE.Color(0xbfe8d8), rimI: 2.4, key: new THREE.Color(0xfff4e4), keyI: 2.4, glow: 0 }
};

/** A small photo studio: dark room, large softboxes. Rendered once into the environment map. */
function buildStudio() {
  const scene = new THREE.Scene();
  const room = new THREE.Mesh(
    new THREE.BoxGeometry(24, 14, 24),
    new THREE.MeshBasicMaterial({ color: new THREE.Color(0.09, 0.085, 0.085), side: THREE.BackSide })
  );
  room.position.y = 5;
  scene.add(room);
  const panel = (w, h, pos, color, strength) => {
    const m = new THREE.Mesh(
      new THREE.PlaneGeometry(w, h),
      new THREE.MeshBasicMaterial({ color: new THREE.Color(color).multiplyScalar(strength), side: THREE.DoubleSide })
    );
    m.position.copy(pos);
    m.lookAt(0, 0.6, 0);
    scene.add(m);
  };
  panel(6, 4.5, new THREE.Vector3(-6, 6.5, 6), 0xfff0dc, 9);       // key softbox, warm
  panel(4, 6, new THREE.Vector3(7.5, 2.5, 4), 0xd6e4ff, 2.6);      // fill, cool
  panel(1.6, 7, new THREE.Vector3(5, 4, -7), 0xffffff, 12);        // rim strip
  panel(1.6, 6, new THREE.Vector3(-6.5, 3.5, -5.5), 0xeaf1ff, 6);  // second rim
  panel(7, 7, new THREE.Vector3(0, 10.5, 0.5), 0xffffff, 3.2);     // top
  panel(16, 16, new THREE.Vector3(0, -1.6, 0), 0xb9a48e, 0.55);    // warm floor bounce
  return scene;
}

export class Stage {
  /**
   * @param {HTMLCanvasElement} canvas
   * @param {{ preserve?: boolean, shadows?: boolean }} [opts]
   */
  constructor(canvas, opts = {}) {
    this.canvas = canvas;
    const renderer = new THREE.WebGLRenderer({
      canvas, alpha: true, antialias: true, premultipliedAlpha: true,
      powerPreference: 'high-performance', preserveDrawingBuffer: !!opts.preserve
    });
    this.renderer = renderer;
    renderer.setClearColor(0x000000, 0);
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.NeutralToneMapping;
    renderer.toneMappingExposure = 1.0;
    renderer.shadowMap.enabled = opts.shadows !== false;
    renderer.shadowMap.type = THREE.PCFShadowMap;

    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(15, 1, 0.5, 60);
    this.camera.layers.enable(LAYER_FX);
    this.camera.matrixAutoUpdate = true;
    this.view = { width: 1, height: 1, pxPerUnit: 300, anchorX: 0.5, groundPx: 70, camHeight: 1.75, camDist: 9 };
    this.focusX = 0;                 // world x the lights and shadow follow
    this.shakeAmount = 0;
    this.shakeTime = 0;
    this.pixelRatio = 1;

    // Environment
    const pmrem = new THREE.PMREMGenerator(renderer);
    const studio = buildStudio();
    this.envTarget = pmrem.fromScene(studio, 0.035);
    this.scene.environment = this.envTarget.texture;
    this.scene.environmentIntensity = 0.85;
    studio.traverse((o) => { if (o.isMesh) { o.geometry.dispose(); o.material.dispose(); } });
    pmrem.dispose();

    // Lights
    this.key = new THREE.DirectionalLight(0xfff1df, 2.5);
    this.key.position.set(-2.4, 4.4, 3.6);
    this.key.castShadow = true;
    this.key.shadow.mapSize.set(2048, 2048);
    const sc = this.key.shadow.camera;
    sc.left = -1.5; sc.right = 1.5; sc.top = 2.2; sc.bottom = -0.8; sc.near = 0.5; sc.far = 14;
    this.key.shadow.bias = -0.0004;
    this.key.shadow.normalBias = 0.02;
    this.key.shadow.radius = 4;
    this.fill = new THREE.DirectionalLight(0xcfe0ff, 0.55);
    this.fill.position.set(3.2, 1.6, 3.2);
    this.rim = new THREE.DirectionalLight(0xdfeaff, 2.6);
    this.rim.position.set(2.4, 3.2, -3.6);
    this.rim2 = new THREE.DirectionalLight(0xdfeaff, 1.3);
    this.rim2.position.set(-2.8, 2.4, -3.2);
    this.hemi = new THREE.HemisphereLight(0xffffff, 0xc9b8a8, 0.4);
    this.lightRig = new THREE.Group();
    this.lightRig.add(this.key, this.key.target, this.fill, this.fill.target, this.rim, this.rim.target, this.rim2, this.rim2.target);
    this.scene.add(this.lightRig, this.hemi);
    this.mood = { ...MOODS.neutral, rim: MOODS.neutral.rim.clone(), key: MOODS.neutral.key.clone() };
    this.moodTarget = MOODS.neutral;
    this.rimResponse = 1;

    // Ground: a faint cast shadow from the key light, plus the soft contact shadow.
    this.ground = new THREE.Group();
    this.scene.add(this.ground);
    this.castCatcher = new THREE.Mesh(
      new THREE.PlaneGeometry(6, 4),
      new THREE.ShadowMaterial({ opacity: 0.13, transparent: true, depthWrite: false })
    );
    this.castCatcher.rotation.x = -Math.PI / 2;
    this.castCatcher.receiveShadow = true;
    this.castCatcher.renderOrder = -2;
    this.ground.add(this.castCatcher);
    this.initContactShadow();

    // Soft glow behind the character (anger). Works for unlit models that ignore the rim light.
    this.glow = this.makeGlow();
    this.scene.add(this.glow);
  }

  makeGlow() {
    const size = 256;
    const c = document.createElement('canvas');
    c.width = size; c.height = size;
    const g = c.getContext('2d');
    const grad = g.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
    grad.addColorStop(0, 'rgba(255,80,50,0.55)');
    grad.addColorStop(0.45, 'rgba(255,60,40,0.22)');
    grad.addColorStop(1, 'rgba(255,40,30,0)');
    g.fillStyle = grad;
    g.fillRect(0, 0, size, size);
    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    const mesh = new THREE.Mesh(
      new THREE.PlaneGeometry(1, 1),
      new THREE.MeshBasicMaterial({ map: tex, transparent: true, opacity: 0, depthWrite: false, depthTest: false, toneMapped: false })
    );
    mesh.renderOrder = -5;
    mesh.layers.set(LAYER_FX);
    mesh.position.set(0, 0.55, -0.6);
    mesh.scale.set(2.0, 2.0, 1);
    return mesh;
  }

  initContactShadow() {
    const SIZE = 2.6; const RES = 512; const HEIGHT = 0.75;
    this.cs = { SIZE, RES, HEIGHT, blur: 2.6, darkness: 1.35, opacity: 0.62 };
    const group = new THREE.Group();
    this.ground.add(group);
    this.cs.group = group;
    this.cs.rt = new THREE.WebGLRenderTarget(RES, RES);
    this.cs.rt.texture.generateMipmaps = false;
    this.cs.rtBlur = new THREE.WebGLRenderTarget(RES, RES);
    this.cs.rtBlur.texture.generateMipmaps = false;

    const planeGeo = new THREE.PlaneGeometry(SIZE, SIZE).rotateX(Math.PI / 2);
    const plane = new THREE.Mesh(planeGeo, new THREE.MeshBasicMaterial({
      map: this.cs.rt.texture, opacity: this.cs.opacity, transparent: true, depthWrite: false, toneMapped: false
    }));
    plane.renderOrder = -1;
    plane.scale.y = -1;            // the shadow camera looks up, so the image is mirrored
    plane.position.y = 0.001;
    group.add(plane);
    this.cs.plane = plane;

    const blurPlane = new THREE.Mesh(planeGeo);
    blurPlane.visible = false;
    group.add(blurPlane);
    this.cs.blurPlane = blurPlane;

    const cam = new THREE.OrthographicCamera(-SIZE / 2, SIZE / 2, SIZE / 2, -SIZE / 2, 0, HEIGHT);
    cam.rotation.x = Math.PI / 2;  // look up from the ground
    group.add(cam);
    this.cs.camera = cam;

    const depth = new THREE.MeshDepthMaterial();
    depth.userData.darkness = { value: this.cs.darkness };
    depth.onBeforeCompile = (shader) => {
      shader.uniforms.darkness = depth.userData.darkness;
      shader.fragmentShader = `uniform float darkness;\n${shader.fragmentShader.replace(
        'gl_FragColor = vec4( vec3( 1.0 - fragCoordZ ), opacity );',
        'gl_FragColor = vec4( vec3( 0.0 ), ( 1.0 - fragCoordZ ) * darkness );'
      )}`;
    };
    depth.depthTest = false;
    depth.depthWrite = false;
    depth.blending = THREE.CustomBlending;
    depth.blendEquation = THREE.MaxEquation;
    depth.blendSrc = THREE.OneFactor;
    depth.blendDst = THREE.OneFactor;
    this.cs.depth = depth;

    this.cs.hBlur = new THREE.ShaderMaterial(HorizontalBlurShader);
    this.cs.hBlur.depthTest = false;
    this.cs.vBlur = new THREE.ShaderMaterial(VerticalBlurShader);
    this.cs.vBlur.depthTest = false;
  }

  blurShadow(amount) {
    const { cs, renderer } = this;
    cs.blurPlane.visible = true;
    cs.blurPlane.material = cs.hBlur;
    cs.hBlur.uniforms.tDiffuse.value = cs.rt.texture;
    cs.hBlur.uniforms.h.value = amount / 256;
    renderer.setRenderTarget(cs.rtBlur);
    renderer.render(cs.blurPlane, cs.camera);
    cs.blurPlane.material = cs.vBlur;
    cs.vBlur.uniforms.tDiffuse.value = cs.rtBlur.texture;
    cs.vBlur.uniforms.v.value = amount / 256;
    renderer.setRenderTarget(cs.rt);
    renderer.render(cs.blurPlane, cs.camera);
    cs.blurPlane.visible = false;
  }

  renderContactShadow() {
    const { cs, renderer, scene } = this;
    const prevBg = scene.background;
    const prevOverride = scene.overrideMaterial;
    const prevAlpha = renderer.getClearAlpha();
    const prevShadowAuto = renderer.shadowMap.autoUpdate;
    cs.plane.visible = false;
    this.castCatcher.visible = false;
    this.glow.visible = false;
    scene.background = null;
    scene.overrideMaterial = cs.depth;
    renderer.shadowMap.autoUpdate = false;
    renderer.setClearAlpha(0);
    renderer.setRenderTarget(cs.rt);
    renderer.clear();
    renderer.render(scene, cs.camera);
    scene.overrideMaterial = prevOverride;
    this.blurShadow(cs.blur);
    this.blurShadow(cs.blur * 0.4);
    renderer.setRenderTarget(null);
    renderer.setClearAlpha(prevAlpha);
    renderer.shadowMap.autoUpdate = prevShadowAuto;
    scene.background = prevBg;
    cs.plane.visible = true;
    this.castCatcher.visible = true;
    this.glow.visible = true;
  }

  setSize(width, height, pixelRatio) {
    this.view.width = width; this.view.height = height;
    this.pixelRatio = pixelRatio;
    this.renderer.setPixelRatio(pixelRatio);
    this.renderer.setSize(width, height, false);
    this.updateCamera();
  }

  /**
   * Shift-lens camera: it looks straight ahead from above, so verticals stay vertical, and world (0,0,0)
   * lands exactly on the chosen pixel. One world unit at z = 0 covers `pxPerUnit` CSS pixels.
   */
  setView(view) {
    Object.assign(this.view, view);
    this.updateCamera();
  }

  updateCamera(shakeX = 0, shakeY = 0) {
    const v = this.view;
    const cam = this.camera;
    const P = v.pxPerUnit;
    const ax = v.anchorX * v.width;
    const near = cam.near; const far = cam.far; const d = v.camDist;
    const left = (-ax / P) * (near / d);
    const right = ((v.width - ax) / P) * (near / d);
    const bottom = ((-v.groundPx / P) - v.camHeight) * (near / d);
    const top = (((v.height - v.groundPx) / P) - v.camHeight) * (near / d);
    cam.position.set(shakeX, v.camHeight + shakeY, d);
    cam.rotation.set(0, 0, 0);
    cam.projectionMatrix.makePerspective(left, right, top, bottom, near, far);
    cam.projectionMatrixInverse.copy(cam.projectionMatrix).invert();
    cam.updateMatrixWorld(true);
  }

  /** World position to CSS pixels inside the canvas. */
  toScreen(world, out = { x: 0, y: 0 }) {
    const p = Stage.tmp.copy(world).project(this.camera);
    out.x = (p.x * 0.5 + 0.5) * this.view.width;
    out.y = (-p.y * 0.5 + 0.5) * this.view.height;
    return out;
  }

  /** CSS pixel to a point on the vertical plane z = planeZ. */
  fromScreen(x, y, planeZ = 0, out = new THREE.Vector3()) {
    const ndc = Stage.tmp.set((x / this.view.width) * 2 - 1, -((y / this.view.height) * 2 - 1), 0.5).unproject(this.camera);
    const dir = ndc.sub(this.camera.position).normalize();
    const t = (planeZ - this.camera.position.z) / dir.z;
    return out.copy(this.camera.position).addScaledVector(dir, t);
  }

  setMood(name) { this.moodTarget = MOODS[name] || MOODS.neutral; }
  shake(amount) { this.shakeAmount = Math.max(this.shakeAmount, amount); }
  setFocus(x) { this.focusX = x; }

  update(dt) {
    const m = this.mood; const t = this.moodTarget;
    const k = 1 - Math.exp(-5 * dt);
    m.rim.lerp(t.rim, k); m.key.lerp(t.key, k);
    m.rimI += (t.rimI - m.rimI) * k; m.keyI += (t.keyI - m.keyI) * k; m.glow += (t.glow - m.glow) * k;
    // toon and unlit materials take the rim colour over the whole body, so they get only a part of a mood's tint
    const r = this.rimResponse;
    this.rim.color.copy(MOODS.neutral.rim).lerp(m.rim, r); this.rim.intensity = MOODS.neutral.rimI + (m.rimI - MOODS.neutral.rimI) * r;
    this.rim2.color.copy(this.rim.color); this.rim2.intensity = this.rim.intensity * 0.5;
    this.key.color.copy(m.key); this.key.intensity = m.keyI;
    this.glow.material.opacity = m.glow * 0.9;
    this.glow.position.x = this.focusX;
    this.lightRig.position.x = this.focusX;
    this.cs.group.position.x = this.focusX;
    this.castCatcher.position.x = this.focusX;

    this.shakeAmount = damp(this.shakeAmount, 0, 9, dt);
    this.shakeTime += dt;
    if (this.shakeAmount > 0.0004) {
      const s = this.shakeAmount;
      this.updateCamera(Math.sin(this.shakeTime * 71) * s, Math.cos(this.shakeTime * 83) * s * 0.7);
      this.shaking = true;
    } else if (this.shaking) {
      this.shaking = false;
      this.updateCamera();
    }
  }

  render() {
    this.renderContactShadow();
    this.renderer.render(this.scene, this.camera);
  }

  dispose() {
    this.envTarget.dispose();
    this.cs.rt.dispose(); this.cs.rtBlur.dispose();
    this.renderer.dispose();
    this.renderer.forceContextLoss();   // without this the GPU process keeps the memory after the window is gone
  }
}
Stage.tmp = new THREE.Vector3();
