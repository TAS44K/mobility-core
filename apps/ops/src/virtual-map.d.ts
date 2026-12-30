declare module 'virtual:accra-reference' {
  export const chunks: Record<string, () => Promise<{ default: Record<string, string> }>>;
}
declare module 'virtual:accra-reference/glyphs' {
  const glyphs: Record<string, string>;
  export default glyphs;
}
declare module 'virtual:accra-planning/*' {
  const url: string;
  export default url;
}
