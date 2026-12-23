export type Me = { name: string; email: string; userId: string; role: string; menu: { to: string; label: string }[]; freshUntil: string; expiresAt: string };
export const PLATFORM_ROLE_NAMES: Record<string, string> = { owner: "Owner", support: "Support agent", moderator: "Moderator", monitoring: "Monitoring (read only)" };
