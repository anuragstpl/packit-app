// Screens: the title (a box packing itself in the background), the game, the result, settings.
import { afterRound } from "./kit/adplan";
import { core } from "./kit/core";
import { icon } from "./kit/icons";
import { keepAwake, rewardedReady, showRewarded } from "./kit/native";
import { askIfDue, noteGoodMoment } from "./kit/review";
import { settingsScreen } from "./kit/settings";
import { sfx, vibrate } from "./kit/sound";
import { go, h, sheet, toast, wait, type Screen } from "./kit/ui";
import { Loop } from "./kit/loop";
import type { GameState, Hint, LevelDef, Placed } from "./model";
import { PackScene } from "./scene";

const S = (d: string, size = 22) =>
  `<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`;
const ic = {
  bulb: S('<path d="M9 18h6M10 21h4"/><path d="M12 3a6 6 0 0 0-3.5 10.9c.6.5 1 1.2 1 2.1h5c0-.9.4-1.6 1-2.1A6 6 0 0 0 12 3z"/>'),
  spin: S('<path d="M20 12a8 8 0 1 1-2.3-5.7"/><path d="M20 4v5h-5"/>', 26),
  tip: S('<rect x="4" y="10" width="10" height="10" rx="2"/><path d="M14 6a6 6 0 0 1 6 6"/><path d="M20 8v4h-4"/>', 26),
  restart: S('<path d="M4 12a8 8 0 1 0 2.3-5.7"/><path d="M4 4v5h5"/>', 20),
  star: `<svg width="44" height="44" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 2.5l2.9 6 6.6.8-4.9 4.6 1.3 6.5L12 17.2 6.1 20.4l1.3-6.5L2.5 9.3l6.6-.8z" fill="currentColor" stroke="#7a4b12" stroke-width="1.2" stroke-linejoin="round"/></svg>`,
  box: S('<path d="M3 7l9-4 9 4v10l-9 4-9-4z"/><path d="M3 7l9 4 9-4M12 11v10"/>', 20),
  cal: S('<rect x="4" y="5" width="16" height="16" rx="2"/><path d="M4 10h16M9 3v4M15 3v4"/>', 20),
};

const PRIVACY = "https://anuragstpl.github.io/packit/privacy/";

