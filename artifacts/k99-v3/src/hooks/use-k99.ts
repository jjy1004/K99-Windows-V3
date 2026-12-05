import { useCallback } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { useGetWorkspace, getGetWorkspaceQueryKey } from "@workspace/api-client-react";
import { loadWorkspace, retryWorkspace } from "@/lib/workspace-loading";

export function useWorkspace() {
  return useGetWorkspace({ query: {
    queryKey: getGetWorkspaceQueryKey(),
    queryFn: ({ signal }) => loadWorkspace(signal),
    retry: retryWorkspace,
    retryDelay: attempt => Math.min(1000 * 2 ** attempt, 4000),
    refetchInterval: 10000,
    refetchOnWindowFocus: true,
    refetchOnReconnect: true,
  } });
}

export function useRefresh() {
  const qc = useQueryClient();
  return useCallback(() => qc.invalidateQueries({ queryKey: getGetWorkspaceQueryKey() }), [qc]);
}
