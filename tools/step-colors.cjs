// Read-only: report where a STEP file stores its colours, using the same reader as the
// Model Vault 3D viewer (occt-import-js). Nothing is changed.
//
// Usage, from the CAD_Vault folder (needs frontend\node_modules, i.e. after npm ci):
//   node tools\step-colors.cjs "C:\path\to\part.step" ["C:\path\to\another.step" ...]
// Add --parts to also list every part (body) with its body colour and face colours:
//   node tools\step-colors.cjs --parts "C:\path\to\assembly.step"
const fs = require('fs');
const path = require('path');

const showParts = process.argv.includes('--parts');
const files = process.argv.slice(2).filter((a) => a !== '--parts');
if (!files.length) {
  console.log('Usage: node tools\\step-colors.cjs <file.step> [more files...]');
  process.exit(1);
}
const occtPath = path.join(__dirname, '..', 'frontend', 'node_modules', 'occt-import-js', 'dist', 'occt-import-js.js');

require(occtPath)().then((occt) => {
  for (const f of files) {
    const data = fs.readFileSync(f);
    // STEP header: which application protocol (AP203 has no colours; AP214/AP242 can).
    const schema = (/FILE_SCHEMA\s*\(\s*\(\s*'([^']+)'/i.exec(data.toString('latin1', 0, 20000)) || [])[1] || 'unknown';
    const r = occt.ReadStepFile(new Uint8Array(data), null);
    if (!r.success) { console.log(`\n${f}\n  could not be read`); continue; }
    let bodyColoured = 0, faces = 0, faceColoured = 0;
    const colours = new Set();
    // The reader gives linear RGB; convert to normal (sRGB) colours, as SolidWorks shows them.
    const toSrgb = (v) => (v <= 0.0031308 ? 12.92 * v : 1.055 * Math.pow(v, 1 / 2.4) - 0.055);
    const hex = (c) => '#' + c.map((v) => Math.round(Math.min(1, toSrgb(v)) * 255).toString(16).padStart(2, '0')).join('');
    for (const m of r.meshes) {
      if (m.color) { bodyColoured++; colours.add(hex(m.color)); }
      for (const bf of m.brep_faces || []) { faces++; if (bf.color) { faceColoured++; colours.add(hex(bf.color)); } }
    }
    let verdict;
    if (!colours.size) verdict = 'NO COLOURS in the file: re-export from SolidWorks as STEP AP214 or AP242 with appearances included.';
    else if (faceColoured && faceColoured >= faces / 2) verdict = 'Colours are stored mostly PER FACE (the viewer shows these).';
    else if (faceColoured) verdict = 'Per-body colours plus some per-face colours (the viewer shows both).';
    else verdict = 'Colours are stored PER BODY (the viewer shows these).';
    console.log(`\n${f}\n  STEP schema: ${schema}\n  bodies: ${r.meshes.length} (${bodyColoured} with a body colour)` +
      `\n  faces: ${faces} (${faceColoured} with a face colour)\n  colours found: ${[...colours].join(' ') || 'none'}\n  => ${verdict}`);
    if (showParts) {
      // One line per distinct part: how many copies, body colour, and any face colours.
      const parts = new Map();
      for (const m of r.meshes) {
        const faceCols = {};
        for (const bf of m.brep_faces || []) if (bf.color) faceCols[hex(bf.color)] = (faceCols[hex(bf.color)] || 0) + 1;
        const key = `${m.name || '(no name)'}|${m.color ? hex(m.color) : 'none'}|${JSON.stringify(faceCols)}`;
        const e = parts.get(key) || { name: m.name || '(no name)', body: m.color ? hex(m.color) : 'none', faceCols, faces: (m.brep_faces || []).length, copies: 0 };
        e.copies++;
        parts.set(key, e);
      }
      console.log('  parts (name | copies | body colour | face colours):');
      for (const e of [...parts.values()].sort((a, b) => a.name.localeCompare(b.name))) {
        const fc = Object.entries(e.faceCols).map(([c, n]) => `${c} on ${n}/${e.faces} faces`).join(', ') || '-';
        console.log(`    ${e.name.slice(0, 60).padEnd(60)} | x${String(e.copies).padEnd(3)} | ${e.body.padEnd(7)} | ${fc}`);
      }
    }
  }
});
