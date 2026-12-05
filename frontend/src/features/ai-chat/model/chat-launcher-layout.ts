export const COACH_LAUNCHER = { collapsed: 58 } as const;
export const COACH_HOVER_QUERY = "(hover: hover) and (pointer: fine)";

export function coachLauncherLabel(launcher: HTMLButtonElement) {
  return launcher.querySelector<HTMLElement>(".atlas-chat-launcher__label");
}

export function expandedCoachWidth(label: HTMLElement) {
  // Left padding 13, text-to-portrait gap 9, portrait 50, right padding 4.
  return 76 + label.offsetWidth;
}
