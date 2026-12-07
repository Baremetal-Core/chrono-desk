// Files bundled as text (see build.mjs and vitest.config.ts).
declare module "*.py" {
  const text: string;
  export default text;
}
declare module "*.sh" {
  const text: string;
  export default text;
}
