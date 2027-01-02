/**
 * An SVG without anything that can run: scripts, embedded pages, event handlers, and links that aren't plain web
 * addresses. Inside an <img> none of that runs anyway, but "Open in new tab" shows the drawing as a page of our own site.
 */
export function pictureOnly(svg: string): string {
  const doc = new DOMParser().parseFromString(svg, "image/svg+xml");
  if (doc.querySelector("parsererror")) return "";
  for (const el of [...doc.querySelectorAll("*")]) {
    if (/^(script|foreignobject|iframe|object|embed|animate|set|handler|listener)$/i.test(el.localName)) {
      el.remove();
      continue;
    }
    for (const a of [...el.attributes]) {
      const link = /^(href|src)$/i.test(a.localName);
      if (/^on/i.test(a.localName) || (link && !/^(https?:|#|data:image\/(png|jpeg|gif|webp);)/i.test(a.value.trim()))) el.removeAttributeNode(a);
    }
  }
  return new XMLSerializer().serializeToString(doc);
}
