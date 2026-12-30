// Hooks for the emulator smoke test and store screenshots.
import { core } from "./kit/core";
import { go, wait } from "./kit/ui";
import type { Placed } from "./model";
import { gameScreen, titleScreen, today } from "./screens";

type W = Window & Record<string, any>;
async function until(f: () => boolean, ms = 15000) {
  const t = Date.now();
  while (Date.now() - t < ms) {
    if (f()) return true;
    await wait(100);
  }
  return false;
}
const text = () => (document.querySelector("#app .screen") as HTMLElement | null)?.innerText.slice(0, 400) ?? "";

export function installTestHooks(): void {
  const w = window as W;
  w.__g = {
    core,
    text,
    go: { title: () => go(titleScreen()) },
    /** Opens a level (or today's daily box) and places `count` pieces (all if 0) from the solution. */
    async pack(n = 0, count = 0, gap = 350) {
      const which = n > 0 ? { n } : { date: today() };
      go(gameScreen(which));
      if (!(await until(() => !!w.__game?.scene))) return "no game";
      const sol = await core<Placed[]>("solution", which);
      const k = count > 0 ? Math.min(count, sol.length) : sol.length;
      for (const p of sol.slice(0, k)) {
        w.__game.scene.autoPlace(p);
        w.__game.placedHook?.(p);
        await wait(gap);
      }
      if (k < sol.length) return text();
      if (!(await until(() => !!document.querySelector("#btn-next"), 20000))) return "no result: " + text();
      await wait(600);
      return text();
    },
  };
}
