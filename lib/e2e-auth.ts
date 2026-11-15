export function e2eAuthEnabled(binding: string | undefined, development: boolean) {
  return development && binding === "1";
}
