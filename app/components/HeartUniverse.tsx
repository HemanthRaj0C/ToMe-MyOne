"use client";

import { useEffect, useRef, useCallback, useState } from "react";
import * as THREE from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import {
  EffectComposer,
  RenderPass,
  BloomEffect,
  EffectPass,
  KernelSize,
} from "postprocessing";

/* ------------------------------------------------------------------ */
/*  CONFIG                                                            */
/* ------------------------------------------------------------------ */
const HEART_COUNT = 1100;
const STAR_COUNT = 3000;
const GLOW_PARTICLE_COUNT = 6000;
const SHARD_COUNT = 14;
const SHATTER_DURATION = 1.3;
const CLUSTER_SCALE = 22;
const CLUSTER_DEPTH = 8;
const MESSAGE_LIFETIME = 3;
const POPS_TO_MERGE = 15;
const MERGE_DURATION = 3.0; // seconds for all hearts to fly to center
const BIG_HEART_SCALE = 3.5;
const BIG_HEART_SHARD_COUNT = 30;

const SECRET_MESSAGES = [
  "Only you 💖",
  "Forever mine ✨",
  "My world 🌙",
  "You matter 💫",
  "My everything 🌟",
  "Dream with me 🦋",
  "Always yours 🌸",
  "You are loved 💕",
  "Soulmate 💜",
  "My heart 🌺",
  "You're beautiful 🌷",
  "Endlessly 🔥",
  "Be mine 😊",
  "My star ⭐",
  "Pure love 🎉",
  "Fearless love 🦁",
  "You inspire me 💝",
  "My forever 🔮",
  "You're amazing 🎀",
  "All my love 💞",
  "Our journey 🛤️",
  "You glow 🕯️",
  "My queen 👑",
  "Together 🚀",
  "Love wins 💗",
];

/* ------------------------------------------------------------------ */
/*  HEART SHAPE                                                       */
/* ------------------------------------------------------------------ */
function createHeartShape(s = 0.5): THREE.Shape {
  const shape = new THREE.Shape();
  shape.moveTo(0 * s, -2 * s);
  shape.bezierCurveTo(0 * s, -2.4 * s, -1.5 * s, -4.5 * s, -3.5 * s, -4.5 * s);
  shape.bezierCurveTo(-5.5 * s, -4.5 * s, -7 * s, -2.8 * s, -7 * s, -0.5 * s);
  shape.bezierCurveTo(-7 * s, 2 * s, -4 * s, 5 * s, 0 * s, 7.5 * s);
  shape.bezierCurveTo(4 * s, 5 * s, 7 * s, 2 * s, 7 * s, -0.5 * s);
  shape.bezierCurveTo(7 * s, -2.8 * s, 5.5 * s, -4.5 * s, 3.5 * s, -4.5 * s);
  shape.bezierCurveTo(1.5 * s, -4.5 * s, 0 * s, -2.4 * s, 0 * s, -2 * s);
  return shape;
}

/* ------------------------------------------------------------------ */
/*  PARAMETRIC HEART                                                  */
/* ------------------------------------------------------------------ */
function heartPosition(
  t: number,
  jitter: number,
  fill: number = 1.0
): THREE.Vector3 {
  const x = 16 * Math.pow(Math.sin(t), 3);
  const y =
    13 * Math.cos(t) - 5 * Math.cos(2 * t) - 2 * Math.cos(3 * t) - Math.cos(4 * t);
  const z = (Math.random() - 0.5) * CLUSTER_DEPTH;
  return new THREE.Vector3(
    x * (CLUSTER_SCALE / 16) * fill + (Math.random() - 0.5) * jitter,
    y * (CLUSTER_SCALE / 16) * fill + (Math.random() - 0.5) * jitter,
    z
  );
}

/* ------------------------------------------------------------------ */
/*  COLORS                                                            */
/* ------------------------------------------------------------------ */
const heartPalette = [
  new THREE.Color(0xff1493),
  new THREE.Color(0xff69b4),
  new THREE.Color(0xda70d6),
  new THREE.Color(0xba55d3),
  new THREE.Color(0x9370db),
  new THREE.Color(0xff6eb4),
  new THREE.Color(0x6495ed),
  new THREE.Color(0x7b68ee),
  new THREE.Color(0xee82ee),
  new THREE.Color(0x87ceeb),
];

