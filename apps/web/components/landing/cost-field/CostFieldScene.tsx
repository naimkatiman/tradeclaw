'use client';

/**
 * CostFieldScene — every resolved sized trade as one point in a 3D plot.
 *
 * Each axis carries data: left to right is trade order, height is the trade's
 * R-multiple, depth is the asset class. Dots move between gross R and net R
 * (gross minus the trade's modeled round-trip fees and slippage). Data comes
 * from /api/research/cost-field; values are only clamped for display
 * (±DISPLAY_R_CLAMP on height), and the note under the plot says so.
 *
 * Budget per DESIGN.md: vanilla three, DPR ≤ 2, one Points draw, frames only
 * while something changes, full dispose on unmount. Nothing moves by itself.
 */

import { useEffect, useRef } from 'react';
import * as THREE from 'three';
import { CLASS_LABELS, formatDay, type CostFieldData } from './cost-series';

export type CostFieldMode = 'gross' | 'net';

interface CostFieldSceneProps {
  data: CostFieldData;
  mode: CostFieldMode;
  reducedMotion: boolean;
}

/** Display-only clamp so a single outlier doesn't flatten the plot. */
const DISPLAY_R_CLAMP = 4;
const HEIGHT_PER_R = 0.95;
const FIELD_WIDTH = 22;
const LANE_SPACING = 4;
const TRANSITION_MS = 200;
const DEFAULT_YAW = -0.42;

/** Deterministic per-index spread inside a lane, stable across mounts. */
function spread(i: number): number {
  const x = Math.sin(i * 127.1 + 311.7) * 43758.5453;
  return (x - Math.floor(x)) * 2 - 1;
}

const VERTEX_SHADER = /* glsl */ `
  attribute float grossY;
  attribute float netY;
  uniform float uMix;
  uniform float uPixelRatio;
  varying float vY;
  void main() {
    vec3 p = position;
    p.y = mix(grossY, netY, uMix);
    vY = p.y;
    vec4 mv = modelViewMatrix * vec4(p, 1.0);
    gl_Position = projectionMatrix * mv;
    gl_PointSize = clamp((uPixelRatio * 58.0) / -mv.z, 1.5, 5.0 * uPixelRatio);
  }
`;

const FRAGMENT_SHADER = /* glsl */ `
  precision mediump float;
  uniform vec3 uUp;
  uniform vec3 uDown;
  varying float vY;
  void main() {
    if (length(gl_PointCoord - 0.5) > 0.5) discard;
    gl_FragColor = vec4(vY > 0.0 ? uUp : uDown, 0.8);
  }
`;

