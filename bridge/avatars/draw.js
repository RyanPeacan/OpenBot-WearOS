import { BloubBot, POSES } from "@norbert_bodziony/bloub";
import { PlushBot } from "@norbert_bodziony/bloub/plush";
import { avatarStyleForSeed, bloubAvatarProfile } from "@openbot/brand/bloub-avatar";
import { createComponent, render } from "@solidjs/web";

const { size, looks } = JSON.parse(decodeURIComponent(location.hash.slice(1)));

async function draw() {
  for (const { seed, hue, color } of looks) {
    const cell = document.body.appendChild(document.createElement("div"));
    cell.style.width = cell.style.height = `${size}px`;
    const plush = avatarStyleForSeed(seed) === "plush";
    render(
      () =>
        createComponent(plush ? PlushBot : BloubBot, {
          ...bloubAvatarProfile(seed, hue, color),
          size,
          state: "idle",
          frozenAt: POSES.idle,
          ariaLabel: "",
          style: plush ? { transform: "scale(1.15)" } : {},
        }),
      cell,
    );
  }

  // Chrome takes the screenshot at the load event, and an open iframe document holds that event back.
  const hold = document.body.appendChild(document.createElement("iframe"));
  hold.hidden = true;
  hold.contentDocument.open();
  while (document.querySelector('[visibility="hidden"]')) await new Promise((resolve) => setTimeout(resolve, 50));
  hold.contentDocument.close();
}

draw();