/* ------------------------------------------------------------------ */
/*  Heart-shaped sprite texture                                       */
/* ------------------------------------------------------------------ */
function createHeartTexture(): THREE.CanvasTexture {
  const size = 64;
  const canvas = document.createElement("canvas");
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext("2d")!;
  ctx.clearRect(0, 0, size, size);
  const cx = size / 2;
  const cy = size / 2;
  const s = size * 0.45;
  ctx.beginPath();
  ctx.moveTo(cx, cy + s * 0.35);
  ctx.bezierCurveTo(cx, cy + s * 0.35, cx - s, cy - s * 0.2, cx - s * 0.5, cy - s * 0.6);
  ctx.bezierCurveTo(cx - s * 0.1, cy - s, cx, cy - s * 0.6, cx, cy - s * 0.3);
  ctx.bezierCurveTo(cx, cy - s * 0.6, cx + s * 0.1, cy - s, cx + s * 0.5, cy - s * 0.6);
  ctx.bezierCurveTo(cx + s, cy - s * 0.2, cx, cy + s * 0.35, cx, cy + s * 0.35);
  ctx.closePath();
  ctx.fillStyle = "white";
  ctx.shadowColor = "white";
  ctx.shadowBlur = 6;
  ctx.fill();
  const tex = new THREE.CanvasTexture(canvas);
  tex.needsUpdate = true;
  return tex;
}

