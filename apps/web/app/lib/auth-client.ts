import { useSyncExternalStore } from "react";
import { createAuthClient } from "better-auth/react";
import {
    inferAdditionalFields,
    usernameClient,
} from "better-auth/client/plugins";
import { apiBaseUrl } from "../../lib/config";

export const authClient = createAuthClient({
    baseURL: apiBaseUrl,
    plugins: [
        usernameClient(),
        inferAdditionalFields({
            user: { streamingService: { type: "string", required: false } },
        }),
    ],
});

export const { signIn, signUp, signOut, useSession } = authClient;

const subscribe = () => () => {};

// A streamed component can hydrate after the session has already loaded.
// Match its server-rendered placeholder until React takes over.
export function useHydratedSession() {
    const { data, isPending } = useSession();
    const hydrated = useSyncExternalStore(
        subscribe,
        () => true,
        () => false,
    );
    return { data: hydrated ? data : null, isPending: !hydrated || isPending };
}
