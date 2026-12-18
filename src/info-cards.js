import { createEvents } from "./events.js";

export function createInfoCards({ revealInfo }) {
  const events = createEvents();
  const card = document.querySelector("#targetInfo");
  const name = document.querySelector("#targetName");
  const detail = document.querySelector("#targetDetail");
  const fact = document.querySelector("#targetFact");
  const media = document.querySelector("#targetMedia");
  const link = document.querySelector("#targetWikipedia");
  const close = document.querySelector("#closeTargetInfo");
  let source;

  function hide() {
    card.classList.add("hidden");
    media.replaceChildren();
  }

  function show(topic, target) {
    if (!target) return;
    const active = document.activeElement;
    source = card.contains(active) ? source : active?.closest("[data-selectable]");
    name.textContent = target.name;
    fact.textContent = target.description;
    const isAssociation = topic === "wbv";
    detail.textContent = isAssociation ? `Geschäftsstelle: ${target.office}`
      : target.seat ? `Verwaltungssitz: ${target.seat}` : "";
    detail.hidden = !detail.textContent;
    link.href = target.url ?? target.wikipedia_url;
    link.textContent = isAssociation ? "Zum Verband ↗" : "Mehr auf Wikipedia ↗";
    media.replaceChildren();
    const image = new Image();
    image.hidden = true;
    image.className = isAssociation ? "targetMap" : topic === "city" ? "targetCrest" : "targetPhoto";
    image.alt = isAssociation ? `Verbandsgebiet des ${target.name} in MV` : topic === "city" ? `Stadtwappen von ${target.name}` : `Foto: ${target.name}`;
    image.addEventListener("load", () => {
      if (!image.isConnected) return;
      image.hidden = false;
      revealInfo(card);
    }, { once: true });
    image.src = isAssociation ? `data/${target.image}` : `assets/media/${target.image}`;
    media.append(image);
    card.classList.remove("hidden");
    revealInfo(card);
  }

  events.on(close, "click", () => {
    hide();
    const focusTarget = source?.hasAttribute("data-selectable") ? source : document.querySelector("#question");
    focusTarget.focus({ preventScroll: true });
  });
  return { hide, show, destroy: events.destroy };
}
