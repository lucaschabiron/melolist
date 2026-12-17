const messages = {
    verify: {
        title: "Verify your email",
        body: "Click the button below to verify your email address and start using MeloList.",
        action: "Verify email",
        footer: "If you didn’t create a MeloList account, ignore this email.",
    },
    reset: {
        title: "Reset your password",
        body: "Choose a new password for your account. This link is valid for 30 minutes and can only be used once.",
        action: "Reset password",
        footer: "After you reset your password, you’ll be signed out on all devices. If you didn’t request a reset, you can ignore this email.",
    },
};

export function accountEmail(kind: keyof typeof messages, link: string) {
    const { title, body, action, footer } = messages[kind];
    // Email clients that block external images still show the brand as alt text.
    const logo = new URL(
        "/accord-email.png",
        process.env.APP_URL ?? "http://localhost:3001",
    );
    const href = link
        .replaceAll("&", "&amp;")
        .replaceAll('"', "&quot;")
        .replaceAll("<", "&lt;")
        .replaceAll(">", "&gt;");
    return `<div style="background:#0d0d0d;padding:44px 24px;font-family:-apple-system,system-ui,sans-serif;color:#f7f7f7">
  <div style="max-width:480px;margin:0 auto">
    <img alt="MeloList" width="148" height="30" src="${logo.href}" style="display:block;color:#f7f7f7;font-size:23px;font-weight:bold;margin:0 0 36px">
    <h1 style="font-size:24px;line-height:1.25;font-weight:600;letter-spacing:-.03em;margin:0 0 14px">${title}</h1>
    <p style="color:#c3c0be;font-size:16px;line-height:1.6;margin:0 0 24px">${body}</p>
    <a href="${href}" style="display:inline-block;background:#ffbf74;color:#181209;font-weight:600;padding:13px 24px;border-radius:26px;text-decoration:none">${action}</a>
    <p style="color:#aaa7a4;font-size:14px;line-height:1.55;margin:32px 0 0">${footer}</p>
  </div>
</div>`;
}
