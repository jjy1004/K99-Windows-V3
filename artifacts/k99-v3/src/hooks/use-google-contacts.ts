import { useQueryClient } from "@tanstack/react-query";
import { koreanSystemMessage } from "@/lib/korean-system-message";
import {
  getGetGoogleContactsStatusQueryKey, useGetGoogleContactsStatus,
  useConnectGoogleContacts, useDisconnectGoogleContacts, useSaveGoogleContactsCredentials, useSyncGoogleContacts,
} from "@workspace/api-client-react";

const localJson = { headers: { "Content-Type": "application/json" }, body: "{}" };
export const GOOGLE_CONTACTS_SETTINGS = "/settings?section=google-contacts";
export function googleContactsError(error: unknown) {
  const value = error as { data?: { error?: string }; message?: string } | undefined;
  return koreanSystemMessage(value?.data?.error || value?.message || "Google 주소록 요청을 완료하지 못했습니다.");
}
export function useGoogleContacts() {
  const client = useQueryClient();
  const status = useGetGoogleContactsStatus({ query: { retry: false, staleTime: 3000, refetchInterval: 5000 } });
  const refresh = () => client.invalidateQueries({ queryKey: getGetGoogleContactsStatusQueryKey() });
  const credentials = useSaveGoogleContactsCredentials({ mutation: { retry: false, onSettled: refresh } });
  const connect = useConnectGoogleContacts({ request: localJson, mutation: { retry: false, onSettled: refresh } });
  const disconnect = useDisconnectGoogleContacts({ request: localJson, mutation: { retry: false, onSettled: refresh } });
  const sync = useSyncGoogleContacts({ request: localJson, mutation: { retry: false, onSettled: refresh } });
  return { status, credentials, connect, disconnect, sync, refresh };
}
