import { useEffect, useRef, useState } from 'react';
import * as T from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { GLTFExporter } from 'three/examples/jsm/exporters/GLTFExporter.js';
import { API, type F } from '../api';
// Cached preview file names. Bump the version when previews must be rebuilt: a model whose saved
// preview has an older name regenerates it from its STEP file the next time it is opened.
// v3: per-face colours, softer lighting, and colours used as the reader gives them (v2 previews
// had colours darkened by mistake).
const PREVIEW_GLB = 'preview_v3.glb';
const PREVIEW_PNG = 'thumbnail_v3.png';

export default function Viewer({
  modelId,
  files,
  reload,
}: {
  modelId: number;
  files: F[];
  reload: () => Promise<void>;
}) {
  const ref = useRef<HTMLDivElement>(null),
    [msg, setMsg] = useState(''),
    source = files.find((f) => f.role === 'source'),
    previews = files.filter((f) => f.role === 'preview' && f.original_name.endsWith('.glb')),
    // Use the current-version preview. An older one is only used when there is no STEP file to
    // rebuild from.
    glb = previews.find((f) => f.original_name === PREVIEW_GLB) ?? (source ? undefined : previews[0]);
  useEffect(() => {
    if (!ref.current) return;
    const h = ref.current;
    let w: Worker | undefined;
    const s = new T.Scene();
    s.background = new T.Color(0x080d15);
    const c = new T.PerspectiveCamera(45, 1, 0.01, 1e5),
      r = new T.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
    h.replaceChildren(r.domElement);
    const o = new OrbitControls(c, r.domElement);
    // Lighting tuned so faces show close to their true CAD colour: lit (top) faces about 92% of
    // the part colour, sides about 25% darker. (Previously pale parts were washed out to white.)
    s.add(new T.HemisphereLight(0xffffff, 0x334155, 1.4));
    const l = new T.DirectionalLight(0xffffff, 1.8);
    l.position.set(100, 150, 50); // off the diagonal, so front and side faces shade differently
    s.add(l);
    const fit = (x: T.Object3D) => {
      const b = new T.Box3().setFromObject(x),
        z = b.getSize(new T.Vector3()),
        q = b.getCenter(new T.Vector3()),
        m = Math.max(z.x, z.y, z.z) || 100;
      x.position.sub(q);
      c.position.set(m * 1.25, m * 0.85, m * 1.25);
      c.updateProjectionMatrix();
      o.target.set(0, 0, 0);
      o.update();
    };
    const up = async (b: Blob, n: string) => {
      const f = new FormData();
      f.append('role', 'preview');
      f.append('upload', b, n);
      await fetch(`${API}/models/${modelId}/files`, { method: 'POST', body: f });
    };
    (async () => {
      try {
        if (glb) {
          setMsg('Loading saved preview...');
          const g = await new GLTFLoader().loadAsync(`${API}/files/${glb.id}`);
          s.add(g.scene);
          fit(g.scene);
          setMsg('');
          return;
        }
        if (!source) {
          setMsg('Upload a STEP/STP source file to generate a preview.');
          return;
        }
        setMsg('Parsing STEP in background...');
        const buffer = await (await fetch(`${API}/files/${source.id}`)).arrayBuffer();
        const ms: any[] = await new Promise((ok, no) => {
          w = new Worker(new URL('../workers/step.worker.ts', import.meta.url), { type: 'module' });
          w.onmessage = (e: any) => (e.data.ok ? ok(e.data.meshes) : no(Error(e.data.error)));
          w.postMessage({ buffer }, [buffer]);
        });
        const g = new T.Group();
        for (const m of ms) {
          const x = new T.BufferGeometry();
          x.setAttribute('position', new T.BufferAttribute(m.positions, 3));
          m.normals
            ? x.setAttribute('normal', new T.BufferAttribute(m.normals, 3))
            : x.computeVertexNormals();
          x.setIndex(new T.BufferAttribute(m.indices, 1));
          // Colours from the STEP reader (occt-import-js) are already linear RGB, which is what
          // three.js expects, so they are used as-is. Each face may override the body colour.
          const material = (rgb?: number[]) =>
            new T.MeshStandardMaterial({
              color: rgb ? new T.Color(rgb[0], rgb[1], rgb[2]) : new T.Color(0xcbd5e1),
              roughness: 0.7,
              side: T.DoubleSide,
            });
          const materials = [material(m.color)];
          const byColour = new Map<string, number>();
          let start = 0,
            current = 0;
          // Group consecutive triangles that share a colour (3 indices per triangle).
          for (const f of m.faces as { first: number; last: number; color: number[] | null }[]) {
            let idx = 0;
            if (f.color) {
              const key = f.color.join(',');
              if (!byColour.has(key)) byColour.set(key, materials.push(material(f.color)) - 1);
              idx = byColour.get(key)!;
            }
            if (idx !== current) {
              if (f.first > start) x.addGroup(start * 3, (f.first - start) * 3, current);
              start = f.first;
              current = idx;
            }
          }
          const triangles = m.indices.length / 3;
          if (materials.length === 1) g.add(new T.Mesh(x, materials[0]));
          else {
            if (triangles > start) x.addGroup(start * 3, (triangles - start) * 3, current);
            g.add(new T.Mesh(x, materials));
          }
        }
        s.add(g);
        fit(g);
        setMsg('Creating cached preview...');
        const a = await new Promise<ArrayBuffer>((ok, no) =>
          new GLTFExporter().parse(g, (x) => (x instanceof ArrayBuffer ? ok(x) : no(Error())), no, {
            binary: true,
          }),
        );
        await up(new Blob([a]), PREVIEW_GLB);
        r.render(s, c);
        const png = await new Promise<Blob>((ok, no) =>
          r.domElement.toBlob((x) => (x ? ok(x) : no(Error())), 'image/png'),
        );
        await up(png, PREVIEW_PNG);
        await reload();
        setMsg('');
      } catch (e) {
        setMsg(e instanceof Error ? e.message : 'Viewer error');
      }
    })();
    const rs = () => {
      r.setSize(h.clientWidth, h.clientHeight, false);
      c.aspect = h.clientWidth / h.clientHeight;
      c.updateProjectionMatrix();
    };
    const ro = new ResizeObserver(rs);
    ro.observe(h);
    rs();
    let id = 0;
    const loop = () => {
      o.update();
      r.render(s, c);
      id = requestAnimationFrame(loop);
    };
    loop();
    return () => {
      w?.terminate();
      cancelAnimationFrame(id);
      ro.disconnect();
      o.dispose();
      r.dispose();
    };
  }, [modelId, source?.id, glb?.id]);
  return (
    <div className="viewer">
      <div className="canvas" ref={ref} />
      {msg && <div className="viewerMessage">{msg}</div>}
    </div>
  );
}
