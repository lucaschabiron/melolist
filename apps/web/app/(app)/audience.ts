export function profileAudience(isPrivate: boolean) {
    return isPrivate ? "Approved followers only." : "Public on the web.";
}
