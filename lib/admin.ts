import { config } from "@/lib/config";

/** Whether this signed-in email is one of the owner's (ADMIN_EMAILS). */
export const isAdminEmail = (email: string | null | undefined) => !!email && config.adminEmails.includes(email.toLowerCase());
