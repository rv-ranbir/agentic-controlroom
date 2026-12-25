import { useEffect, useState } from "react";
import type { PendingStep } from "../../approvals";

/** Steps agents of this project want permission for, kept current while a screen is open. */
export function usePendingSteps(projectId: string): [PendingStep[], () => Promise<void>] {
  const [steps, setSteps] = useState<PendingStep[]>([]);
  const load = async () => {
    if (!projectId) return;
    const next = await api.listSteps(projectId);
    setSteps((now) => (JSON.stringify(now) === JSON.stringify(next) ? now : next));
  };
  useEffect(() => {
    void load();
    const id = setInterval(() => void load(), 1000);
    return () => clearInterval(id);
  }, [projectId]);
  return [steps, load];
}
