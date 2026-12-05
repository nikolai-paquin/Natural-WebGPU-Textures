// The code the studio's "Copy code…" offers, one snippet per way of building a site: three.js and React Three Fiber
// (the material on your own mesh), and the <natural-texture> element as plain HTML, in React, Vue, Svelte, Astro and
// Next (the material on its stage, or as a surface). The element's attributes are the embed's own (embedSnippet), so
// every snippet shows what Copy embed would; only the way the preset reaches the element changes with the framework.
//
// What each framework needs, from its own documentation on custom elements (read 2026-11-27; these snippets were
// written from it, not run in each framework):
// - React 19 passes JSX values to a custom element as attributes unless the element has that property when it is
//   made; the preset (an object) is therefore set through a ref once the element's code has loaded.
// - Vue resolves unknown tags as components unless told: `compilerOptions.isCustomElement` in @vitejs/plugin-vue's
//   template options (a build-time setting). `.prop` sends the preset as a DOM property.
// - Svelte treats a tag with a dash as a custom element with no setting; the preset is set through bind:this.
// - Astro processes and bundles a plain <script> (it becomes a module, included once per page); a JSON script with
//   is:inline is left as written, and the element reads its preset from it.
// - Next (App Router): the element's code needs the browser (it defines a class on HTMLElement), so it is imported in
//   a Client Component ('use client'), inside useEffect, which runs only in the browser.
import { STRUCTURE_ENTRIES, type MaterialPreset } from '@natural-textures/core/all';
import { codeSnippet, embedSnippet, EMBED_SRC, ON_PAGE, type OnPage } from './share';

export const FRAMEWORKS = ['three', 'r3f', 'html', 'react', 'vue', 'svelte', 'astro', 'next'] as const;
export type Framework = (typeof FRAMEWORKS)[number];
export const FRAMEWORK_LABEL: Record<Framework, string> = { three: 'three.js', r3f: 'React Three Fiber', html: 'HTML', react: 'React', vue: 'Vue', svelte: 'Svelte', astro: 'Astro', next: 'Next.js' };
/** One line on each, shown under the choice. */
export const FRAMEWORK_NOTE: Record<Framework, string> = {
  three: 'The material on your own mesh, in your own three.js scene.',
  r3f: 'The material on a mesh in a React Three Fiber scene (cloth and liquids are not covered by this package).',
  html: 'The element and its script: paste into any page. The same as Copy embed.',
  react: 'The element in JSX; the preset is set through a ref (React passes an object to a custom element only as a property it already has).',
  vue: 'Needs compilerOptions.isCustomElement in the Vue plugin (shown), or Vue tries to resolve the tag as a component.',
  svelte: 'No compiler setting needed: a tag with a dash is a custom element. The code loads in onMount, so it also works with SvelteKit\'s server rendering.',
  astro: 'The tag is plain HTML in the page; the script is bundled by Astro and runs only in the browser.',
  next: 'A Client Component: the element\'s code is imported inside useEffect, so it never runs on the server.',
};

export interface SnippetInput {
  preset: MaterialPreset; edited: boolean; shape: string; light: string; onPage?: Partial<OnPage>;
  finish?: string | number; unlit?: 'off' | 'on' | 'ao';
}

