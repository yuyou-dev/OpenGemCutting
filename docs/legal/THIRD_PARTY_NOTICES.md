# Third-party notices

OpenGemCutting uses third-party packages listed in `package.json` and locked by `package-lock.json`. Their copyright and license terms remain with their respective authors.

- `@vgpu/core`, `@vgpu/wgsl` and `@vgpu/wgsl-std` are MIT licensed; see [vercel-labs/vgpu](https://github.com/vercel-labs/vgpu) and the licenses shipped in the installed packages. The optical WebGPU backend is loaded only when its viewport is opened.
- p5.js is distributed under the GNU Lesser General Public License v2.1; see the license shipped with its npm package and the upstream p5.js repository.
- React, React DOM, Vite, pdf-lib, fontkit, Tabler Icons and related build packages use their respective upstream licenses, commonly permissive licenses such as MIT.
- The bundled Noto Serif SC font files in `public/fonts/` use the SIL Open Font License 1.1; the complete text is included at `public/fonts/OFL.txt`.
- Fontsource packages provide font software under the corresponding upstream font licenses; inspect their package metadata when redistributing a build.
- The laboratory modules in `vendor/pattern-lab/` and `vendor/preset-studio/` are MIT licensed deliveries. Each package ships its own `LICENSE`, `THIRD_PARTY_NOTICES.md` and a `licenses/` folder covering its bundled runtime libraries (such as React and Tabler Icons, MIT) and fonts (Noto Sans SC and IBM Plex Mono, SIL Open Font License 1.1).

## Format interchange

GemCAD and Gem Cut Studio are products of their respective owners; OpenGemCutting reads and writes their file formats for interoperability only, contains no code from either program and implies no endorsement. The read-only GemCAD `.gem` reader is an original implementation whose record layout follows the MIT-licensed [gemcad-file-reader](https://github.com/mbparker/gemcad-file-reader) by Mike Parker. The format core originates from Facet Format Bridge 0.1.0-rc.1 by the OpenGemCutting maintainer, released under MIT.

Test samples in `src/domain/formats/fixtures/`: `smallest-square.asc` is Smallest Square by Robert H. Long, assigned to the public domain by its source page; the two `gcs-1.1-*.gcs` files are the bundled preset 100058 (Norman W. Steele, see the preset catalog) opened and saved by Gem Cut Studio 1.1. They are interoperability data, not recommended cutting designs.

## Built-in faceting presets

`public/presets/` contains normalized parameter records and generated technical previews derived from 239 designs indexed by [FacetDiagrams.org](https://facetdiagrams.org/). Every catalog entry preserves the credited designer, source page, source download URL, source SHA-256 and the archive-supplied `Open` declaration and duplicate-source associations so users can review its provenance.

The catalog covers 27 source-defined outline categories. Inclusion requires exact 96-index compatibility, valid final geometry, JSON round-trip stability and unique final cutting planes; drawings whose text reserves rights are excluded; these checks do not imply a guarantee of cutting results or aesthetic quality. The archive’s Open-design declaration is recorded as source provenance, not replaced with an independent licensing claim.

## Cut gallery

`public/cuts/` holds 594 further normalized drawings indexed by FacetDiagrams.org, with generated line views and simulated covers. Each is included only because its own text assigns, releases or dedicates it to the public domain; that sentence, the credited designer and the source page stay with every entry and are shown on its page. Contact details in source notes are omitted. The gallery's suggested proportions are computed by this project and are not the designers' work.

`public/optics/studio.webp` is derived from a softbox panorama by Mobicat, MIT licensed; see [LICENSE-Mobicat.txt](../../public/optics/LICENSE-Mobicat.txt). The navigation helper under `vendor/cut-gallery/vendor/pattern-lab/` ships with its own MIT `LICENSE`.

## Scope of the project license

The project license applies only within its stated scope. Earlier MIT grants and all separate licenses remain effective; the restricted license does not override authorship, attribution or rights in a named third-party design. See [licensing scope](LICENSING.md) and the [legacy MIT notice](LEGACY_MIT_LICENSE.txt). Personal contact details present in source-file notes are intentionally omitted from the bundled normalized records.

Consult each installed package's metadata, preset source page or upstream repository for exact notices before redistributing a release bundle. Project branding and original artwork are not third-party software dependencies and are not automatically licensed as trademarks by any future code license.

## Previously released project and contributor material

Project material released under MIT before the licensing transition retains its MIT grant and copyright notices. This includes contributions by EthanSMC in commits `fb9b7fb` and `293a9b9` (WebGPU renderer, scheduling, shader, tests and documentation). The complete historical project notice is retained in [LEGACY_MIT_LICENSE.txt](LEGACY_MIT_LICENSE.txt); this transition does not claim their consent to new restrictions. New notices never erase upstream licenses.
