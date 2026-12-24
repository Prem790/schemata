/**
 * "Supporting" files: tests, fixtures, samples, examples, docs, scripts, CI, Docker and packaging, linters and
 * formatters. They help build and check a project but aren't part of how it runs, so they are never boxes on the
 * diagram and their imports don't make arrows. (They still appear in the file tree, greyed.)
 */
export type SupportKind = "tests" | "examples" | "docs" | "scripts" | "ci" | "docker" | "config";

const DIRS: Record<string, SupportKind> = {};
const add = (kind: SupportKind, names: string[]) => names.forEach((n) => (DIRS[n] = kind));
add("tests", ["test", "tests", "__tests__", "testing", "testdata", "test-data", "test_data", "spec", "specs", "fixtures", "__fixtures__", "__mocks__", "mocks", "e2e", "integration-tests", "cypress", "benchmarks", "benchmark", "bench", "perf"]);
add("examples", ["sample", "samples", "example", "examples", "_example", "_examples", "demo", "demos", "playground", "sandbox", "stories", ".storybook", "cookbook", "tutorial", "tutorials"]);
add("docs", ["docs", "doc", "documentation", "_docs", "man", "website-docs"]);
add("scripts", ["scripts", "script", "hack"]);
add("ci", [".github", ".circleci", ".gitlab", ".buildkite", ".azure-pipelines", "ci", ".ci", ".husky", ".devcontainer", ".vscode", ".idea"]);
add("docker", ["docker", ".docker", "dockerfiles", "deploy", "deployment", "deployments", "k8s", "kubernetes", "helm", "charts", "terraform", "ansible"]);

const FILES: [RegExp, SupportKind][] = [
  [/(^|[._-])(test|tests|spec)\.[a-z0-9]+$|^test_.*\.py$|_test\.(py|go|rb|exs?)$|^conftest\.py$|^.*\.(test|spec|e2e)\.[a-z]+$/i, "tests"],
  // Case-sensitive: "UserServiceTest.java" is a test, "Contest.java" isn't.
  [/[a-z0-9]Tests?\.(java|kt|cs|swift)$|^Tests?\.(java|kt|cs|swift)$/, "tests"],
  [/^(jest|vitest|playwright|cypress|karma|mocha|ava|babel|webpack|rollup|esbuild|tsup|eslint|prettier|stylelint|commitlint|lint-staged|renovate|tox|noxfile|codecov|jasmine)([.-].*)?\.(js|cjs|mjs|ts|json|ya?ml|ini|toml|py)$|^\.(eslintrc|prettierrc|stylelintrc|editorconfig|pre-commit-config|babelrc|npmrc|nvmrc|python-version|gitignore|gitattributes|dockerignore)(\..*)?$|^(setup\.cfg|tox\.ini|pytest\.ini|mypy\.ini|ruff\.toml|\.flake8|makefile|justfile|taskfile\.ya?ml|mkdocs\.ya?ml)$/i, "config"],
  [/^(dockerfile.*|.*\.dockerfile|docker-compose.*\.ya?ml|compose\.ya?ml|procfile|fly\.toml|vercel\.json|netlify\.toml|render\.yaml|.*\.tf)$/i, "docker"],
  [/^(jenkinsfile|\.gitlab-ci\.ya?ml|azure-pipelines\.ya?ml|\.travis\.ya?ml|appveyor\.ya?ml|bitbucket-pipelines\.ya?ml|cloudbuild\.ya?ml)$/i, "ci"],
  [/\.(md|mdx|rst|adoc|txt)$|^(license|licence|copying|notice|authors|changelog|changes|history|code_of_conduct|security|contributing|codeowners)(\..*)?$/i, "docs"],
];

/** Why a path is supporting, or null for runtime code. */
export function supportKind(path: string): SupportKind | null {
  const parts = path.split("/");
  for (let i = 0; i < parts.length - 1; i++) {
    const kind = DIRS[parts[i].toLowerCase()];
    if (kind) return kind;
  }
  const base = parts[parts.length - 1];
  for (const [re, kind] of FILES) if (re.test(base)) return kind;
  return null;
}

export const isSupporting = (path: string) => supportKind(path) !== null;

/** For a folder: supporting when the folder itself (or one above it) is one of the supporting names. */
export const isSupportingDir = (dir: string) => supportKind(`${dir}/x`) !== null;
