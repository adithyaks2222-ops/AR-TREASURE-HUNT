import { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { AlertTriangle, PawPrint } from 'lucide-react';

let cachedManifestPromise = null;

const loadAnimalManifest = () => {
  if (!cachedManifestPromise) {
    cachedManifestPromise = fetch('/models/animals/manifest.json')
      .then((res) => (res.ok ? res.json() : null))
      .catch(() => null);
  }
  return cachedManifestPromise;
};

const disposeMaterialTextures = (material) => {
  if (!material) return;
  for (const value of Object.values(material)) {
    if (value && typeof value === 'object' && value.isTexture) {
      value.dispose();
    }
  }
  material.dispose();
};

const ANIMATION_LABELS = [
  { key: 'idle', label: 'Idle' },
  { key: 'walk', label: 'Walk' },
  { key: 'run', label: 'Run' },
  { key: 'encounter', label: 'Encounter' },
  { key: 'catch', label: 'Catch' },
  { key: 'success', label: 'Success' },
];

const AnimalRenderer = ({ animal, initialAnimation = 'idle' }) => {
  const mountRef = useRef(null);
  const mixerRef = useRef(null);
  const actionsRef = useRef({});
  const activeActionRef = useRef(null);

  const [loadState, setLoadState] = useState('LOADING');
  const [errorDetail, setErrorDetail] = useState('');
  const [availableStates, setAvailableStates] = useState([]);
  const [activeAnim, setActiveAnim] = useState(initialAnimation);

  const playAnimationState = (stateKey) => {
    const nextAction = actionsRef.current[stateKey];
    if (!nextAction) return;

    const prevAction = activeActionRef.current;
    if (prevAction && prevAction !== nextAction) {
      prevAction.fadeOut(0.2);
    }
    nextAction.reset().fadeIn(0.2).play();
    activeActionRef.current = nextAction;
    setActiveAnim(stateKey);
  };

  const animalCode = animal?.code;
  const animalModelPath = animal?.modelAssetPath;
  const animalName = animal?.name;

  useEffect(() => {
    if (!animalCode && !animalModelPath) return undefined;
    if (!mountRef.current) return undefined;

    const container = mountRef.current;
    const width = container.clientWidth || 320;
    const height = 260;

    setLoadState('LOADING');
    setErrorDetail('');
    setAvailableStates([]);
    actionsRef.current = {};
    activeActionRef.current = null;

    const scene = new THREE.Scene();
    scene.background = new THREE.Color(0xf8fafc);

    const camera = new THREE.PerspectiveCamera(45, width / height, 0.1, 100);
    camera.position.set(0, 1.2, 3.2);

    const renderer = new THREE.WebGLRenderer({ antialias: true });
    renderer.setSize(width, height);
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    container.innerHTML = '';
    container.appendChild(renderer.domElement);

    const ambientLight = new THREE.AmbientLight(0xffffff, 1.15);
    scene.add(ambientLight);
    const dirLight = new THREE.DirectionalLight(0xffffff, 1.45);
    dirLight.position.set(3, 5, 4);
    scene.add(dirLight);

    const clock = new THREE.Clock();
    let mixer = null;
    let modelRoot = null;
    let frameId = null;
    let cancelled = false;

    const initModel = async () => {
      const manifest = await loadAnimalManifest();
      if (cancelled) return;

      const manifestEntry =
        animalCode && manifest?.animals ? manifest.animals[animalCode] : null;
      const resolvedPath =
        manifestEntry?.status === 'AVAILABLE' && manifestEntry.modelPath
          ? manifestEntry.modelPath
          : manifestEntry?.status === 'MISSING'
            ? null
            : animalModelPath;

      if (!resolvedPath) {
        setLoadState('MISSING_ASSET');
        setErrorDetail(
          manifestEntry?.missingReason ||
            `No 3D model asset is available for ${animalName || animalCode || 'this animal'}.`
        );
        return;
      }

      const probe = await fetch(resolvedPath, { method: 'GET' }).catch(() => null);
      const contentType = probe?.headers?.get('content-type') || '';
      if (!probe || !probe.ok || contentType.includes('text/html')) {
        if (!cancelled) {
          setLoadState('MISSING_ASSET');
          setErrorDetail(
            `3D model asset "${resolvedPath}" could not be loaded for ${animalName || 'animal'}.`
          );
        }
        return;
      }

      const loader = new GLTFLoader();
      loader.load(
        resolvedPath,
        (gltf) => {
          if (cancelled) return;
          modelRoot = gltf.scene;

          const box = new THREE.Box3().setFromObject(modelRoot);
          const size = new THREE.Vector3();
          box.getSize(size);
          const maxDim = Math.max(size.x, size.y, size.z, 0.001);
          const scale = 1.6 / maxDim;
          modelRoot.scale.setScalar(scale);

          const center = new THREE.Vector3();
          box.getCenter(center);
          modelRoot.position.sub(center.multiplyScalar(scale));
          scene.add(modelRoot);

          const clips = gltf.animations || [];
          if (clips.length > 0) {
            mixer = new THREE.AnimationMixer(modelRoot);
            mixerRef.current = mixer;

            const stateMap = {};
            const animConfig = manifestEntry?.animations || {};
            for (const { key } of ANIMATION_LABELS) {
              const targetClipName = animConfig[key];
              const clip = targetClipName
                ? clips.find((c) => c.name === targetClipName)
                : null;
              if (clip) {
                stateMap[key] = mixer.clipAction(clip);
              }
            }

            const validKeys = Object.keys(stateMap);
            if (validKeys.length === 0) {
              stateMap.idle = mixer.clipAction(clips[0]);
              validKeys.push('idle');
            }

            actionsRef.current = stateMap;
            setAvailableStates(validKeys);

            const startKey = stateMap[initialAnimation]
              ? initialAnimation
              : stateMap.idle
                ? 'idle'
                : validKeys[0];
            stateMap[startKey].play();
            activeActionRef.current = stateMap[startKey];
            setActiveAnim(startKey);
          }

          setLoadState('LOADED');
        },
        undefined,
        () => {
          if (cancelled) return;
          setLoadState('MISSING_ASSET');
          setErrorDetail(
            `3D model asset "${resolvedPath}" could not be parsed for ${animalName || 'animal'}.`
          );
        }
      );
    };

    initModel();

    const animate = () => {
      frameId = requestAnimationFrame(animate);
      const delta = clock.getDelta();
      if (mixer) mixer.update(delta);
      if (modelRoot) modelRoot.rotation.y += 0.006;
      renderer.render(scene, camera);
    };
    animate();

    const handleResize = () => {
      if (!mountRef.current) return;
      const w = mountRef.current.clientWidth || 320;
      camera.aspect = w / height;
      camera.updateProjectionMatrix();
      renderer.setSize(w, height);
    };
    window.addEventListener('resize', handleResize);

    return () => {
      cancelled = true;
      window.removeEventListener('resize', handleResize);
      if (frameId !== null) cancelAnimationFrame(frameId);
      if (mixer) mixer.stopAllAction();
      mixerRef.current = null;
      actionsRef.current = {};
      activeActionRef.current = null;

      scene.traverse((obj) => {
        if (obj.geometry) obj.geometry.dispose();
        if (obj.material) {
          if (Array.isArray(obj.material)) {
            obj.material.forEach(disposeMaterialTextures);
          } else {
            disposeMaterialTextures(obj.material);
          }
        }
      });

      renderer.dispose();
      container.innerHTML = '';
    };
  }, [animalCode, animalModelPath, animalName, initialAnimation]);

  if (!animal) return null;

  return (
    <div className="rounded-lg border border-slate-200 bg-white p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <PawPrint className="h-4 w-4 text-teal-700" />
          <h3 className="text-sm font-semibold text-slate-900">
            3D Encounter · {animal.name}
          </h3>
        </div>
        <span className="text-xs font-medium text-slate-500">
          {loadState === 'LOADING'
            ? 'Loading GLB...'
            : loadState === 'LOADED'
              ? 'Model Ready'
              : 'Asset Missing'}
        </span>
      </div>

      {loadState === 'MISSING_ASSET' ? (
        <div className="mt-3 flex items-start gap-2 rounded-md border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
          <div>
            <p className="font-semibold">Missing 3D Model Asset</p>
            <p className="mt-0.5">{errorDetail}</p>
          </div>
        </div>
      ) : (
        <>
          <div
            ref={mountRef}
            className="mt-3 h-[260px] w-full overflow-hidden rounded-md border border-slate-200 bg-slate-50"
          />
          {availableStates.length > 0 && (
            <div className="mt-2.5 flex flex-wrap gap-1.5">
              {ANIMATION_LABELS.filter((item) => availableStates.includes(item.key)).map(
                (item) => (
                  <button
                    key={item.key}
                    type="button"
                    onClick={() => playAnimationState(item.key)}
                    className={`rounded border px-2 py-1 text-xs font-medium transition-colors ${
                      activeAnim === item.key
                        ? 'border-teal-700 bg-teal-700 text-white'
                        : 'border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100'
                    }`}
                  >
                    {item.label}
                  </button>
                )
              )}
            </div>
          )}
        </>
      )}
    </div>
  );
};

export default AnimalRenderer;