export function CostFieldScene({ data, mode, reducedMotion }: CostFieldSceneProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const modeRef = useRef(mode);
  const reducedRef = useRef(reducedMotion);
  const kickRef = useRef<() => void>(() => {});

  useEffect(() => {
    modeRef.current = mode;
    reducedRef.current = reducedMotion;
    kickRef.current();
  }, [mode, reducedMotion]);

  useEffect(() => {
    const container = containerRef.current;
    if (!container || data.t.length === 0) return;

    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
    } catch {
      return; // The shell probes WebGL first and offers the flat charts.
    }

    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    renderer.setPixelRatio(dpr);
    renderer.domElement.style.display = 'block';
    renderer.domElement.style.width = '100%';
    renderer.domElement.style.height = '100%';
    container.appendChild(renderer.domElement);

    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(38, 1, 0.1, 120);

    const n = data.t.length;
    const positions = new Float32Array(n * 3);
    const grossY = new Float32Array(n);
    const netY = new Float32Array(n);
    const height = (r: number) =>
      Math.max(-DISPLAY_R_CLAMP, Math.min(DISPLAY_R_CLAMP, r)) * HEIGHT_PER_R;

    for (let i = 0; i < n; i++) {
      positions[i * 3] = (n === 1 ? 0.5 : i / (n - 1)) * FIELD_WIDTH - FIELD_WIDTH / 2;
      positions[i * 3 + 2] = (data.cls[i] - 1) * LANE_SPACING + spread(i) * 1.3;
      grossY[i] = height(data.grossR[i]);
      netY[i] = height(data.grossR[i] - data.costR[i]);
    }

    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    geometry.setAttribute('grossY', new THREE.BufferAttribute(grossY, 1));
    geometry.setAttribute('netY', new THREE.BufferAttribute(netY, 1));

    const material = new THREE.ShaderMaterial({
      vertexShader: VERTEX_SHADER,
      fragmentShader: FRAGMENT_SHADER,
      transparent: true,
      depthWrite: false,
      uniforms: {
        uMix: { value: modeRef.current === 'net' ? 1 : 0 },
        uPixelRatio: { value: dpr },
        uUp: { value: new THREE.Color('#10b981') },
        uDown: { value: new THREE.Color('#f43f5e') },
      },
    });
    const points = new THREE.Points(geometry, material);
    points.frustumCulled = false;
    scene.add(points);

    // Axes: the zero plane, one lane per asset class, and a height scale.
    // They follow the theme, so a theme switch rebuilds them.
    let axes: THREE.Group | null = null;
    const disposeAxes = () => {
      if (!axes) return;
      scene.remove(axes);
      axes.traverse((object) => {
        if (object instanceof THREE.Sprite) {
          object.material.map?.dispose();
          object.material.dispose();
        } else if (object instanceof THREE.LineSegments) {
          object.geometry.dispose();
          (object.material as THREE.Material).dispose();
        }
      });
      axes = null;
    };

    const buildAxes = () => {
      disposeAxes();
      const styles = getComputedStyle(container);
      const ink = styles.getPropertyValue('--foreground').trim() || '#eef2f3';
      const font = styles.fontFamily;
      const group = new THREE.Group();
      const halfX = FIELD_WIDTH / 2 + 0.6;
      const halfZ = LANE_SPACING * 1.5;
      const top = DISPLAY_R_CLAMP * HEIGHT_PER_R;

      const lines = (vertices: number[], opacity: number) => {
        const g = new THREE.BufferGeometry();
        g.setAttribute('position', new THREE.Float32BufferAttribute(vertices, 3));
        group.add(
          new THREE.LineSegments(
            g,
            new THREE.LineBasicMaterial({ color: ink, transparent: true, opacity, depthWrite: false }),
          ),
        );
      };
      const lanes: number[] = [];
      for (let k = -1.5; k <= 1.5; k += 1) {
        lanes.push(-halfX, 0, k * LANE_SPACING, halfX, 0, k * LANE_SPACING);
      }
      for (let k = 0; k <= 4; k++) {
        const px = -halfX + (halfX * 2 * k) / 4;
        lanes.push(px, 0, -halfZ, px, 0, halfZ);
      }
      lines(lanes, 0.42);
      const scale: number[] = [-halfX, -top, -halfZ, -halfX, top, -halfZ];
      for (const r of [-4, -2, 2, 4]) {
        scale.push(-halfX, r * HEIGHT_PER_R, -halfZ, halfX, r * HEIGHT_PER_R, -halfZ);
      }
      lines(scale, 0.2);

      const label = (text: string, px: number, py: number, pz: number, align: number) => {
        const canvas = document.createElement('canvas');
        const ctx = canvas.getContext('2d');
        if (!ctx) return;
        const size = 44;
        ctx.font = `500 ${size}px ${font}`;
        canvas.width = Math.ceil(ctx.measureText(text).width) + 8;
        canvas.height = Math.round(size * 1.4);
        ctx.font = `500 ${size}px ${font}`;
        ctx.fillStyle = ink;
        ctx.textBaseline = 'middle';
        ctx.fillText(text, 4, canvas.height / 2);
        const texture = new THREE.CanvasTexture(canvas);
        texture.colorSpace = THREE.SRGBColorSpace;
        const sprite = new THREE.Sprite(
          new THREE.SpriteMaterial({ map: texture, transparent: true, depthTest: false }),
        );
        const unit = 0.98 / canvas.height;
        sprite.scale.set(canvas.width * unit, canvas.height * unit, 1);
        sprite.center.set(align, 0.5);
        sprite.position.set(px, py, pz);
        group.add(sprite);
      };
      CLASS_LABELS.forEach((name, k) => label(name, halfX + 0.4, 0, (k - 1) * LANE_SPACING, 0));
      label('+4R', -halfX - 0.3, top, -halfZ, 1);
      label('0R', -halfX - 0.3, 0, -halfZ, 1);
      label('−4R', -halfX - 0.3, -top, -halfZ, 1);
      label(formatDay(data.t[0]), -halfX, -0.9, halfZ + 0.4, 0);
      label(formatDay(data.t[n - 1]), halfX, -0.9, halfZ + 0.4, 1);

      axes = group;
      scene.add(group);
    };

    let yaw = DEFAULT_YAW;
    let raf = 0;
    let goal = modeRef.current === 'net' ? 1 : 0;
    let startMix = goal;
    let startTime = 0;

    function draw(now: number) {
      raf = 0;
      const target = modeRef.current === 'net' ? 1 : 0;
      if (target !== goal) {
        startMix = material.uniforms.uMix.value;
        startTime = now;
        goal = target;
      }
      const progress = reducedRef.current ? 1 : Math.min(1, (now - startTime) / TRANSITION_MS);
      material.uniforms.uMix.value = startMix + (goal - startMix) * progress;
      // Narrow plates step back so every axis label stays inside the frame.
      const distance = 25 * Math.max(1, 1.55 / camera.aspect);
      camera.position.set(Math.sin(yaw) * distance, distance * 0.3, Math.cos(yaw) * distance);
      camera.lookAt(0.6, -0.3, 0);
      renderer.render(scene, camera);
      if (progress < 1) kick();
    }
    function kick() {
      if (!raf) raf = requestAnimationFrame(draw);
    }
    kickRef.current = kick;

    const resize = () => {
      const w = container.clientWidth;
      const h = container.clientHeight;
      if (w === 0 || h === 0) return;
      renderer.setSize(w, h, false);
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      kick();
    };
    buildAxes();
    resize();
    const resizeObserver = new ResizeObserver(resize);
    resizeObserver.observe(container);
    const themeObserver = new MutationObserver(() => {
      buildAxes();
      kick();
    });
    themeObserver.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ['class'],
    });

    const turn = (delta: number) => {
      yaw = Math.max(-1.25, Math.min(1.25, yaw + delta));
      kick();
    };
    let dragX: number | null = null;
    const onDown = (event: PointerEvent) => {
      dragX = event.clientX;
      container.setPointerCapture(event.pointerId);
    };
    const onMove = (event: PointerEvent) => {
      if (dragX === null) return;
      turn((dragX - event.clientX) * 0.006);
      dragX = event.clientX;
    };
    const onUp = () => {
      dragX = null;
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'ArrowLeft') turn(-0.12);
      else if (event.key === 'ArrowRight') turn(0.12);
      else if (event.key === 'Home') {
        yaw = DEFAULT_YAW;
        kick();
      } else return;
      event.preventDefault();
    };
    container.addEventListener('pointerdown', onDown);
    container.addEventListener('pointermove', onMove);
    container.addEventListener('pointerup', onUp);
    container.addEventListener('pointercancel', onUp);
    container.addEventListener('keydown', onKey);

    return () => {
      if (raf) cancelAnimationFrame(raf);
      kickRef.current = () => {};
      container.removeEventListener('pointerdown', onDown);
      container.removeEventListener('pointermove', onMove);
      container.removeEventListener('pointerup', onUp);
      container.removeEventListener('pointercancel', onUp);
      container.removeEventListener('keydown', onKey);
      resizeObserver.disconnect();
      themeObserver.disconnect();
      disposeAxes();
      geometry.dispose();
      material.dispose();
      renderer.dispose();
      container.removeChild(renderer.domElement);
    };
  }, [data]);

  return (
    <div
      ref={containerRef}
      tabIndex={0}
      className="absolute inset-0 cursor-grab touch-pan-y active:cursor-grabbing"
      role="img"
      aria-label={`3D plot of ${data.t.length} resolved trades ${mode === 'net' ? 'after' : 'before'} modeled fees and slippage. Left to right is trade order, height is the result in R, depth is the asset class. Left and right arrow keys turn it.`}
    />
  );
}
