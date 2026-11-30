import React, { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import {
  createPointCloudMaterial,
  POINT_CLOUD_CAMERA_FOV,
  POINT_CLOUD_CAMERA_SCALE,
  POINT_CLOUD_RENDER_FPS,
} from '../shaders/pointCloud';
import SpecimenAudio from '../audio/SpecimenAudio.jsx';
import { scanUrl } from '../lib/scanUrl';
import { SPLAT_REVEAL_DURATION_MS, createSplatReveal, easeInOutCubic, sampleHeightRange } from '../lib/splatReveal';

// Capa de rayos X: el Gaussian permanece debajo y cada máscara recorta
// una nube de puntos a escala completa, sin volver a centrar la flor.
function PointMaskLayer({ specimen, hoverTrail, viewerRef }) {
  const layerRef = useRef(null);
  const hoverTrailRef = useRef(hoverTrail);
  hoverTrailRef.current = hoverTrail;

  const alignCanvases = () => {
    const layer = layerRef.current;
    if (!layer) return;
    const fullWidth = layer.clientWidth;
    const fullHeight = layer.clientHeight;
    const canvas = layer.querySelector('[data-point-canvas="hover"]');
    if (!canvas) return;
    const trail = hoverTrailRef.current;
    if (!trail.length) {
      canvas.style.clipPath = 'inset(100% 0 0 0)';
      canvas.style.maskImage = 'none';
      canvas.style.webkitMaskImage = 'none';
      canvas.style.opacity = '0';
      canvas.style.filter = 'none';
      return;
    }
    const recentTrail = trail.slice(-9);
    const radialMasks = recentTrail.map((point, index) => {
      const freshness = (index + 1) / recentTrail.length;
      const radius = Math.min(Math.max(fullWidth * (0.045 + freshness * 0.025), 24), 42);
      const alpha = 0.18 + freshness * 0.8;
      return `radial-gradient(circle ${radius}px at ${point.x}% ${point.y}%, rgba(0, 0, 0, ${alpha}) 0%, rgba(0, 0, 0, ${alpha * 0.82}) 46%, rgba(0, 0, 0, ${alpha * 0.38}) 72%, rgba(0, 0, 0, 0) 100%)`;
    });
    const radialMask = radialMasks.join(', ');
    canvas.style.clipPath = 'none';
    canvas.style.maskImage = radialMask;
    canvas.style.webkitMaskImage = radialMask;
    canvas.style.maskComposite = 'add';
    canvas.style.webkitMaskComposite = 'source-over';
    canvas.style.opacity = '0.96';
    canvas.style.filter = 'none';
    canvas.style.mixBlendMode = 'screen';
  };

  useEffect(() => { window.requestAnimationFrame(alignCanvases); }, [hoverTrail]);

  useEffect(() => {
    let cancelled = false;
    let frameId = null;
    let geometry = null;
    let material = null;
    let resizeObserver = null;
    const renderers = [];
    const cameras = [];
    const specimenCenter = new THREE.Vector3(...specimen.center);
    let lastCameraSnapshot = null;
    let lastRenderTime = -Infinity;

    async function loadPointCloud() {
      try {
        const response = await fetch(scanUrl(specimen.pointsFile));
        if (!response.ok) throw new Error(`No se pudo abrir ${specimen.pointsFile}`);
        const bytes = await response.arrayBuffer();
        if (cancelled || !layerRef.current) return;
        const count = bytes.byteLength / 16;
        const data = new DataView(bytes);
        const positions = new Float32Array(count * 3);
        const colors = new Uint8Array(count * 3);
        for (let index = 0; index < count; index += 1) {
          const source = index * 16;
          positions[index * 3] = data.getFloat32(source, true) - specimen.center[0];
          positions[index * 3 + 1] = data.getFloat32(source + 4, true) - specimen.center[1];
          positions[index * 3 + 2] = data.getFloat32(source + 8, true) - specimen.center[2];
          colors[index * 3] = data.getUint8(source + 12);
          colors[index * 3 + 1] = data.getUint8(source + 13);
          colors[index * 3 + 2] = data.getUint8(source + 14);
        }
        geometry = new THREE.BufferGeometry();
        geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
        geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3, true));
        material = createPointCloudMaterial();

        const scene = new THREE.Scene();
        // Match the Spark camera's perspective so the hover cloud stays registered.
        const camera = new THREE.PerspectiveCamera(POINT_CLOUD_CAMERA_FOV, (layerRef.current.clientWidth || 1) / (layerRef.current.clientHeight || 1), 0.01, 100);
        camera.position.set(0, 0, specimen.cameraDistance * POINT_CLOUD_CAMERA_SCALE);
        camera.up.set(0, 1, 0);
        camera.lookAt(0, 0, 0);
        scene.add(new THREE.Points(geometry, material));
        const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
        renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.5));
        renderer.setClearColor(0x000000, 0);
        renderer.domElement.dataset.pointCanvas = 'hover';
        renderer.domElement.style.position = 'absolute';
        renderer.domElement.style.left = '0px';
        renderer.domElement.style.top = '0px';
        renderer.domElement.style.zIndex = '5';
        renderer.domElement.style.pointerEvents = 'none';
        renderer.domElement.style.opacity = '0';
        layerRef.current.appendChild(renderer.domElement);
        renderers.push(renderer);
        cameras.push({ renderer, camera, scene });

        const resize = () => {
          const width = layerRef.current?.clientWidth || 120;
          const height = layerRef.current?.clientHeight || 120;
          cameras.forEach(({ renderer, camera }) => {
            camera.aspect = width / height;
            camera.updateProjectionMatrix();
            renderer.setSize(width, height, false);
            renderer.domElement.style.width = `${width}px`;
            renderer.domElement.style.height = `${height}px`;
          });
          material.uniforms.uViewportHeight.value = height * Math.min(window.devicePixelRatio, 1.5);
          alignCanvases();
        };
        resizeObserver = new ResizeObserver(resize);
        resizeObserver.observe(layerRef.current);
        resize();
        const animate = () => {
          if (cancelled) return;
          const sourceCamera = viewerRef.current?.camera;
          if (sourceCamera) {
            const nextSnapshot = [
              sourceCamera.position.x, sourceCamera.position.y, sourceCamera.position.z,
              sourceCamera.quaternion.x, sourceCamera.quaternion.y, sourceCamera.quaternion.z, sourceCamera.quaternion.w,
              sourceCamera.fov, sourceCamera.zoom,
            ];
            const cameraChanged = !lastCameraSnapshot || nextSnapshot.some((value, index) => Math.abs(value - lastCameraSnapshot[index]) > 0.00001);
            const now = performance.now();
            const animationDue = now - lastRenderTime >= 1000 / POINT_CLOUD_RENDER_FPS;
            if (cameraChanged || animationDue) {
              material.uniforms.uTime.value = now * 0.001;
              cameras.forEach(({ renderer, camera, scene }) => {
                camera.position.copy(sourceCamera.position).sub(specimenCenter);
                camera.quaternion.copy(sourceCamera.quaternion);
                camera.fov = sourceCamera.fov || camera.fov;
                camera.zoom = sourceCamera.zoom || 1;
                camera.near = sourceCamera.near;
                camera.far = sourceCamera.far;
                camera.updateProjectionMatrix();
                renderer.render(scene, camera);
              });
              lastCameraSnapshot = nextSnapshot;
              lastRenderTime = now;
            }
          } else {
            cameras.forEach(({ renderer, camera, scene }) => renderer.render(scene, camera));
          }
          frameId = requestAnimationFrame(animate);
        };
        animate();
      } catch (error) {
        console.error('No se pudo preparar la nube de puntos en las máscaras', error);
      }
    }
    loadPointCloud();
    return () => {
      cancelled = true;
      if (frameId) cancelAnimationFrame(frameId);
      resizeObserver?.disconnect();
      renderers.forEach((renderer) => { renderer.dispose(); renderer.domElement.remove(); });
      geometry?.dispose();
      material?.dispose();
    };
  }, [specimen]);

  return <div className="point-mask-layer" ref={layerRef} aria-hidden="true" />;
}

