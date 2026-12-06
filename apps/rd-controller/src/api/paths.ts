/** Paths may belong to another OS; never normalize using the controller's OS. */
export const joinPath = (base: string, name: string): string => `${base.replace(/[\\/]$/, "")}${base.includes("\\") || /^[A-Za-z]:/.test(base) ? "\\" : "/"}${name}`;
export function parentPath(path: string): string {
  if (path === "__DRIVES__" || path === "/" || /^(?:\\\\\?\\)?[A-Za-z]:[\\/]$/.test(path)) return "__DRIVES__";
  const result = path.replace(/[\\/]$/, "").replace(/[\\/][^\\/]+$/, "");
  if (/^[A-Za-z]:$/.test(result)) return `${result}\\`;
  return result || "/";
}