/** The element's tag as the embed writes it: its attributes (without the style) and its style. */
export function tagParts(html: string): { attrs: [string, string | null][]; style: string } {
  const open = html.match(/<natural-texture([^>]*)>/)?.[1] ?? '';
  const attrs: [string, string | null][] = [...open.matchAll(/ ([a-z-]+)(?:="([^"]*)")?/g)].map((m) => [m[1], m[2] ?? null]);
  return { attrs: attrs.filter(([k]) => k !== 'style' && k !== 'src'), style: attrs.find(([k]) => k === 'style')?.[1] ?? '' };
}

/** A CSS declaration list as a React style object's source: `display:block;max-width:640px` to `{ display: 'block', maxWidth: '640px' }`. */
export function styleObject(css: string): string {
  const parts = css.split(';').map((d) => d.trim()).filter(Boolean).map((d) => {
    const i = d.indexOf(':'), k = d.slice(0, i).trim().replace(/-([a-z])/g, (_, c: string) => c.toUpperCase()), v = d.slice(i + 1).trim();
    return `${k}: ${/^-?\d+(\.\d+)?$/.test(v) && k !== 'aspectRatio' && k !== 'zIndex' ? v : `'${v}'`}`;
  });
  return `{ ${parts.join(', ')} }`;
}

const attrText = (a: [string, string | null][], jsx = false) => a.map(([k, v]) => (v === null ? (jsx ? ` ${k}=""` : ` ${k}`) : ` ${k}="${v}"`)).join('');
// (the preset file: imported from the file Download saves; the comment says where it comes from)
const presetImport = (p: MaterialPreset, edited: boolean) => `import preset from './preset.json'; // ${p.name}${edited ? ' as edited' : ''}: Export › Download saves this file`;

/** The snippet for one framework. */
export function frameworkSnippet(fw: Framework, i: SnippetInput): string {
  const p = i.preset, onPage = i.onPage ?? ON_PAGE, finish = i.finish ?? 'as-made', unlit = i.unlit ?? 'off';
  const light = unlit === 'off' ? i.light : unlit === 'ao' ? 'unlit-ao' : 'unlit';
  const html = embedSnippet(p, i.shape, light, onPage, EMBED_SRC, finish);
  if (fw === 'three') return codeSnippet(p, i.edited, finish, unlit);
  if (fw === 'html') return html;
  const { attrs, style } = tagParts(html), a = attrText(attrs), aj = attrText(attrs, true);
  const surface = attrs.some(([k, v]) => (k === 'fit' && v === 'surface') || (k === 'shape' && v === 'flat'));
  const where = surface ? '\n// A surface fills its parent: give the parent position:relative;isolation:isolate (the element sits behind its content).' : '';
  // (the family a structure's code is in: the same table codeSnippet reads)
  const fam = p.structure ? STRUCTURE_ENTRIES[p.structure.type] : undefined;
  const family = fam ? `import '@natural-textures/core/${fam}'; // the family its structure needs\n` : '';
  switch (fw) {
    case 'r3f': {
      const opts = finish !== 'as-made' ? ` // finish: use createNatural(preset, { finish: ${JSON.stringify(finish)} }) and <primitive> for a finish` : '';
      return `import { Canvas } from '@react-three/fiber';\nimport { NaturalMaterial } from '@natural-textures/r3f';\n${family}${presetImport(p, i.edited)}\n\nexport function Specimen() {\n  return (\n    <Canvas camera={{ position: [0, 0, 3] }}>\n      <ambientLight intensity={0.4} />\n      <directionalLight position={[2.8, 1.7, 1]} intensity={3} />\n      <mesh>\n        <sphereGeometry args={[1, 128, 64]} />\n        <NaturalMaterial preset={preset} />${opts}\n      </mesh>\n    </Canvas>\n  );\n}\n`;
    }
    case 'react':
      return `import { useEffect, useRef } from 'react';\nimport '@natural-textures/element';\n${presetImport(p, i.edited)}\n${where}\nexport function Material() {\n  // (an object reaches a custom element as a property: set through a ref)\n  const ref = useRef<HTMLElement & { preset: unknown }>(null);\n  useEffect(() => { if (ref.current) ref.current.preset = preset; }, []);\n  return <natural-texture ref={ref}${aj} style={${styleObject(style)}} />;\n}\n\n// TypeScript: declare the tag once, for example in a .d.ts file.\ndeclare module 'react' {\n  namespace JSX {\n    interface IntrinsicElements {\n      'natural-texture': React.DetailedHTMLProps<React.HTMLAttributes<HTMLElement>, HTMLElement> & Record<string, unknown>;\n    }\n  }\n}\n`;
    case 'vue':
      return `<!-- Material.vue -->\n<script setup>\nimport '@natural-textures/element';\n${presetImport(p, i.edited)}\n</script>\n\n<template>\n  <!-- .prop sends the preset as a property, not an attribute -->${surface ? '\n  <!-- A surface fills its parent: give the parent position:relative;isolation:isolate -->' : ''}\n  <natural-texture :preset.prop="preset"${a} style="${style}"></natural-texture>\n</template>\n\n// vite.config.js: tell Vue the tag is a custom element, not a component of its own\nimport vue from '@vitejs/plugin-vue';\nexport default {\n  plugins: [vue({ template: { compilerOptions: { isCustomElement: (tag) => tag === 'natural-texture' } } })],\n};\n`;
    case 'svelte':
      return `<!-- Material.svelte (Svelte 5; no compiler setting: a tag with a dash is a custom element) -->\n<script>\n  import { onMount } from 'svelte';\n  ${presetImport(p, i.edited)}\n  let el;\n  // (loaded in the browser only, so it also works with SvelteKit's server rendering)\n  onMount(async () => {\n    await import('@natural-textures/element');\n    el.preset = preset;\n  });\n</script>\n${surface ? '\n<!-- A surface fills its parent: give the parent position:relative;isolation:isolate -->' : ''}\n<natural-texture bind:this={el}${a} style="${style}"></natural-texture>\n`;
    case 'astro':
      return `---\n// Material.astro\n${presetImport(p, i.edited)}\n---\n${surface ? '<!-- A surface fills its parent: give the parent position:relative;isolation:isolate -->\n' : ''}<natural-texture${a} style="${style}">\n  <script type="application/json" is:inline set:html={JSON.stringify(preset).replace(/</g, '\\\\u003c')} />\n</natural-texture>\n\n<script>\n  // Bundled by Astro, included once per page however many tags it has, and run only in the browser.\n  import '@natural-textures/element';\n</script>\n`;
    case 'next':
      return `// app/material.tsx: a Client Component (the element's code needs the browser)\n'use client';\nimport { useEffect, useRef } from 'react';\n${presetImport(p, i.edited)}\n${where}\nexport default function Material() {\n  const ref = useRef<HTMLElement & { preset: unknown }>(null);\n  useEffect(() => {\n    // (imported here, so it runs only in the browser, never in server rendering)\n    import('@natural-textures/element').then(() => { if (ref.current) ref.current.preset = preset; });\n  }, []);\n  return <natural-texture ref={ref}${aj} style={${styleObject(style)}} />;\n}\n\n// app/page.tsx (a Server Component) uses it as any component: import Material from './material';\n// TypeScript: declare 'natural-texture' in JSX.IntrinsicElements once, as in the React snippet.\n`;
  }
}
