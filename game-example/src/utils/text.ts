export function text(id: string): HTMLElement {
  const element = document.getElementById(id)
  if (!element) throw new Error(`#${id} element missing`)
  return element
}