export default function SplatViewer({ specimen, soundEnabled, onSoundEnabledChange, onReady, onExperience }) {
  // Carga el escaneo completo con Spark y comparte la cámara con rayos X y audio.
  // viewerRef se comparte con PointMaskLayer para sincronizar zoom y movimiento.
  const hostRef = useRef(null);
  const viewerRef = useRef(null);
  const [state, setState] = useState('idle');
  const [progress, setProgress] = useState(0);
  const [loadStatus, setLoadStatus] = useState('Preparando visor');
  const [retryKey, setRetryKey] = useState(0);
  const [hoverTrail, setHoverTrail] = useState([]);
  const onReadyRef = useRef(onReady);
  const onExperienceRef = useRef(onExperience);
  onReadyRef.current = onReady;
  onExperienceRef.current = onExperience;

  useEffect(() => {
    if (state === 'ready') onReadyRef.current?.();
  }, [state]);

  useEffect(() => {
    let cancelled = false;
    let dispose = () => {};
    async function load() {
      setState('loading');
      setProgress(0);
      setLoadStatus('Preparando visor');
      try {
        const { SparkRenderer, SplatMesh } = await import('@sparkjsdev/spark');
        if (cancelled) return;
        const host = hostRef.current;
        const scene = new THREE.Scene();
        const camera = new THREE.PerspectiveCamera(POINT_CLOUD_CAMERA_FOV, 1, 0.01, 100);
        camera.position.set(specimen.center[0], specimen.center[1], specimen.center[2] + specimen.cameraDistance);
        const renderer = new THREE.WebGLRenderer({ alpha: true });
        const canvas = renderer.domElement;
        const controls = new OrbitControls(camera, canvas);
        const spark = new SparkRenderer({ renderer });
        const resizeObserver = new ResizeObserver(resize);
        let splat;
        dispose = () => {
          resizeObserver.disconnect();
          renderer.setAnimationLoop(null);
          controls.dispose();
          splat?.dispose();
          spark.dispose();
          renderer.dispose();
          canvas.remove();
          viewerRef.current = null;
          dispose = () => {};
        };
        function resize() {
          const width = Math.max(1, host.clientWidth);
          const height = Math.max(1, host.clientHeight);
          camera.aspect = width / height;
          camera.updateProjectionMatrix();
          renderer.setSize(width, height, false);
        }
        renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.5));
        controls.target.set(...specimen.center);
        controls.enablePan = false;
        controls.enableDamping = true;
        controls.autoRotate = !window.matchMedia('(prefers-reduced-motion: reduce)').matches;
        controls.autoRotateSpeed = 0.55;
        // Avisa cuando la persona gira la flor con el cursor (el giro automático no cuenta).
        const azimuth = () => Math.atan2(camera.position.x - specimen.center[0], camera.position.z - specimen.center[2]);
        let gestureStart = null;
        controls.addEventListener('start', () => { gestureStart = azimuth(); });
        controls.addEventListener('end', () => {
          if (gestureStart === null) return;
          const turned = Math.abs(Math.atan2(Math.sin(azimuth() - gestureStart), Math.cos(azimuth() - gestureStart)));
          gestureStart = null;
          if (turned > 0.35) onExperienceRef.current?.('rotacion');
        });
        controls.update();
        resize();
        resizeObserver.observe(host);
        const reveal = await createSplatReveal();
        if (cancelled) return;
        splat = new SplatMesh({
          url: scanUrl(specimen.file),
          enableLod: false,
          objectModifier: reveal.modifier,
          onProgress: ({ loaded, total }) => {
            if (!cancelled && total) setProgress(Math.min(99, Math.round(100 * loaded / total)));
          },
        });
        scene.add(spark, splat);
        await splat.initialized;
        if (cancelled) return;
        if (splat.splats?.getNumSplats() !== specimen.splatCount) {
          throw new Error('La carga de Spark no coincide con el conteo del escaneo.');
        }
        const [minY, maxY] = sampleHeightRange(splat.splats);
        reveal.setRange(minY, maxY);
        const skipReveal = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
        reveal.setProgress(skipReveal ? 1 : 0);
        host.appendChild(canvas);
        viewerRef.current = { camera };
        // El revelado arranca tras el primer frame para no contar la carga en GPU.
        // El porcentaje en pantalla sigue a la aparición, no a la descarga.
        let revealStart = null;
        let revealDone = skipReveal;
        let shownPercent = skipReveal ? 100 : 0;
        renderer.setAnimationLoop(() => {
          controls.update();
          if (!revealDone && revealStart !== null) {
            const t = Math.min(1, (performance.now() - revealStart) / SPLAT_REVEAL_DURATION_MS);
            const eased = easeInOutCubic(t);
            reveal.setProgress(eased);
            splat.updateVersion();
            const percent = Math.round(eased * 100);
            if (!cancelled && percent !== shownPercent) {
              shownPercent = percent;
              setProgress(percent);
            }
            if (t >= 1) {
              revealDone = true;
              if (!cancelled) setState('ready');
            }
          }
          renderer.render(scene, camera);
          if (!revealDone && revealStart === null) revealStart = performance.now();
        });
        if (skipReveal) {
          setProgress(100);
          setState('ready');
        } else {
          // El mensaje con porcentaje solo aparece junto con los visuales.
          setProgress(0);
          setLoadStatus('Cargando flor');
          setState('revealing');
        }
      } catch (error) {
        if (cancelled) return;
        console.error(`No se pudo cargar ${specimen.name}`, error);
        dispose();
        setLoadStatus('No se pudo cargar el archivo');
        setState('error');
      }
    }
    load();
    return () => { cancelled = true; dispose(); };
  }, [specimen, retryKey]);

  const updateHoverPoint = (event) => {
    if (!hostRef.current) return;
    const bounds = hostRef.current.getBoundingClientRect();
    const nextPoint = {
      x: Math.max(0, Math.min(100, ((event.clientX - bounds.left) / bounds.width) * 100)),
      y: Math.max(0, Math.min(100, ((event.clientY - bounds.top) / bounds.height) * 100)),
    };
    setHoverTrail((current) => [...current, nextPoint].slice(-14));
  };

  return <>
    <div className={`viewer ${state === 'ready' ? 'is-ready' : ''}`} ref={hostRef} role="region" aria-label={`Gaussian Splat de ${specimen.name}`} onPointerMove={updateHoverPoint} onPointerLeave={() => setHoverTrail([])}>
      <span className="viewer-index">{specimen.number} / DALIA</span>
      <SpecimenAudio specimen={specimen} hostRef={hostRef} viewerRef={viewerRef} ready={state === 'ready'} enabled={soundEnabled} onEnabledChange={onSoundEnabledChange} />
      {state === 'ready' && <PointMaskLayer specimen={specimen} hoverTrail={hoverTrail} viewerRef={viewerRef} />}
      {state === 'loading' && <div className="viewer-prompt viewer-wait" role="status" aria-label="Descargando la flor"><i aria-hidden="true" /></div>}
      {state === 'revealing' && <div className="viewer-prompt" role="progressbar" aria-label="Cargando flor" aria-valuemin="0" aria-valuemax="100" aria-valuenow={progress}><strong>{loadStatus}</strong><span>{progress}%</span></div>}
      {state === 'error' && <div className="viewer-prompt is-error" role="alert"><strong>No se pudo abrir el archivo</strong><span>Comprueba la conexión o intenta cargar el espécimen de nuevo.</span><button type="button" onClick={() => setRetryKey((key) => key + 1)}>Reintentar carga</button></div>}
    </div>
  </>;
}


