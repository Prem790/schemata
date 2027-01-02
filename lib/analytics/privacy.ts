/** Only fixed, flat fields may cross either product analytics boundary. */
const fields: Record<string, string> = {
  $pageview: "$current_url $pathname",
  user_signed_up: "method",
  design_generated:
    "status kind diagram_types follow_up seconds llm_calls cost_usd",
  share_link_created: "",
  guest_chat_saved: "versions",
  account_deleted: "",
  repo_viewed: "repo",
  repo_analysis_started: "repo stars kind",
  repo_analysis_completed:
    "repo stars parts partial mode codeArrows inferredArrows seconds engine",
  export_downloaded: "format surface",
  landing_cta_clicked: "cta",
  repo_submitted: "source",
  repo_analysis_failed: "reason engine",
  repo_cached_hit: "engine",
  limit_hit: "kind limit",
  signup_prompt_shown: "trigger",
  signup_prompt_clicked: "trigger",
  inspector_opened: "has_evidence",
  guide_tab_viewed: "tab",
  flow_played: "steps",
  ask_question: "result files ms signed_in length_bucket",
  repo_feedback_given: "rating tags",
  feedback_submitted: "rating tags",
  embed_viewed: "owner_repo",
  badge_copied: "",
  markdown_exported: "",
  buildkit_exported: "milestones",
};

export function scrubUrl(value: string) {
  return value
    .split(/[?#]/, 1)[0]
    .replace(/\/s\/[^/]+/gi, "/s/[token]")
    .replace(/\/repos\/embed\/[^/]+\/[^/]+/gi, "/repos/embed/[repository]")
    .replace(/^(https?:\/\/)[^/]*@/i, "$1")
    .replace(/\/[^/]*(?:@|%40)[^/]*/gi, "/[redacted]");
}

export function safeProperties(
  event: string,
  props: Record<string, unknown> = {},
) {
  const clean: Record<string, string | number | boolean | null> = {};
  for (const key of Object.hasOwn(fields, event)
    ? fields[event].split(" ")
    : []) {
    if (!key) continue;
    const v = props[key];
    if (key === "source" && typeof v !== "string") continue;
    if (typeof v === "string") {
      if (
        key === "source" &&
        !["home", "repo_page", "gallery", "url_swap", "chat"].includes(v)
      )
        continue;
      if (key === "owner_repo" && !/^[a-f0-9]{64}$/.test(v)) continue;
      if (event === "$pageview") clean[key] = scrubUrl(v);
      else if (v.length <= 160 && !/[?@\r\n]/.test(v)) clean[key] = v;
    } else if (
      typeof v === "boolean" ||
      v === null ||
      (typeof v === "number" && Number.isFinite(v))
    )
      clean[key] = v;
  }
  return clean;
}

// The SDK adds referrers and attribution fields after capture, including on identify/pageleave.
export function scrubSdkProperties(props: Record<string, unknown>) {
  for (const [k, v] of Object.entries(props)) {
    if (
      k === "source" &&
      !["home", "repo_page", "gallery", "url_swap", "chat"].includes(String(v))
    )
      delete props[k];
    else if (
      /^(?:\$?(?:initial|session_entry)_)?(?:utm_|gclid|fbclid|msclkid|li_fat_id|gad_source|mc_cid|gclsrc|dclid|gbraid|wbraid|twclid|igshid|ttclid|rdt_cid|epik|qclid|sccid|oppref|bfcid|irclid|_kx)|^(question|answer|email|message|comment|prompt|code|url|\$?title|\$search_keyword)$/i.test(
        k,
      )
    )
      delete props[k];
    else if (typeof v === "string" && v.includes("@") && !k.includes("url"))
      delete props[k];
    else if (
      typeof v === "string" &&
      (/(?:url|referrer|pathname)$/i.test(k) ||
        v.includes("?") ||
        v.includes("/repos/embed/"))
    )
      props[k] = scrubUrl(v);
    else if (v && typeof v === "object")
      scrubSdkProperties(v as Record<string, unknown>);
  }
}
