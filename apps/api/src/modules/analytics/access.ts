import { preview } from "@melolist/db";

export function canReadAnalytics(user: { id: string; emailVerified: boolean }) {
    const owner = process.env.ADMIN_USER_ID?.trim();
    return !preview && !!owner && user.emailVerified && user.id === owner;
}
