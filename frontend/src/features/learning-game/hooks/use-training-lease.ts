import { useEffect, useState } from "react";

type LeaseStatus = "ready" | "other-tab" | "storage";

/** The journal has one browser writer. Server revisions still arbitrate across devices. */
export function useTrainingLease(owner: string | undefined, session: string | undefined) {
  const scope = owner && session ? `atlas-training/${owner}/${session}` : undefined;
  const [grant, setGrant] = useState<{ scope: string; status: LeaseStatus; attempt: number }>();
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    if (!scope || !navigator.locks) return;
    let live = true;
    let release: (() => void) | undefined;
    void navigator.locks
      .request(scope, { ifAvailable: true }, (lock) => {
        if (!live) return;
        setGrant({ scope, status: lock ? "ready" : "other-tab", attempt });
        if (lock)
          return new Promise<void>((resolve) => {
            release = resolve;
          });
      })
      .catch(() => {
        if (live) setGrant({ scope, status: "storage", attempt });
      });
    return () => {
      live = false;
      release?.();
    };
  }, [scope, attempt]);
  const status =
    !scope || !navigator.locks
      ? "ready"
      : grant?.scope === scope && grant.attempt === attempt
        ? grant.status
        : "waiting";
  return {
    status,
    retry() {
      setGrant(undefined);
      setAttempt((value) => value + 1);
    },
  };
}
