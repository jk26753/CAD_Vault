// Read-only: report where a STEP file stores its colours, using the same reader as the
// Model Vault 3D viewer (occt-import-js). Nothing is changed.
//
// Usage, from the CAD_Vault folder (needs frontend\node_modules, i.e. after npm ci):
//   node tools\step-colors.cjs "C:\path\to\part.step" ["C:\path\to\another.step" ...]
const fs = require('fs');
const path = require('path');

const files = process.argv.slice(2);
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
    const hex = (c) => '#' + c.map((v) => Math.round(v * 255).toString(16).padStart(2, '0')).join('');
    for (const m of r.meshes) {
      if (m.color) { bodyColoured++; colours.add(hex(m.color)); }
      for (const bf of m.brep_faces || []) { faces++; if (bf.color) { faceColoured++; colours.add(hex(bf.color)); } }
    }
    let verdict;
    if (!colours.size) verdict = 'NO COLOURS in the file: re-export from SolidWorks as STEP AP214 or AP242 with appearances included.';
    else if (faceColoured && faceColoured >= faces / 2) verdict = 'Colours are stored PER FACE: the current viewer ignores these.';
    else if (faceColoured) verdict = 'Mostly per-body colours, plus some per-face colours (ignored by the current viewer).';
    else verdict = 'Colours are stored PER BODY: the current viewer shows these.';
    console.log(`\n${f}\n  STEP schema: ${schema}\n  bodies: ${r.meshes.length} (${bodyColoured} with a body colour)` +
      `\n  faces: ${faces} (${faceColoured} with a face colour)\n  colours found: ${[...colours].join(' ') || 'none'}\n  => ${verdict}`);
  }
});
