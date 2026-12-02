/// <reference lib="webworker" />
self.onmessage = async (e: MessageEvent<{ buffer: ArrayBuffer }>) => {
  try {
    const m: any = await import('occt-import-js'),
      o = await (m.default || m)({
        locateFile: () => new URL('/occt-import-js.wasm', self.location.origin).toString(),
      }),
      r = o.ReadStepFile(new Uint8Array(e.data.buffer), {
        linearUnit: 'millimeter',
        linearDeflection: 0.15,
        angularDeflection: 0.6,
      });
    if (!r?.success) throw Error('STEP parser could not read this file');
    const meshes: any[] = [],
      transfer: Transferable[] = [];
    for (const x of r.meshes || []) {
      const positions = new Float32Array(x.attributes.position.array),
        normals = x.attributes.normal?.array
          ? new Float32Array(x.attributes.normal.array)
          : undefined,
        indices = new Uint32Array(x.index.array);
      // Per-face colours: triangle ranges [first, last] with an optional colour.
      const faces = (x.brep_faces || []).map((f: any) => ({
        first: f.first,
        last: f.last,
        color: f.color,
      }));
      meshes.push({ positions, normals, indices, color: x.color, faces });
      transfer.push(positions.buffer, indices.buffer);
      if (normals) transfer.push(normals.buffer);
    }
    self.postMessage({ ok: true, meshes }, transfer);
  } catch (x) {
    self.postMessage({ ok: false, error: x instanceof Error ? x.message : 'Parse failed' });
  }
};
export {};
