# Third-party notices

The upstream Beautiful Chat plugin embeds **subsetted** font data in
`client/components/font-data.ts`. These font bytes are unchanged in
Refined Chat's initial baseline.

| Font | Copyright | License | License text |
| --- | --- | --- | --- |
| Inter | The Inter Project Authors | SIL Open Font License 1.1 | [INTER-OFL.txt](third_party_licenses/INTER-OFL.txt) |
| Iosevka | Renzhi Li (Belleve Invis) | SIL Open Font License 1.1 | [IOSEVKA-OFL.md](third_party_licenses/IOSEVKA-OFL.md) |

Font sources: [Inter](https://github.com/rsms/inter) and
[Iosevka](https://github.com/be5invis/Iosevka).

The embedded font versions were not specified by the upstream plugin,
so this document does not claim particular versions. The full license
texts come from the respective font projects; these embedded fonts are
**not** relicensed under MIT.

Npm dependencies retain their own copyright and licensing conditions.
See `package-lock.json` and license notices distributed with those packages.

## PDF preview

The server build uses `@hyzyla/pdfium` 3.0.1 (MIT, copyright 2023 Yevhenii Hyzyla)
and the PDFium WebAssembly binary included in that package. Both are installed locally.
Their license texts are distributed with the dependency in
`node_modules/@hyzyla/pdfium/LICENSE.md` and
`node_modules/@hyzyla/pdfium/THIRD_PARTY_NOTICES.md`.
