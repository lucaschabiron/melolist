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
