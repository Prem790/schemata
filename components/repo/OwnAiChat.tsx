"use client";

import { useState } from "react";
import { AiConnect } from "@tensorpass/aiconnect";
import { AiChatInline, AiConnectProvider } from "@tensorpass/aiconnect-react";
import "@tensorpass/aiconnect-react/styles.css";

const SYSTEM = [
  "You answer questions about the source code of one public GitHub repository.",
  "Start with get_repo_overview, open the parts the question is about with get_part, and read their files with read_file before you explain code.",
  "Say only what the tools returned, and link each file you used with the address read_file gave.",
  "If the files do not answer the question, say so.",
].join(" ");

const LABELS = {
  get_repo_overview: "Reading the overview",
  get_part: "Reading a part of the diagram",
  read_file: "Reading a file",
};

type Props = { owner: string; name: string; siteKey: string; suggestions: string[] };

/** A chat the visitor's own AI account answers, with the tools of this repository's MCP server. */
export default function OwnAiChat({ owner, name, siteKey, suggestions }: Props) {
  // Free answers would come from TensorPass, not from the visitor's account, so this chat leaves them off.
  const [client] = useState(() => new AiConnect({ siteKey, freeAnswers: false }));
  return (
    <AiConnectProvider client={client} locale="en">
      <AiChatInline
        mcp={`/api/mcp/${owner}/${name}`}
        system={SYSTEM}
        guards={{ scope: `The source code of ${owner}/${name}` }}
        title={`Ask about ${name}`}
        suggestions={suggestions}
        toolLabels={LABELS}
        className="own-ai"
        credit
      />
    </AiConnectProvider>
  );
}
