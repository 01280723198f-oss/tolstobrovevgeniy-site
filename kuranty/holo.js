// Орбита карточек вокруг голограммы человека.
// Два прозрачных холста: задний (под видео) и передний (над видео). Карточка, ушедшая за спину,
// рисуется на заднем, вышедшая вперёд — на переднем. Так видна глубина без 3D-модели человека.
import * as THREE from "three";

const ORBIT_X = 2.0;   // полуось эллипса по ширине
const ORBIT_Z = 0.9;   // полуось по глубине
const SPEED = 0.22;    // рад/с
// высоты по умолчанию: сзади карточка выше, спереди ниже
const PRESET = [
  { back: 0.7, front: -0.6, phase: 0.0 },
  { back: 0.35, front: -0.9, phase: 2.1 },
  { back: 0.55, front: -0.75, phase: 4.2 },
];

const loadImage = (src) => new Promise((res, rej) => {
  const i = new Image();
  i.onload = () => res(i);
  i.onerror = () => rej(new Error("не загрузилось: " + src));
  i.src = src;
});

// скриншот → белая карточка со скруглением 26, мягкой тенью и тонкой обводкой
function cardTexture(img) {
  const pad = 48, w = 1000;
  const h = Math.round((w * img.height) / img.width);
  const c = document.createElement("canvas");
  c.width = w + pad * 2;
  c.height = h + pad * 2;
  const ctx = c.getContext("2d");
  ctx.shadowColor = "rgba(15,23,42,.28)";
  ctx.shadowBlur = 40;
  ctx.shadowOffsetY = 18;
  ctx.beginPath();
  ctx.roundRect(pad, pad, w, h, 26);
  ctx.fillStyle = "#fff";
  ctx.fill();
  ctx.shadowColor = "transparent";
  ctx.save();
  ctx.clip();
  ctx.drawImage(img, pad, pad, w, h);
  ctx.restore();
  ctx.lineWidth = 2;
  ctx.strokeStyle = "rgba(15,23,42,.08)";
  ctx.stroke();
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return { tex, aspect: c.height / c.width };
}

const makeRenderer = (canvas) => {
  const r = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true });
  r.setPixelRatio(Math.min(window.devicePixelRatio, 2));
  return r;
};

export async function startHolo({ back, front, cards: list }) {
  const defs = list.slice(0, 3).map((c, i) => ({ ...PRESET[i % 3], ...(typeof c === "string" ? { src: c } : c) }));
  const small = window.innerWidth < 760;
  const imgs = await Promise.all(defs.map((c) => loadImage(c.src)));
  const rBack = makeRenderer(back);
  const rFront = makeRenderer(front);
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(30, 1, 0.1, 50);
  camera.position.set(0, 0, small ? 5.2 : 4.9);

  const cards = defs.map((c, i) => {
    const { tex, aspect } = cardTexture(imgs[i]);
    const w = small ? 1.12 : 1.38;
    const m = new THREE.Mesh(
      new THREE.PlaneGeometry(w, w * aspect),
      new THREE.MeshBasicMaterial({ map: tex, transparent: true, opacity: 0, depthWrite: false }),
    );
    m.userData = { ...c, w, h: w * aspect };
    scene.add(m);
    return m;
  });

  // карточки всегда помещаются в холст: орбита и масштаб подстраиваются под ширину
  const TAN = Math.tan(THREE.MathUtils.degToRad(camera.fov / 2));
  const MARGIN = 0.06;
  const view = { orbitX: ORBIT_X, scale: 1 };
  const resize = () => {
    const { clientWidth: w, clientHeight: h } = front;
    if (!w || !h) return;
    rBack.setSize(w, h, false);
    rFront.setSize(w, h, false);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
    const halfW = TAN * camera.position.z * camera.aspect;
    const maxW = Math.max(...cards.map((m) => m.userData.w));
    view.scale = Math.min(1, (halfW * 2) / (maxW * 2.7));
    view.orbitX = Math.max(0.5, Math.min(ORBIT_X, halfW - (maxW * view.scale) / 2 - MARGIN));
  };
  new ResizeObserver(resize).observe(front);
  resize();

  let visible = true;
  new IntersectionObserver(([e]) => { visible = e.isIntersecting; }).observe(front);

  let revealAt = null;
  const clock = new THREE.Clock();

  rFront.setAnimationLoop(() => {
    if (!visible || document.hidden) return;
    const t = clock.getElapsedTime();
    const shown = revealAt === null ? 0 : Math.max(0, Math.min(1, (performance.now() - revealAt - 700) / 900));
    for (const m of cards) {
      const u = m.userData;
      const a = t * SPEED + u.phase;
      const z = Math.sin(a) * ORBIT_Z;
      const limY = TAN * (camera.position.z - z) - (u.h * view.scale) / 2 - MARGIN;
      const y = u.back + ((u.front - u.back) * (Math.sin(a) + 1)) / 2 + Math.sin(t * 0.6 + u.phase) * 0.04;
      m.scale.setScalar(view.scale);
      m.position.set(Math.cos(a) * view.orbitX, Math.max(-limY, Math.min(limY, y)), z);
      m.lookAt(camera.position.x, m.position.y, camera.position.z);
      m.rotateY(Math.cos(a) * -0.35);
      m.material.opacity = shown * (0.6 + 0.4 * THREE.MathUtils.smoothstep(z, -0.35, 0.35));
    }
    cards.forEach((m) => { m.visible = m.position.z < 0; });
    rBack.render(scene, camera);
    cards.forEach((m) => { m.visible = m.position.z >= 0; });
    rFront.render(scene, camera);
  });

  return { reveal: () => { revealAt = performance.now(); } };
}