export function today(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

function webglOk(): boolean {
  try {
    const c = document.createElement("canvas");
    return !!(c.getContext("webgl2") || c.getContext("webgl"));
  } catch {
    return false;
  }
}

// ---- title --------------------------------------------------------------------------------

export function titleScreen(): Screen {
  let scene: PackScene | null = null;
  let loop: Loop | null = null;
  let alive = true;
  return {
    banner: true,
    render() {
      const root = h("div", { class: "screen title" });
      root.append(
        h("div", { class: "title-stage" }, h("canvas", { id: "demo" })),
        h("div", { class: "title-top" },
          h("div", { class: "grow" }),
          h("button", { class: "icon-btn glass", "aria-label": "Settings", html: icon.gear, onclick: () => go(settings()) }),
        ),
        h("div", { class: "spacer" }),
        h("div", { class: "title-card" },
          h("div", { class: "logo" }, h("span", { class: "l1" }, "Pack"), h("span", { class: "l2" }, "It"), h("span", { class: "l3" }, "3D")),
          h("p", { class: "muted tag" }, "Drop every piece in. Fill the box. Close the lid."),
          h("div", { class: "col", id: "title-buttons" }),
        ),
      );
      return root;
    },
    async mounted(root) {
      const st = await core<GameState>("state");
      const btns = root.querySelector("#title-buttons")!;
      const done = st.daily.last === today();
      btns.append(
        h("button", { class: "btn primary wide big", id: "btn-play", onclick: () => go(gameScreen({ n: st.level })) }, h("span", { html: icon.play }), ` Play · Level ${st.level}`),
        h("div", { class: "row" },
          h("button", { class: "btn wide", id: "btn-daily", onclick: () => go(gameScreen({ date: today() })) }, h("span", { html: ic.cal }), done ? " Daily box ✓" : " Daily box"),
          st.level > 1 ? h("button", { class: "btn wide", onclick: () => go(levelsScreen(st)) }, h("span", { html: ic.box }), " Levels") : null,
        ),
        h("div", { class: "row stats" },
          h("span", {}, h("b", {}, String(st.stars)), " stars"),
          h("span", {}, h("b", {}, String(st.boxes)), " boxes packed"),
          st.daily.streak > 0 ? h("span", {}, h("b", {}, String(st.daily.streak)), "-day streak") : null,
        ),
      );
      if (!webglOk()) return;
      // A box packing itself behind the title.
      const canvas = root.querySelector<HTMLCanvasElement>("#demo")!;
      scene = new PackScene(canvas, { placed() {}, lifted() {}, blocked() {}, selected() {} }, true);
      const play = async () => {
        let k = 0;
        while (alive) {
          const date = ["2026-01-07", "2026-02-11", "2026-03-03"][k++ % 3];
          const lv = await core<LevelDef>("daily", { date });
          const sol = await core<Placed[]>("solution", { date });
          if (!alive || !scene) return;
          scene.load(lv);
          await wait(600);
          for (const p of sol) {
            if (!alive) return;
            scene.autoPlace(p);
            await wait(420);
          }
          await wait(500);
          scene.celebrate();
          await wait(2600);
        }
      };
      loop = new Loop((dt) => scene?.step(dt));
      loop.start();
      void play();
    },
    leave() {
      alive = false;
      loop?.stop();
      scene?.dispose();
    },
  };
}

function settings(): Screen {
  return settingsScreen({
    about: "Pack It 3D. Drop chunky pieces into boxes, suitcases, car boots and trucks until everything fits. Made by AIPATH DIGINEXT.",
    privacy: PRIVACY,
    onReset: async () => void (await core("reset")),
    back: () => go(titleScreen()),
    backIcon: icon.back,
  });
}

// ---- levels -------------------------------------------------------------------------------

function levelsScreen(st: GameState): Screen {
  return {
    banner: true,
    render() {
      const grid = h("div", { class: "levels" });
      for (let n = st.level; n >= 1; n--) {
        const s = st.starsByLevel[n - 1] ?? 0;
        grid.append(
          h("button", { class: `lvl ${n === st.level ? "now" : ""}`, onclick: () => go(gameScreen({ n })) },
            h("b", {}, String(n)),
            h("span", { class: "st" }, "★".repeat(s) + "☆".repeat(n === st.level ? 0 : 3 - s)),
          ),
        );
      }
      return h("div", { class: "screen" },
        h("div", { class: "row", style: { marginBottom: "12px" } }, h("button", { class: "icon-btn", "aria-label": "Back", html: icon.back, onclick: () => go(titleScreen()) }), h("h2", { class: "grow" }, "Levels")),
        grid,
      );
    },
    back: () => (go(titleScreen()), true),
  };
}

// ---- the game -----------------------------------------------------------------------------

type Which = { n: number } | { date: string };

const TIPS: Record<number, string> = {
  1: "Drag a piece up into the tray",
  2: "Tap a piece to pick it, tap again to turn it",
  4: "Pieces drop from above and land on what's below",
  6: "New: tip pieces over onto their side",
};

export function gameScreen(which: Which): Screen {
  let scene: PackScene | null = null;
  let loop: Loop | null = null;
  let level: LevelDef;
  let undos = 0;
  let hintsUsed = 0;
  let hints = 0;
  let order: number[] = [];
  let finishing = false;
  let root: HTMLElement;
  const isDaily = "date" in which;

  const setHints = (n: number) => {
    hints = n;
    const b = root.querySelector("#hint-count");
    if (b) b.textContent = n > 0 ? String(n) : "+";
  };
  const say = (msg: string) => {
    const el = root.querySelector<HTMLElement>("#tipline");
    if (!el) return;
    el.textContent = msg;
    el.classList.toggle("on", !!msg);
  };
  const place = () => {
    if (!scene) return;
    const th = scene.trayHeight();
    root.querySelector<HTMLElement>(".controls")!.style.bottom = `${th + 10}px`;
    root.querySelector<HTMLElement>("#tipline")!.style.bottom = `${th + 74}px`;
  };

  async function hint(): Promise<void> {
    if (!scene || finishing) return;
    if (hints <= 0) {
      if (!rewardedReady()) return toast("No hints left. Try again in a moment.");
      const v = await sheet(h("div", { class: "col" }, h("h2", {}, "Out of hints"), h("p", {}, "Watch a short video for a free hint?")), [
        { label: "Watch video", value: "yes", kind: "reward" },
        { label: "Not now", value: "no" },
      ]);
      if (v !== "yes") return;
      if (!(await showRewarded())) return toast("The video didn't finish, so no hint this time");
      setHints((await core<{ hints: number }>("add_hint")).hints);
    }
    try {
      const r = await core<{ hint: Hint; hints: number }>("hint", { ...which, placed: scene.placedList() });
      setHints(r.hints);
      hintsUsed++;
      scene.showHint(r.hint.id, r.hint.action, r.hint.o, r.hint.at);
      sfx.bell();
      say(r.hint.action === "remove" ? "Take the flashing piece out" : "The yellow spot is where it goes");
    } catch (e) {
      toast(String((e as Error).message || e));
    }
  }

  function undo(): void {
    if (!scene || finishing) return;
    for (let i = order.length - 1; i >= 0; i--) {
      const id = order[i];
      if (!scene.grid.covered(id)) {
        scene.lift(id);
        return;
      }
    }
  }

  async function finish(): Promise<void> {
    if (!scene || finishing) return;
    finishing = true;
    scene.celebrate();
    sfx.great();
    vibrate(40);
    say("");
    let r: any;
    try {
      r = await core("finish", { ...which, placed: scene.placedList(), undos, hints: hintsUsed });
    } catch (e) {
      finishing = false;
      scene.locked = false;
      return toast(String((e as Error).message || e));
    }
    await wait(1500);
    await afterRound();
    if (r.stars === 3) noteGoodMoment(1);
    showResult(r);
  }

  function showResult(r: any): void {
    const stars = h("div", { class: "stars" }, [0, 1, 2].map((i) => h("span", { class: `s ${i < r.stars ? "on" : ""}`, style: { animationDelay: `${0.15 + i * 0.18}s` }, html: ic.star })));
    const title = isDaily ? "Daily box packed!" : `${level.name} packed!`;
    const lines: Array<HTMLElement | null> = [
      isDaily ? h("p", {}, `${r.streak}-day streak${r.bonusHint ? " · +1 hint" : ""}`) : h("p", {}, r.stars === 3 ? "Perfect: no undos, no hints." : r.stars === 2 ? "Nicely done." : "Packed! Try it without hints for 3 stars."),
      r.unlocked ? h("p", { class: "unlock" }, `New: ${r.unlocked}`) : null,
    ];
    const panel = h("div", { class: "result on" },
      h("div", { class: "result-card" },
        stars,
        h("h2", {}, title),
        ...lines,
        h("div", { class: "col", style: { marginTop: "14px" } },
          isDaily
            ? h("button", { class: "btn primary wide", id: "btn-next", onclick: () => go(titleScreen()) }, "Done")
            : h("button", { class: "btn primary wide", id: "btn-next", onclick: () => go(gameScreen({ n: r.next })) }, `Next · Level ${r.next}`),
          isDaily ? null : h("button", { class: "btn wide", onclick: () => go(gameScreen(which)) }, "Play again"),
          h("button", { class: "btn wide ghost", onclick: () => go(titleScreen()) }, "Menu"),
        ),
      ),
    );
    root.append(panel);
    sfx.coin();
    askIfDue(4);
  }

  return {
    banner: false,
    render() {
      root = h("div", { class: "screen play game" },
        h("canvas", { id: "stage" }),
        h("div", { class: "hud" },
          h("button", { class: "icon-btn glass", "aria-label": "Back", html: icon.back, onclick: () => go(titleScreen()) }),
          h("div", { class: "grow hud-title" }, h("b", { id: "lv-title" }, ""), h("small", { id: "lv-sub" }, "")),
          h("button", { class: "icon-btn glass", "aria-label": "Start again", html: ic.restart, onclick: () => go(gameScreen(which)) }),
          h("button", { class: "icon-btn glass hint-btn", id: "btn-hint", "aria-label": "Hint", onclick: () => void hint() }, h("span", { html: ic.bulb }), h("i", { id: "hint-count" }, "")),
        ),
        h("div", { class: "tipline", id: "tipline" }, ""),
        h("div", { class: "controls" },
          h("button", { class: "ctl", id: "btn-undo", "aria-label": "Undo", html: icon.undo, onclick: () => undo() }),
          h("div", { class: "grow" }),
          h("button", { class: "ctl", id: "btn-tip", "aria-label": "Tip over", html: ic.tip, onclick: () => scene?.tip() ? sfx.whoosh() : say("Pick a piece in the tray first") }),
          h("button", { class: "ctl main", id: "btn-spin", "aria-label": "Turn", html: ic.spin, onclick: () => scene?.spin() ? sfx.tap() : say("Pick a piece in the tray first") }),
        ),
      );
      return root;
    },
    async mounted() {
      keepAwake(true);
      if (!webglOk()) {
        root.append(h("div", { class: "result on" }, h("div", { class: "result-card" }, h("h2", {}, "3D isn't available"), h("p", {}, "This phone's browser engine can't draw 3D right now. Try restarting the app."))));
        return;
      }
      try {
        level = await core<LevelDef>(isDaily ? "daily" : "level", which);
      } catch (e) {
        toast(String((e as Error).message || e));
        return go(titleScreen());
      }
      const st = await core<GameState>("state");
      setHints(st.hints);
      root.querySelector("#lv-title")!.textContent = isDaily ? "Daily box" : `Level ${level.n}`;
      root.querySelector("#lv-sub")!.textContent = `${level.name} · ${level.pieces.length} pieces`;
      root.querySelector<HTMLElement>("#btn-tip")!.style.display = level.tip ? "" : "none";
      const canvas = root.querySelector<HTMLCanvasElement>("#stage")!;
      scene = new PackScene(canvas, {
        placed(p) {
          order.push(p.id);
          sfx.whoosh();
          if (level.n === 1 && order.length === 1) say("Fill the whole tray");
          else say("");
        },
        lifted(id) {
          undos++;
          order = order.filter((x) => x !== id);
          sfx.soft();
        },
        blocked() {
          sfx.bad();
          vibrate(25);
          say("Something's on top of it. Take that out first");
        },
        selected(id) {
          if (id !== null) sfx.tap();
        },
      });
      scene.load(level);
      place();
      new ResizeObserver(place).observe(canvas);
      if (!isDaily && TIPS[level.n]) say(TIPS[level.n]);
      (window as any).__game = { scene, level, which, finish };
      loop = new Loop((dt) => {
        if (!scene) return;
        const landed = scene.step(dt);
        if (landed.length) {
          sfx.thud();
          vibrate(12);
          if (scene.grid.full() && !finishing) void finish();
        }
      });
      loop.start();
    },
    leave() {
      keepAwake(false);
      loop?.stop();
      scene?.dispose();
      scene = null;
      (window as any).__game = null;
    },
    back: () => (go(titleScreen()), true),
  };
}
