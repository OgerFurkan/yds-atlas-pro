export function CoachPortrait({ className }: { className: string }) {
  return (
    <span className={className} aria-hidden="true">
      <img src="/brand/atlas-coach-avatar.webp" alt="" width={168} height={158} />
    </span>
  );
}
