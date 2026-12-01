export function stopPageTurn(stage) {
  const leaf = stage.querySelector(":scope > .page-turn-leaf");
  if (!leaf) return;
  leaf.getAnimations().forEach(animation => animation.cancel());
  leaf.remove();
}

export function turnPage(stage, paper, direction) {
  stopPageTurn(stage);
  if (matchMedia("(prefers-reduced-motion: reduce)").matches || typeof paper.animate !== "function") return;

  const sheet = paper.getBoundingClientRect();
  if (!sheet.width || !sheet.height) return;
  const surface = stage.getBoundingClientRect();
  const leaf = document.createElement("div");
  leaf.className = "page-turn-leaf";
  leaf.setAttribute("aria-hidden", "true");
  leaf.dataset.direction = direction > 0 ? "forward" : "backward";
  leaf.style.left = `${sheet.left - surface.left + stage.scrollLeft}px`;
  leaf.style.top = `${sheet.top - surface.top + stage.scrollTop}px`;
  leaf.style.width = `${sheet.width}px`;
  leaf.style.height = `${sheet.height}px`;

  const copy = paper.cloneNode(true);
  copy.removeAttribute("id");
  copy.querySelectorAll("[id]").forEach(element => element.removeAttribute("id"));
  if (paper instanceof HTMLCanvasElement) copy.getContext("2d").drawImage(paper, 0, 0);
  leaf.append(copy);
  stage.append(leaf);

  const sign = direction > 0 ? -1 : 1;
  const animation = leaf.animate([
    { transform: "perspective(1500px) rotateY(0deg)", filter: "brightness(1)", opacity: 1 },
    { transform: `perspective(1500px) rotateY(${sign * 62}deg)`, filter: "brightness(.77)", opacity: 1, offset: .62 },
    { transform: `perspective(1500px) rotateY(${sign * 95}deg)`, filter: "brightness(.6)", opacity: 0 }
  ], { duration: 450, easing: "cubic-bezier(.27,.58,.36,.97)" });
  animation.finished.then(() => leaf.remove(), () => leaf.remove());
}