/* ================================================================== */
/*  COMPONENT                                                         */
/* ================================================================== */
export default function HeartUniverse() {
  const mountRef = useRef<HTMLDivElement>(null);
  const cleanupRef = useRef<(() => void) | null>(null);

  /* ---- Valentine proposal UI state ---- */
  const [proposalStage, setProposalStage] = useState<
    "hidden" | "ask" | "said-no" | "celebration"
  >("hidden");

  /* ref so the 3D click handler can read the latest stage */
  const proposalStageRef = useRef(proposalStage);
  proposalStageRef.current = proposalStage;

  /* callback bridge: 3D scene calls this when big heart is popped */
  const onBigHeartPoppedRef = useRef<(() => void) | null>(null);

  const buildScene = useCallback(() => {
    const container = mountRef.current!;

    /* ---------- renderer ---------- */
    const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: false });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    renderer.setSize(window.innerWidth, window.innerHeight);
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.5;
    container.appendChild(renderer.domElement);

    /* ---------- scene & camera ---------- */
    const scene = new THREE.Scene();
    scene.background = new THREE.Color(0x000000);
    scene.fog = new THREE.FogExp2(0x000000, 0.003);

    const camera = new THREE.PerspectiveCamera(
      55,
      window.innerWidth / window.innerHeight,
      0.05,
      800
    );
    camera.position.set(0, 5, 160);

    /* ---------- OrbitControls ---------- */
    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = true;
    controls.dampingFactor = 0.06;
    controls.rotateSpeed = 0.6;
    controls.zoomSpeed = 1.2;
    controls.minDistance = 1.5;
    controls.maxDistance = 250;
    controls.enablePan = true;
    controls.panSpeed = 0.5;
    controls.target.set(0, 0, 0);
    controls.autoRotate = true;
    controls.autoRotateSpeed = 0.3;

    /* ---------- lighting ---------- */
    scene.add(new THREE.AmbientLight(0xffffff, 0.3));
    const dirLight = new THREE.DirectionalLight(0xffc0cb, 0.6);
    dirLight.position.set(10, 20, 15);
    scene.add(dirLight);
    const pinkLight = new THREE.PointLight(0xff69b4, 2.0, 300);
    pinkLight.position.set(0, 0, 0);
    scene.add(pinkLight);
    const purpleLight = new THREE.PointLight(0x9370db, 1.2, 250);
    purpleLight.position.set(-10, 8, -5);
    scene.add(purpleLight);
    const blueLight = new THREE.PointLight(0x6495ed, 0.8, 200);
    blueLight.position.set(12, -5, 8);
    scene.add(blueLight);

    /* ---------- starfield ---------- */
    const starGeo = new THREE.BufferGeometry();
    const starPos = new Float32Array(STAR_COUNT * 3);
    for (let i = 0; i < STAR_COUNT; i++) {
      starPos[i * 3] = (Math.random() - 0.5) * 600;
      starPos[i * 3 + 1] = (Math.random() - 0.5) * 600;
      starPos[i * 3 + 2] = (Math.random() - 0.5) * 600;
    }
    starGeo.setAttribute("position", new THREE.BufferAttribute(starPos, 3));
    const starMat = new THREE.PointsMaterial({
      color: 0xffffff,
      size: 0.2,
      sizeAttenuation: true,
      transparent: true,
      opacity: 0.85,
    });
    scene.add(new THREE.Points(starGeo, starMat));

    /* ---------- nebula glow particles ---------- */
    const glowGeo = new THREE.BufferGeometry();
    const glowPositions = new Float32Array(GLOW_PARTICLE_COUNT * 3);
    const glowColors = new Float32Array(GLOW_PARTICLE_COUNT * 3);
    const glowBasePositions = new Float32Array(GLOW_PARTICLE_COUNT * 3); // for merge
    for (let i = 0; i < GLOW_PARTICLE_COUNT; i++) {
      const t = Math.random() * Math.PI * 2;
      const r = Math.random();
      const fill = r < 0.50
        ? 0.85 + Math.random() * 0.2
        : r < 0.70
          ? 0.3 + Math.random() * 0.55
          : 1.1 + Math.random() * 0.6;
      const pos = heartPosition(t, r < 0.70 ? 1.5 : 3.0, fill);
      glowPositions[i * 3] = pos.x;
      glowPositions[i * 3 + 1] = pos.y;
      glowPositions[i * 3 + 2] = pos.z;
      glowBasePositions[i * 3] = pos.x;
      glowBasePositions[i * 3 + 1] = pos.y;
      glowBasePositions[i * 3 + 2] = pos.z;
      const col = heartPalette[Math.floor(Math.random() * heartPalette.length)];
      glowColors[i * 3] = col.r;
      glowColors[i * 3 + 1] = col.g;
      glowColors[i * 3 + 2] = col.b;
    }
    glowGeo.setAttribute("position", new THREE.BufferAttribute(glowPositions, 3));
    glowGeo.setAttribute("color", new THREE.BufferAttribute(glowColors, 3));
    const heartTex = createHeartTexture();
    const glowMat = new THREE.PointsMaterial({
      size: 0.4,
      sizeAttenuation: true,
      transparent: true,
      opacity: 0.4,
      vertexColors: true,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      map: heartTex,
      alphaMap: heartTex,
    });
    const glowPoints = new THREE.Points(glowGeo, glowMat);
    scene.add(glowPoints);

    /* ---------- heart geometry ---------- */
    const heartShape = createHeartShape(0.5);
    const heartGeo = new THREE.ExtrudeGeometry(heartShape, {
      depth: 1.0,
      bevelEnabled: true,
      bevelThickness: 0.3,
      bevelSize: 0.25,
      bevelSegments: 8,
      curveSegments: 18,
    });
    heartGeo.center();
    heartGeo.computeVertexNormals();

    const heartMat = new THREE.MeshStandardMaterial({
      color: 0xff69b4,
      emissive: 0xff1493,
      emissiveIntensity: 0.55,
      metalness: 0.15,
      roughness: 0.35,
    });

    /* ---------- instanced mesh ---------- */
    const instanced = new THREE.InstancedMesh(heartGeo, heartMat, HEART_COUNT);
    instanced.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    const instanceColors = new Float32Array(HEART_COUNT * 3);

    interface HeartData {
      basePos: THREE.Vector3;
      scale: number;
      rotSpeed: THREE.Vector3;
      phase: number;
      message: string;
      alive: boolean;
      deadTime: number;
    }
    const heartData: HeartData[] = [];
    const dummy = new THREE.Object3D();

    const OUTLINE_END = Math.floor(HEART_COUNT * 0.35);
    const FILL_END = Math.floor(HEART_COUNT * 0.60);
    const DETAIL_END = Math.floor(HEART_COUNT * 0.80);

    for (let i = 0; i < HEART_COUNT; i++) {
      const t = Math.random() * Math.PI * 2;
      let pos: THREE.Vector3;
      let s: number;

      if (i < OUTLINE_END) {
        const fill = 0.88 + Math.random() * 0.15;
        pos = heartPosition(t, 0.6, fill);
        s = Math.random() < 0.3
          ? 0.22 + Math.random() * 0.32
          : 0.08 + Math.random() * 0.16;
      } else if (i < FILL_END) {
        const fill = 0.2 + Math.random() * 0.65;
        pos = heartPosition(t, 1.0, fill);
        s = 0.05 + Math.random() * 0.14;
      } else if (i < DETAIL_END) {
        const fill = 0.92 + Math.random() * 0.2;
        pos = heartPosition(t, 1.6, fill);
        s = 0.03 + Math.random() * 0.07;
      } else {
        const fill = 1.15 + Math.random() * 0.55;
        pos = heartPosition(t, 3.0, fill);
        s = Math.random() < 0.25
          ? 0.12 + Math.random() * 0.18
          : 0.04 + Math.random() * 0.09;
      }

      dummy.position.copy(pos);
      dummy.rotation.set(
        Math.random() * Math.PI * 2,
        Math.random() * Math.PI * 2,
        Math.random() * Math.PI
      );
      dummy.scale.set(s, s, s);
      dummy.updateMatrix();
      instanced.setMatrixAt(i, dummy.matrix);

      const col = heartPalette[Math.floor(Math.random() * heartPalette.length)];
      instanceColors[i * 3] = col.r;
      instanceColors[i * 3 + 1] = col.g;
      instanceColors[i * 3 + 2] = col.b;

      heartData.push({
        basePos: pos.clone(),
        scale: s,
        rotSpeed: new THREE.Vector3(
          (Math.random() - 0.5) * 0.008,
          (Math.random() - 0.5) * 0.012,
          (Math.random() - 0.5) * 0.003
        ),
        phase: Math.random() * Math.PI * 2,
        message: SECRET_MESSAGES[Math.floor(Math.random() * SECRET_MESSAGES.length)],
        alive: true,
        deadTime: 0,
      });
    }

    instanced.instanceColor = new THREE.InstancedBufferAttribute(instanceColors, 3);
    scene.add(instanced);

    /* ---------- BIG HEART (hidden initially) ---------- */
    const bigHeartShape = createHeartShape(1.2);
    const bigHeartGeo = new THREE.ExtrudeGeometry(bigHeartShape, {
      depth: 2.5,
      bevelEnabled: true,
      bevelThickness: 0.6,
      bevelSize: 0.5,
      bevelSegments: 12,
      curveSegments: 24,
    });
    bigHeartGeo.center();
    bigHeartGeo.rotateZ(Math.PI); // flip so lobes are on top, tip on bottom
    bigHeartGeo.computeVertexNormals();

    const bigHeartMat = new THREE.MeshStandardMaterial({
      color: 0xff1493,
      emissive: 0xff69b4,
      emissiveIntensity: 0.8,
      metalness: 0.2,
      roughness: 0.25,
      transparent: true,
      opacity: 0,
    });
    const bigHeart = new THREE.Mesh(bigHeartGeo, bigHeartMat);
    bigHeart.scale.set(BIG_HEART_SCALE, BIG_HEART_SCALE, BIG_HEART_SCALE);
    bigHeart.visible = false;
    scene.add(bigHeart);

    /* ---------- shard system ---------- */
    const shardHeartShape = createHeartShape(0.04);
    const shardGeo = new THREE.ExtrudeGeometry(shardHeartShape, {
      depth: 0.1,
      bevelEnabled: true,
      bevelThickness: 0.03,
      bevelSize: 0.025,
      bevelSegments: 3,
      curveSegments: 8,
    });
    shardGeo.center();
    shardGeo.computeVertexNormals();

    const shardBaseMat = new THREE.MeshStandardMaterial({
      color: 0xff1493,
      emissive: 0xff69b4,
      emissiveIntensity: 1.0,
      metalness: 0.2,
      roughness: 0.3,
      transparent: true,
      opacity: 1,
    });

    interface Shard {
      mesh: THREE.Mesh;
      velocity: THREE.Vector3;
      rotVel: THREE.Vector3;
    }
    // pool enough for both normal + big heart shards
    const totalShardPool = Math.max(SHARD_COUNT, BIG_HEART_SHARD_COUNT);
    const shardPool: Shard[] = [];
    for (let i = 0; i < totalShardPool; i++) {
      const m = new THREE.Mesh(shardGeo, shardBaseMat.clone());
      m.visible = false;
      scene.add(m);
      shardPool.push({
        mesh: m,
        velocity: new THREE.Vector3(),
        rotVel: new THREE.Vector3(),
      });
    }

    let shardsActive = false;
    let shardStartTime = 0;
    let activeShardCount = SHARD_COUNT;
    let activeShardDuration = SHATTER_DURATION;

    function spawnShards(origin: THREE.Vector3, heartScale: number, count: number = SHARD_COUNT, duration: number = SHATTER_DURATION) {
      shardsActive = true;
      shardStartTime = clock.getElapsedTime();
      activeShardCount = Math.min(count, shardPool.length);
      activeShardDuration = duration;
      for (let i = 0; i < activeShardCount; i++) {
        const s = shardPool[i];
        s.mesh.visible = true;

        s.mesh.position.set(
          origin.x + (Math.random() - 0.5) * heartScale * 0.8,
          origin.y + (Math.random() - 0.5) * heartScale * 0.8,
          origin.z + (Math.random() - 0.5) * heartScale * 0.4
        );

        const dir = new THREE.Vector3(
          Math.random() - 0.5,
          Math.random() - 0.5,
          Math.random() - 0.5
        ).normalize();
        s.velocity.copy(dir).multiplyScalar(1.0 + Math.random() * 2.0);
        s.rotVel.set(
          (Math.random() - 0.5) * 8,
          (Math.random() - 0.5) * 8,
          (Math.random() - 0.5) * 5
        );

        const ss = (0.3 + Math.random() * 0.5) * heartScale;
        s.mesh.scale.set(ss, ss, ss);

        const col = heartPalette[Math.floor(Math.random() * heartPalette.length)];
        (s.mesh.material as THREE.MeshStandardMaterial).color.copy(col);
        (s.mesh.material as THREE.MeshStandardMaterial).emissive.copy(col);
        (s.mesh.material as THREE.MeshStandardMaterial).opacity = 1;
        s.mesh.rotation.set(
          Math.random() * Math.PI * 2,
          Math.random() * Math.PI * 2,
          Math.random() * Math.PI * 2
        );
      }
    }

    function updateShards(dt: number, elapsed: number) {
      if (!shardsActive) return;
      const age = elapsed - shardStartTime;
      if (age > activeShardDuration) {
        shardsActive = false;
        for (let i = 0; i < activeShardCount; i++) shardPool[i].mesh.visible = false;
        return;
      }
      const t01 = age / activeShardDuration;
      for (let i = 0; i < activeShardCount; i++) {
        const s = shardPool[i];
        s.mesh.position.addScaledVector(s.velocity, dt);
        s.velocity.multiplyScalar(0.96);
        s.velocity.y -= dt * 0.8;
        s.mesh.rotation.x += s.rotVel.x * dt;
        s.mesh.rotation.y += s.rotVel.y * dt;
        s.mesh.rotation.z += s.rotVel.z * dt;
        const fadeStart = 0.35;
        const opacity =
          t01 < fadeStart ? 1 : 1 - (t01 - fadeStart) / (1 - fadeStart);
        (s.mesh.material as THREE.MeshStandardMaterial).opacity = Math.max(0, opacity);
        s.mesh.scale.multiplyScalar(1 - dt * 0.2);
      }
    }

    /* ---------- post-processing ---------- */
    const composer = new EffectComposer(renderer);
    composer.addPass(new RenderPass(scene, camera));
    const bloomEffect = new BloomEffect({
      intensity: 2.0,
      luminanceThreshold: 0.1,
      luminanceSmoothing: 0.8,
      kernelSize: KernelSize.LARGE,
    });
    composer.addPass(new EffectPass(camera, bloomEffect));

    /* ---------- interaction state ---------- */
    const raycaster = new THREE.Raycaster();
    const mouse = new THREE.Vector2();
    let hoveredIndex: number | null = null;
    let hoveredBigHeart = false;

    interface FloatingMsg {
      heartIdx: number;
      born: number;
      worldPos: THREE.Vector3;
      el: HTMLDivElement;
    }
    const floatingMsgs: FloatingMsg[] = [];

    function showFloatingMessage(idx: number, worldPos: THREE.Vector3, elapsed: number) {
      const el = document.createElement("div");
      el.className = "heart-label";
      el.textContent = heartData[idx].message;
      document.body.appendChild(el);
      requestAnimationFrame(() => el.classList.add("visible"));
      floatingMsgs.push({ heartIdx: idx, born: elapsed, worldPos: worldPos.clone(), el });
    }

    function updateMessages(elapsed: number) {
      for (let i = floatingMsgs.length - 1; i >= 0; i--) {
        const msg = floatingMsgs[i];
        if (elapsed - msg.born > MESSAGE_LIFETIME) {
          msg.el.classList.remove("visible");
          setTimeout(() => {
            if (msg.el.parentNode) msg.el.parentNode.removeChild(msg.el);
          }, 400);
          floatingMsgs.splice(i, 1);
          continue;
        }
        const proj = msg.worldPos.clone().project(camera);
        const sx = ((proj.x + 1) / 2) * window.innerWidth;
        const sy = ((-proj.y + 1) / 2) * window.innerHeight;
        if (proj.z > 1) {
          msg.el.style.display = "none";
        } else {
          msg.el.style.display = "";
          msg.el.style.left = `${sx}px`;
          msg.el.style.top = `${sy}px`;
        }
      }
    }

    /* ================================================================ */
    /*  MERGE / BIG HEART STATE MACHINE                                */
    /* ================================================================ */
    let popCount = 0;
    // phases: "normal" → "merging" → "bigHeart" → "bigPopped" → "proposal"
    let phase: "normal" | "merging" | "bigHeart" | "bigPopped" = "normal";
    let mergeStartTime = 0;
    let bigHeartAppearTime = 0;
    let bigHeartAlive = false;
    let bigPoppedTime = 0;
    let proposalTriggered = false;

    function startMerge(elapsed: number) {
      phase = "merging";
      mergeStartTime = elapsed;
      // kill all alive small hearts — store their current positions for lerp
      for (const d of heartData) {
        if (d.alive) {
          d.alive = false;
          d.deadTime = elapsed;
        }
      }
      // immediately clear all floating text so it doesn't interfere
      for (const msg of floatingMsgs) {
        msg.el.classList.remove("visible");
        if (msg.el.parentNode) msg.el.parentNode.removeChild(msg.el);
      }
      floatingMsgs.length = 0;
    }

    /* ---------- events ---------- */
    function onMouseMove(e: MouseEvent) {
      mouse.x = (e.clientX / window.innerWidth) * 2 - 1;
      mouse.y = -(e.clientY / window.innerHeight) * 2 + 1;
    }

    function onClick(e: MouseEvent) {
      if (phase === "bigPopped") return;
      if (proposalStageRef.current !== "hidden") return;

      const clickMouse = new THREE.Vector2(
        (e.clientX / window.innerWidth) * 2 - 1,
        -(e.clientY / window.innerHeight) * 2 + 1
      );
      raycaster.setFromCamera(clickMouse, camera);

      /* --- click on BIG HEART --- */
      if (phase === "bigHeart" && bigHeartAlive) {
        const bigHits = raycaster.intersectObject(bigHeart);
        if (bigHits.length > 0) {
          bigHeartAlive = false;
          bigHeart.visible = false;
          phase = "bigPopped";
          bigPoppedTime = clock.getElapsedTime();
          proposalTriggered = false;
          // big explosion
          spawnShards(new THREE.Vector3(0, 0, 0), BIG_HEART_SCALE * 2.5, BIG_HEART_SHARD_COUNT, 2.5);
          return;
        }
      }

      /* --- click on small hearts (normal phase) --- */
      if (phase !== "normal") return;

      const hits = raycaster.intersectObject(instanced);
      if (hits.length > 0 && hits[0].instanceId !== undefined) {
        const id = hits[0].instanceId;
        const d = heartData[id];
        if (!d.alive) return;

        const now = clock.getElapsedTime();
        const t = now + d.phase;
        const worldPos = new THREE.Vector3(
          d.basePos.x + Math.sin(t * 0.4) * 0.4,
          d.basePos.y + Math.sin(t * 0.5) * 0.5,
          d.basePos.z + Math.sin(t * 0.3) * 0.25
        );

        d.alive = false;
        d.deadTime = now;
        popCount++;

        spawnShards(worldPos, d.scale * 2);
        // only show floating message if we're still in normal phase
        if (popCount < POPS_TO_MERGE) {
          setTimeout(() => {
            if (phase === "normal") showFloatingMessage(id, worldPos, clock.getElapsedTime());
          }, 300);
        }

        // Trigger merge after N pops
        if (popCount >= POPS_TO_MERGE) {
          setTimeout(() => startMerge(clock.getElapsedTime()), 600);
        }
      }
    }

    let pointerDownPos = { x: 0, y: 0 };
    function onPointerDown(e: PointerEvent) {
      pointerDownPos = { x: e.clientX, y: e.clientY };
    }
    function onPointerUp(e: PointerEvent) {
      const dx = e.clientX - pointerDownPos.x;
      const dy = e.clientY - pointerDownPos.y;
      const dist = Math.sqrt(dx * dx + dy * dy);
      if (dist < 5) onClick(e as unknown as MouseEvent);
    }

    function onResize() {
      camera.aspect = window.innerWidth / window.innerHeight;
      camera.updateProjectionMatrix();
      renderer.setSize(window.innerWidth, window.innerHeight);
      composer.setSize(window.innerWidth, window.innerHeight);
    }

    window.addEventListener("mousemove", onMouseMove, { passive: true });
    renderer.domElement.addEventListener("pointerdown", onPointerDown);
    renderer.domElement.addEventListener("pointerup", onPointerUp);
    window.addEventListener("resize", onResize);

    /* ---------- animation loop ---------- */
    const clock = new THREE.Clock();
    let animId: number;
    let lastTime = 0;

    function animate() {
      animId = requestAnimationFrame(animate);
      const elapsed = clock.getElapsedTime();
      const dt = Math.min(elapsed - lastTime, 0.05);
      lastTime = elapsed;

      controls.update();

      const breathe = 1 + Math.sin(elapsed * 1.0) * 0.05;

      /* --- MERGING PHASE: fly all hearts toward center --- */
      if (phase === "merging") {
        const mergeT = Math.min((elapsed - mergeStartTime) / MERGE_DURATION, 1);
        // ease-in-out
        const ease = mergeT < 0.5
          ? 2 * mergeT * mergeT
          : 1 - Math.pow(-2 * mergeT + 2, 2) / 2;

        // shrink instanced hearts toward center
        for (let i = 0; i < HEART_COUNT; i++) {
          const d = heartData[i];
          const target = new THREE.Vector3(0, 0, 0);
          const pos = d.basePos.clone().lerp(target, ease);
          dummy.position.copy(pos);
          const shrink = d.scale * (1 - ease * 0.9);
          dummy.scale.set(shrink, shrink, shrink);
          dummy.rotation.set(
            elapsed * d.rotSpeed.x * 15,
            elapsed * d.rotSpeed.y * 15,
            elapsed * d.rotSpeed.z * 15
          );
          dummy.updateMatrix();
          instanced.setMatrixAt(i, dummy.matrix);
        }
        instanced.instanceMatrix.needsUpdate = true;

        // also pull glow particles toward center
        const glowPos = glowGeo.attributes.position as THREE.BufferAttribute;
        for (let i = 0; i < GLOW_PARTICLE_COUNT; i++) {
          glowPos.array[i * 3] = glowBasePositions[i * 3] * (1 - ease);
          glowPos.array[i * 3 + 1] = glowBasePositions[i * 3 + 1] * (1 - ease);
          glowPos.array[i * 3 + 2] = glowBasePositions[i * 3 + 2] * (1 - ease);
        }
        glowPos.needsUpdate = true;
        glowMat.opacity = 0.4 * (1 - ease * 0.7);

        // smoothly move camera to face center
        const camDist = camera.position.length();
        if (camDist > 40) {
          camera.position.lerp(new THREE.Vector3(0, 5, 35), 0.02);
          controls.target.lerp(new THREE.Vector3(0, 0, 0), 0.02);
        }

        if (mergeT >= 1) {
          // merge complete → show big heart
          phase = "bigHeart";
          bigHeartAppearTime = elapsed;
          bigHeartAlive = true;
          bigHeart.visible = true;
          bigHeartMat.opacity = 0;
          instanced.visible = false;
          glowPoints.visible = false;
        }
      }

      /* --- BIG HEART PHASE --- */
      if (phase === "bigHeart" && bigHeartAlive) {
        const age = elapsed - bigHeartAppearTime;
        // fade in
        bigHeartMat.opacity = Math.min(age / 1.0, 1);
        // gentle pulse
        const pulse = BIG_HEART_SCALE * (1 + Math.sin(elapsed * 2) * 0.06);
        bigHeart.scale.set(pulse, pulse, pulse);
        bigHeart.rotation.y = elapsed * 0.3;

        // slow auto-rotate
        controls.autoRotateSpeed = 0.8;

        // detect hover on big heart
        raycaster.setFromCamera(mouse, camera);
        const bigHits = raycaster.intersectObject(bigHeart);
        hoveredBigHeart = bigHits.length > 0;
      }

      /* --- NORMAL PHASE --- */
      if (phase === "normal") {
        glowMat.opacity = 0.25 + Math.sin(elapsed * 0.8) * 0.1;

        raycaster.setFromCamera(mouse, camera);
        const hits = raycaster.intersectObject(instanced);
        hoveredIndex =
          hits.length > 0 && hits[0].instanceId !== undefined
            ? hits[0].instanceId
            : null;

        for (let i = 0; i < HEART_COUNT; i++) {
          const d = heartData[i];
          const t = elapsed + d.phase;

          if (!d.alive) {
            dummy.position.copy(d.basePos);
            dummy.scale.set(0.001, 0.001, 0.001);
            dummy.updateMatrix();
            instanced.setMatrixAt(i, dummy.matrix);
            continue;
          }

          dummy.position.set(
            d.basePos.x + Math.sin(t * 0.4) * 0.4,
            d.basePos.y + Math.sin(t * 0.5) * 0.5,
            d.basePos.z + Math.sin(t * 0.3) * 0.25
          );
          dummy.rotation.x = t * d.rotSpeed.x * 5;
          dummy.rotation.y = t * d.rotSpeed.y * 5;
          dummy.rotation.z = t * d.rotSpeed.z * 5;

          let s = d.scale * breathe;
          if (i === hoveredIndex) s *= 1.4;
          dummy.scale.set(s, s, s);
          dummy.updateMatrix();
          instanced.setMatrixAt(i, dummy.matrix);
        }
        instanced.instanceMatrix.needsUpdate = true;
      }

      /* --- BIG POPPED PHASE: wait then show proposal --- */
      if (phase === "bigPopped" && !proposalTriggered && elapsed - bigPoppedTime > 0.8) {
        proposalTriggered = true;
        setProposalStage("ask");
      }

      updateShards(dt, elapsed);
      // only update floating messages during normal phase
      if (phase === "normal") {
        updateMessages(elapsed);
      }

      /* dynamic bloom */
      const dist = camera.position.length();
      const zoomT = THREE.MathUtils.clamp(1 - (dist - 5) / 150, 0, 1);
      bloomEffect.intensity = 1.6 + zoomT * 1.0;

      composer.render();
    }
    animate();

    /* cursor */
    const cursorLoop = setInterval(() => {
      if (phase === "bigHeart") {
        renderer.domElement.style.cursor = hoveredBigHeart ? "pointer" : "grab";
      } else {
        renderer.domElement.style.cursor =
          hoveredIndex !== null ? "pointer" : "grab";
      }
    }, 80);

    /* ---------- cleanup ---------- */
    return () => {
      cancelAnimationFrame(animId);
      clearInterval(cursorLoop);
      controls.dispose();
      window.removeEventListener("mousemove", onMouseMove);
      renderer.domElement.removeEventListener("pointerdown", onPointerDown);
      renderer.domElement.removeEventListener("pointerup", onPointerUp);
      window.removeEventListener("resize", onResize);
      for (const msg of floatingMsgs) {
        if (msg.el.parentNode) msg.el.parentNode.removeChild(msg.el);
      }
      heartGeo.dispose();
      heartMat.dispose();
      bigHeartGeo.dispose();
      bigHeartMat.dispose();
      starGeo.dispose();
      starMat.dispose();
      glowGeo.dispose();
      heartTex.dispose();
      glowMat.dispose();
      instanced.dispose();
      shardGeo.dispose();
      shardBaseMat.dispose();
      for (const s of shardPool) {
        (s.mesh.material as THREE.MeshStandardMaterial).dispose();
        scene.remove(s.mesh);
      }
      renderer.dispose();
      composer.dispose();
      if (container.contains(renderer.domElement)) {
        container.removeChild(renderer.domElement);
      }
    };
  }, []);

  useEffect(() => {
    if (cleanupRef.current) cleanupRef.current();
    cleanupRef.current = buildScene();
    return () => {
      if (cleanupRef.current) {
        cleanupRef.current();
        cleanupRef.current = null;
      }
    };
  }, [buildScene]);

  /* ================================================================ */
  /*  Valentine Proposal UI                                           */
  /* ================================================================ */
  return (
    <>
      <div ref={mountRef} className="heart-canvas" />

      {/* ----- PROPOSAL: "Can you be my Valentine?" ----- */}
      {proposalStage === "ask" && (
        <div className="proposal-overlay">
          <div className="proposal-card proposal-enter">
            <h1 className="proposal-title">Can you be my Valentine? 💕</h1>
            <div className="proposal-buttons">
              <button
                className="proposal-btn proposal-btn-yes"
                onClick={() => setProposalStage("celebration")}
              >
                Yes! 💖
              </button>
              <button
                className="proposal-btn proposal-btn-no"
                onClick={() => setProposalStage("said-no")}
              >
                No
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ----- SAID NO: guilt trip + only yes ----- */}
      {proposalStage === "said-no" && (
        <div className="proposal-overlay">
          <div className="proposal-card proposal-enter">
            <h2 className="proposal-subtitle">
              But you popped my heart...
            </h2>
            <p className="proposal-text">
              So you want to be my Valentine, right?
            </p>
            <div className="proposal-buttons">
              <button
                className="proposal-btn proposal-btn-yes"
                onClick={() => setProposalStage("celebration")}
              >
                Yes! 💖
              </button>
              <button
                className="proposal-btn proposal-btn-yes proposal-btn-also-yes"
                onClick={() => setProposalStage("celebration")}
              >
                Definitely Yes! 💝
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ----- CELEBRATION: final message ----- */}
      {proposalStage === "celebration" && (
        <div className="proposal-overlay">
          <div className="proposal-card proposal-enter celebration-card">
            <h1 className="celebration-title">
              I knew you&apos;d say yes!
            </h1>
            <p className="celebration-text">
              You just made my heart whole again 💕
              <br />
              Happy Valentine&apos;s Day, my love! 🌹
            </p>
            <div className="celebration-hearts">
              {Array.from("💖💕💗💝💞💘").map((h, i) => (
                <span key={i} className="float-heart" style={{ animationDelay: `${i * 0.3}s` }}>
                  {h}
                </span>
              ))}
            </div>
          </div>
        </div>
      )}
    </>
  );
}