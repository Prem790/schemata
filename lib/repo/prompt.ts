/**
 * Repository text is put between <repository> tags in the prompts. Break any tag in it that could close (or reopen)
 * that block, so text in a stranger's file can't step outside the data and pose as our instructions.
 */
export const escapeRepoText = (text: string) => text.replace(/<(\/?)(\s*)(repository)/gi, "<$1$2\u200b$3");
